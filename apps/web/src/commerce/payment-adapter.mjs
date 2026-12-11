// @ts-check
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * @typedef {import('../config.mjs').WebConfig} WebConfig
 * @typedef {import('./catalog.mjs').ProductSku} ProductSku
 * @typedef {import('./store.mjs').OrderRecord} OrderRecord
 *
 * @typedef {object} VerifiedWebhookEvent
 * @property {string} provider
 * @property {string} eventId
 * @property {string} eventType
 * @property {'paid' | 'refunded' | 'disputed' | 'ignored'} action
 * @property {string} orderId
 * @property {string} providerSessionId
 * @property {string | null} providerPaymentId
 * @property {string | null} providerChargeId
 * @property {number | null} amountCents
 * @property {string | null} currency
 * @property {string | null} buyerEmail
 * @property {string | null} sku
 * @property {string | null} variantId
 * @property {number | null} subtotalCents
 * @property {'test' | 'live'} mode
 */

export class PaymentError extends Error {
  /** @param {string} message @param {number} statusCode @param {string} code */
  constructor(message, statusCode, code) {
    super(message);
    this.name = 'PaymentError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

/** @param {string} a @param {string} b */
function safeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length || a.length === 0) {
    return false;
  }
  try {
    const ba = Buffer.from(a, 'hex');
    const bb = Buffer.from(b, 'hex');
    if (ba.length !== bb.length || ba.length === 0) return false;
    return timingSafeEqual(ba, bb);
  } catch {
    return false;
  }
}

/**
 * Sign a webhook payload using Stripe's exact `t=<unix>,v1=<hmac-sha256>` scheme.
 * @param {string} rawBody
 * @param {string} secret
 * @param {number} [timestampSec]
 */
export function signStripeWebhook(rawBody, secret, timestampSec = Math.floor(Date.now() / 1000)) {
  const signedPayload = `${timestampSec}.${rawBody}`;
  const sig = createHmac('sha256', secret).update(signedPayload, 'utf8').digest('hex');
  return `t=${timestampSec},v1=${sig}`;
}

/**
 * Verify a Stripe-Signature header with constant-time HMAC comparison and timestamp tolerance.
 * @param {string} rawBody
 * @param {string | undefined} header
 * @param {string} secret
 * @param {{ toleranceSec?: number, nowSec?: number }} [options]
 */
export function verifyStripeWebhook(rawBody, header, secret, options = {}) {
  const toleranceSec = options.toleranceSec ?? 300;
  const nowSec = options.nowSec ?? Math.floor(Date.now() / 1000);
  if (!secret) {
    throw new PaymentError('Webhook signing secret is not configured.', 503, 'webhook_secret_missing');
  }
  if (!header || typeof header !== 'string') {
    throw new PaymentError('Missing webhook signature header.', 401, 'missing_signature');
  }
  const parts = header.split(',').map((p) => p.trim());
  let timestamp = NaN;
  /** @type {string[]} */
  const v1Sigs = [];
  for (const part of parts) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (key === 't') timestamp = Number(val);
    if (key === 'v1' && val) v1Sigs.push(val);
  }
  if (!Number.isInteger(timestamp) || v1Sigs.length === 0) {
    throw new PaymentError('Malformed webhook signature header.', 401, 'malformed_signature');
  }
  if (Math.abs(nowSec - timestamp) > toleranceSec) {
    throw new PaymentError('Webhook signature timestamp outside allowed replay window.', 401, 'stale_signature');
  }
  const expected = createHmac('sha256', secret).update(`${timestamp}.${rawBody}`, 'utf8').digest('hex');
  const matched = v1Sigs.some((candidate) => safeEqualHex(candidate, expected));
  if (!matched) {
    throw new PaymentError('Invalid webhook signature.', 401, 'invalid_signature');
  }
  return { timestamp };
}

/**
 * Sign a Lemon Squeezy webhook payload (`X-Signature` raw hex HMAC-SHA256).
 * @param {string} rawBody
 * @param {string} secret
 */
export function signLemonSqueezyWebhook(rawBody, secret) {
  return createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
}

