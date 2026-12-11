// @ts-check
import { createPrivateKey, createPublicKey, randomBytes, sign as cryptoSign, verify as cryptoVerify } from 'node:crypto';
import { getPurchasableSku } from './catalog.mjs';
import { normalizeEmail } from './auth.mjs';
import { createProviderCheckoutSession, PaymentError, resolveStripePaymentRefs, verifyAndParseWebhook } from './payment-adapter.mjs';

/**
 * @typedef {import('../config.mjs').WebConfig} WebConfig
 * @typedef {import('./store.mjs').CommerceStore} CommerceStore
 * @typedef {import('./store.mjs').OrderRecord} OrderRecord
 * @typedef {import('./store.mjs').EntitlementRecord} EntitlementRecord
 * @typedef {import('./store.mjs').OfflineLicenseCertificate} OfflineLicenseCertificate
 */

/**
 * Produce deterministic canonical JSON bytes (sorted keys) for Ed25519 offline license signatures.
 * @param {Record<string, any>} obj
 */
export function canonicalLicenseBytes(obj) {
  const orderedKeys = [
    'schemaVersion',
    'licenseId',
    'sku',
    'purchasedVersion',
    'entitledVersions',
    'holderEmail',
    'orderId',
    'mode',
    'issuedAt',
    'offlineRights',
    'keyFingerprint',
    'algorithm',
  ];
  /** @type {Record<string, any>} */
  const payload = {};
  for (const key of orderedKeys) {
    payload[key] = obj[key];
  }
  return Buffer.from(JSON.stringify(payload), 'utf8');
}

/**
 * Sign an Ed25519 offline license certificate verifiable without any network call.
 * @param {Omit<OfflineLicenseCertificate, 'signature' | 'algorithm'>} fields
 * @param {string} privateKeyPem
 * @returns {OfflineLicenseCertificate}
 */
export function signOfflineLicense(fields, privateKeyPem) {
  const unsigned = {
    ...fields,
    algorithm: 'Ed25519',
  };
  const privateKey = createPrivateKey(privateKeyPem);
  const sig = cryptoSign(null, canonicalLicenseBytes(unsigned), privateKey).toString('base64');
  return {
    ...unsigned,
    signature: sig,
  };
}

/**
 * Verify an offline license certificate locally using only the public key PEM.
 * @param {OfflineLicenseCertificate} certificate
 * @param {string} publicKeyPem
 * @returns {{ valid: boolean, reason?: string }}
 */
export function verifyOfflineLicense(certificate, publicKeyPem) {
  if (!certificate || typeof certificate !== 'object' || certificate.algorithm !== 'Ed25519') {
    return { valid: false, reason: 'Unsupported or malformed license certificate' };
  }
  if (typeof certificate.signature !== 'string' || !certificate.signature) {
    return { valid: false, reason: 'Missing license signature' };
  }
  try {
    const publicKey = createPublicKey(publicKeyPem);
    const ok = cryptoVerify(
      null,
      canonicalLicenseBytes(certificate),
      publicKey,
      Buffer.from(certificate.signature, 'base64')
    );
    return ok ? { valid: true } : { valid: false, reason: 'Signature verification failed' };
  } catch {
    return { valid: false, reason: 'Invalid public key or signature encoding' };
  }
}

/**
 * Create an idempotent pending order and provider checkout session.
 * Never marks the order paid or grants entitlements.
 * @param {{ store: CommerceStore, config: WebConfig, skuId: string, buyerEmail: string, idempotencyKey?: string, fetchImpl?: typeof fetch }} params
 */
