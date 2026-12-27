// @ts-check
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

/**
 * @typedef {'pending' | 'paid' | 'failed' | 'refunded' | 'disputed'} OrderStatus
 *
 * @typedef {object} OrderRecord
 * @property {string} id
 * @property {string} idempotencyKey
 * @property {string} provider
 * @property {string} providerSessionId
 * @property {string | null} providerPaymentId
 * @property {string | null} providerChargeId
 * @property {string | null} checkoutUrl
 * @property {string} sku
 * @property {string} productVersion
 * @property {number} amountCents
 * @property {'usd'} currency
 * @property {string} buyerEmail
 * @property {'test' | 'live'} mode
 * @property {OrderStatus} status
 * @property {string} createdAt
 * @property {string} updatedAt
 * @property {string | null} paidAt
 *
 * @typedef {object} WebhookEventRecord
 * @property {string} key
 * @property {string} provider
 * @property {string} eventId
 * @property {string} eventType
 * @property {string} orderId
 * @property {string} processedAt
 *
 * @typedef {object} PendingReversal
 * @property {string} key
 * @property {string} provider
 * @property {string} eventId
 * @property {'refunded' | 'disputed'} action
 * @property {string} orderId
 * @property {string | null} providerPaymentId
 * @property {string | null} providerChargeId
 * @property {'test' | 'live'} mode
 * @property {string} recordedAt
 *
 * @typedef {object} EntitlementRecord
 * @property {string} id
 * @property {string} buyerEmail
 * @property {string} sku
 * @property {string} purchasedVersion
 * @property {string[]} entitledVersions
 * @property {boolean} offlinePerpetual
 * @property {'active' | 'revoked'} status
 * @property {string} orderId
 * @property {string} licenseId
 * @property {string} grantedAt
 * @property {string | null} revokedAt
 * @property {string | null} revokeReason
 *
 * @typedef {object} OfflineLicenseCertificate
 * @property {number} schemaVersion
 * @property {string} licenseId
 * @property {string} sku
 * @property {string} purchasedVersion
 * @property {string[]} entitledVersions
 * @property {string} holderEmail
 * @property {string} orderId
 * @property {'test' | 'live'} mode
 * @property {string} issuedAt
 * @property {string} offlineRights
 * @property {string} keyFingerprint
 * @property {string} algorithm
 * @property {string} signature
 *
 * @typedef {object} SessionRecord
 * @property {string} tokenHash
 * @property {string} email
 * @property {string} createdAt
 * @property {string} expiresAt
 *
 * @typedef {object} AuthChallengeRecord
 * @property {string} id
 * @property {string} email
 * @property {string} codeHash
 * @property {string} createdAt
 * @property {string} expiresAt
 * @property {boolean} used
 * @property {number} attempts
 * @property {string} clientIp
 *
 * @typedef {object} AuditEvent
 * @property {string} at
 * @property {string} type
 * @property {Record<string, string | number | boolean | null>} detail
 *
 * @typedef {object} StoreData
 * @property {number} schemaVersion
 * @property {Record<string, OrderRecord>} orders
 * @property {Record<string, WebhookEventRecord>} webhookEvents
 * @property {Record<string, PendingReversal>} pendingReversals
 * @property {Record<string, EntitlementRecord>} entitlements
 * @property {Record<string, OfflineLicenseCertificate>} licenses
 * @property {Record<string, SessionRecord>} sessions
 * @property {Record<string, AuthChallengeRecord>} authChallenges
 * @property {AuditEvent[]} auditLog
 */

/** @returns {StoreData} */
function emptyState() {
  return {
    schemaVersion: 1,
    orders: {},
    webhookEvents: {},
    pendingReversals: {},
    entitlements: {},
    licenses: {},
    sessions: {},
    authChallenges: {},
    auditLog: [],
  };
}