/**
 * Verify Lemon Squeezy `X-Signature` header using constant-time HMAC-SHA256 comparison.
 * @param {string} rawBody
 * @param {string | undefined} header
 * @param {string} secret
 */
export function verifyLemonSqueezyWebhook(rawBody, header, secret) {
  if (!secret) {
    throw new PaymentError('Lemon Squeezy webhook secret is not configured.', 503, 'webhook_secret_missing');
  }
  if (!header || typeof header !== 'string') {
    throw new PaymentError('Missing X-Signature header.', 401, 'missing_signature');
  }
  const expected = signLemonSqueezyWebhook(rawBody, secret);
  if (!safeEqualHex(header.trim(), expected)) {
    throw new PaymentError('Invalid Lemon Squeezy webhook signature.', 401, 'invalid_signature');
  }
}

/**
 * Create a hosted or test-mode checkout session through the configured payment adapter.
 * Never marks an order paid directly.
 * @param {{ config: WebConfig, order: OrderRecord, sku: ProductSku, successUrl: string, cancelUrl: string, fetchImpl?: typeof fetch }} params
 * @returns {Promise<{ providerSessionId: string, checkoutUrl: string, mode: 'test' | 'live', provider: string }>}
 */
export async function createProviderCheckoutSession(params) {
  const { config, order, sku, successUrl, cancelUrl, fetchImpl = fetch } = params;
  if (config.paymentMode === 'disabled') {
    throw new PaymentError(
      'Payments are not yet enabled. Configure FRAMINO_PAYMENT_MODE=test for sandbox testing or complete launch gates before enabling live checkout.',
      503,
      'payments_disabled'
    );
  }

  const mode = config.paymentMode;
  if (config.paymentProvider === 'sandbox') {
    if (mode !== 'test') {
      throw new PaymentError('Sandbox provider is only permitted in test mode.', 500, 'invalid_provider_mode');
    }
    const providerSessionId = `cs_test_sandbox_${randomBytes(12).toString('hex')}`;
    const url = new URL('/checkout/test', config.publicUrl);
    url.searchParams.set('session_id', providerSessionId);
    return {
      providerSessionId,
      checkoutUrl: url.toString(),
      mode: 'test',
      provider: 'sandbox',
    };
  }

  if (config.paymentProvider === 'stripe') {
    if (!config.stripeSecretKey) {
      throw new PaymentError('STRIPE_SECRET_KEY is not configured.', 503, 'stripe_not_configured');
    }
    if (mode === 'live' && !config.stripeSecretKey.startsWith('sk_' + 'live_')) {
      throw new PaymentError('Live mode requires a live Stripe key.', 500, 'invalid_stripe_key');
    }
    if (mode === 'test' && config.stripeSecretKey.startsWith('sk_' + 'live_')) {
      throw new PaymentError('Refusing live Stripe key in test mode.', 500, 'invalid_stripe_key');
    }
    const form = new URLSearchParams();
    form.set('mode', 'payment');
    form.set('success_url', successUrl);
    form.set('cancel_url', cancelUrl);
    form.set('customer_email', order.buyerEmail);
    form.set('client_reference_id', order.id);
    form.set('metadata[order_id]', order.id);
    form.set('metadata[sku]', sku.id);
    form.set('metadata[product_version]', sku.currentVersion);
    if (config.stripeLaunchKitPriceId) {
      form.set('line_items[0][price]', config.stripeLaunchKitPriceId);
      form.set('line_items[0][quantity]', '1');
    } else {
      form.set('line_items[0][quantity]', '1');
      form.set('line_items[0][price_data][currency]', sku.currency);
      form.set('line_items[0][price_data][unit_amount]', String(sku.priceCents));
      form.set('line_items[0][price_data][product_data][name]', `${sku.name} (v${sku.currentVersion})`);
      form.set('line_items[0][price_data][product_data][description]', sku.rightsSummary);
    }
    form.set('payment_method_types[0]', 'card');
    const response = await fetchImpl('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.stripeSecretKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Idempotency-Key': order.idempotencyKey,
      },
      body: form.toString(),
    });
    const json = /** @type {any} */ (await response.json().catch(() => null));
    if (!response.ok || !json?.id || !json?.url) {
      throw new PaymentError(
        `Stripe checkout creation failed: ${json?.error?.message ?? response.statusText}`,
        502,
        'stripe_checkout_failed'
      );
    }
    return {
      providerSessionId: String(json.id),
      checkoutUrl: String(json.url),
      mode,
      provider: 'stripe',
    };
  }

  if (config.paymentProvider === 'lemonsqueezy') {
    if (!config.lemonSqueezyApiKey || !config.lemonSqueezyStoreId || !config.lemonSqueezyVariantId) {
      throw new PaymentError('Lemon Squeezy credentials are incomplete.', 503, 'lemonsqueezy_not_configured');
    }
    const payload = {
      data: {
        type: 'checkouts',
        attributes: {
          checkout_data: {
            email: order.buyerEmail,
            custom: {
              order_id: order.id,
              sku: sku.id,
              product_version: sku.currentVersion,
            },
          },
          product_options: {
            redirect_url: successUrl,
            enabled_variants: [config.lemonSqueezyVariantId],
          },
          test_mode: mode === 'test',
        },
        relationships: {
          store: { data: { type: 'stores', id: config.lemonSqueezyStoreId } },
          variant: { data: { type: 'variants', id: config.lemonSqueezyVariantId } },
        },
      },
    };
    const response = await fetchImpl('https://api.lemonsqueezy.com/v1/checkouts', {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.api+json',
        'Content-Type': 'application/vnd.api+json',
        Authorization: `Bearer ${config.lemonSqueezyApiKey}`,
      },
      body: JSON.stringify(payload),
    });
    const json = /** @type {any} */ (await response.json().catch(() => null));
    const checkoutUrl = json?.data?.attributes?.url;
    const providerSessionId = json?.data?.id;
    if (!response.ok || !checkoutUrl || !providerSessionId) {
      throw new PaymentError('Lemon Squeezy checkout creation failed.', 502, 'lemonsqueezy_checkout_failed');
    }
    return {
      providerSessionId: String(providerSessionId),
      checkoutUrl: String(checkoutUrl),
      mode,
      provider: 'lemonsqueezy',
    };
  }

  throw new PaymentError(`Unsupported payment provider: ${config.paymentProvider}`, 400, 'unsupported_provider');
}

