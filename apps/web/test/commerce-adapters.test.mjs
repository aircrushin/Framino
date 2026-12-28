// @ts-check
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac, generateKeyPairSync, pbkdf2Sync, randomBytes, sign as cryptoSign } from 'node:crypto';
import { createServer as createHttpServer } from 'node:http';
import net from 'node:net';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { verifyKit } from '../../../packages/openfilm/studio/server/motion-license.mjs';
import { loadConfig } from '../src/config.mjs';
import { createWebApp } from '../src/app.mjs';
import { CommerceStore } from '../src/commerce/store.mjs';
import { PostgresCommerceStore } from '../src/commerce/postgres-store.mjs';
import { buildPgTlsOptions, parsePostgresUrl, PgWireClient } from '../src/commerce/pg-wire.mjs';
import { createEmailSender, EmailDeliveryError, MemoryEmailSender } from '../src/commerce/email-adapter.mjs';
import { publishMediaPairAtomically } from '../scripts/render-showcase.mjs';
import { createArtifactStorage, presignAwsV4GetUrl, signAwsV4Headers } from '../src/commerce/artifact-storage.mjs';
import { createSignedDownloadGrant, fulfillSignedDownload } from '../src/commerce/distribution.mjs';
import { handlePaymentWebhook, startCheckout, verifyOfflineLicense } from '../src/commerce/entitlements.mjs';
import { createEmailChallenge, verifyEmailChallenge } from '../src/commerce/auth.mjs';
import { signStripeWebhook } from '../src/commerce/payment-adapter.mjs';

/** Format an ISO timestamp the way PostgreSQL TIMESTAMPTZ wire text sends it (e.g. `2026-12-27 12:00:00.123+00`). */
function toPgWireTimestamp(value) {
  if (value === null || value === undefined || value === '') return null;
  const ms = Date.parse(String(value));
  if (!Number.isFinite(ms)) return String(value);
  const iso = new Date(ms).toISOString(); // YYYY-MM-DDTHH:mm:ss.sssZ
  return iso.replace('T', ' ').replace(/\.000Z$/, '+00').replace(/0Z$/, '+00').replace(/Z$/, '+00');
}

/**
 * Faithful in-memory SQL-aware mock PostgreSQL executor matching every query in PostgresCommerceStore,
 * including real snapshot-rollback transactions, FOR UPDATE row locks, unique constraints, and optional
 * PostgreSQL TIMESTAMPTZ wire formatting.
 * @param {{ simulatePgTimestamptz?: boolean, failOnSql?: (sql: string) => boolean }} [opts]
 */