export async function startCheckout({ store, config, skuId, buyerEmail, idempotencyKey, fetchImpl }) {
  const sku = getPurchasableSku(skuId);
  if (!sku) {
    throw new PaymentError(`Product "${skuId}" is not available for purchase.`, 400, 'sku_not_purchasable');
  }
  const email = normalizeEmail(buyerEmail);
  const idemKey = (idempotencyKey ?? '').trim() || `idem_${randomBytes(12).toString('hex')}`;
  if (idemKey.length > 128) {
    throw new PaymentError('Idempotency key is too long.', 400, 'invalid_idempotency_key');
  }

  if (config.paymentMode === 'disabled') {
    throw new PaymentError(
      'Checkout is disabled until a payment provider is configured in test or verified live mode.',
      503,
      'payments_disabled'
    );
  }

  const existing = store.findOrderByIdempotencyKey(idemKey);
  if (existing) {
    if (existing.buyerEmail !== email || existing.sku !== sku.id) {
      throw new PaymentError('Idempotency key already used for a different order.', 409, 'idempotency_conflict');
    }
    const checkoutUrl = existing.status === 'pending'
      ? existing.checkoutUrl || (existing.provider === 'sandbox' && existing.providerSessionId
        ? `${config.publicUrl}/checkout/test?session_id=${encodeURIComponent(existing.providerSessionId)}`
        : '')
      : `${config.publicUrl}/account?order=${encodeURIComponent(existing.id)}`;
    if (!checkoutUrl) {
      throw new PaymentError('Checkout reservation is still being created. Retry shortly.', 409, 'checkout_reservation_pending');
    }
    return { order: existing, checkoutUrl, reused: true };
  }

  const now = new Date().toISOString();
  const orderId = `ord_${randomBytes(10).toString('hex')}`;
  /** @type {OrderRecord} */
  const draftOrder = {
    id: orderId,
    idempotencyKey: idemKey,
    provider: config.paymentProvider,
    providerSessionId: '',
    providerPaymentId: null,
    providerChargeId: null,
    checkoutUrl: null,
    sku: sku.id,
    productVersion: sku.currentVersion,
    amountCents: sku.priceCents,
    currency: sku.currency,
    buyerEmail: email,
    mode: config.paymentMode,
    status: 'pending',
    createdAt: now,
    updatedAt: now,
    paidAt: null,
  };

  store.saveOrder(draftOrder);
  const successUrl = `${config.publicUrl}/account?checkout=success&order=${encodeURIComponent(orderId)}`;
  const cancelUrl = `${config.publicUrl}/pricing?checkout=cancelled&order=${encodeURIComponent(orderId)}`;
  const session = await createProviderCheckoutSession({
    config,
    order: draftOrder,
    sku,
    successUrl,
    cancelUrl,
    fetchImpl,
  });

  draftOrder.providerSessionId = session.providerSessionId;
  draftOrder.provider = session.provider;
  draftOrder.mode = session.mode;
  draftOrder.checkoutUrl = session.checkoutUrl;
  const saved = store.saveOrder(draftOrder);
  store.recordAudit('order.created', {
    orderId: saved.id,
    sku: saved.sku,
    amountCents: saved.amountCents,
    provider: saved.provider,
    mode: saved.mode,
    buyerEmail: saved.buyerEmail,
  });

  return {
    order: saved,
    checkoutUrl: session.checkoutUrl,
    reused: false,
  };
}

/**
 * Process an incoming payment webhook with signature verification, replay protection,
 * strict order/amount matching, idempotency, and server-side entitlement minting.
 * @param {{ store: CommerceStore, config: WebConfig, provider: string, rawBody: string, headers: Record<string, string | string[] | undefined>, nowSec?: number, fetchImpl?: typeof fetch }} params
 */