/** @param {any} value */
function idString(value) {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && typeof value.id === 'string') return value.id;
  return '';
}

/**
 * Split a Stripe Checkout Session, Charge, or Dispute into the ids an order can be matched on.
 * A dispute often carries only `charge`, so that id must not be dropped into the payment-intent field.
 * @param {any} obj
 */
function readStripePaymentRefs(obj) {
  const paymentIntent = idString(obj?.payment_intent);
  const expandedCharge = obj?.payment_intent && typeof obj.payment_intent === 'object'
    ? idString(obj.payment_intent.latest_charge)
    : '';
  const chargeId = [
    idString(obj?.charge),
    idString(obj?.latest_charge),
    expandedCharge,
    typeof obj?.id === 'string' ? obj.id : '',
  ].find((id) => id.startsWith('ch_')) ?? '';
  return {
    providerPaymentId: paymentIntent.startsWith('pi_') ? paymentIntent : null,
    providerChargeId: chargeId || null,
  };
}

/**
 * A Checkout Session carries a PaymentIntent id. A dispute often carries only a Charge id.
 * Ask Stripe for the missing half so the two events can be matched either way around.
 * @param {{ config: WebConfig, event: VerifiedWebhookEvent, fetchImpl?: typeof fetch }} params
 * @returns {Promise<VerifiedWebhookEvent>}
 */