function createInMemoryPgExecutor(opts = {}) {
  const fmtTs = (/** @type {unknown} */ v) => (opts.simulatePgTimestamptz ? toPgWireTimestamp(v) : v);
  /** @type {Set<string>} */
  let migrations = new Set();
  /** @type {Map<string, Record<string, any>>} */
  let orders = new Map();
  /** @type {Map<string, Record<string, any>>} */
  let webhookEvents = new Map();
  /** @type {Map<string, Record<string, any>>} */
  let pendingReversals = new Map();
  /** @type {Map<string, Record<string, any>>} */
  let entitlements = new Map();
  /** @type {Map<string, Record<string, any>>} */
  let licenses = new Map();
  /** @type {Map<string, Record<string, any>>} */
  let sessions = new Map();
  /** @type {Map<string, Record<string, any>>} */
  let challenges = new Map();
  /** @type {Array<Record<string, any>>} */
  let auditLog = [];
  let ddlExecuted = '';
  /** @type {Promise<void>} */
  let txQueue = Promise.resolve();

  /** @param {string} rawSql @param {unknown[]} [params] */
  async function runQuery(rawSql, params = []) {
    const sql = rawSql.replace(/\s+/g, ' ').trim();
    if (opts.failOnSql?.(sql)) {
      throw new Error(`Simulated SQL failure on: ${sql}`);
    }
    if (sql === 'SELECT 1 AS ok') return { rows: [{ ok: 1 }], rowCount: 1 };
    if (sql.startsWith('SELECT pg_advisory_xact_lock')) return { rows: [{ pg_advisory_xact_lock: '' }], rowCount: 1 };
    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [], rowCount: 0 };
    if (sql.startsWith('INSERT INTO framino_schema_migrations')) {
      migrations.add(String(params[0]));
      return { rows: [], rowCount: 1 };
    }
    if (sql.startsWith('INSERT INTO framino_audit_log')) {
      auditLog.push({ at: params[0], type: params[1], detail: JSON.parse(String(params[2])) });
      return { rows: [], rowCount: 1 };
    }
    if (sql.startsWith('SELECT * FROM framino_orders WHERE idempotency_key = $1')) {
      const found = [...orders.values()].find((r) => r.idempotency_key === params[0]);
      return { rows: found ? [{ ...found }] : [], rowCount: found ? 1 : 0 };
    }
    if (sql.startsWith('SELECT * FROM framino_orders WHERE provider_session_id = $1')) {
      const found = [...orders.values()].find((r) => r.provider_session_id === params[0]);
      return { rows: found ? [{ ...found }] : [], rowCount: found ? 1 : 0 };
    }
    if (sql.startsWith('SELECT * FROM framino_orders WHERE provider_payment_id = $1')) {
      const found = [...orders.values()].find((r) => r.provider_payment_id === params[0]);
      return { rows: found ? [{ ...found }] : [], rowCount: found ? 1 : 0 };
    }
    if (sql.startsWith('SELECT * FROM framino_orders WHERE provider_charge_id = $1')) {
      const found = [...orders.values()].find((r) => r.provider_charge_id === params[0]);
      return { rows: found ? [{ ...found }] : [], rowCount: found ? 1 : 0 };
    }
    if (sql.startsWith('SELECT * FROM framino_orders WHERE id = $1')) {
      const found = orders.get(String(params[0]));
      return { rows: found ? [{ ...found }] : [], rowCount: found ? 1 : 0 };
    }
    if (sql.startsWith('SELECT * FROM framino_orders WHERE buyer_email = $1')) {
      const rows = [...orders.values()]
        .filter((r) => r.buyer_email === params[0])
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
        .map((r) => ({ ...r }));
      return { rows, rowCount: rows.length };
    }
    if (sql.startsWith('INSERT INTO framino_orders')) {
      const onConflictIdem = sql.includes('ON CONFLICT (idempotency_key) DO NOTHING');
      if (onConflictIdem) {
        for (const o of orders.values()) {
          if (o.idempotency_key === params[1]) return { rows: [], rowCount: 0 };
        }
      }
      const existing = orders.get(String(params[0]));
      if (!existing) {
        for (const o of orders.values()) {
          if (o.idempotency_key === params[1]) {
            const err = new Error('duplicate key value violates unique constraint "framino_orders_idempotency_key_key"');
            /** @type {any} */ (err).code = '23505';
            throw err;
          }
        }
      }
      let nextStatus = params[13];
      if (existing && (existing.status === 'refunded' || existing.status === 'disputed') && nextStatus !== 'refunded' && nextStatus !== 'disputed') {
        nextStatus = existing.status;
      }
      const row = {
        id: params[0],
        idempotency_key: params[1],
        provider: params[2],
        provider_session_id: params[3],
        provider_payment_id: params[4],
        provider_charge_id: params[5],
        checkout_url: params[6],
        sku: params[7],
        product_version: params[8],
        amount_cents: params[9],
        currency: params[10],
        buyer_email: params[11],
        mode: params[12],
        status: nextStatus,
        created_at: fmtTs(params[14]),
        updated_at: fmtTs(params[15]),
        paid_at: fmtTs(params[16]),
      };
      orders.set(String(row.id), row);
      return { rows: [{ ...row }], rowCount: 1 };
    }
    if (sql.startsWith('SELECT * FROM framino_webhook_events WHERE event_key = $1')) {
      const found = webhookEvents.get(String(params[0]));
      return { rows: found ? [{ ...found }] : [], rowCount: found ? 1 : 0 };
    }
    if (sql.startsWith('INSERT INTO framino_webhook_events')) {
      const key = String(params[0]);
      if (!webhookEvents.has(key)) {
        webhookEvents.set(key, {
          event_key: key,
          provider: params[1],
          event_id: params[2],
          event_type: params[3],
          order_id: params[4],
          processed_at: fmtTs(params[5]),
        });
      }
      return { rows: [], rowCount: 1 };
    }
    if (sql.startsWith('INSERT INTO framino_pending_reversals')) {
      const key = String(params[0]);
      const prev = pendingReversals.get(key);
      pendingReversals.set(key, {
        reversal_key: key,
        provider: params[1],
        event_id: params[2],
        action: params[3],
        order_id: params[4],
        provider_payment_id: params[5] ?? prev?.provider_payment_id ?? null,
        provider_charge_id: params[6] ?? prev?.provider_charge_id ?? null,
        mode: params[7],
        recorded_at: prev?.recorded_at ?? fmtTs(params[8]),
      });
      return { rows: [], rowCount: 1 };
    }
    if (sql.startsWith('DELETE FROM framino_pending_reversals')) {
      const [provider, mode, orderId, payId, chargeId] = params;
      const matches = [...pendingReversals.values()].filter((r) => {
        if (r.provider !== provider || r.mode !== mode) return false;
        if (orderId && r.order_id === orderId) return true;
        if (payId && r.provider_payment_id === payId) return true;
        if (chargeId && r.provider_charge_id === chargeId) return true;
        return false;
      });
      for (const m of matches) pendingReversals.delete(m.reversal_key);
      return { rows: matches.map((m) => ({ ...m })), rowCount: matches.length };
    }
    if (sql.startsWith('SELECT * FROM framino_entitlements WHERE order_id = $1')) {
      const found = [...entitlements.values()].find((r) => r.order_id === params[0]);
      return { rows: found ? [{ ...found }] : [], rowCount: found ? 1 : 0 };
    }
    if (sql.startsWith('SELECT * FROM framino_entitlements WHERE buyer_email = $1')) {
      const rows = [...entitlements.values()]
        .filter((r) => r.buyer_email === params[0])
        .sort((a, b) => String(b.granted_at).localeCompare(String(a.granted_at)))
        .map((r) => ({ ...r }));
      return { rows, rowCount: rows.length };
    }
    if (sql.startsWith('INSERT INTO framino_entitlements')) {
      const existingByOrder = [...entitlements.values()].find((r) => r.order_id === params[7]);
      if (existingByOrder && sql.includes('ON CONFLICT (order_id)')) {
        const updated = {
          ...existingByOrder,
          entitled_versions: JSON.parse(String(params[4])),
          status: existingByOrder.status === 'revoked' ? 'revoked' : params[6],
          revoked_at: existingByOrder.revoked_at ?? fmtTs(params[10]),
          revoke_reason: existingByOrder.revoke_reason ?? params[11],
        };
        entitlements.set(String(updated.id), updated);
        return { rows: [{ ...updated }], rowCount: 1 };
      }
      const row = {
        id: params[0],
        buyer_email: params[1],
        sku: params[2],
        purchased_version: params[3],
        entitled_versions: JSON.parse(String(params[4])),
        offline_perpetual: params[5],
        status: params[6],
        order_id: params[7],
        license_id: params[8],
        granted_at: fmtTs(params[9]),
        revoked_at: fmtTs(params[10]),
        revoke_reason: params[11],
      };
      entitlements.set(String(row.id), row);
      return { rows: [{ ...row }], rowCount: 1 };
    }
    if (sql.startsWith('SELECT * FROM framino_licenses WHERE license_id = $1')) {
      const found = licenses.get(String(params[0]));
      return { rows: found ? [{ ...found }] : [], rowCount: found ? 1 : 0 };
    }
    if (sql.startsWith('INSERT INTO framino_licenses')) {
      const key = String(params[0]);
      if (!licenses.has(key)) {
        licenses.set(key, {
          license_id: key,
          schema_version: params[1],
          sku: params[2],
          purchased_version: params[3],
          entitled_versions: JSON.parse(String(params[4])),
          holder_email: params[5],
          order_id: params[6],
          mode: params[7],
          issued_at: fmtTs(params[8]),
          offline_rights: params[9],
          key_fingerprint: params[10],
          algorithm: params[11],
          signature: params[12],
        });
      }
      const row = licenses.get(key);
      return { rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 };
    }
    if (sql.startsWith('INSERT INTO framino_sessions')) {
      sessions.set(String(params[0]), {
        token_hash: params[0],
        email: params[1],
        created_at: fmtTs(params[2]),
        expires_at: fmtTs(params[3]),
      });
      return { rows: [], rowCount: 1 };
    }
    if (sql.startsWith('SELECT * FROM framino_sessions WHERE token_hash = $1')) {
      const found = sessions.get(String(params[0]));
      return { rows: found ? [{ ...found }] : [], rowCount: found ? 1 : 0 };
    }
    if (sql.startsWith('DELETE FROM framino_sessions WHERE token_hash = $1')) {
      sessions.delete(String(params[0]));
      return { rows: [], rowCount: 1 };
    }
    if (sql.startsWith('DELETE FROM framino_auth_challenges WHERE expires_at <= $1')) {
      const cutoff = Date.parse(String(params[0]));
      for (const [id, ch] of challenges.entries()) {
        if (Date.parse(String(ch.expires_at)) <= cutoff) challenges.delete(id);
      }
      return { rows: [], rowCount: 0 };
    }
    if (sql === 'SELECT COUNT(*)::int AS total FROM framino_auth_challenges') {
      return { rows: [{ total: challenges.size }], rowCount: 1 };
    }
    if (sql.startsWith('INSERT INTO framino_auth_challenges')) {
      challenges.set(String(params[0]), {
        id: params[0],
        email: params[1],
        code_hash: params[2],
        created_at: fmtTs(params[3]),
        expires_at: fmtTs(params[4]),
        used: Boolean(params[5]),
        attempts: Number(params[6]),
        client_ip: String(params[7] ?? ''),
      });
      return { rows: [], rowCount: 1 };
    }
    if (sql.startsWith('SELECT * FROM framino_auth_challenges WHERE id = $1')) {
      const found = challenges.get(String(params[0]));
      return { rows: found ? [{ ...found }] : [], rowCount: found ? 1 : 0 };
    }
    if (sql.startsWith('UPDATE framino_auth_challenges SET used = TRUE WHERE id = $1 AND used = FALSE')) {
      const found = challenges.get(String(params[0]));
      const nowMs = Date.parse(String(params[1]));
      const limit = Number(params[2]);
      if (!found || found.used || Date.parse(String(found.expires_at)) <= nowMs || Number(found.attempts) >= limit) {
        return { rows: [], rowCount: 0 };
      }
      found.used = true;
      return { rows: [{ id: found.id }], rowCount: 1 };
    }
    if (sql.startsWith('UPDATE framino_auth_challenges SET used = TRUE WHERE id = $1')) {
      const found = challenges.get(String(params[0]));
      if (found) found.used = true;
      return { rows: [], rowCount: found ? 1 : 0 };
    }
    if (sql.startsWith('UPDATE framino_auth_challenges SET attempts = attempts + 1')) {
      const found = challenges.get(String(params[0]));
      const limit = Number(params[1]);
      if (!found || found.used) return { rows: [], rowCount: 0 };
      found.attempts += 1;
      if (found.attempts >= limit) found.used = true;
      return { rows: [{ attempts: found.attempts, used: found.used }], rowCount: 1 };
    }
    if (sql.startsWith('SELECT COUNT(*)::int AS total FROM framino_auth_challenges WHERE email = $1')) {
      const cutoff = Date.parse(String(params[1]));
      const total = [...challenges.values()].filter((c) => c.email === params[0] && Date.parse(String(c.created_at)) >= cutoff).length;
      return { rows: [{ total }], rowCount: 1 };
    }
    if (sql.startsWith('SELECT COUNT(*)::int AS total FROM framino_auth_challenges WHERE client_ip = $1')) {
      const cutoff = Date.parse(String(params[1]));
      const total = [...challenges.values()].filter((c) => c.client_ip === params[0] && Date.parse(String(c.created_at)) >= cutoff).length;
      return { rows: [{ total }], rowCount: 1 };
    }
    throw new Error(`Unhandled SQL in mock PG executor: ${sql}`);
  }

  /** @type {import('../src/commerce/pg-wire.mjs').PgQueryExecutor & { ddlExecuted: () => string, migrations: Set<string>, auditLog: Array<Record<string, any>>, pendingReversals: () => Map<string, Record<string, any>> }} */
  const executor = {
    ddlExecuted: () => ddlExecuted,
    get migrations() { return migrations; },
    get auditLog() { return auditLog; },
    pendingReversals: () => pendingReversals,
    async exec(sql) {
      ddlExecuted += sql;
    },
    query: runQuery,
    transaction(fn) {
      const run = async () => {
        const snap = {
          migrations: new Set(migrations),
          orders: structuredClone(orders),
          webhookEvents: structuredClone(webhookEvents),
          pendingReversals: structuredClone(pendingReversals),
          entitlements: structuredClone(entitlements),
          licenses: structuredClone(licenses),
          sessions: structuredClone(sessions),
          challenges: structuredClone(challenges),
          auditLog: structuredClone(auditLog),
        };
        try {
          return await fn({ query: runQuery, exec: async (sql) => { ddlExecuted += sql; } });
        } catch (err) {
          migrations = snap.migrations;
          orders = snap.orders;
          webhookEvents = snap.webhookEvents;
          pendingReversals = snap.pendingReversals;
          entitlements = snap.entitlements;
          licenses = snap.licenses;
          sessions = snap.sessions;
          challenges = snap.challenges;
          auditLog = snap.auditLog;
          throw err;
        }
      };
      const result = txQueue.then(run, run);
      txQueue = result.then(() => undefined, () => undefined);
      return result;
    },
  };
  return executor;
}

/**
 * Shared contract verification suite executed against both JSON CommerceStore and PostgresCommerceStore.
 * @param {string} label
 * @param {() => Promise<import('../src/commerce/store.mjs').CommerceStoreAdapter>} createStore
 */
