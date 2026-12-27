// @ts-check
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac, generateKeyPairSync, pbkdf2Sync, randomBytes, sign as cryptoSign } from 'node:crypto';
import { createServer as createHttpServer } from 'node:http';
import net from 'node:net';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { verifyKit } from '../../../packages/openfilm/studio/server/motion-license.mjs';
import { loadConfig } from '../src/config.mjs';
import { createWebApp } from '../src/app.mjs';
import { CommerceStore } from '../src/commerce/store.mjs';
import { PostgresCommerceStore } from '../src/commerce/postgres-store.mjs';
import { parsePostgresUrl, PgWireClient } from '../src/commerce/pg-wire.mjs';
import { createEmailSender, MemoryEmailSender } from '../src/commerce/email-adapter.mjs';
import { presignAwsV4GetUrl, S3ArtifactStorage, signAwsV4Headers } from '../src/commerce/artifact-storage.mjs';
import { createSignedDownloadGrant, fulfillSignedDownload } from '../src/commerce/distribution.mjs';
import { signStripeWebhook } from '../src/commerce/payment-adapter.mjs';

/**
 * Faithful in-memory SQL-aware mock PostgreSQL executor matching every query in PostgresCommerceStore.
 * Lets the exact same CommerceStoreAdapter contract suite run against PostgresCommerceStore without external Postgres.
 */
function createInMemoryPgExecutor() {
  /** @type {Set<string>} */
  const migrations = new Set();
  /** @type {Map<string, Record<string, any>>} */
  const orders = new Map();
  /** @type {Map<string, Record<string, any>>} */
  const webhookEvents = new Map();
  /** @type {Map<string, Record<string, any>>} */
  const pendingReversals = new Map();
  /** @type {Map<string, Record<string, any>>} */
  const entitlements = new Map();
  /** @type {Map<string, Record<string, any>>} */
  const licenses = new Map();
  /** @type {Map<string, Record<string, any>>} */
  const sessions = new Map();
  /** @type {Map<string, Record<string, any>>} */
  const challenges = new Map();
  /** @type {Array<Record<string, any>>} */
  const auditLog = [];
  let ddlExecuted = '';

  /** @type {import('../src/commerce/pg-wire.mjs').PgQueryExecutor & { ddlExecuted: () => string, migrations: Set<string>, auditLog: Array<Record<string, any>> }} */
  const executor = {
    ddlExecuted: () => ddlExecuted,
    migrations,
    auditLog,
    async exec(sql) {
      ddlExecuted += sql;
    },
    async query(rawSql, params = []) {
      const sql = rawSql.replace(/\s+/g, ' ').trim();
      if (sql === 'SELECT 1 AS ok') return { rows: [{ ok: 1 }], rowCount: 1 };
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
        const existing = orders.get(String(params[0]));
        if (!existing) {
          for (const o of orders.values()) {
            if (o.idempotency_key === params[1]) throw new Error('duplicate key value violates unique constraint "framino_orders_idempotency_key_key"');
          }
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
          status: params[13],
          created_at: params[14],
          updated_at: params[15],
          paid_at: params[16],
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
            processed_at: params[5],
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
          recorded_at: prev?.recorded_at ?? params[8],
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
          granted_at: params[9],
          revoked_at: params[10],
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
            issued_at: params[8],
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
          created_at: params[2],
          expires_at: params[3],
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
          created_at: params[3],
          expires_at: params[4],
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
    FRAMINO_ARTIFACTS_STORAGE: 's3',
    FRAMINO_ARTIFACTS_S3_BUCKET: 'framino-private',
    FRAMINO_ARTIFACTS_S3_REGION: 'auto',
    FRAMINO_ARTIFACTS_S3_ENDPOINT: s3Endpoint,
    FRAMINO_ARTIFACTS_S3_PREFIX: 'releases',
    FRAMINO_ARTIFACTS_S3_ACCESS_KEY_ID: 'R2ACCESSKEY',
    FRAMINO_ARTIFACTS_S3_SECRET_ACCESS_KEY: 'R2SECRETKEY',
    FRAMINO_ARTIFACTS_S3_FORCE_PATH_STYLE: 'true',
    FRAMINO_ARTIFACTS_MANIFEST_PUBLIC_KEY_B64: Buffer.from(manifestKeys.publicKey).toString('base64'),
  });
  const storage = new S3ArtifactStorage({
    bucket: config.artifactsS3Bucket,
    region: config.artifactsS3Region,
    endpoint: config.artifactsS3Endpoint,
    prefix: config.artifactsS3Prefix,
    accessKeyId: config.artifactsS3AccessKeyId,
    secretAccessKey: config.artifactsS3SecretAccessKey,
    forcePathStyle: config.artifactsS3ForcePathStyle,
    manifestPublicKeyPem: config.artifactsManifestPublicKeyPem,
  });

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