export async function resolveStripePaymentRefs({ config, event, fetchImpl = fetch }) {
  if (event.provider !== 'stripe') return event;
  if ((event.providerPaymentId && event.providerChargeId) || (!event.providerPaymentId && !event.providerChargeId)) {
    return event;
  }
  if (!config.stripeSecretKey) {
    throw new PaymentError('STRIPE_SECRET_KEY is not configured.', 503, 'stripe_not_configured');
  }
  const headers = { Authorization: `Bearer ${config.stripeSecretKey}` };
  if (event.providerPaymentId) {
    const response = await fetchImpl(
      `https://api.stripe.com/v1/payment_intents/${encodeURIComponent(event.providerPaymentId)}`,
      { headers },
    );
    const json = /** @type {any} */ (await response.json().catch(() => null));
    const chargeId = typeof json?.latest_charge === 'string' ? json.latest_charge : '';
    if (!response.ok || !chargeId.startsWith('ch_')) {
      throw new PaymentError('Stripe PaymentIntent did not include a charge id.', 502, 'stripe_charge_unresolved');
    }
    return { ...event, providerChargeId: chargeId };
  }
  const response = await fetchImpl(
    `https://api.stripe.com/v1/charges/${encodeURIComponent(event.providerChargeId ?? '')}`,
    { headers },
  );
  const json = /** @type {any} */ (await response.json().catch(() => null));
  const paymentIntent = typeof json?.payment_intent === 'string'
    ? json.payment_intent
    : typeof json?.payment_intent === 'object' && json.payment_intent?.id
      ? String(json.payment_intent.id)
      : '';
  if (!response.ok || !paymentIntent.startsWith('pi_')) {
    throw new PaymentError('Stripe Charge did not include a payment intent id.', 502, 'stripe_payment_unresolved');
  }
  return { ...event, providerPaymentId: paymentIntent };
}

/**
 * Verify signature and normalize a webhook request from Stripe, Lemon Squeezy, or Test Sandbox.
 * @param {{ config: WebConfig, provider: string, rawBody: string, headers: Record<string, string | string[] | undefined>, nowSec?: number }} params
 * @returns {VerifiedWebhookEvent}
 */
