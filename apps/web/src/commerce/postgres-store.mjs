// @ts-check
/**
 * Shared PostgreSQL implementation of the Framino CommerceStoreAdapter contract.
 *
 * Safe for multi-instance / serverless deployments (Vercel, Kubernetes, Fly.io, Cloud Run)
 * when configured via DATABASE_URL. Implements idempotent orders, deduplicated webhooks,
 * durable pending reversals, entitlement revocation, single-use auth challenges, and sessions.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { APP_ROOT } from '../config.mjs';
import { createPgExecutor } from './pg-wire.mjs';

/**
 * @typedef {import('./store.mjs').OrderRecord} OrderRecord
 * @typedef {import('./store.mjs').WebhookEventRecord} WebhookEventRecord
 * @typedef {import('./store.mjs').PendingReversal} PendingReversal
 * @typedef {import('./store.mjs').EntitlementRecord} EntitlementRecord
 * @typedef {import('./store.mjs').OfflineLicenseCertificate} OfflineLicenseCertificate
 * @typedef {import('./store.mjs').SessionRecord} SessionRecord
 * @typedef {import('./store.mjs').AuthChallengeRecord} AuthChallengeRecord
 * @typedef {import('./pg-wire.mjs').PgQueryExecutor} PgQueryExecutor
 */

export const MIGRATION_001_VERSION = '001_commerce_schema';
export const MIGRATION_001_PATH = resolve(APP_ROOT, 'migrations', '001_commerce_schema.sql');

/**
 * Normalize PostgreSQL TIMESTAMPTZ values (Date objects from `pg` or raw PG text from `PgWireClient`
 * such as `2026-12-27 12:00:00.123+00`, `+00:00`, or without fractional seconds) into canonical
 * JavaScript ISO-8601 UTC strings matching `Date.prototype.toISOString()`.
 * @param {unknown} value
 * @returns {string}
 */
export function toIso(value) {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return '';
    const pgMatch = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2}(?:\.\d+)?)(Z|[+-]\d{2}(?::?\d{2})?)$/.exec(trimmed);
    if (pgMatch) {
      let tz = pgMatch[3];
      if (/^[+-]\d{2}$/.test(tz)) tz = `${tz}:00`;
      else if (/^[+-]\d{4}$/.test(tz)) tz = `${tz.slice(0, 3)}:${tz.slice(3)}`;
      const ms = Date.parse(`${pgMatch[1]}T${pgMatch[2]}${tz}`);
      if (Number.isFinite(ms)) return new Date(ms).toISOString();
    }
    const parsed = Date.parse(trimmed);
    if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
    return trimmed;
  }
  return String(value ?? '');
}

/** @param {unknown} value @returns {string | null} */
function toIsoOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  return toIso(value);
}

/** @param {unknown} value @returns {string[]} */
function parseJsonArray(value) {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  }
  return [];
}

/** @param {Record<string, any>} row @returns {OrderRecord} */
function mapOrderRow(row) {
  return {
    id: String(row.id),
    idempotencyKey: String(row.idempotency_key),
    provider: String(row.provider),
    providerSessionId: String(row.provider_session_id ?? ''),
    providerPaymentId: row.provider_payment_id != null ? String(row.provider_payment_id) : null,
    providerChargeId: row.provider_charge_id != null ? String(row.provider_charge_id) : null,
    checkoutUrl: row.checkout_url != null ? String(row.checkout_url) : null,
    sku: String(row.sku),
    productVersion: String(row.product_version),
    amountCents: Number(row.amount_cents),
    currency: /** @type {'usd'} */ (String(row.currency)),
    buyerEmail: String(row.buyer_email),
    mode: /** @type {'test' | 'live'} */ (String(row.mode)),
    status: /** @type {OrderRecord['status']} */ (String(row.status)),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    paidAt: toIsoOrNull(row.paid_at),
  };
}

/** @param {Record<string, any>} row @returns {WebhookEventRecord} */
function mapWebhookRow(row) {
  return {
    key: String(row.event_key),
    provider: String(row.provider),
    eventId: String(row.event_id),
    eventType: String(row.event_type),
    orderId: String(row.order_id ?? ''),
    processedAt: toIso(row.processed_at),
  };
}