/**
 * Shared commerce store interface satisfied by both the local JSON CommerceStore
 * and the production PostgreSQL PostgresCommerceStore.
 *
 * @typedef {object} CommerceStoreAdapter
 * @property {boolean} isShared
 * @property {string} adapterName
 * @property {(type: string, detail: Record<string, string | number | boolean | null>) => void | Promise<void>} recordAudit
 * @property {(idempotencyKey: string) => OrderRecord | null | Promise<OrderRecord | null>} findOrderByIdempotencyKey
 * @property {(providerSessionId: string) => OrderRecord | null | Promise<OrderRecord | null>} findOrderByProviderSession
 * @property {(providerPaymentId: string) => OrderRecord | null | Promise<OrderRecord | null>} findOrderByProviderPayment
 * @property {(providerChargeId: string) => OrderRecord | null | Promise<OrderRecord | null>} findOrderByProviderCharge
 * @property {(id: string) => OrderRecord | null | Promise<OrderRecord | null>} getOrder
 * @property {(email: string) => OrderRecord[] | Promise<OrderRecord[]>} listOrdersByEmail
 * @property {(order: OrderRecord) => OrderRecord | Promise<OrderRecord>} saveOrder
 * @property {(provider: string, eventId: string) => WebhookEventRecord | null | Promise<WebhookEventRecord | null>} getWebhookEvent
 * @property {(record: WebhookEventRecord) => void | Promise<void>} saveWebhookEvent
 * @property {(record: PendingReversal) => boolean | Promise<boolean>} savePendingReversal
 * @property {(query: { provider: string, mode: 'test' | 'live', orderId: string, providerPaymentId: string | null, providerChargeId: string | null }) => PendingReversal | null | Promise<PendingReversal | null>} takePendingReversal
 * @property {(orderId: string) => EntitlementRecord | null | Promise<EntitlementRecord | null>} findEntitlementByOrder
 * @property {(email: string) => EntitlementRecord[] | Promise<EntitlementRecord[]>} listEntitlementsByEmail
 * @property {(ent: EntitlementRecord) => EntitlementRecord | Promise<EntitlementRecord>} saveEntitlement
 * @property {(licenseId: string) => OfflineLicenseCertificate | null | Promise<OfflineLicenseCertificate | null>} getLicense
 * @property {(cert: OfflineLicenseCertificate) => OfflineLicenseCertificate | Promise<OfflineLicenseCertificate>} saveLicense
 * @property {(session: SessionRecord) => void | Promise<void>} saveSession
 * @property {(tokenHash: string) => SessionRecord | null | Promise<SessionRecord | null>} getSession
 * @property {(tokenHash: string) => void | Promise<void>} deleteSession
 * @property {(challenge: AuthChallengeRecord) => void | Promise<void>} saveAuthChallenge
 * @property {(id: string) => AuthChallengeRecord | null | Promise<AuthChallengeRecord | null>} getAuthChallenge
 * @property {(id: string) => void | Promise<void>} markAuthChallengeUsed
 * @property {(id: string, limit?: number) => boolean | Promise<boolean>} recordAuthChallengeFailure
 * @property {(email: string, windowMs?: number) => number | Promise<number>} countRecentAuthChallenges
 * @property {(clientIp: string, windowMs?: number) => number | Promise<number>} countRecentAuthChallengesByIp
 * @property {() => Promise<void>} [migrate]
 * @property {() => Promise<boolean>} [healthCheck]
 * @property {() => Promise<void>} [close]
 */

/**
 * Durable JSON-backed store with atomic rename persistence.
 * Isolated behind a clean API so production deployments can swap in Postgres/Neon/Supabase.
 */
export class CommerceStore {
  /** @param {{ dataDir?: string, memoryOnly?: boolean }} [options] */
  constructor(options = {}) {
    this.isShared = false;
    this.adapterName = 'json';
    this.memoryOnly = options.memoryOnly === true;
    this.dataDir = options.dataDir ?? '';
    this.filePath = this.memoryOnly || !this.dataDir ? '' : join(this.dataDir, 'commerce-state.json');
    /** @type {StoreData} */
    this.state = this.#load();
  }