async function runStoreContractSuite(label, createStore) {
  const store = await createStore();
  const now = new Date().toISOString();

  // 1. Orders & lookup indices
  const order = {
    id: 'ord_contract_1',
    idempotencyKey: 'idem_contract_1',
    provider: 'stripe',
    providerSessionId: 'cs_contract_1',
    providerPaymentId: 'pi_contract_1',
    providerChargeId: 'ch_contract_1',
    checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_contract_1',
    sku: 'launch-kit',
    productVersion: '1.0.0',
    amountCents: 2900,
    currency: /** @type {'usd'} */ ('usd'),
    buyerEmail: 'contract@example.com',
    mode: /** @type {'test'} */ ('test'),
    status: /** @type {'pending'} */ ('pending'),
    createdAt: now,
    updatedAt: now,
    paidAt: null,
  };
  await store.saveOrder(order);
  assert.equal((await store.getOrder('ord_contract_1'))?.id, 'ord_contract_1', label);
  assert.equal((await store.findOrderByIdempotencyKey('idem_contract_1'))?.id, 'ord_contract_1', label);
  assert.equal((await store.findOrderByProviderSession('cs_contract_1'))?.id, 'ord_contract_1', label);
  assert.equal((await store.findOrderByProviderPayment('pi_contract_1'))?.id, 'ord_contract_1', label);
  assert.equal((await store.findOrderByProviderCharge('ch_contract_1'))?.id, 'ord_contract_1', label);
  assert.equal((await store.listOrdersByEmail('CONTRACT@Example.com')).length, 1, label);

  // 2. Webhook deduplication & pending reversals
  assert.equal(await store.getWebhookEvent('stripe', 'evt_1'), null, label);
  await store.saveWebhookEvent({
    key: 'stripe:evt_1',
    provider: 'stripe',
    eventId: 'evt_1',
    eventType: 'checkout.session.completed',
    orderId: 'ord_contract_1',
    processedAt: now,
  });
  assert.equal((await store.getWebhookEvent('stripe', 'evt_1'))?.orderId, 'ord_contract_1', label);

  await store.savePendingReversal({
    key: 'stripe:evt_rev_1',
    provider: 'stripe',
    eventId: 'evt_rev_1',
    action: 'refunded',
    orderId: '',
    providerPaymentId: 'pi_rev_1',
    providerChargeId: 'ch_rev_1',
    mode: 'test',
    recordedAt: now,
  });
  const taken = await store.takePendingReversal({
    provider: 'stripe',
    mode: 'test',
    orderId: 'ord_other',
    providerPaymentId: null,
    providerChargeId: 'ch_rev_1',
  });
  assert.equal(taken?.eventId, 'evt_rev_1', label);
  assert.equal(await store.takePendingReversal({
    provider: 'stripe',
    mode: 'test',
    orderId: 'ord_other',
    providerPaymentId: null,
    providerChargeId: 'ch_rev_1',
  }), null, label);

  // 3. Entitlements & Licenses
  await store.saveLicense({
    schemaVersion: 1,
    licenseId: 'lic_contract_1',
    sku: 'launch-kit',
    purchasedVersion: '1.0.0',
    entitledVersions: ['1.0.0'],
    holderEmail: 'contract@example.com',
    orderId: 'ord_contract_1',
    mode: 'test',
    issuedAt: now,
    offlineRights: 'Perpetual offline rights',
    keyFingerprint: 'abc123',
    algorithm: 'Ed25519',
    signature: 'sig_base64',
  });
  assert.equal((await store.getLicense('lic_contract_1'))?.holderEmail, 'contract@example.com', label);

  await store.saveEntitlement({
    id: 'ent_contract_1',
    buyerEmail: 'contract@example.com',
    sku: 'launch-kit',
    purchasedVersion: '1.0.0',
    entitledVersions: ['1.0.0'],
    offlinePerpetual: true,
    status: 'active',
    orderId: 'ord_contract_1',
    licenseId: 'lic_contract_1',
    grantedAt: now,
    revokedAt: null,
    revokeReason: null,
  });
  assert.equal((await store.findEntitlementByOrder('ord_contract_1'))?.status, 'active', label);
  await store.saveEntitlement({
    id: 'ent_contract_1',
    buyerEmail: 'contract@example.com',
    sku: 'launch-kit',
    purchasedVersion: '1.0.0',
    entitledVersions: ['1.0.0'],
    offlinePerpetual: true,
    status: 'revoked',
    orderId: 'ord_contract_1',
    licenseId: 'lic_contract_1',
    grantedAt: now,
    revokedAt: now,
    revokeReason: 'refunded',
  });
  assert.equal((await store.listEntitlementsByEmail('contract@example.com'))[0].status, 'revoked', label);

  // 4. Sessions & expiration
  await store.saveSession({
    tokenHash: 'tok_live',
    email: 'contract@example.com',
    createdAt: now,
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  });
  assert.equal((await store.getSession('tok_live'))?.email, 'contract@example.com', label);
  await store.deleteSession('tok_live');
  assert.equal(await store.getSession('tok_live'), null, label);

  await store.saveSession({
    tokenHash: 'tok_expired',
    email: 'contract@example.com',
    createdAt: now,
    expiresAt: new Date(Date.now() - 1000).toISOString(),
  });
  assert.equal(await store.getSession('tok_expired'), null, label);

  // 5. Auth challenges, rate limiting, and failure lockout
  await store.saveAuthChallenge({
    id: 'chl_contract_1',
    email: 'contract@example.com',
    codeHash: 'aa'.repeat(32),
    createdAt: now,
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    used: false,
    attempts: 0,
    clientIp: '203.0.113.5',
  });
  assert.equal(await store.countRecentAuthChallenges('contract@example.com'), 1, label);
  assert.equal(await store.countRecentAuthChallengesByIp('203.0.113.5'), 1, label);
  for (let i = 0; i < 4; i += 1) {
    assert.equal(await store.recordAuthChallengeFailure('chl_contract_1', 5), true, label);
  }
  assert.equal(await store.recordAuthChallengeFailure('chl_contract_1', 5), false, label);
  assert.equal((await store.getAuthChallenge('chl_contract_1'))?.used, true, label);

  await store.recordAudit('contract.complete', { adapter: store.adapterName });
}

test('CommerceStoreAdapter contract passes identically for JSON CommerceStore and PostgresCommerceStore', async () => {
  await runStoreContractSuite('json', async () => new CommerceStore({ memoryOnly: true }));

  const pgExec = createInMemoryPgExecutor();
  const pgStore = new PostgresCommerceStore({ executor: pgExec, autoMigrate: true });
  assert.equal(pgStore.isShared, true);
  assert.equal(pgStore.adapterName, 'postgres');
  await runStoreContractSuite('postgres', async () => pgStore);
  assert.ok(pgExec.ddlExecuted().includes('CREATE TABLE IF NOT EXISTS framino_orders'));
  assert.ok(pgExec.ddlExecuted().includes('CREATE TABLE IF NOT EXISTS framino_auth_challenges'));
  assert.ok(pgExec.migrations.has('001_commerce_schema'));
  assert.equal(await pgStore.healthCheck(), true);
});