/** @param {Record<string, any>} row @returns {PendingReversal} */
function mapReversalRow(row) {
  return {
    key: String(row.reversal_key),
    provider: String(row.provider),
    eventId: String(row.event_id),
    action: /** @type {'refunded' | 'disputed'} */ (String(row.action)),
    orderId: String(row.order_id ?? ''),
    providerPaymentId: row.provider_payment_id != null ? String(row.provider_payment_id) : null,
    providerChargeId: row.provider_charge_id != null ? String(row.provider_charge_id) : null,
    mode: /** @type {'test' | 'live'} */ (String(row.mode)),
    recordedAt: toIso(row.recorded_at),
  };
}

/** @param {Record<string, any>} row @returns {EntitlementRecord} */
function mapEntitlementRow(row) {
  return {
    id: String(row.id),
    buyerEmail: String(row.buyer_email),
    sku: String(row.sku),
    purchasedVersion: String(row.purchased_version),
    entitledVersions: parseJsonArray(row.entitled_versions),
    offlinePerpetual: Boolean(row.offline_perpetual),
    status: /** @type {'active' | 'revoked'} */ (String(row.status)),
    orderId: String(row.order_id),
    licenseId: String(row.license_id),
    grantedAt: toIso(row.granted_at),
    revokedAt: toIsoOrNull(row.revoked_at),
    revokeReason: row.revoke_reason != null ? String(row.revoke_reason) : null,
  };
}

/** @param {Record<string, any>} row @returns {OfflineLicenseCertificate} */
function mapLicenseRow(row) {
  return {
    schemaVersion: Number(row.schema_version),
    licenseId: String(row.license_id),
    sku: String(row.sku),
    purchasedVersion: String(row.purchased_version),
    entitledVersions: parseJsonArray(row.entitled_versions),
    holderEmail: String(row.holder_email),
    orderId: String(row.order_id),
    mode: /** @type {'test' | 'live'} */ (String(row.mode)),
    issuedAt: toIso(row.issued_at),
    offlineRights: String(row.offline_rights),
    keyFingerprint: String(row.key_fingerprint),
    algorithm: String(row.algorithm),
    signature: String(row.signature),
  };
}

/** @param {Record<string, any>} row @returns {SessionRecord} */
function mapSessionRow(row) {
  return {
    tokenHash: String(row.token_hash),
    email: String(row.email),
    createdAt: toIso(row.created_at),
    expiresAt: toIso(row.expires_at),
  };
}

/** @param {Record<string, any>} row @returns {AuthChallengeRecord} */
function mapChallengeRow(row) {
  return {
    id: String(row.id),
    email: String(row.email),
    codeHash: String(row.code_hash),
    createdAt: toIso(row.created_at),
    expiresAt: toIso(row.expires_at),
    used: Boolean(row.used),
    attempts: Number(row.attempts ?? 0),
    clientIp: String(row.client_ip ?? ''),
  };
}

export class PostgresCommerceStore {
  /** @param {{ databaseUrl?: string, sslMode?: string, executor?: PgQueryExecutor, autoMigrate?: boolean, inTransaction?: boolean }} options */
  constructor(options = {}) {
    if (!options.executor && !options.databaseUrl) {
      throw new Error('PostgresCommerceStore requires either DATABASE_URL or an explicit SQL executor.');
    }
    this.isShared = true;
    this.adapterName = 'postgres';
    this.autoMigrate = options.autoMigrate === true;
    this.#inTransaction = options.inTransaction === true;
    /** @type {PgQueryExecutor} */
    this.executor = options.executor ?? createPgExecutor(String(options.databaseUrl), { sslMode: options.sslMode });
    /** @type {Promise<void> | null} */
    this.#migrationPromise = null;
    /** @type {Promise<void>} */
    this.#txQueue = Promise.resolve();
  }

  /** @type {Promise<void> | null} */
  #migrationPromise;
  /** @type {boolean} */
  #inTransaction;
  /** @type {Promise<void>} */
  #txQueue;