export function verifyAndParseWebhook({ config, provider, rawBody, headers, nowSec }) {
  /** @param {string} name */
  const getHeader = (name) => {
    const raw = headers[name.toLowerCase()];
    return Array.isArray(raw) ? raw[0] : raw;
  };

  if (provider === 'sandbox') {
    if (config.paymentMode !== 'test') {
      throw new PaymentError('Sandbox webhooks are rejected outside test mode.', 403, 'sandbox_disabled');
    }
    verifyStripeWebhook(rawBody, getHeader('stripe-signature') ?? getHeader('x-framino-signature'), config.testWebhookSecret, { nowSec });
    const parsed = /** @type {any} */ (JSON.parse(rawBody));
    const obj = parsed?.data?.object ?? {};
    const type = String(parsed?.type ?? '');
    const action = type === 'checkout.session.completed' && obj.payment_status === 'paid'
      ? 'paid'
      : type === 'charge.refunded'
        ? 'refunded'
        : type === 'charge.dispute.created'
          ? 'disputed'
          : 'ignored';
    const refs = readStripePaymentRefs(obj);
    return {
      provider: 'sandbox',
      eventId: String(parsed?.id ?? ''),
      eventType: type,
      action,
      orderId: String(obj.metadata?.order_id ?? obj.client_reference_id ?? ''),
      providerSessionId: String((typeof obj.id === 'string' && obj.id.startsWith('cs_') ? obj.id : '') || obj.checkout_session_id || ''),
      providerPaymentId: refs.providerPaymentId,
      providerChargeId: refs.providerChargeId,
      amountCents: Number.isInteger(obj.amount_total) ? obj.amount_total : null,
      currency: typeof obj.currency === 'string' ? obj.currency.toLowerCase() : null,
      buyerEmail: typeof obj.customer_email === 'string' ? obj.customer_email.trim().toLowerCase() : null,
      sku: typeof obj.metadata?.sku === 'string' ? obj.metadata.sku : null,
      variantId: null,
      subtotalCents: null,
      mode: 'test',
    };
  }

  if (provider === 'stripe') {
    const secret = config.stripeWebhookSecret || (config.paymentMode === 'test' ? config.testWebhookSecret : '');
    verifyStripeWebhook(rawBody, getHeader('stripe-signature'), secret, { nowSec });
    const parsed = /** @type {any} */ (JSON.parse(rawBody));
    const obj = parsed?.data?.object ?? {};
    const type = String(parsed?.type ?? '');
    const eventMode = parsed?.livemode === true ? 'live' : 'test';
    if (config.paymentMode === 'live' && eventMode !== 'live') {
      throw new PaymentError('Rejected test-mode Stripe webhook while server is in live mode.', 400, 'mode_mismatch');
    }
    if (config.paymentMode === 'test' && eventMode === 'live') {
      throw new PaymentError('Rejected live-mode Stripe webhook while server is in test mode.', 400, 'mode_mismatch');
    }
    const action = ((type === 'checkout.session.completed' || type === 'checkout.session.async_payment_succeeded') && obj.payment_status === 'paid')
      ? 'paid'
      : type === 'charge.refunded'
        ? 'refunded'
        : type === 'charge.dispute.created'
          ? 'disputed'
          : 'ignored';
    const refs = readStripePaymentRefs(obj);
    return {
      provider: 'stripe',
      eventId: String(parsed?.id ?? ''),
      eventType: type,
      action,
      orderId: String(obj.metadata?.order_id ?? obj.client_reference_id ?? ''),
      providerSessionId: String((typeof obj.id === 'string' && obj.id.startsWith('cs_') ? obj.id : '') || obj.checkout_session_id || ''),
      providerPaymentId: refs.providerPaymentId,
      providerChargeId: refs.providerChargeId,
      amountCents: Number.isInteger(obj.amount_total) ? obj.amount_total : null,
      currency: typeof obj.currency === 'string' ? obj.currency.toLowerCase() : null,
      buyerEmail: typeof obj.customer_details?.email === 'string'
        ? obj.customer_details.email.trim().toLowerCase()
        : typeof obj.customer_email === 'string'
          ? obj.customer_email.trim().toLowerCase()
          : null,
      sku: typeof obj.metadata?.sku === 'string' ? obj.metadata.sku : null,
      variantId: null,
      subtotalCents: null,
      mode: eventMode,
    };
  }

  if (provider === 'lemonsqueezy') {
    verifyLemonSqueezyWebhook(rawBody, getHeader('x-signature'), config.lemonSqueezyWebhookSecret);
    const parsed = /** @type {any} */ (JSON.parse(rawBody));
    const eventName = String(parsed?.meta?.event_name ?? '');
    const custom = parsed?.meta?.custom_data ?? {};
    const attrs = parsed?.data?.attributes ?? {};
    const eventMode = attrs.test_mode === true || parsed?.meta?.test_mode === true ? 'test' : 'live';
    if (config.paymentMode === 'live' && eventMode !== 'live') {
      throw new PaymentError('Rejected test-mode Lemon Squeezy webhook in live mode.', 400, 'mode_mismatch');
    }
    if (config.paymentMode === 'test' && eventMode === 'live') {
      throw new PaymentError('Rejected live-mode Lemon Squeezy webhook in test mode.', 400, 'mode_mismatch');
    }
    const action = eventName === 'order_created' && attrs.status === 'paid'
      ? 'paid'
      : eventName === 'order_refunded'
        ? 'refunded'
        : 'ignored';
    return {
      provider: 'lemonsqueezy',
      eventId: String(parsed?.meta?.webhook_id ?? `${eventName}:${parsed?.data?.id ?? ''}`),
      eventType: eventName,
      action,
      orderId: String(custom.order_id ?? ''),
      providerSessionId: String(attrs.identifier ?? parsed?.data?.id ?? ''),
      providerPaymentId: parsed?.data?.id ? String(parsed.data.id) : null,
      providerChargeId: null,
      amountCents: Number.isInteger(attrs.total) ? attrs.total : null,
      currency: typeof attrs.currency === 'string' ? attrs.currency.toLowerCase() : null,
      buyerEmail: typeof attrs.user_email === 'string' ? attrs.user_email.trim().toLowerCase() : null,
      sku: typeof custom.sku === 'string' ? custom.sku : null,
      variantId: attrs.first_order_item?.variant_id != null ? String(attrs.first_order_item.variant_id) : null,
      subtotalCents: Number.isInteger(attrs.subtotal) ? attrs.subtotal : null,
      mode: eventMode,
    };
  }

  throw new PaymentError(`Unknown webhook provider: ${provider}`, 404, 'unknown_provider');
}