export async function handlePaymentWebhook({ store, config, provider, rawBody, headers, nowSec, fetchImpl }) {
  let event = verifyAndParseWebhook({ config, provider, rawBody, headers, nowSec });
  if (!event.eventId) {
    throw new PaymentError('Webhook payload missing event id.', 400, 'missing_event_id');
  }

  const existingEvent = store.getWebhookEvent(event.provider, event.eventId);
  if (existingEvent) {
    const order = store.getOrder(existingEvent.orderId);
    const entitlement = order ? store.findEntitlementByOrder(order.id) : null;
    return {
      ok: true,
      duplicate: true,
      action: event.action,
      order,
      entitlement,
    };
  }

  if (event.action === 'ignored') {
    store.saveWebhookEvent({
      key: `${event.provider}:${event.eventId}`,
      provider: event.provider,
      eventId: event.eventId,
      eventType: event.eventType,
      orderId: event.orderId,
      processedAt: new Date().toISOString(),
    });
    return { ok: true, duplicate: false, action: 'ignored', order: null, entitlement: null };
  }

  // Record a reversal before the Stripe lookup. A paid webhook can otherwise finish its own
  // lookup first, grant a license, and let the buyer download it before the reversal is stored.
  // A failed lookup leaves this record in place and does not mark the webhook processed, so Stripe can retry.
  const rememberReversal = () => {
    if (event.action !== 'refunded' && event.action !== 'disputed') return;
    if (!event.providerPaymentId && !event.providerChargeId) return;
    const saved = store.savePendingReversal({
      key: `${event.provider}:${event.eventId}`,
      provider: event.provider,
      eventId: event.eventId,
      action: event.action,
      orderId: event.orderId,
      providerPaymentId: event.providerPaymentId,
      providerChargeId: event.providerChargeId,
      mode: event.mode,
      recordedAt: new Date().toISOString(),
    });
    if (!saved) {
      throw new PaymentError(
        'Too many unapplied payment reversals are waiting. Retry this webhook shortly.',
        503,
        'reversal_backlog',
      );
    }
  };
  rememberReversal();

  if (event.action === 'paid' || event.action === 'refunded' || event.action === 'disputed') {
    event = await resolveStripePaymentRefs({ config, event, fetchImpl });
  }
  rememberReversal();

  const order = (event.orderId ? store.getOrder(event.orderId) : null)
    ?? (event.providerSessionId ? store.findOrderByProviderSession(event.providerSessionId) : null)
    ?? (event.providerPaymentId ? store.findOrderByProviderPayment(event.providerPaymentId) : null)
    ?? (event.providerChargeId ? store.findOrderByProviderCharge(event.providerChargeId) : null);
  if (!order) {
    if ((event.action === 'refunded' || event.action === 'disputed') && (event.providerPaymentId || event.providerChargeId)) {
      const now = new Date().toISOString();
      const saved = store.savePendingReversal({
        key: `${event.provider}:${event.eventId}`,
        provider: event.provider,
        eventId: event.eventId,
        action: event.action,
        orderId: event.orderId,
        providerPaymentId: event.providerPaymentId,
        providerChargeId: event.providerChargeId,
        mode: event.mode,
        recordedAt: now,
      });
      if (!saved) {
        throw new PaymentError(
          'Too many unapplied payment reversals are waiting. Retry this webhook shortly.',
          503,
          'reversal_backlog',
        );
      }
      store.saveWebhookEvent({
        key: `${event.provider}:${event.eventId}`,
        provider: event.provider,
        eventId: event.eventId,
        eventType: event.eventType,
        orderId: event.orderId,
        processedAt: now,
      });
      store.recordAudit('payment.reversal_deferred', {
        provider: event.provider,
        action: event.action,
        mode: event.mode,
      });
      return { ok: true, duplicate: false, action: event.action, order: null, entitlement: null, deferred: true };
    }
    throw new PaymentError('Webhook references an unknown order.', 404, 'order_not_found');
  }
  if (order.provider !== event.provider) {
    throw new PaymentError('Webhook provider does not match order provider.', 400, 'order_provider_mismatch');
  }
  if (order.mode !== event.mode) {
    throw new PaymentError('Webhook mode does not match order mode.', 400, 'order_mode_mismatch');
  }

  const now = new Date().toISOString();

  if (event.action === 'paid') {
    if (order.status === 'refunded' || order.status === 'disputed') {
      throw new PaymentError('Cannot mark a refunded or disputed order as paid.', 409, 'order_already_reversed');
    }
    if (event.currency !== order.currency) {
      throw new PaymentError(
        `Webhook currency (${event.currency}) does not match order currency (${order.currency}).`,
        400,
        'currency_mismatch'
      );
    }
    if (event.sku && event.sku !== order.sku) {
      throw new PaymentError('Webhook SKU does not match order SKU.', 400, 'sku_mismatch');
    }
    if (event.provider === 'lemonsqueezy') {
      if (!event.variantId || event.variantId !== config.lemonSqueezyVariantId) {
        throw new PaymentError('Lemon Squeezy order variant does not match the configured Launch Kit variant.', 400, 'variant_mismatch');
      }
      const taxableBase = event.subtotalCents ?? event.amountCents;
      if (taxableBase !== order.amountCents || (event.amountCents ?? 0) < order.amountCents) {
        throw new PaymentError('Lemon Squeezy paid amount does not cover the Launch Kit price.', 400, 'amount_mismatch');
      }
    } else if (event.amountCents !== order.amountCents) {
      throw new PaymentError(
        `Webhook amount (${event.amountCents}) does not match order amount (${order.amountCents}).`,
        400,
        'amount_mismatch'
      );
    }

    order.providerPaymentId = event.providerPaymentId ?? order.providerPaymentId;
    order.providerChargeId = event.providerChargeId ?? order.providerChargeId ?? null;
    const pendingReversal = store.takePendingReversal({
      provider: event.provider,
      mode: event.mode,
      orderId: order.id,
      providerPaymentId: order.providerPaymentId,
      providerChargeId: order.providerChargeId,
    });
    if (pendingReversal) {
      order.status = pendingReversal.action;
      order.updatedAt = now;
      store.saveOrder(order);
      store.saveWebhookEvent({
        key: `${event.provider}:${event.eventId}`,
        provider: event.provider,
        eventId: event.eventId,
        eventType: event.eventType,
        orderId: order.id,
        processedAt: now,
      });
      store.recordAudit('entitlement.revoked', {
        orderId: order.id,
        reason: pendingReversal.action,
        beforeGrant: true,
      });
      return { ok: true, duplicate: false, action: pendingReversal.action, order, entitlement: null };
    }

    order.status = 'paid';
    order.paidAt = order.paidAt ?? now;
    order.updatedAt = now;
    store.saveOrder(order);

    let entitlement = store.findEntitlementByOrder(order.id);
    if (!entitlement) {
      const licenseId = `lic_${randomBytes(10).toString('hex')}`;
      const cert = signOfflineLicense({
        schemaVersion: 1,
        licenseId,
        sku: order.sku,
        purchasedVersion: order.productVersion,
        entitledVersions: [order.productVersion],
        holderEmail: order.buyerEmail,
        orderId: order.id,
        mode: order.mode,
        issuedAt: now,
        offlineRights: 'Perpetual offline rights for purchased version. Commercial video output permitted. No runtime phone-home required.',
        keyFingerprint: config.licenseKeyFingerprint,
      }, config.licensePrivateKeyPem);
      store.saveLicense(cert);

      entitlement = store.saveEntitlement({
        id: `ent_${randomBytes(10).toString('hex')}`,
        buyerEmail: order.buyerEmail,
        sku: order.sku,
        purchasedVersion: order.productVersion,
        entitledVersions: [order.productVersion],
        offlinePerpetual: true,
        status: 'active',
        orderId: order.id,
        licenseId,
        grantedAt: now,
        revokedAt: null,
        revokeReason: null,
      });
    }

    store.saveWebhookEvent({
      key: `${event.provider}:${event.eventId}`,
      provider: event.provider,
      eventId: event.eventId,
      eventType: event.eventType,
      orderId: order.id,
      processedAt: now,
    });
    store.recordAudit('entitlement.granted', {
      orderId: order.id,
      entitlementId: entitlement.id,
      licenseId: entitlement.licenseId,
      sku: entitlement.sku,
      version: entitlement.purchasedVersion,
      mode: order.mode,
    });
    return { ok: true, duplicate: false, action: 'paid', order, entitlement };
  }

  if (event.action === 'refunded' || event.action === 'disputed') {
    order.providerPaymentId = event.providerPaymentId ?? order.providerPaymentId;
    order.providerChargeId = event.providerChargeId ?? order.providerChargeId ?? null;
    order.status = event.action;
    order.updatedAt = now;
    store.saveOrder(order);
    const entitlement = store.findEntitlementByOrder(order.id);
    if (entitlement && entitlement.status === 'active') {
      entitlement.status = 'revoked';
      entitlement.revokedAt = now;
      entitlement.revokeReason = event.action;
      store.saveEntitlement(entitlement);
    }
    store.takePendingReversal({
      provider: event.provider,
      mode: event.mode,
      orderId: order.id,
      providerPaymentId: order.providerPaymentId,
      providerChargeId: order.providerChargeId,
    });
    store.saveWebhookEvent({
      key: `${event.provider}:${event.eventId}`,
      provider: event.provider,
      eventId: event.eventId,
      eventType: event.eventType,
      orderId: order.id,
      processedAt: now,
    });
    store.recordAudit('entitlement.revoked', {
      orderId: order.id,
      reason: event.action,
    });
    return { ok: true, duplicate: false, action: event.action, order, entitlement };
  }

  return { ok: true, duplicate: false, action: event.action, order, entitlement: null };
}

/**
 * Find an active server-side entitlement matching buyer, SKU, and exact version.
 * @param {CommerceStore} store
 * @param {string} email
 * @param {string} sku
 * @param {string} version
 */
export function findActiveEntitlement(store, email, sku, version, mode = '') {
  return store.listEntitlementsByEmail(email).find((ent) => {
    if (ent.status !== 'active' || ent.sku !== sku || !ent.entitledVersions.includes(version)) return false;
    if (!mode) return true;
    const order = store.getOrder(ent.orderId);
    return order?.mode === mode;
  }) ?? null;
}