test('PgWireClient connects over TCP, completes SCRAM-SHA-256 auth, executes parameterized queries and DDL', async () => {
  const expectedUser = 'framino_app';
  const expectedPass = 's3cr3t-pg-pass';
  const salt = randomBytes(16);
  const iterations = 4096;
  const salted = pbkdf2Sync(expectedPass, salt, iterations, 32, 'sha256');
  const clientKey = createHmac('sha256', salted).update('Client Key').digest();
  const storedKey = createHash('sha256').update(clientKey).digest();
  const serverKey = createHmac('sha256', salted).update('Server Key').digest();

  /** @param {string} type @param {Buffer} payload */
  const frame = (type, payload) => {
    const b = Buffer.alloc(5 + payload.length);
    b.write(type, 0, 1, 'ascii');
    b.writeInt32BE(4 + payload.length, 1);
    payload.copy(b, 5);
    return b;
  };
  /** @param {number} code @param {Buffer} [extra] */
  const authMsg = (code, extra = Buffer.alloc(0)) => {
    const p = Buffer.alloc(4 + extra.length);
    p.writeInt32BE(code, 0);
    extra.copy(p, 4);
    return frame('R', p);
  };
  const ready = () => frame('Z', Buffer.from('I', 'ascii'));

  /** @type {Array<{ sql: string, params: Array<string | null> }>} */
  const seenQueries = [];
  let seenSimpleSql = '';

  const server = net.createServer((socket) => {
    let buf = Buffer.alloc(0);
    let stage = 'startup';
    let clientFirstBare = '';
    let serverFirst = '';
    let pendingSql = '';
    /** @type {Array<string | null>} */
    let pendingParams = [];

    socket.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (stage === 'startup') {
        if (buf.length < 4) return;
        const len = buf.readInt32BE(0);
        if (buf.length < len) return;
        const startup = buf.subarray(0, len);
        buf = buf.subarray(len);
        assert.ok(startup.toString('utf8').includes(expectedUser));
        stage = 'sasl_init';
        socket.write(authMsg(10, Buffer.from('SCRAM-SHA-256\0\0', 'utf8')));
      }
      while (buf.length >= 5) {
        const type = String.fromCharCode(buf[0]);
        const len = buf.readInt32BE(1);
        if (buf.length < 1 + len) break;
        const payload = buf.subarray(5, 1 + len);
        buf = buf.subarray(1 + len);

        if (type === 'p' && stage === 'sasl_init') {
          const nul = payload.indexOf(0);
          const initLen = payload.readInt32BE(nul + 1);
          const clientFirst = payload.subarray(nul + 5, nul + 5 + initLen).toString('utf8');
          clientFirstBare = clientFirst.slice(3);
          const rMatch = /r=([^,]+)/.exec(clientFirstBare);
          const serverNonce = `${rMatch?.[1] ?? ''}srv999`;
          serverFirst = `r=${serverNonce},s=${salt.toString('base64')},i=${iterations}`;
          stage = 'sasl_final';
          socket.write(authMsg(11, Buffer.from(serverFirst, 'utf8')));
        } else if (type === 'p' && stage === 'sasl_final') {
          const clientFinal = payload.toString('utf8');
          const withoutProof = clientFinal.replace(/,p=.*$/, '');
          const authMessage = `${clientFirstBare},${serverFirst},${withoutProof}`;
          const expectedClientSig = createHmac('sha256', storedKey).update(authMessage).digest();
          const receivedProof = Buffer.from(/,p=([^,]+)$/.exec(clientFinal)?.[1] ?? '', 'base64');
          const recoveredKey = Buffer.alloc(receivedProof.length);
          for (let i = 0; i < receivedProof.length; i += 1) recoveredKey[i] = receivedProof[i] ^ expectedClientSig[i];
          assert.equal(createHash('sha256').update(recoveredKey).digest('hex'), storedKey.toString('hex'));
          const serverSig = createHmac('sha256', serverKey).update(authMessage).digest('base64');
          stage = 'ready';
          socket.write(Buffer.concat([
            authMsg(12, Buffer.from(`v=${serverSig}`, 'utf8')),
            authMsg(0),
            ready(),
          ]));
        } else if (type === 'P') {
          const stmtEnd = payload.indexOf(0);
          const sqlEnd = payload.indexOf(0, stmtEnd + 1);
          pendingSql = payload.subarray(stmtEnd + 1, sqlEnd).toString('utf8');
          socket.write(frame('1', Buffer.alloc(0)));
        } else if (type === 'B') {
          let off = payload.indexOf(0) + 1;
          off = payload.indexOf(0, off) + 1;
          const fmtCount = payload.readInt16BE(off);
          off += 2 + fmtCount * 2;
          const pCount = payload.readInt16BE(off);
          off += 2;
          pendingParams = [];
          for (let i = 0; i < pCount; i += 1) {
            const pLen = payload.readInt32BE(off);
            off += 4;
            if (pLen === -1) {
              pendingParams.push(null);
            } else {
              pendingParams.push(payload.subarray(off, off + pLen).toString('utf8'));
              off += pLen;
            }
          }
          socket.write(frame('2', Buffer.alloc(0)));
        } else if (type === 'E') {
          seenQueries.push({ sql: pendingSql, params: pendingParams });
          if (pendingSql.includes('TRIGGER_ERR')) {
            socket.write(frame('E', Buffer.from('SERROR\0C23505\0Mduplicate key\0\0', 'utf8')));
          } else {
            // Build RowDescription (id text 25, ok bool 16, count int4 23, meta jsonb 3802)
            const colDefs = [
              ['id', 25],
              ['ok', 16],
              ['count', 23],
              ['meta', 3802],
            ];
            const rdChunks = [Buffer.from([0, colDefs.length])];
            for (const [name, oid] of colDefs) {
              const tail = Buffer.alloc(18, 0);
              tail.writeInt32BE(Number(oid), 6);
              rdChunks.push(Buffer.from(`${name}\0`, 'utf8'), tail);
            }
            const vals = [pendingParams[0] ?? 'row1', 't', '42', '{"v":1}'];
            const drChunks = [Buffer.from([0, vals.length])];
            for (const v of vals) {
              const b = Buffer.from(v, 'utf8');
              const l = Buffer.alloc(4);
              l.writeInt32BE(b.length, 0);
              drChunks.push(l, b);
            }
            socket.write(Buffer.concat([
              frame('T', Buffer.concat(rdChunks)),
              frame('D', Buffer.concat(drChunks)),
              frame('C', Buffer.from('SELECT 1\0', 'utf8')),
            ]));
          }
        } else if (type === 'S') {
          socket.write(ready());
        } else if (type === 'Q') {
          seenSimpleSql = payload.toString('utf8').replace(/\0$/, '');
          socket.write(Buffer.concat([frame('C', Buffer.from('CREATE TABLE\0', 'utf8')), ready()]));
        } else if (type === 'X') {
          socket.end();
        }
      }
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = /** @type {import('node:net').AddressInfo} */ (server.address());
  const url = `postgresql://${expectedUser}:${expectedPass}@127.0.0.1:${addr.port}/framino?sslmode=disable`;
  assert.equal(parsePostgresUrl(url).database, 'framino');

  const client = new PgWireClient(url);
  try {
    const res = await client.query('SELECT $1::text AS id', ['ord_wire_1']);
    assert.equal(res.rowCount, 1);
    assert.deepEqual(res.rows[0], { id: 'ord_wire_1', ok: true, count: 42, meta: { v: 1 } });
    assert.equal(seenQueries[0].params[0], 'ord_wire_1');

    await client.exec('CREATE TABLE IF NOT EXISTS demo (id TEXT)');
    assert.match(seenSimpleSql, /CREATE TABLE/);

    await assert.rejects(() => client.query('SELECT TRIGGER_ERR'), /23505/);
  } finally {
    await client.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Vercel runtime allows commerce when DATABASE_URL is configured and stays disabled without it', async () => {
  const withDb = loadConfig({
    VERCEL: '1',
    DATABASE_URL: 'postgresql://user:pass@db.example.com:5432/framino?sslmode=require',
    FRAMINO_PAYMENT_MODE: 'test',
    FRAMINO_PAYMENT_PROVIDER: 'sandbox',
  });
  assert.equal(withDb.storeAdapter, 'postgres');
  assert.equal(withDb.statelessRuntime, false);
  assert.equal(withDb.paymentMode, 'test');

  const withoutDb = loadConfig({
    VERCEL: '1',
    FRAMINO_PAYMENT_MODE: 'test',
    FRAMINO_PAYMENT_PROVIDER: 'sandbox',
  });
  assert.equal(withoutDb.storeAdapter, 'json');
  assert.equal(withoutDb.statelessRuntime, true);
  assert.equal(withoutDb.paymentMode, 'disabled');
});

test('transactional email adapters (memory, resend, postmark, webhook) deliver login codes and fail closed on error', async () => {
  // 1. Live mode requires a real transactional email provider
  const pair = generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const baseLiveEnv = {
    FRAMINO_PUBLIC_URL: 'https://framino.dev',
    FRAMINO_PAYMENT_MODE: 'live',
    FRAMINO_ALLOW_LIVE_PAYMENTS: 'true',
    FRAMINO_PAYMENT_PROVIDER: 'stripe',
    STRIPE_SECRET_KEY: ['sk', 'live', 'fixture', '001'].join('_'),
    STRIPE_WEBHOOK_SECRET: 'whsec_live_fixture',
    FRAMINO_SESSION_SECRET: randomBytes(32).toString('hex'),
    FRAMINO_LICENSE_PRIVATE_KEY_B64: Buffer.from(pair.privateKey).toString('base64'),
    FRAMINO_LICENSE_PUBLIC_KEY_B64: Buffer.from(pair.publicKey).toString('base64'),
    FRAMINO_PRIVATE_ARTIFACTS_DIR: tmpdir(),
  };
  assert.throws(() => loadConfig(baseLiveEnv), /requires a transactional email provider/);
  const liveWithResend = loadConfig({ ...baseLiveEnv, RESEND_API_KEY: 're_test_fixture_key' });
  assert.equal(liveWithResend.emailProvider, 'resend');
  assert.equal(liveWithResend.exposeDevAuthCode, false);

  // 2. Resend adapter HTTP contract
  /** @type {Array<{ url: string, init: any }>} */
  const resendCalls = [];
  const resendSender = createEmailSender(
    loadConfig({ FRAMINO_EMAIL_PROVIDER: 'resend', RESEND_API_KEY: 're_key_123', FRAMINO_EMAIL_FROM: 'Framino <auth@framino.dev>' }),
    {
      fetchImpl: async (url, init) => {
        resendCalls.push({ url: String(url), init });
        return new Response(JSON.stringify({ id: 're_msg_001' }), { status: 200 });
      },
    },
  );
  const rRes = await resendSender.sendAuthCode({ to: 'buyer@example.com', code: '654321', challengeId: 'chl_1', expiresInSeconds: 600, publicUrl: 'https://framino.dev' });
  assert.equal(rRes.provider, 'resend');
  assert.equal(rRes.messageId, 're_msg_001');
  assert.equal(resendCalls[0].init.headers.Authorization, 'Bearer re_key_123');
  assert.match(String(resendCalls[0].init.body), /654321/);

  // 3. Postmark adapter HTTP contract
  /** @type {Array<{ url: string, init: any }>} */
  const pmCalls = [];
  const pmSender = createEmailSender(
    loadConfig({ FRAMINO_EMAIL_PROVIDER: 'postmark', POSTMARK_SERVER_TOKEN: 'pm_tok_456', FRAMINO_EMAIL_FROM: 'Framino <auth@framino.dev>' }),
    {
      fetchImpl: async (url, init) => {
        pmCalls.push({ url: String(url), init });
        return new Response(JSON.stringify({ MessageID: 'pm_msg_002' }), { status: 200 });
      },
    },
  );
  const pmRes = await pmSender.sendAuthCode({ to: 'buyer@example.com', code: '112233', challengeId: 'chl_2', expiresInSeconds: 600, publicUrl: 'https://framino.dev' });
  assert.equal(pmRes.provider, 'postmark');
  assert.equal(pmCalls[0].init.headers['X-Postmark-Server-Token'], 'pm_tok_456');

  // 4. Custom SMTP-HTTP webhook adapter with HMAC signature + Bearer token
  const whSecret = 'wh_email_secret_789';
  /** @type {Array<{ url: string, init: any }>} */
  const whCalls = [];
  const whSender = createEmailSender(
    loadConfig({
      FRAMINO_EMAIL_PROVIDER: 'webhook',
      FRAMINO_EMAIL_WEBHOOK_URL: 'https://mail-bridge.internal/send',
      FRAMINO_EMAIL_WEBHOOK_SECRET: whSecret,
      FRAMINO_EMAIL_WEBHOOK_BEARER_TOKEN: 'bridge_tok_001',
    }),
    {
      fetchImpl: async (url, init) => {
        whCalls.push({ url: String(url), init });
        return new Response(JSON.stringify({ id: 'wh_msg_003' }), { status: 200 });
      },
    },
  );
  const whRes = await whSender.sendAuthCode({ to: 'buyer@example.com', code: '998877', challengeId: 'chl_3', expiresInSeconds: 600, publicUrl: 'https://framino.dev' });
  assert.equal(whRes.provider, 'webhook');
  assert.equal(whCalls[0].init.headers.Authorization, 'Bearer bridge_tok_001');
  const sigHeader = String(whCalls[0].init.headers['X-Framino-Email-Signature']);
  const m = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(sigHeader);
  assert.ok(m, 'webhook email must carry HMAC-SHA256 signature');
  const expectedSig = createHmac('sha256', whSecret).update(`${m[1]}.${whCalls[0].init.body}`, 'utf8').digest('hex');
  assert.equal(m[2], expectedSig);

  // 5. End-to-end passwordless login via MemoryEmailSender without devPreviewCode exposed, plus failed delivery burning challenge
  const pgExec = createInMemoryPgExecutor();
  const pgStore = new PostgresCommerceStore({ executor: pgExec, autoMigrate: true });
  const memEmail = new MemoryEmailSender();
  const config = loadConfig({
    PORT: '0',
    FRAMINO_PUBLIC_URL: 'https://framino.dev',
    FRAMINO_PAYMENT_MODE: 'test',
    FRAMINO_PAYMENT_PROVIDER: 'sandbox',
    FRAMINO_EXPOSE_DEV_AUTH_CODE: 'false',
  });
  const app = createWebApp({ config, store: pgStore, emailSender: memEmail });
  const server = createHttpServer((req, res) => { void app.handler(req, res); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = /** @type {import('node:net').AddressInfo} */ (server.address());
  const base = `http://127.0.0.1:${addr.port}`;

  try {
    const reqRes = await fetch(`${base}/api/auth/request-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'pg-buyer@example.com' }),
    });
    assert.equal(reqRes.status, 200);
    const reqJson = await reqRes.json();
    assert.equal(reqJson.devPreviewCode, undefined, 'code must stay hidden when FRAMINO_EXPOSE_DEV_AUTH_CODE=false');
    assert.equal(reqJson.deliveryProvider, 'memory');
    assert.equal(memEmail.outbox.length, 1);

    const verifyRes = await fetch(`${base}/api/auth/verify-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ challengeId: reqJson.challengeId, code: memEmail.outbox[0].code }),
    });
    assert.equal(verifyRes.status, 200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  // Failed email provider returns 502 and burns the challenge
  const failingApp = createWebApp({
    config: loadConfig({ PORT: '0', FRAMINO_EMAIL_PROVIDER: 'resend', RESEND_API_KEY: 're_bad' }),
    store: new CommerceStore({ memoryOnly: true }),
    fetchImpl: async () => new Response('upstream error', { status: 503 }),
  });
  const failServer = createHttpServer((req, res) => { void failingApp.handler(req, res); });
  await new Promise((resolve) => failServer.listen(0, '127.0.0.1', resolve));
  const failAddr = /** @type {import('node:net').AddressInfo} */ (failServer.address());
  try {
    const res = await fetch(`http://127.0.0.1:${failAddr.port}/api/auth/request-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'fail@example.com' }),
    });
    assert.equal(res.status, 502);
    assert.equal((await res.json()).code, 'email_delivery_failed');
  } finally {
    await new Promise((resolve) => failServer.close(resolve));
  }
});

test('S3/R2 remote private artifact storage verifies AWS SigV4, checksums, Ed25519 manifest, and streams verified .tar.gz', async (t) => {
  // 1. SigV4 headers & presigned URL format
  const sampleUrl = new URL('https://acct.r2.cloudflarestorage.com/framino-private/releases/launch-kit/1.0.0/SKILL.md');
  const sigHeaders = signAwsV4Headers({
    method: 'GET',
    url: sampleUrl,
    region: 'auto',
    accessKeyId: 'AKIAEXAMPLE123',
    secretAccessKey: 'secret-example-xyz',
    now: new Date('2026-12-27T12:00:00.000Z'),
  });
  assert.match(sigHeaders.Authorization, /^AWS4-HMAC-SHA256 Credential=AKIAEXAMPLE123\/20261227\/auto\/s3\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/);
  const presigned = presignAwsV4GetUrl({
    url: sampleUrl,
    region: 'auto',
    accessKeyId: 'AKIAEXAMPLE123',
    secretAccessKey: 'secret-example-xyz',
    expiresSeconds: 180,
    now: new Date('2026-12-27T12:00:00.000Z'),
  });
  assert.match(presigned, /X-Amz-Algorithm=AWS4-HMAC-SHA256/);
  assert.match(presigned, /X-Amz-Expires=180/);
  assert.match(presigned, /X-Amz-Signature=[0-9a-f]{64}/);

  // 2. Local mock S3/R2 HTTP server with Ed25519 signed RELEASE_MANIFEST.json
  const manifestKeys = generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const skillBytes = Buffer.from('# Framino Launch Kit 1.0.0\nRemote S3/R2 fixture.\n', 'utf8');
  const compBytes = Buffer.from('export const remoteKit = true;\n', 'utf8');
  const manifestObj = {
    sku: 'launch-kit',
    version: '1.0.0',
    files: {
      'SKILL.md': createHash('sha256').update(skillBytes).digest('hex'),
      'components/index.mjs': createHash('sha256').update(compBytes).digest('hex'),
    },
  };
  const manifestBytes = Buffer.from(JSON.stringify(manifestObj, null, 2), 'utf8');
  const manifestSig = Buffer.from(cryptoSign(null, manifestBytes, manifestKeys.privateKey).toString('base64'), 'utf8');

  /** @type {Map<string, { body: Buffer, sha256?: string }>} */
  const bucketObjects = new Map([
    ['releases/launch-kit/1.0.0/SKILL.md', { body: skillBytes, sha256: manifestObj.files['SKILL.md'] }],
    ['releases/launch-kit/1.0.0/components/index.mjs', { body: compBytes, sha256: manifestObj.files['components/index.mjs'] }],
    ['releases/launch-kit/1.0.0/RELEASE_MANIFEST.json', { body: manifestBytes }],
    ['releases/launch-kit/1.0.0/RELEASE_MANIFEST.sig', { body: manifestSig }],
  ]);
  /** @type {string[]} */
  const seenAuthHeaders = [];

  const s3Server = createHttpServer((req, res) => {
    seenAuthHeaders.push(String(req.headers.authorization ?? ''));
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.searchParams.get('list-type') === '2') {
      const prefix = url.searchParams.get('prefix') ?? '';
      const keys = [...bucketObjects.keys()].filter((k) => k.startsWith(prefix));
      const xml = `<?xml version="1.0" encoding="UTF-8"?><ListBucketResult><IsTruncated>false</IsTruncated>${keys.map((k) => `<Contents><Key>${k}</Key></Contents>`).join('')}</ListBucketResult>`;
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/xml');
      res.end(xml);
      return;
    }
    const key = decodeURIComponent(url.pathname.replace(/^\/framino-private\//, ''));
    const obj = bucketObjects.get(key);
    if (!obj) {
      res.statusCode = 404;
      res.end('Not Found');
      return;
    }
    res.statusCode = 200;
    if (obj.sha256) res.setHeader('x-amz-meta-sha256', obj.sha256);
    res.end(obj.body);
  });
  await new Promise((resolve) => s3Server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => s3Server.close(resolve)));
  const s3Addr = /** @type {import('node:net').AddressInfo} */ (s3Server.address());
  const s3Endpoint = `http://127.0.0.1:${s3Addr.port}`;

  const config = loadConfig({
    FRAMINO_PUBLIC_URL: 'https://framino.dev',
    FRAMINO_PAYMENT_MODE: 'test',
    FRAMINO_PAYMENT_PROVIDER: 'sandbox',
    FRAMINO_PRIVATE_ARTIFACTS_STORAGE: 's3',
    FRAMINO_PRIVATE_ARTIFACTS_BUCKET: 'framino-private',
    FRAMINO_PRIVATE_ARTIFACTS_REGION: 'auto',
    FRAMINO_PRIVATE_ARTIFACTS_ENDPOINT: s3Endpoint,
    FRAMINO_PRIVATE_ARTIFACTS_PREFIX: 'releases',
    FRAMINO_PRIVATE_ARTIFACTS_ACCESS_KEY_ID: 'R2ACCESSKEY',
    FRAMINO_PRIVATE_ARTIFACTS_SECRET_ACCESS_KEY: 'R2SECRETKEY',
    FRAMINO_PRIVATE_ARTIFACTS_FORCE_PATH_STYLE: 'true',
    FRAMINO_PRIVATE_ARTIFACTS_LAYOUT: 'objects',
    FRAMINO_PRIVATE_ARTIFACTS_MANIFEST_PUBLIC_KEY_B64: Buffer.from(manifestKeys.publicKey).toString('base64'),
  });
  const storage = createArtifactStorage(config);

  const pgStore = new PostgresCommerceStore({ executor: createInMemoryPgExecutor(), autoMigrate: true });
  const app = createWebApp({ config, store: pgStore, artifactStorage: storage });

  // Mint an active entitlement via signed sandbox webhook
  const srv = createHttpServer((req, res) => { void app.handler(req, res); });
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => srv.close(resolve)));
  const appAddr = /** @type {import('node:net').AddressInfo} */ (srv.address());
  const base = `http://127.0.0.1:${appAddr.port}`;

  const chk = await (await fetch(`${base}/api/checkout/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sku: 'launch-kit', email: 's3buyer@example.com', idempotencyKey: 'idem_s3_01' }),
  })).json();
  const rawPaid = JSON.stringify({
    id: 'evt_s3_paid',
    type: 'checkout.session.completed',
    livemode: false,
    data: {
      object: {
        id: chk.order.providerSessionId,
        payment_status: 'paid',
        payment_intent: 'pi_s3_01',
        amount_total: 2900,
        currency: 'usd',
        customer_email: 's3buyer@example.com',
        client_reference_id: chk.order.id,
        metadata: { order_id: chk.order.id, sku: 'launch-kit' },
      },
    },
  });
  const whRes = await fetch(`${base}/api/webhooks/sandbox`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'stripe-signature': signStripeWebhook(rawPaid, config.testWebhookSecret) },
    body: rawPaid,
  });
  assert.equal(whRes.status, 200);

  const grant = await createSignedDownloadGrant({ store: pgStore, config, storage, email: 's3buyer@example.com', sku: 'launch-kit', version: '1.0.0' });
  assert.equal(grant.fileCount, 2);
  assert.ok(seenAuthHeaders.every((h) => h.startsWith('AWS4-HMAC-SHA256 ')));

  const bundle = await fulfillSignedDownload({ store: pgStore, config, storage, token: grant.token });
  assert.equal(bundle.filename, 'framino-launch-kit-1.0.0.tar.gz');

  // Extract tar.gz and run real verifyKit() Ed25519 + SHA-256 verification
  const extractRoot = mkdtempSync(join(tmpdir(), 'framino-s3-verify-'));
  t.after(() => rmSync(extractRoot, { recursive: true, force: true }));
  const tarBuf = gunzipSync(bundle.tarGz);
  let off = 0;
  while (off + 512 <= tarBuf.length) {
    const hdr = tarBuf.subarray(off, off + 512);
    if (hdr.every((b) => b === 0)) break;
    const name = hdr.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const size = parseInt(hdr.subarray(124, 136).toString('utf8').replace(/\0.*$/, '').trim() || '0', 8);
    off += 512;
    const rel = name.replace(/^framino-launch-kit-1\.0\.0\//, '');
    const target = join(extractRoot, rel);
    mkdirSync(join(target, '..'), { recursive: true });
    writeFileSync(target, tarBuf.subarray(off, off + size));
    off += Math.ceil(size / 512) * 512;
  }
  assert.deepEqual(verifyKit(extractRoot, config.licensePublicKeyPem, { allowTest: true }), { mode: 'test' });

  // 3. Reject corrupted object checksum from S3
  bucketObjects.set('releases/launch-kit/1.0.0/components/index.mjs', { body: Buffer.from('TAMPERED'), sha256: manifestObj.files['components/index.mjs'] });
  await assert.rejects(() => storage.inspectRelease('launch-kit', '1.0.0'), { code: 'remote_checksum_mismatch' });

  // Restore valid object, then test path traversal & reserved filename rejection
  bucketObjects.set('releases/launch-kit/1.0.0/components/index.mjs', { body: compBytes, sha256: manifestObj.files['components/index.mjs'] });
  bucketObjects.set('releases/launch-kit/1.0.0/CHECKSUMS.sig', { body: Buffer.from('forged') });
  await assert.rejects(() => storage.inspectRelease('launch-kit', '1.0.0'), { code: 'reserved_release_filename' });
  bucketObjects.delete('releases/launch-kit/1.0.0/CHECKSUMS.sig');

  bucketObjects.set('releases/launch-kit/1.0.0/../escape.txt', { body: Buffer.from('escape') });
  await assert.rejects(() => storage.inspectRelease('launch-kit', '1.0.0'), { code: 'path_traversal' });
});

test('C2/CR-11: PostgresCommerceStore normalizes PG TIMESTAMPTZ wire text so offline licenses verify on download', async (t) => {
  const pgExec = createInMemoryPgExecutor({ simulatePgTimestamptz: true });
  const pgStore = new PostgresCommerceStore({ executor: pgExec, autoMigrate: true });
  const root = mkdtempSync(join(tmpdir(), 'framino-c2-tz-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const relDir = join(root, 'launch-kit', '1.0.0');
  mkdirSync(relDir, { recursive: true });
  writeFileSync(join(relDir, 'SKILL.md'), '# Launch Kit\n', 'utf8');

  const config = loadConfig({
    FRAMINO_PUBLIC_URL: 'https://framino.dev',
    FRAMINO_PAYMENT_MODE: 'test',
    FRAMINO_PAYMENT_PROVIDER: 'sandbox',
    FRAMINO_PRIVATE_ARTIFACTS_DIR: root,
  });
  const chk = await startCheckout({ store: pgStore, config, skuId: 'launch-kit', buyerEmail: 'tz@example.com', idempotencyKey: 'idem_tz_1' });
  const rawPaid = JSON.stringify({
    id: 'evt_tz_paid',
    type: 'checkout.session.completed',
    livemode: false,
    data: {
      object: {
        id: chk.order.providerSessionId,
        payment_status: 'paid',
        payment_intent: 'pi_tz_1',
        amount_total: 2900,
        currency: 'usd',
        customer_email: 'tz@example.com',
        client_reference_id: chk.order.id,
        metadata: { order_id: chk.order.id, sku: 'launch-kit' },
      },
    },
  });
  const processed = await handlePaymentWebhook({
    store: pgStore,
    config,
    provider: 'sandbox',
    rawBody: rawPaid,
    headers: { 'stripe-signature': signStripeWebhook(rawPaid, config.testWebhookSecret) },
  });
  assert.equal(processed.action, 'paid');
  const storedCert = await pgStore.getLicense(processed.entitlement.licenseId);
  assert.ok(storedCert);
  assert.match(storedCert.issuedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.equal(verifyOfflineLicense(storedCert, config.licensePublicKeyPem).valid, true);

  const grant = await createSignedDownloadGrant({ store: pgStore, config, email: 'tz@example.com', sku: 'launch-kit', version: '1.0.0' });
  const dl = await fulfillSignedDownload({ store: pgStore, config, token: grant.token });
  assert.equal(dl.filename, 'framino-launch-kit-1.0.0.tar.gz');
});

test('M1/M2/M3: Postgres transactions preserve pending reversals on rollback, enforce terminal order monotonicity, and handle concurrent idempotency/entitlements', async () => {
  const config = loadConfig({
    FRAMINO_PUBLIC_URL: 'https://framino.dev',
    FRAMINO_PAYMENT_MODE: 'test',
    FRAMINO_PAYMENT_PROVIDER: 'sandbox',
  });

  // M2: Rollback preserves pending reversal if order update fails after takePendingReversal.
  let failSaveOrder = false;
  const pgExec = createInMemoryPgExecutor({
    failOnSql: (sql) => failSaveOrder && sql.startsWith('INSERT INTO framino_orders'),
  });
  const pgStore = new PostgresCommerceStore({ executor: pgExec, autoMigrate: true });
  const chk = await startCheckout({ store: pgStore, config, skuId: 'launch-kit', buyerEmail: 'm2@example.com', idempotencyKey: 'idem_m2_1' });
  await pgStore.savePendingReversal({
    key: 'sandbox:evt_early_ref',
    provider: 'sandbox',
    eventId: 'evt_early_ref',
    action: 'refunded',
    orderId: chk.order.id,
    providerPaymentId: 'pi_m2_1',
    providerChargeId: null,
    mode: 'test',
    recordedAt: new Date().toISOString(),
  });
  const rawPaid = JSON.stringify({
    id: 'evt_m2_paid',
    type: 'checkout.session.completed',
    livemode: false,
    data: {
      object: {
        id: chk.order.providerSessionId,
        payment_status: 'paid',
        payment_intent: 'pi_m2_1',
        amount_total: 2900,
        currency: 'usd',
        customer_email: 'm2@example.com',
        client_reference_id: chk.order.id,
        metadata: { order_id: chk.order.id, sku: 'launch-kit' },
      },
    },
  });
  failSaveOrder = true;
  await assert.rejects(() => handlePaymentWebhook({
    store: pgStore,
    config,
    provider: 'sandbox',
    rawBody: rawPaid,
    headers: { 'stripe-signature': signStripeWebhook(rawPaid, config.testWebhookSecret) },
  }), /Simulated SQL failure/);
  // Pending reversal MUST still exist because the transaction rolled back!
  assert.equal(pgExec.pendingReversals().size, 1);

  // Retry succeeds atomically, marking order refunded and granting no entitlement.
  failSaveOrder = false;
  const settled = await handlePaymentWebhook({
    store: pgStore,
    config,
    provider: 'sandbox',
    rawBody: rawPaid,
    headers: { 'stripe-signature': signStripeWebhook(rawPaid, config.testWebhookSecret) },
  });
  assert.equal(settled.action, 'refunded');
  assert.equal(settled.entitlement, null);
  assert.equal(pgExec.pendingReversals().size, 0);
  assert.equal((await pgStore.getOrder(chk.order.id))?.status, 'refunded');

  // M1: Terminal monotonicity prevents refunded order from reverting to paid.
  const ord = await pgStore.getOrder(chk.order.id);
  const attempted = await pgStore.saveOrder({ ...ord, status: 'paid' });
  assert.equal(attempted.status, 'refunded');

  // M3: Concurrent startCheckout with identical idempotency key does not fail with 500.
  const [c1, c2] = await Promise.allSettled([
    startCheckout({ store: pgStore, config, skuId: 'launch-kit', buyerEmail: 'race@example.com', idempotencyKey: 'idem_race_1' }),
    startCheckout({ store: pgStore, config, skuId: 'launch-kit', buyerEmail: 'race@example.com', idempotencyKey: 'idem_race_1' }),
  ]);
  assert.equal(c1.status, 'fulfilled');
  if (c2.status === 'fulfilled') {
    assert.equal(c2.value.order.id, c1.value.order.id);
  } else {
    assert.equal(c2.reason.statusCode, 409);
  }

  // M3: Duplicate paid webhook events for the same order do not crash on unique order_id.
  const raceOrder = c1.value.order;
  const makePaid = (id) => JSON.stringify({
    id,
    type: 'checkout.session.completed',
    livemode: false,
    data: {
      object: {
        id: raceOrder.providerSessionId,
        payment_status: 'paid',
        payment_intent: 'pi_race_1',
        amount_total: 2900,
        currency: 'usd',
        customer_email: 'race@example.com',
        client_reference_id: raceOrder.id,
        metadata: { order_id: raceOrder.id, sku: 'launch-kit' },
      },
    },
  });
  const bodyA = makePaid('evt_race_a');
  const bodyB = makePaid('evt_race_b');
  const [wA, wB] = await Promise.all([
    handlePaymentWebhook({ store: pgStore, config, provider: 'sandbox', rawBody: bodyA, headers: { 'stripe-signature': signStripeWebhook(bodyA, config.testWebhookSecret) } }),
    handlePaymentWebhook({ store: pgStore, config, provider: 'sandbox', rawBody: bodyB, headers: { 'stripe-signature': signStripeWebhook(bodyB, config.testWebhookSecret) } }),
  ]);
  assert.equal(wA.ok, true);
  assert.equal(wB.ok, true);
  assert.equal(wA.entitlement.id, wB.entitlement.id);
});

test('M4/M5/CR-9/Item14: PgWireClient strips IPv6 brackets, enforces startup timeout through auth, validates SCRAM iterations, and cleans up failed sockets', async () => {
  const ipv6Cfg = parsePostgresUrl('postgresql://u:p@[::1]:5432/framino');
  assert.equal(ipv6Cfg.host, '::1');
  assert.equal(ipv6Cfg.sslMode, 'disable');

  // 1. Stalled auth handshake triggers startup timeout and does not deadlock queue.
  /** @type {Set<net.Socket>} */
  const stallSockets = new Set();
  const stallServer = net.createServer((sock) => {
    stallSockets.add(sock);
    sock.on('error', () => {});
    sock.on('close', () => stallSockets.delete(sock));
    sock.resume();
  });
  await new Promise((resolve) => stallServer.listen(0, '127.0.0.1', resolve));
  const stallAddr = /** @type {import('node:net').AddressInfo} */ (stallServer.address());
  const stallClient = new PgWireClient(`postgresql://u:p@127.0.0.1:${stallAddr.port}/framino?sslmode=disable`, { connectTimeoutMs: 120 });
  try {
    await assert.rejects(() => stallClient.query('SELECT 1'), /timed out/i);
    assert.equal(stallClient.socket, null);
    assert.equal(stallClient.connectingSocket, null);
  } finally {
    await stallClient.close();
    for (const s of stallSockets) s.destroy();
    await new Promise((resolve) => stallServer.close(resolve));
  }

  // 2. Auth failure destroys socket (M5) and invalid SCRAM iteration count is rejected (Item 14).
  let connections = 0;
  const frame = (type, payload) => {
    const b = Buffer.alloc(5 + payload.length);
    b.write(type, 0, 1, 'ascii');
    b.writeInt32BE(4 + payload.length, 1);
    payload.copy(b, 5);
    return b;
  };
  const authMsg = (code, extra = Buffer.alloc(0)) => {
    const p = Buffer.alloc(4 + extra.length);
    p.writeInt32BE(code, 0);
    extra.copy(p, 4);
    return frame('R', p);
  };
  /** @type {Set<net.Socket>} */
  const badAuthSockets = new Set();
  const badAuthServer = net.createServer((sock) => {
    badAuthSockets.add(sock);
    sock.on('error', () => {});
    sock.on('close', () => badAuthSockets.delete(sock));
    connections += 1;
    let stage = 'startup';
    sock.on('data', (chunk) => {
      if (stage === 'startup') {
        stage = 'sasl';
        sock.write(authMsg(10, Buffer.from('SCRAM-SHA-256\0\0', 'utf8')));
      } else if (stage === 'sasl') {
        stage = 'done';
        const str = chunk.toString('utf8');
        const r = /r=([^,]+)/.exec(str)?.[1] ?? '';
        // Send absurdly high iteration count to verify bounds check.
        sock.write(authMsg(11, Buffer.from(`r=${r}srv,s=c2FsdA==,i=99999999`, 'utf8')));
      }
    });
  });
  await new Promise((resolve) => badAuthServer.listen(0, '127.0.0.1', resolve));
  const badAddr = /** @type {import('node:net').AddressInfo} */ (badAuthServer.address());
  const badClient = new PgWireClient(`postgresql://u:p@127.0.0.1:${badAddr.port}/framino?sslmode=disable`, { connectTimeoutMs: 500 });
  try {
    await assert.rejects(() => badClient.query('SELECT 1'), /iteration count/i);
    assert.equal(badClient.socket, null, 'failed auth must not leave socket assigned');
    await assert.rejects(() => badClient.query('SELECT 1'), /iteration count/i);
    assert.equal(connections, 2, 'second query must reconnect rather than reusing failed socket');
  } finally {
    await badClient.close();
    for (const s of badAuthSockets) s.destroy();
    await new Promise((resolve) => badAuthServer.close(resolve));
  }
});

test('M6/CR-15: live mode rejects plaintext http:// for FRAMINO_PUBLIC_URL, FRAMINO_EMAIL_WEBHOOK_URL, and FRAMINO_EMAIL_API_URL', () => {
  const pair = generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const liveBase = {
    FRAMINO_PUBLIC_URL: 'https://framino.dev',
    FRAMINO_PAYMENT_MODE: 'live',
    FRAMINO_ALLOW_LIVE_PAYMENTS: 'true',
    FRAMINO_PAYMENT_PROVIDER: 'stripe',
    STRIPE_SECRET_KEY: ['sk', 'live', 'fixture', '002'].join('_'),
    STRIPE_WEBHOOK_SECRET: 'whsec_live_fixture',
    FRAMINO_SESSION_SECRET: randomBytes(32).toString('hex'),
    FRAMINO_LICENSE_PRIVATE_KEY_B64: Buffer.from(pair.privateKey).toString('base64'),
    FRAMINO_LICENSE_PUBLIC_KEY_B64: Buffer.from(pair.publicKey).toString('base64'),
    FRAMINO_PRIVATE_ARTIFACTS_DIR: tmpdir(),
    RESEND_API_KEY: 're_live_fixture',
  };
  assert.throws(() => loadConfig({ ...liveBase, FRAMINO_PUBLIC_URL: 'http://framino.dev' }), /FRAMINO_PUBLIC_URL/);
  assert.throws(() => loadConfig({ ...liveBase, FRAMINO_EMAIL_PROVIDER: 'webhook', FRAMINO_EMAIL_WEBHOOK_URL: 'http://mail.internal/send' }), /FRAMINO_EMAIL_WEBHOOK_URL/);
  assert.throws(() => loadConfig({ ...liveBase, FRAMINO_EMAIL_API_URL: 'http://api.resend.invalid/emails' }), /FRAMINO_EMAIL_API_URL/);
});

test('CR-13/CR-14/Item13/CR-7/CR-4: atomic OTP consumption, atomic challenge limits, email redirect guard, delayed grant TTL, and per-release availability fallback', async () => {
  const pgStore = new PostgresCommerceStore({ executor: createInMemoryPgExecutor(), autoMigrate: true });
  const config = loadConfig({
    FRAMINO_PUBLIC_URL: 'https://framino.dev',
    FRAMINO_PAYMENT_MODE: 'test',
    FRAMINO_PAYMENT_PROVIDER: 'sandbox',
    FRAMINO_EXPOSE_DEV_AUTH_CODE: 'true',
    FRAMINO_DOWNLOAD_TTL_SECONDS: '30',
  });

  // CR-14: Concurrent OTP verification mints only one session.
  const ch = await createEmailChallenge(pgStore, 'otp@example.com', config, '198.51.100.1');
  const [s1, s2] = await Promise.all([
    verifyEmailChallenge(pgStore, ch.challengeId, ch.devPreviewCode, config),
    verifyEmailChallenge(pgStore, ch.challengeId, ch.devPreviewCode, config),
  ]);
  assert.equal([s1, s2].filter(Boolean).length, 1);

  // CR-13: Concurrent challenge creation respects per-email limit of 5.
  const results = await Promise.allSettled(
    Array.from({ length: 8 }, () => createEmailChallenge(pgStore, 'burst@example.com', config, '198.51.100.2')),
  );
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 5);

  // Item 13: Email adapter passes redirect: 'error' and AbortSignal.
  /** @type {any} */
  let capturedInit = null;
  const sender = createEmailSender(
    loadConfig({ FRAMINO_EMAIL_PROVIDER: 'resend', RESEND_API_KEY: 're_k', FRAMINO_EMAIL_FROM: 'a@b.dev' }),
    { fetchImpl: async (_u, init) => { capturedInit = init; return new Response(JSON.stringify({ id: 'ok' }), { status: 200 }); } },
  );
  await sender.sendAuthCode({ to: 'x@y.dev', code: '123456', challengeId: 'c1', expiresInSeconds: 600, publicUrl: 'https://framino.dev' });
  assert.equal(capturedInit.redirect, 'error');
  assert.ok(capturedInit.signal);

  // CR-7: createSignedDownloadGrant computes expiry after async checkAvailability.
  const chk = await startCheckout({ store: pgStore, config, skuId: 'launch-kit', buyerEmail: 'ttl@example.com', idempotencyKey: 'idem_ttl_1' });
  const rawPaid = JSON.stringify({
    id: 'evt_ttl_paid',
    type: 'checkout.session.completed',
    livemode: false,
    data: {
      object: {
        id: chk.order.providerSessionId,
        payment_status: 'paid',
        payment_intent: 'pi_ttl_1',
        amount_total: 2900,
        currency: 'usd',
        customer_email: 'ttl@example.com',
        client_reference_id: chk.order.id,
        metadata: { order_id: chk.order.id, sku: 'launch-kit' },
      },
    },
  });
  await handlePaymentWebhook({
    store: pgStore,
    config,
    provider: 'sandbox',
    rawBody: rawPaid,
    headers: { 'stripe-signature': signStripeWebhook(rawPaid, config.testWebhookSecret) },
  });
  let afterCheckMs = 0;
  /** @type {import('../src/commerce/artifact-storage.mjs').ArtifactStorageAdapter} */
  const slowStorage = {
    mode: 's3',
    configured: true,
    async checkAvailability() {
      await new Promise((r) => setTimeout(r, 1100));
      afterCheckMs = Date.now();
      return { available: true, reason: '', fileCount: 1, storage: 's3' };
    },
    async inspectRelease() {
      return { available: false, reason: 'unused', files: [], rootDir: '' };
    },
  };
  const grant = await createSignedDownloadGrant({ store: pgStore, config, storage: slowStorage, email: 'ttl@example.com', sku: 'launch-kit', version: '1.0.0' });
  const expSec = Math.floor(Date.parse(grant.expiresAt) / 1000);
  assert.ok(expSec >= Math.floor(afterCheckMs / 1000) + 30);

  // CR-4: /api/distribution/releases isolates per-release checkAvailability errors.
  /** @type {import('../src/commerce/artifact-storage.mjs').ArtifactStorageAdapter} */
  const flakyStorage = {
    mode: 's3',
    configured: true,
    async checkAvailability() {
      throw new Error('transient S3 500');
    },
    async inspectRelease() {
      throw new Error('transient S3 500');
    },
  };
  const app = createWebApp({ config, store: pgStore, artifactStorage: flakyStorage });
  const srv = createHttpServer((req, res) => { void app.handler(req, res); });
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const addr = /** @type {import('node:net').AddressInfo} */ (srv.address());
  const base = `http://127.0.0.1:${addr.port}`;
  try {
    const c = await (await fetch(`${base}/api/auth/request-code`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'ttl@example.com' }) })).json();
    const v = await fetch(`${base}/api/auth/verify-code`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ challengeId: c.challengeId, code: c.devPreviewCode }) });
    const cookie = (v.headers.get('set-cookie') ?? '').split(';')[0];
    const relRes = await fetch(`${base}/api/distribution/releases`, { headers: { Cookie: cookie } });
    assert.equal(relRes.status, 200);
    const relJson = await relRes.json();
    assert.equal(relJson.releases.length, 1);
    assert.equal(relJson.releases[0].available, false);
    assert.match(relJson.releases[0].reason, /transient S3 500/);
  } finally {
    await new Promise((resolve) => srv.close(resolve));
  }
});