  /** @returns {StoreData} */
  #load() {
    if (this.memoryOnly || !this.filePath || !existsSync(this.filePath)) {
      return emptyState();
    }
    const raw = readFileSync(this.filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      ...emptyState(),
      ...parsed,
    };
  }

  #persist() {
    if (this.memoryOnly || !this.filePath) return;
    mkdirSync(this.dataDir, { recursive: true });
    const tmpPath = `${this.filePath}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
    writeFileSync(tmpPath, JSON.stringify(this.state, null, 2) + '\n', { mode: 0o600 });
    renameSync(tmpPath, this.filePath);
  }

  async close() {
    // No open network handles for local JSON store.
  }

  /** @param {string} type @param {Record<string, string | number | boolean | null>} detail */
  recordAudit(type, detail) {
    this.state.auditLog.push({
      at: new Date().toISOString(),
      type,
      detail,
    });
    if (this.state.auditLog.length > 2000) {
      this.state.auditLog.splice(0, this.state.auditLog.length - 2000);
    }
    this.#persist();
  }

  /** @param {string} idempotencyKey */
  findOrderByIdempotencyKey(idempotencyKey) {
    return Object.values(this.state.orders).find((o) => o.idempotencyKey === idempotencyKey) ?? null;
  }

  /** @param {string} providerSessionId */
  findOrderByProviderSession(providerSessionId) {
    return Object.values(this.state.orders).find((o) => o.providerSessionId === providerSessionId) ?? null;
  }

  /** @param {string} providerPaymentId */
  findOrderByProviderPayment(providerPaymentId) {
    return Object.values(this.state.orders).find((o) => o.providerPaymentId === providerPaymentId) ?? null;
  }

  /** @param {string} providerChargeId */
  findOrderByProviderCharge(providerChargeId) {
    if (!providerChargeId) return null;
    return Object.values(this.state.orders).find((o) => o.providerChargeId === providerChargeId) ?? null;
  }

  /** @param {string} id */
  getOrder(id) {
    return this.state.orders[id] ?? null;
  }

  /** @param {string} email */
  listOrdersByEmail(email) {
    const normalized = email.trim().toLowerCase();
    return Object.values(this.state.orders)
      .filter((o) => o.buyerEmail === normalized)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  /** @param {OrderRecord} order */
  saveOrder(order) {
    this.state.orders[order.id] = { ...order };
    this.#persist();
    return this.state.orders[order.id];
  }

  /** @param {string} provider @param {string} eventId */
  getWebhookEvent(provider, eventId) {
    return this.state.webhookEvents[`${provider}:${eventId}`] ?? null;
  }

  /** @param {WebhookEventRecord} record */
  saveWebhookEvent(record) {
    this.state.webhookEvents[record.key] = { ...record };
    this.#persist();
  }

  /**
   * Remember a refund or dispute that has not been applied to an order yet.
   * Every one is kept. Refusing or deleting one lets its later paid webhook grant a license.
   * @param {PendingReversal} record
   * @returns {boolean}
   */
  savePendingReversal(record) {
    const existing = this.state.pendingReversals[record.key];
    this.state.pendingReversals[record.key] = {
      ...record,
      recordedAt: existing?.recordedAt ?? record.recordedAt,
    };
    this.#persist();
    return true;
  }

  /**
   * Remove and return one reversal that matches this payment, so a later paid event cannot grant access.
   * @param {{ provider: string, mode: 'test' | 'live', orderId: string, providerPaymentId: string | null, providerChargeId: string | null }} query
   * @returns {PendingReversal | null}
   */
  takePendingReversal(query) {
    const matches = Object.values(this.state.pendingReversals).filter((reversal) => {
      if (reversal.provider !== query.provider || reversal.mode !== query.mode) return false;
      if (query.orderId && reversal.orderId === query.orderId) return true;
      if (query.providerPaymentId && reversal.providerPaymentId === query.providerPaymentId) return true;
      if (query.providerChargeId && reversal.providerChargeId === query.providerChargeId) return true;
      return false;
    });
    if (matches.length === 0) return null;
    for (const match of matches) delete this.state.pendingReversals[match.key];
    this.#persist();
    return matches[0];
  }

  /** @param {string} orderId */
  findEntitlementByOrder(orderId) {
    return Object.values(this.state.entitlements).find((e) => e.orderId === orderId) ?? null;
  }

  /** @param {string} email */
  listEntitlementsByEmail(email) {
    const normalized = email.trim().toLowerCase();
    return Object.values(this.state.entitlements)
      .filter((e) => e.buyerEmail === normalized)
      .sort((a, b) => b.grantedAt.localeCompare(a.grantedAt));
  }

  /** @param {EntitlementRecord} ent */
  saveEntitlement(ent) {
    this.state.entitlements[ent.id] = { ...ent };
    this.#persist();
    return this.state.entitlements[ent.id];
  }

  /** @param {string} licenseId */
  getLicense(licenseId) {
    return this.state.licenses[licenseId] ?? null;
  }

  /** @param {OfflineLicenseCertificate} cert */
  saveLicense(cert) {
    this.state.licenses[cert.licenseId] = { ...cert };
    this.#persist();
    return this.state.licenses[cert.licenseId];
  }

  /** @param {SessionRecord} session */
  saveSession(session) {
    this.state.sessions[session.tokenHash] = { ...session };
    this.#persist();
  }

  /** @param {string} tokenHash */
  getSession(tokenHash) {
    const s = this.state.sessions[tokenHash] ?? null;
    if (!s) return null;
    if (Date.parse(s.expiresAt) <= Date.now()) {
      delete this.state.sessions[tokenHash];
      this.#persist();
      return null;
    }
    return s;
  }

  /** @param {string} tokenHash */
  deleteSession(tokenHash) {
    if (this.state.sessions[tokenHash]) {
      delete this.state.sessions[tokenHash];
      this.#persist();
    }
  }

  /**
   * Keep used challenges until they expire so the request window can count them.
   * At capacity, refuse the new challenge instead of deleting one that can still be verified.
   * @param {AuthChallengeRecord} challenge
   */
  saveAuthChallenge(challenge) {
    const now = Date.now();
    for (const [id, existing] of Object.entries(this.state.authChallenges)) {
      if (Date.parse(existing.expiresAt) <= now) delete this.state.authChallenges[id];
    }
    const isNew = !this.state.authChallenges[challenge.id];
    if (isNew && Object.keys(this.state.authChallenges).length >= 500) {
      this.#persist();
      throw new TypeError('Too many verification codes are outstanding. Try again later.');
    }
    this.state.authChallenges[challenge.id] = {
      ...challenge,
      attempts: challenge.attempts ?? 0,
      clientIp: challenge.clientIp ?? '',
    };
    this.#persist();
  }

  /** @param {string} id */
  getAuthChallenge(id) {
    return this.state.authChallenges[id] ?? null;
  }

  /** @param {string} id */
  markAuthChallengeUsed(id) {
    const c = this.state.authChallenges[id];
    if (c) {
      c.used = true;
      this.#persist();
    }
  }

  /**
   * Count one failed guess. Returns false and burns the challenge at the limit.
   * @param {string} id
   * @param {number} [limit]
   */
  recordAuthChallengeFailure(id, limit = 5) {
    const c = this.state.authChallenges[id];
    if (!c || c.used) return false;
    c.attempts = (c.attempts ?? 0) + 1;
    if (c.attempts >= limit) c.used = true;
    this.#persist();
    return c.attempts < limit;
  }

  /** @param {string} email @param {number} [windowMs] */
  countRecentAuthChallenges(email, windowMs = 10 * 60 * 1000) {
    const cutoff = Date.now() - windowMs;
    return Object.values(this.state.authChallenges).filter(
      (c) => c.email === email && Date.parse(c.createdAt) >= cutoff,
    ).length;
  }

  /** @param {string} clientIp @param {number} [windowMs] */
  countRecentAuthChallengesByIp(clientIp, windowMs = 10 * 60 * 1000) {
    if (!clientIp) return 0;
    const cutoff = Date.now() - windowMs;
    return Object.values(this.state.authChallenges).filter(
      (c) => c.clientIp === clientIp && Date.parse(c.createdAt) >= cutoff,
    ).length;
  }
}