  /**
   * Run a unit of work inside a single PostgreSQL transaction on one dedicated connection.
   * @template T
   * @param {(txStore: PostgresCommerceStore) => Promise<T>} fn
   * @returns {Promise<T>}
   */
  async withTransaction(fn) {
    await this.#ensureReady();
    if (this.#inTransaction) {
      return fn(this);
    }
    if (this.executor.transaction) {
      return this.executor.transaction(async (txExec) => {
        const txStore = new PostgresCommerceStore({ executor: txExec, autoMigrate: false, inTransaction: true });
        return fn(txStore);
      });
    }
    const run = async () => {
      const txStore = new PostgresCommerceStore({ executor: this.executor, autoMigrate: false, inTransaction: true });
      return fn(txStore);
    };
    const result = this.#txQueue.then(run, run);
    this.#txQueue = result.then(() => undefined, () => undefined);
    return result;
  }

  async #ensureReady() {
    if (!this.autoMigrate) return;
    if (!this.#migrationPromise) {
      this.#migrationPromise = this.migrate().catch((err) => {
        this.#migrationPromise = null;
        throw err;
      });
    }
    await this.#migrationPromise;
  }

  /** Apply idempotent SQL schema migration 001 and record it in framino_schema_migrations. */
  async migrate() {
    const ddl = readFileSync(MIGRATION_001_PATH, 'utf8');
    if (this.executor.exec) {
      await this.executor.exec(ddl);
    } else {
      await this.executor.query(ddl);
    }
    await this.executor.query(
      'INSERT INTO framino_schema_migrations (version, applied_at) VALUES ($1, $2) ON CONFLICT (version) DO NOTHING',
      [MIGRATION_001_VERSION, new Date().toISOString()],
    );
  }

  async healthCheck() {
    await this.#ensureReady();
    const res = await this.executor.query('SELECT 1 AS ok');
    return res.rows.length > 0;
  }

  async close() {
    await this.executor.close?.();
  }

  /** @param {string} type @param {Record<string, string | number | boolean | null>} detail */
  async recordAudit(type, detail) {
    await this.#ensureReady();
    await this.executor.query(
      'INSERT INTO framino_audit_log (at, type, detail) VALUES ($1, $2, $3::jsonb)',
      [new Date().toISOString(), type, JSON.stringify(detail)],
    );
  }

  /** @param {string} idempotencyKey */
  async findOrderByIdempotencyKey(idempotencyKey) {
    await this.#ensureReady();
    const res = await this.executor.query(
      'SELECT * FROM framino_orders WHERE idempotency_key = $1 LIMIT 1',
      [idempotencyKey],
    );
    return res.rows[0] ? mapOrderRow(res.rows[0]) : null;
  }

  /** @param {string} providerSessionId */
  async findOrderByProviderSession(providerSessionId) {
    if (!providerSessionId) return null;
    await this.#ensureReady();
    const res = await this.executor.query(
      'SELECT * FROM framino_orders WHERE provider_session_id = $1 LIMIT 1',
      [providerSessionId],
    );
    return res.rows[0] ? mapOrderRow(res.rows[0]) : null;
  }

  /** @param {string} providerPaymentId */
  async findOrderByProviderPayment(providerPaymentId) {
    if (!providerPaymentId) return null;
    await this.#ensureReady();
    const res = await this.executor.query(
      'SELECT * FROM framino_orders WHERE provider_payment_id = $1 LIMIT 1',
      [providerPaymentId],
    );
    return res.rows[0] ? mapOrderRow(res.rows[0]) : null;
  }

  /** @param {string} providerChargeId */
  async findOrderByProviderCharge(providerChargeId) {
    if (!providerChargeId) return null;
    await this.#ensureReady();
    const res = await this.executor.query(
      'SELECT * FROM framino_orders WHERE provider_charge_id = $1 LIMIT 1',
      [providerChargeId],
    );
    return res.rows[0] ? mapOrderRow(res.rows[0]) : null;
  }

  /** @param {string} id */
  async getOrder(id) {
    await this.#ensureReady();
    const res = await this.executor.query(
      'SELECT * FROM framino_orders WHERE id = $1 LIMIT 1',
      [id],
    );
    return res.rows[0] ? mapOrderRow(res.rows[0]) : null;
  }

  /** @param {string} id */
  async getOrderForUpdate(id) {
    await this.#ensureReady();
    const res = await this.executor.query(
      'SELECT * FROM framino_orders WHERE id = $1 LIMIT 1 FOR UPDATE',
      [id],
    );
    return res.rows[0] ? mapOrderRow(res.rows[0]) : null;
  }

  /** @param {string} email */
  async listOrdersByEmail(email) {
    await this.#ensureReady();
    const normalized = email.trim().toLowerCase();
    const res = await this.executor.query(
      'SELECT * FROM framino_orders WHERE buyer_email = $1 ORDER BY created_at DESC',
      [normalized],
    );
    return res.rows.map(mapOrderRow);
  }

  /**
   * Insert an order idempotently on `idempotency_key`; returns existing row on concurrent conflict.
   * @param {OrderRecord} order
   */
  async createOrderIfAbsent(order) {
    await this.#ensureReady();
    const res = await this.executor.query(
      `INSERT INTO framino_orders (
         id, idempotency_key, provider, provider_session_id, provider_payment_id,
         provider_charge_id, checkout_url, sku, product_version, amount_cents,
         currency, buyer_email, mode, status, created_at, updated_at, paid_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
       ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING *`,
      [
        order.id,
        order.idempotencyKey,
        order.provider,
        order.providerSessionId,
        order.providerPaymentId,
        order.providerChargeId,
        order.checkoutUrl,
        order.sku,
        order.productVersion,
        order.amountCents,
        order.currency,
        order.buyerEmail,
        order.mode,
        order.status,
        order.createdAt,
        order.updatedAt,
        order.paidAt,
      ],
    );
    if (res.rows[0]) {
      return { order: mapOrderRow(res.rows[0]), created: true };
    }
    const existing = await this.findOrderByIdempotencyKey(order.idempotencyKey);
    return { order: existing ?? { ...order }, created: false };
  }

  /** @param {OrderRecord} order */
  async saveOrder(order) {
    await this.#ensureReady();
    const res = await this.executor.query(
      `INSERT INTO framino_orders (
         id, idempotency_key, provider, provider_session_id, provider_payment_id,
         provider_charge_id, checkout_url, sku, product_version, amount_cents,
         currency, buyer_email, mode, status, created_at, updated_at, paid_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
       ON CONFLICT (id) DO UPDATE SET
         provider = EXCLUDED.provider,
         provider_session_id = EXCLUDED.provider_session_id,
         provider_payment_id = EXCLUDED.provider_payment_id,
         provider_charge_id = EXCLUDED.provider_charge_id,
         checkout_url = EXCLUDED.checkout_url,
         mode = EXCLUDED.mode,
         status = CASE
           WHEN framino_orders.status IN ('refunded', 'disputed') AND EXCLUDED.status NOT IN ('refunded', 'disputed')
             THEN framino_orders.status
           ELSE EXCLUDED.status
         END,
         updated_at = EXCLUDED.updated_at,
         paid_at = EXCLUDED.paid_at
       RETURNING *`,
      [
        order.id,
        order.idempotencyKey,
        order.provider,
        order.providerSessionId,
        order.providerPaymentId,
        order.providerChargeId,
        order.checkoutUrl,
        order.sku,
        order.productVersion,
        order.amountCents,
        order.currency,
        order.buyerEmail,
        order.mode,
        order.status,
        order.createdAt,
        order.updatedAt,
        order.paidAt,
      ],
    );
    return res.rows[0] ? mapOrderRow(res.rows[0]) : { ...order };
  }

  /** @param {string} provider @param {string} eventId */
  async getWebhookEvent(provider, eventId) {
    await this.#ensureReady();
    const res = await this.executor.query(
      'SELECT * FROM framino_webhook_events WHERE event_key = $1 LIMIT 1',
      [`${provider}:${eventId}`],
    );
    return res.rows[0] ? mapWebhookRow(res.rows[0]) : null;
  }

  /** @param {WebhookEventRecord} record */
  async saveWebhookEvent(record) {
    await this.#ensureReady();
    await this.executor.query(
      `INSERT INTO framino_webhook_events (event_key, provider, event_id, event_type, order_id, processed_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (event_key) DO NOTHING`,
      [record.key, record.provider, record.eventId, record.eventType, record.orderId, record.processedAt],
    );
  }

  /** @param {PendingReversal} record @returns {Promise<boolean>} */
  async savePendingReversal(record) {
    await this.#ensureReady();
    await this.executor.query(
      `INSERT INTO framino_pending_reversals (
         reversal_key, provider, event_id, action, order_id, provider_payment_id, provider_charge_id, mode, recorded_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (reversal_key) DO UPDATE SET
         action = EXCLUDED.action,
         order_id = EXCLUDED.order_id,
         provider_payment_id = COALESCE(EXCLUDED.provider_payment_id, framino_pending_reversals.provider_payment_id),
         provider_charge_id = COALESCE(EXCLUDED.provider_charge_id, framino_pending_reversals.provider_charge_id)`,
      [
        record.key,
        record.provider,
        record.eventId,
        record.action,
        record.orderId,
        record.providerPaymentId,
        record.providerChargeId,
        record.mode,
        record.recordedAt,
      ],
    );
    return true;
  }

  /**
   * Atomically remove and return one matching reversal so a later paid webhook cannot grant access.
   * @param {{ provider: string, mode: 'test' | 'live', orderId: string, providerPaymentId: string | null, providerChargeId: string | null }} query
   * @returns {Promise<PendingReversal | null>}
   */
  async takePendingReversal(query) {
    await this.#ensureReady();
    const res = await this.executor.query(
      `DELETE FROM framino_pending_reversals
       WHERE provider = $1 AND mode = $2 AND (
         ($3 <> '' AND order_id = $3)
         OR ($4::text IS NOT NULL AND provider_payment_id = $4)
         OR ($5::text IS NOT NULL AND provider_charge_id = $5)
       )
       RETURNING *`,
      [query.provider, query.mode, query.orderId || '', query.providerPaymentId ?? null, query.providerChargeId ?? null],
    );
    return res.rows[0] ? mapReversalRow(res.rows[0]) : null;
  }

  /** @param {string} orderId */
  async findEntitlementByOrder(orderId) {
    await this.#ensureReady();
    const res = await this.executor.query(
      'SELECT * FROM framino_entitlements WHERE order_id = $1 LIMIT 1',
      [orderId],
    );
    return res.rows[0] ? mapEntitlementRow(res.rows[0]) : null;
  }

  /** @param {string} email */
  async listEntitlementsByEmail(email) {
    await this.#ensureReady();
    const normalized = email.trim().toLowerCase();
    const res = await this.executor.query(
      'SELECT * FROM framino_entitlements WHERE buyer_email = $1 ORDER BY granted_at DESC',
      [normalized],
    );
    return res.rows.map(mapEntitlementRow);
  }

  /** @param {EntitlementRecord} ent */
  async saveEntitlement(ent) {
    await this.#ensureReady();
    const res = await this.executor.query(
      `INSERT INTO framino_entitlements (
         id, buyer_email, sku, purchased_version, entitled_versions, offline_perpetual,
         status, order_id, license_id, granted_at, revoked_at, revoke_reason
       ) VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10,$11,$12)
       ON CONFLICT (order_id) DO UPDATE SET
         entitled_versions = EXCLUDED.entitled_versions,
         status = CASE
           WHEN framino_entitlements.status = 'revoked' THEN 'revoked'
           ELSE EXCLUDED.status
         END,
         revoked_at = COALESCE(framino_entitlements.revoked_at, EXCLUDED.revoked_at),
         revoke_reason = COALESCE(framino_entitlements.revoke_reason, EXCLUDED.revoke_reason)
       RETURNING *`,
      [
        ent.id,
        ent.buyerEmail,
        ent.sku,
        ent.purchasedVersion,
        JSON.stringify(ent.entitledVersions),
        ent.offlinePerpetual,
        ent.status,
        ent.orderId,
        ent.licenseId,
        ent.grantedAt,
        ent.revokedAt,
        ent.revokeReason,
      ],
    );
    return res.rows[0] ? mapEntitlementRow(res.rows[0]) : { ...ent };
  }

  /** @param {string} licenseId */
  async getLicense(licenseId) {
    await this.#ensureReady();
    const res = await this.executor.query(
      'SELECT * FROM framino_licenses WHERE license_id = $1 LIMIT 1',
      [licenseId],
    );
    return res.rows[0] ? mapLicenseRow(res.rows[0]) : null;
  }

  /** @param {OfflineLicenseCertificate} cert */
  async saveLicense(cert) {
    await this.#ensureReady();
    const res = await this.executor.query(
      `INSERT INTO framino_licenses (
         license_id, schema_version, sku, purchased_version, entitled_versions,
         holder_email, order_id, mode, issued_at, offline_rights, key_fingerprint, algorithm, signature
       ) VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10,$11,$12,$13)
       ON CONFLICT (license_id) DO NOTHING
       RETURNING *`,
      [
        cert.licenseId,
        cert.schemaVersion,
        cert.sku,
        cert.purchasedVersion,
        JSON.stringify(cert.entitledVersions),
        cert.holderEmail,
        cert.orderId,
        cert.mode,
        cert.issuedAt,
        cert.offlineRights,
        cert.keyFingerprint,
        cert.algorithm,
        cert.signature,
      ],
    );
    return res.rows[0] ? mapLicenseRow(res.rows[0]) : { ...cert };
  }

  /** @param {SessionRecord} session */
  async saveSession(session) {
    await this.#ensureReady();
    await this.executor.query(
      `INSERT INTO framino_sessions (token_hash, email, created_at, expires_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (token_hash) DO UPDATE SET
         email = EXCLUDED.email,
         expires_at = EXCLUDED.expires_at`,
      [session.tokenHash, session.email, session.createdAt, session.expiresAt],
    );
  }

  /** @param {string} tokenHash */
  async getSession(tokenHash) {
    await this.#ensureReady();
    const res = await this.executor.query(
      'SELECT * FROM framino_sessions WHERE token_hash = $1 LIMIT 1',
      [tokenHash],
    );
    const row = res.rows[0];
    if (!row) return null;
    const session = mapSessionRow(row);
    if (Date.parse(session.expiresAt) <= Date.now()) {
      await this.deleteSession(tokenHash);
      return null;
    }
    return session;
  }

  /** @param {string} tokenHash */
  async deleteSession(tokenHash) {
    await this.#ensureReady();
    await this.executor.query('DELETE FROM framino_sessions WHERE token_hash = $1', [tokenHash]);
  }

  /** @param {AuthChallengeRecord} challenge */
  async saveAuthChallenge(challenge) {
    await this.#ensureReady();
    const nowIso = new Date().toISOString();
    await this.executor.query('DELETE FROM framino_auth_challenges WHERE expires_at <= $1', [nowIso]);
    const existing = await this.getAuthChallenge(challenge.id);
    if (!existing) {
      const countRes = await this.executor.query('SELECT COUNT(*)::int AS total FROM framino_auth_challenges');
      const total = Number(countRes.rows[0]?.total ?? 0);
      if (total >= 500) {
        throw new TypeError('Too many verification codes are outstanding. Try again later.');
      }
    }
    await this.executor.query(
      `INSERT INTO framino_auth_challenges (id, email, code_hash, created_at, expires_at, used, attempts, client_ip)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (id) DO UPDATE SET
         used = EXCLUDED.used,
         attempts = EXCLUDED.attempts`,
      [
        challenge.id,
        challenge.email,
        challenge.codeHash,
        challenge.createdAt,
        challenge.expiresAt,
        Boolean(challenge.used),
        Number(challenge.attempts ?? 0),
        String(challenge.clientIp ?? ''),
      ],
    );
  }

  /** @param {string} id */
  async getAuthChallenge(id) {
    await this.#ensureReady();
    const res = await this.executor.query(
      'SELECT * FROM framino_auth_challenges WHERE id = $1 LIMIT 1',
      [id],
    );
    return res.rows[0] ? mapChallengeRow(res.rows[0]) : null;
  }

  /**
   * Atomically enforce global, per-email, and per-IP rate limits and insert a new auth challenge
   * inside a single transaction serialized with a PostgreSQL transaction-scoped advisory lock.
   * @param {AuthChallengeRecord} challenge
   * @param {{ maxGlobal: number, maxPerEmail: number, maxPerIp: number, windowMs: number }} limits
   */
  async createAuthChallengeWithLimits(challenge, limits) {
    await this.withTransaction(async (tx) => {
      await tx.executor.query('SELECT pg_advisory_xact_lock(72849103)');
      const nowIso = new Date().toISOString();
      const cutoffIso = new Date(Date.now() - limits.windowMs).toISOString();
      await tx.executor.query('DELETE FROM framino_auth_challenges WHERE expires_at <= $1', [nowIso]);
      const countRes = await tx.executor.query('SELECT COUNT(*)::int AS total FROM framino_auth_challenges');
      if (Number(countRes.rows[0]?.total ?? 0) >= limits.maxGlobal) {
        throw new TypeError('Too many verification codes are outstanding. Try again later.');
      }
      const emailRes = await tx.executor.query(
        'SELECT COUNT(*)::int AS total FROM framino_auth_challenges WHERE email = $1 AND created_at >= $2',
        [challenge.email, cutoffIso],
      );
      if (Number(emailRes.rows[0]?.total ?? 0) >= limits.maxPerEmail) {
        throw new TypeError('Too many verification codes were requested. Wait for the current code to expire.');
      }
      if (challenge.clientIp) {
        const ipRes = await tx.executor.query(
          'SELECT COUNT(*)::int AS total FROM framino_auth_challenges WHERE client_ip = $1 AND created_at >= $2',
          [challenge.clientIp, cutoffIso],
        );
        if (Number(ipRes.rows[0]?.total ?? 0) >= limits.maxPerIp) {
          throw new TypeError('Too many verification codes were requested from this network. Wait a few minutes and try again.');
        }
      }
      await tx.executor.query(
        `INSERT INTO framino_auth_challenges (id, email, code_hash, created_at, expires_at, used, attempts, client_ip)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          challenge.id,
          challenge.email,
          challenge.codeHash,
          challenge.createdAt,
          challenge.expiresAt,
          Boolean(challenge.used),
          Number(challenge.attempts ?? 0),
          String(challenge.clientIp ?? ''),
        ],
      );
    });
  }

  /** @param {string} id */
  async markAuthChallengeUsed(id) {
    await this.#ensureReady();
    await this.executor.query('UPDATE framino_auth_challenges SET used = TRUE WHERE id = $1', [id]);
  }

  /**
   * Atomically mark an auth challenge used only if it is still unused, unexpired, and below the attempt limit.
   * @param {string} id
   * @param {number} [limit]
   * @returns {Promise<boolean>}
   */
  async consumeAuthChallenge(id, limit = 5) {
    await this.#ensureReady();
    const nowIso = new Date().toISOString();
    const res = await this.executor.query(
      `UPDATE framino_auth_challenges
       SET used = TRUE
       WHERE id = $1 AND used = FALSE AND expires_at > $2 AND attempts < $3
       RETURNING id`,
      [id, nowIso, limit],
    );
    return res.rows.length > 0;
  }

  /** @param {string} id @param {number} [limit] */
  async recordAuthChallengeFailure(id, limit = 5) {
    await this.#ensureReady();
    const res = await this.executor.query(
      `UPDATE framino_auth_challenges
       SET attempts = attempts + 1, used = (attempts + 1 >= $2)
       WHERE id = $1 AND used = FALSE
       RETURNING attempts, used`,
      [id, limit],
    );
    const row = res.rows[0];
    if (!row) return false;
    return Number(row.attempts) < limit;
  }

  /** @param {string} email @param {number} [windowMs] */
  async countRecentAuthChallenges(email, windowMs = 10 * 60 * 1000) {
    await this.#ensureReady();
    const cutoffIso = new Date(Date.now() - windowMs).toISOString();
    const res = await this.executor.query(
      'SELECT COUNT(*)::int AS total FROM framino_auth_challenges WHERE email = $1 AND created_at >= $2',
      [email, cutoffIso],
    );
    return Number(res.rows[0]?.total ?? 0);
  }

  /** @param {string} clientIp @param {number} [windowMs] */
  async countRecentAuthChallengesByIp(clientIp, windowMs = 10 * 60 * 1000) {
    if (!clientIp) return 0;
    await this.#ensureReady();
    const cutoffIso = new Date(Date.now() - windowMs).toISOString();
    const res = await this.executor.query(
      'SELECT COUNT(*)::int AS total FROM framino_auth_challenges WHERE client_ip = $1 AND created_at >= $2',
      [clientIp, cutoffIso],
    );
    return Number(res.rows[0]?.total ?? 0);
  }
}