test('Round-2 Major 1 & 2: PgWireClient preserves IP identity check in verify-full and never auto-reconnects mid-transaction', async () => {
  // 1. buildPgTlsOptions sets `host` (not `servername`) for IP literals and preserves identity check in verify-full.
  const dummySock = new net.Socket();
  try {
    const ipv4Full = buildPgTlsOptions({ host: '127.0.0.1', sslMode: 'verify-full' }, dummySock);
    assert.equal(ipv4Full.servername, undefined);
    assert.equal(ipv4Full.host, '127.0.0.1');
    assert.equal(ipv4Full.rejectUnauthorized, true);
    assert.equal(ipv4Full.checkServerIdentity, undefined);

    const ipv6Full = buildPgTlsOptions({ host: '::1', sslMode: 'verify-full' }, dummySock);
    assert.equal(ipv6Full.servername, undefined);
    assert.equal(ipv6Full.host, '::1');
    assert.equal(ipv6Full.rejectUnauthorized, true);

    const hostFull = buildPgTlsOptions({ host: 'db.example.com', sslMode: 'verify-full' }, dummySock);
    assert.equal(hostFull.servername, 'db.example.com');
    assert.equal(hostFull.host, undefined);
    assert.equal(hostFull.rejectUnauthorized, true);

    const ipv4Ca = buildPgTlsOptions({ host: '127.0.0.1', sslMode: 'verify-ca' }, dummySock);
    assert.equal(ipv4Ca.rejectUnauthorized, true);
    assert.equal(typeof ipv4Ca.checkServerIdentity, 'function');
  } finally {
    dummySock.destroy();
  }

  // 2. Active transaction fails closed on disconnect without reconnecting on COMMIT or subsequent statements.
  /** @param {string} type @param {Buffer} payload */
  const frame = (type, payload) => {
    const b = Buffer.alloc(5 + payload.length);
    b.write(type, 0, 1, 'ascii');
    b.writeInt32BE(4 + payload.length, 1);
    payload.copy(b, 5);
    return b;
  };
  const authOk = () => {
    const p = Buffer.alloc(4);
    p.writeInt32BE(0, 0);
    return frame('R', p);
  };
  const ready = () => frame('Z', Buffer.from('I', 'ascii'));

  let connections = 0;
  /** @type {string[]} */
  const seenSql = [];
  /** @type {Set<net.Socket>} */
  const sockets = new Set();
  const txServer = net.createServer((sock) => {
    sockets.add(sock);
    sock.on('error', () => {});
    sock.on('close', () => sockets.delete(sock));
    connections += 1;
    let buf = Buffer.alloc(0);
    let started = false;
    let pendingSql = '';
    sock.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (!started) {
        if (buf.length < 4) return;
        const len = buf.readInt32BE(0);
        if (buf.length < len) return;
        buf = buf.subarray(len);
        started = true;
        sock.write(Buffer.concat([authOk(), ready()]));
      }
      while (buf.length >= 5) {
        const type = String.fromCharCode(buf[0]);
        const len = buf.readInt32BE(1);
        if (buf.length < 1 + len) break;
        const payload = buf.subarray(5, 1 + len);
        buf = buf.subarray(1 + len);
        if (type === 'P') {
          const stmtEnd = payload.indexOf(0);
          const sqlEnd = payload.indexOf(0, stmtEnd + 1);
          pendingSql = payload.subarray(stmtEnd + 1, sqlEnd).toString('utf8');
          sock.write(frame('1', Buffer.alloc(0)));
        } else if (type === 'B') {
          sock.write(frame('2', Buffer.alloc(0)));
        } else if (type === 'E') {
          seenSql.push(pendingSql);
          if (pendingSql === 'DROP_HERE') {
            sock.destroy();
            return;
          }
          sock.write(frame('C', Buffer.from('OK 1\0', 'utf8')));
        } else if (type === 'S') {
          sock.write(ready());
        } else if (type === 'X') {
          sock.end();
        }
      }
    });
  });
  await new Promise((resolve) => txServer.listen(0, '127.0.0.1', resolve));
  const addr = /** @type {import('node:net').AddressInfo} */ (txServer.address());
  const client = new PgWireClient(`postgresql://u:p@127.0.0.1:${addr.port}/framino?sslmode=disable`, { connectTimeoutMs: 1000 });
  try {
    // Even if user code catches the mid-tx error and lets the callback return, COMMIT MUST fail without reconnecting.
    await assert.rejects(() => client.transaction(async (tx) => {
      await tx.query('INSERT_STEP_1');
      await assert.rejects(() => tx.query('DROP_HERE'), /closed/i);
      await assert.rejects(() => tx.query('INSERT_STEP_2'), /closed|lost/i);
    }), /closed|lost/i);
    assert.equal(connections, 1, 'transaction must never auto-reconnect after mid-tx disconnect');
    assert.equal(seenSql.includes('COMMIT'), false, 'COMMIT must never execute on a new connection');
    assert.equal(seenSql.includes('INSERT_STEP_2'), false, 'subsequent tx query must not reconnect');

    // A subsequent standalone query outside the failed transaction reconnects cleanly.
    await client.query('SELECT_AFTER_TX');
    assert.equal(connections, 2);
    assert.ok(seenSql.includes('SELECT_AFTER_TX'));
  } finally {
    await client.close();
    for (const s of sockets) s.destroy();
    await new Promise((resolve) => txServer.close(resolve));
  }
});

test('Round-2 Minor 4 & 5: email fetch timeout/network errors map to HTTP 502 EmailDeliveryError and showcase publish rolls back on partial failure', async (t) => {
  const timeoutErr = Object.assign(new Error('Request timed out'), { name: 'TimeoutError' });
  const netErr = new TypeError('fetch failed: redirect disallowed');
  const payload = { to: 'buyer@example.com', code: '123456', challengeId: 'chl_err', expiresInSeconds: 600, publicUrl: 'https://framino.dev' };

  for (const [env, err] of /** @type {Array<[Record<string, string>, Error]>} */ ([
    [{ FRAMINO_EMAIL_PROVIDER: 'resend', RESEND_API_KEY: 're_k', FRAMINO_EMAIL_FROM: 'a@b.dev' }, timeoutErr],
    [{ FRAMINO_EMAIL_PROVIDER: 'postmark', POSTMARK_SERVER_TOKEN: 'pm_k', FRAMINO_EMAIL_FROM: 'a@b.dev' }, netErr],
    [{ FRAMINO_EMAIL_PROVIDER: 'webhook', FRAMINO_EMAIL_WEBHOOK_URL: 'https://mail.invalid/send', FRAMINO_EMAIL_FROM: 'a@b.dev' }, timeoutErr],
  ])) {
    const sender = createEmailSender(loadConfig(env), { fetchImpl: async () => { throw err; } });
    await assert.rejects(
      () => sender.sendAuthCode(payload),
      (/** @type {any} */ e) => e instanceof EmailDeliveryError && e.statusCode === 502 && e.code === 'email_delivery_failed',
    );
  }

  // Through HTTP /api/auth/request-code, a fetch rejection returns 502 (not 400) and burns the challenge.
  const store = new CommerceStore({ memoryOnly: true });
  const app = createWebApp({
    config: loadConfig({ PORT: '0', FRAMINO_EMAIL_PROVIDER: 'resend', RESEND_API_KEY: 're_k' }),
    store,
    fetchImpl: async () => { throw timeoutErr; },
  });
  const srv = createHttpServer((req, res) => { void app.handler(req, res); });
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => srv.close(resolve)));
  const addr = /** @type {import('node:net').AddressInfo} */ (srv.address());
  const res = await fetch(`http://127.0.0.1:${addr.port}/api/auth/request-code`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'timeout@example.com' }),
  });
  assert.equal(res.status, 502);
  assert.equal((await res.json()).code, 'email_delivery_failed');
  const storedChallenges = Object.values(store.state.authChallenges);
  assert.equal(storedChallenges.length, 1);
  assert.equal(storedChallenges[0].used, true);

  // Minor 5: publishMediaPairAtomically restores prior MP4 and poster when the second rename fails.
  const mediaRoot = mkdtempSync(join(tmpdir(), 'framino-media-pair-'));
  t.after(() => rmSync(mediaRoot, { recursive: true, force: true }));
  const outMp4 = join(mediaRoot, 'slot.mp4');
  const outPoster = join(mediaRoot, 'slot-poster.jpg');
  const tmpMp4 = join(mediaRoot, '.slot.tmp.mp4');
  const tmpPoster = join(mediaRoot, '.slot.tmp-poster.jpg');
  writeFileSync(outMp4, 'old-mp4');
  writeFileSync(outPoster, 'old-poster');
  writeFileSync(tmpMp4, 'new-mp4');
  writeFileSync(tmpPoster, 'new-poster');

  assert.throws(() => publishMediaPairAtomically({
    tmpMp4,
    tmpPoster,
    outMp4,
    outPoster,
    fsOps: {
      existsSync,
      rmSync,
      renameSync(src, dst) {
        if (src === tmpPoster && dst === outPoster) throw new Error('Simulated poster rename failure');
        return renameSync(src, dst);
      },
    },
  }), /Simulated poster rename failure/);

  assert.equal(readFileSync(outMp4, 'utf8'), 'old-mp4', 'prior MP4 must be restored on poster rename failure');
  assert.equal(readFileSync(outPoster, 'utf8'), 'old-poster', 'prior poster must be restored on poster rename failure');
  assert.equal(existsSync(tmpMp4), false);
  assert.equal(existsSync(tmpPoster), false);

  // Happy path publishes both files cleanly.
  writeFileSync(tmpMp4, 'new-mp4');
  writeFileSync(tmpPoster, 'new-poster');
  publishMediaPairAtomically({ tmpMp4, tmpPoster, outMp4, outPoster });
  assert.equal(readFileSync(outMp4, 'utf8'), 'new-mp4');
  assert.equal(readFileSync(outPoster, 'utf8'), 'new-poster');

  // Round-3 Minor 3: backup cleanup failure after both renames succeed never rolls back or deletes published outputs.
  writeFileSync(tmpMp4, 'v2-mp4');
  writeFileSync(tmpPoster, 'v2-poster');
  let rmCalls = 0;
  publishMediaPairAtomically({
    tmpMp4,
    tmpPoster,
    outMp4,
    outPoster,
    fsOps: {
      existsSync,
      renameSync,
      rmSync(target, opts) {
        rmCalls += 1;
        if (String(target).endsWith('-poster.jpg.' + process.pid + '.bak')) {
          throw new Error('EBUSY: backup poster cleanup locked');
        }
        return rmSync(target, opts);
      },
    },
  });
  assert.equal(rmCalls, 2, 'both backup cleanups should be attempted after publish');
  assert.equal(readFileSync(outMp4, 'utf8'), 'v2-mp4', 'newly published MP4 must remain intact when backup cleanup throws');
  assert.equal(readFileSync(outPoster, 'utf8'), 'v2-poster', 'newly published poster must remain intact when backup cleanup throws');
});
