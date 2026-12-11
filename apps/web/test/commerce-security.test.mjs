// @ts-check
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { createWebApp } from '../src/app.mjs';
import { verifyOfflineLicense } from '../src/commerce/entitlements.mjs';
import { signLemonSqueezyWebhook, signStripeWebhook } from '../src/commerce/payment-adapter.mjs';

/** @param {Record<string, string>} [envOverrides] @param {typeof fetch} [fetchImpl] */
async function startCommerceServer(envOverrides = {}, fetchImpl) {
  const rootDir = mkdtempSync(join(tmpdir(), 'framino-commerce-test-'));
  const dataDir = join(rootDir, 'data');
  const artifactsDir = join(rootDir, 'private-artifacts');
  const releaseDir = join(artifactsDir, 'launch-kit', '1.0.0');
  mkdirSync(releaseDir, { recursive: true });
  writeFileSync(join(releaseDir, 'SKILL.md'), '# Framino Launch Kit 1.0.0\nPrivate release fixture.\n', 'utf8');
  writeFileSync(join(releaseDir, 'components.mjs'), 'export const version = "1.0.0";\n', 'utf8');

  const config = loadConfig({
    PORT: '0',
    HOST: '127.0.0.1',
    FRAMINO_PUBLIC_URL: 'https://framino.dev',
    FRAMINO_PAYMENT_MODE: 'test',
    FRAMINO_PAYMENT_PROVIDER: 'sandbox',
    FRAMINO_TEST_WEBHOOK_SECRET: randomBytes(24).toString('hex'),
    FRAMINO_SESSION_SECRET: randomBytes(24).toString('hex'),
    FRAMINO_DATA_DIR: dataDir,
    FRAMINO_PRIVATE_ARTIFACTS_DIR: artifactsDir,
    FRAMINO_EXPOSE_DEV_AUTH_CODE: 'true',
    ...envOverrides,
  });

  const app = createWebApp({ config, fetchImpl });
  const server = createServer((req, res) => {
    void app.handler(req, res);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = /** @type {import('node:net').AddressInfo} */ (server.address());
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return {
    baseUrl,
    config,
    app,
    artifactsDir,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      rmSync(rootDir, { recursive: true, force: true });
    },
  };
}

/** @param {string} baseUrl @param {string} email */
async function signInAs(baseUrl, email) {
  const reqCodeRes = await fetch(`${baseUrl}/api/auth/request-code`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  assert.equal(reqCodeRes.status, 200);
  const challenge = await reqCodeRes.json();
  assert.ok(challenge.challengeId);
  assert.ok(challenge.devPreviewCode);

  const verifyRes = await fetch(`${baseUrl}/api/auth/verify-code`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ challengeId: challenge.challengeId, code: challenge.devPreviewCode }),
  });
  assert.equal(verifyRes.status, 200);
  const setCookie = verifyRes.headers.get('set-cookie') ?? '';
  assert.match(setCookie, /framino_session=/);
  assert.match(setCookie, /HttpOnly/);
  const cookiePair = setCookie.split(';')[0];
  return { cookie: cookiePair, challengeId: challenge.challengeId, code: challenge.devPreviewCode };
}

test('live payment kill-switch refuses live mode unless FRAMINO_ALLOW_LIVE_PAYMENTS=true', () => {
  assert.throws(
    () => loadConfig({ FRAMINO_PAYMENT_MODE: 'live', FRAMINO_PAYMENT_PROVIDER: 'stripe' }),
    /Refusing live payment mode/
  );
  assert.throws(
    () => loadConfig({ FRAMINO_PAYMENT_MODE: 'live', FRAMINO_ALLOW_LIVE_PAYMENTS: 'true', FRAMINO_PAYMENT_PROVIDER: 'sandbox' }),
    /Sandbox payment provider cannot be used in live payment mode/
  );
  assert.throws(
    () => loadConfig({ FRAMINO_PAYMENT_MODE: 'live', FRAMINO_ALLOW_LIVE_PAYMENTS: 'true', FRAMINO_PAYMENT_PROVIDER: 'stripe' }),
    /Live Stripe mode requires a live secret key/
  );
  assert.throws(
    () => loadConfig({ FRAMINO_PRIVATE_ARTIFACTS_DIR: 'public/private-kits' }),
    /must not point inside apps\/web\/public or apps\/web\/dist/
  );
});

test('disabled payment mode blocks checkout creation and deferred SKUs are always rejected', async () => {
  const srv = await startCommerceServer({ FRAMINO_PAYMENT_MODE: 'disabled', FRAMINO_PAYMENT_PROVIDER: 'sandbox' });
  try {
    const disabledRes = await fetch(`${srv.baseUrl}/api/checkout/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sku: 'launch-kit', email: 'buyer@example.com' }),
    });
    assert.equal(disabledRes.status, 503);
    const disabledJson = await disabledRes.json();
    assert.equal(disabledJson.code, 'payments_disabled');

    // /checkout/test must be 404 when not in sandbox test mode
    const testPage = await fetch(`${srv.baseUrl}/checkout/test?session_id=abc`);
    assert.equal(testPage.status, 404);
  } finally {
    await srv.close();
  }

  const sandboxSrv = await startCommerceServer();
  try {
    for (const forbiddenSku of ['creator-kit', 'ads-kit', 'all-access', 'ai-credits', 'cloud-render', 'free']) {
      const res = await fetch(`${sandboxSrv.baseUrl}/api/checkout/sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sku: forbiddenSku, email: 'buyer@example.com' }),
      });
      assert.equal(res.status, 400, `SKU ${forbiddenSku} must not be purchasable`);
      const body = await res.json();
      assert.equal(body.code, 'sku_not_purchasable');
    }
  } finally {
    await sandboxSrv.close();
  }
});

test('idempotent checkout, signed Stripe webhook verification, replay protection, and refund revocation', async () => {
  const stripeSecret = randomBytes(24).toString('hex');
  /** @type {any[]} */
  const capturedRequests = [];
  /** @type {typeof fetch} */
  const mockFetch = async (input, init) => {
    capturedRequests.push({ url: String(input), init });
    return new Response(
      JSON.stringify({ id: 'cs_test_mock_001', url: 'https://checkout.stripe.com/c/pay/cs_test_mock_001' }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const srv = await startCommerceServer(
    {
      FRAMINO_PAYMENT_MODE: 'test',
      FRAMINO_PAYMENT_PROVIDER: 'stripe',
      STRIPE_SECRET_KEY: ['sk', 'test', 'fixture', '001'].join('_'),
      STRIPE_WEBHOOK_SECRET: stripeSecret,
    },
    mockFetch
  );
  try {
    // 1. Idempotent checkout creation
    const first = await fetch(`${srv.baseUrl}/api/checkout/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sku: 'launch-kit', email: 'Founder@Example.com', idempotencyKey: 'idem_stripe_001' }),
    });
    assert.equal(first.status, 201);
    const firstBody = await first.json();
    assert.equal(firstBody.reused, false);
    assert.equal(firstBody.order.amountCents, 2900);
    assert.equal(firstBody.order.buyerEmail, 'founder@example.com');
    assert.equal(capturedRequests.length, 1);

    const second = await fetch(`${srv.baseUrl}/api/checkout/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sku: 'launch-kit', email: 'founder@example.com', idempotencyKey: 'idem_stripe_001' }),
    });
    assert.equal(second.status, 200);
    const secondBody = await second.json();
    assert.equal(secondBody.reused, true);
    assert.equal(secondBody.order.id, firstBody.order.id);
    assert.equal(capturedRequests.length, 1, 'idempotent retry must not call Stripe twice');

    // 2. Visiting /account?checkout=success BEFORE webhook MUST NOT grant entitlement
    const buyerAuth = await signInAs(srv.baseUrl, 'founder@example.com');
    const returnPage = await fetch(`${srv.baseUrl}/account?checkout=success&order=${encodeURIComponent(firstBody.order.id)}`, {
      headers: { Cookie: buyerAuth.cookie },
    });
    assert.equal(returnPage.status, 200);
    const preWebhookMe = await fetch(`${srv.baseUrl}/api/account/me`, { headers: { Cookie: buyerAuth.cookie } });
    const preWebhookData = await preWebhookMe.json();
    assert.equal(preWebhookData.entitlements.length, 0);

    // 3. Reject invalid signature and expired timestamp
    const paidPayload = JSON.stringify({
      id: 'evt_stripe_paid_001',
      type: 'checkout.session.completed',
      livemode: false,
      data: {
        object: {
          id: firstBody.order.providerSessionId,
          payment_status: 'paid',
          payment_intent: 'pi_test_001',
          amount_total: 2900,
          currency: 'usd',
          customer_email: 'founder@example.com',
          client_reference_id: firstBody.order.id,
          metadata: { order_id: firstBody.order.id, sku: 'launch-kit' },
        },
      },
    });

    const badSigRes = await fetch(`${srv.baseUrl}/api/webhooks/stripe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'stripe-signature': `t=${Math.floor(Date.now() / 1000)},v1=${'0'.repeat(64)}` },
      body: paidPayload,
    });
    assert.equal(badSigRes.status, 401);

    const staleSig = signStripeWebhook(paidPayload, stripeSecret, Math.floor(Date.now() / 1000) - 600);
    const staleRes = await fetch(`${srv.baseUrl}/api/webhooks/stripe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'stripe-signature': staleSig },
      body: paidPayload,
    });
    assert.equal(staleRes.status, 401);

    // Reject live webhook when server runs in test mode
    const livePayload = JSON.stringify({ ...JSON.parse(paidPayload), id: 'evt_live_mismatch', livemode: true });
    const liveMismatchRes = await fetch(`${srv.baseUrl}/api/webhooks/stripe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'stripe-signature': signStripeWebhook(livePayload, stripeSecret) },
      body: livePayload,
    });
    assert.equal(liveMismatchRes.status, 400);

    // 4. Valid signed Stripe webhook mints entitlement & Ed25519 offline license
    const validSig = signStripeWebhook(paidPayload, stripeSecret);
    const okWebhook = await fetch(`${srv.baseUrl}/api/webhooks/stripe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'stripe-signature': validSig },
      body: paidPayload,
    });
    assert.equal(okWebhook.status, 200);
    const okData = await okWebhook.json();
    assert.equal(okData.duplicate, false);
    assert.equal(okData.order.status, 'paid');
    assert.equal(okData.entitlement.status, 'active');
    const cert = srv.app.store.getLicense(okData.entitlement.licenseId);
    assert.ok(cert, 'signed Ed25519 license certificate must be persisted');
    assert.equal(verifyOfflineLicense(cert, srv.config.licensePublicKeyPem).valid, true);
    assert.equal(
      verifyOfflineLicense({ ...cert, holderEmail: 'attacker@example.com' }, srv.config.licensePublicKeyPem).valid,
      false,
      'tampered offline license must fail Ed25519 verification'
    );

    // 5. Replaying same webhook event ID is idempotent
    const replayRes = await fetch(`${srv.baseUrl}/api/webhooks/stripe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'stripe-signature': validSig },
      body: paidPayload,
    });
    assert.equal(replayRes.status, 200);
    const replayData = await replayRes.json();
    assert.equal(replayData.duplicate, true);
    const afterMe = await (await fetch(`${srv.baseUrl}/api/account/me`, { headers: { Cookie: buyerAuth.cookie } })).json();
    assert.equal(afterMe.entitlements.length, 1);

    // 6. Issue a signed download grant BEFORE refund, then process refund and verify both grant and download are revoked
    const grantRes = await fetch(`${srv.baseUrl}/api/distribution/grants`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyerAuth.cookie },
      body: JSON.stringify({ sku: 'launch-kit', version: '1.0.0' }),
    });
    assert.equal(grantRes.status, 200);
    const grant = await grantRes.json();

    const refundPayload = JSON.stringify({
      id: 'evt_stripe_refund_001',
      type: 'charge.refunded',
      livemode: false,
      data: {
        object: {
          id: 'ch_test_001',
          payment_intent: 'pi_test_001',
        },
      },
    });
    const refundRes = await fetch(`${srv.baseUrl}/api/webhooks/stripe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'stripe-signature': signStripeWebhook(refundPayload, stripeSecret) },
      body: refundPayload,
    });
    assert.equal(refundRes.status, 200);
    const refundData = await refundRes.json();
    assert.equal(refundData.order.status, 'refunded');
    assert.equal(refundData.entitlement.status, 'revoked');

    // Previously signed download URL must now fail with 403 because entitlement is revoked
    const revokedDownload = await fetch(`${srv.baseUrl}${new URL(grant.downloadUrl).pathname}${new URL(grant.downloadUrl).search}`);
    assert.equal(revokedDownload.status, 403);
    const revokedGrant = await fetch(`${srv.baseUrl}/api/distribution/grants`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: buyerAuth.cookie },
      body: JSON.stringify({ sku: 'launch-kit', version: '1.0.0' }),
    });
    assert.equal(revokedGrant.status, 403);

    // Delayed paid webhook with a new event ID must NOT reactivate a refunded order
    const delayedPaidPayload = JSON.stringify({ ...JSON.parse(paidPayload), id: 'evt_stripe_paid_delayed_002' });
    const delayedPaidRes = await fetch(`${srv.baseUrl}/api/webhooks/stripe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'stripe-signature': signStripeWebhook(delayedPaidPayload, stripeSecret) },
      body: delayedPaidPayload,
    });
    assert.equal(delayedPaidRes.status, 409);
    const delayedBody = await delayedPaidRes.json();
    assert.equal(delayedBody.code, 'order_already_reversed');
  } finally {
    await srv.close();
  }
});

test('Lemon Squeezy signed webhook adapter works and rejects tampered signatures', async () => {
  const lsSecret = randomBytes(24).toString('hex');
  /** @type {typeof fetch} */
  const mockFetch = async () =>
    new Response(
      JSON.stringify({ data: { id: 'ls_chk_001', attributes: { url: 'https://framino.lemonsqueezy.com/checkout/custom/001' } } }),
      { status: 201, headers: { 'Content-Type': 'application/json' } }
    );

  const srv = await startCommerceServer(
    {
      FRAMINO_PAYMENT_MODE: 'test',
      FRAMINO_PAYMENT_PROVIDER: 'lemonsqueezy',
      LEMONSQUEEZY_API_KEY: randomBytes(16).toString('hex'),
      LEMONSQUEEZY_STORE_ID: '12345',
      LEMONSQUEEZY_VARIANT_ID: '67890',
      LEMONSQUEEZY_WEBHOOK_SECRET: lsSecret,
    },
    mockFetch
  );
  try {
    const chkRes = await fetch(`${srv.baseUrl}/api/checkout/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sku: 'launch-kit', email: 'creator@example.com' }),
    });
    assert.equal(chkRes.status, 201);
    const chk = await chkRes.json();

    const payload = JSON.stringify({
      meta: {
        event_name: 'order_created',
        test_mode: true,
        custom_data: { order_id: chk.order.id, sku: 'launch-kit' },
      },
      data: {
        id: 'ls_order_999',
        attributes: {
          test_mode: true,
          status: 'paid',
          total: 3480,
          subtotal: 2900,
          first_order_item: { variant_id: 67890 },
          currency: 'USD',
          user_email: 'creator@example.com',
        },
      },
    });

    const badRes = await fetch(`${srv.baseUrl}/api/webhooks/lemonsqueezy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-signature': '0'.repeat(64) },
      body: payload,
    });
    assert.equal(badRes.status, 401);

    const goodRes = await fetch(`${srv.baseUrl}/api/webhooks/lemonsqueezy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-signature': signLemonSqueezyWebhook(payload, lsSecret) },
      body: payload,
    });
    assert.equal(goodRes.status, 200);
    const good = await goodRes.json();
    assert.equal(good.order.status, 'paid');
    assert.equal(good.entitlement.status, 'active');
  } finally {
    await srv.close();
  }
});

test('authentication, cross-account permission isolation, and download path/token security', async () => {
  const srv = await startCommerceServer();
  try {
    // 1. Unauthenticated requests rejected
    assert.equal((await fetch(`${srv.baseUrl}/api/account/me`)).status, 401);
    assert.equal((await fetch(`${srv.baseUrl}/api/distribution/releases`)).status, 401);
    assert.equal(
      (await fetch(`${srv.baseUrl}/api/distribution/grants`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sku: 'launch-kit', version: '1.0.0' }),
      })).status,
      401
    );

    // 2. Paid Buyer A completes sandbox payment
    const chkA = await (await fetch(`${srv.baseUrl}/api/checkout/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sku: 'launch-kit', email: 'buyer-a@example.com' }),
    })).json();
    const simA = await (await fetch(`${srv.baseUrl}/api/checkout/test/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId: chkA.order.id, action: 'paid' }),
    })).json();
    const licenseIdA = simA.entitlement.licenseId;

    // 3. Sign in as Buyer A (and verify code cannot be reused)
    const authA = await signInAs(srv.baseUrl, 'buyer-a@example.com');
    const reuseCode = await fetch(`${srv.baseUrl}/api/auth/verify-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ challengeId: authA.challengeId, code: authA.code }),
    });
    assert.equal(reuseCode.status, 401, 'email verification code must be single-use');

    // 4. Sign in as unpaid Buyer B: must be denied access to Buyer A license and private grants
    const authB = await signInAs(srv.baseUrl, 'buyer-b@example.com');
    const crossLic = await fetch(`${srv.baseUrl}/api/account/licenses/${licenseIdA}`, {
      headers: { Cookie: authB.cookie },
    });
    assert.equal(crossLic.status, 403);

    const unpaidGrant = await fetch(`${srv.baseUrl}/api/distribution/grants`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: authB.cookie },
      body: JSON.stringify({ sku: 'launch-kit', version: '1.0.0' }),
    });
    assert.equal(unpaidGrant.status, 403);

    // 5. Path traversal & invalid version/SKU blocked even for entitled Buyer A
    const badSku = await fetch(`${srv.baseUrl}/api/distribution/grants`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: authA.cookie },
      body: JSON.stringify({ sku: '../launch-kit', version: '1.0.0' }),
    });
    assert.equal(badSku.status, 400);

    const badVersion = await fetch(`${srv.baseUrl}/api/distribution/grants`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: authA.cookie },
      body: JSON.stringify({ sku: 'launch-kit', version: '1.0.0/../../etc' }),
    });
    assert.equal(badVersion.status, 400);

    // 6. Tampered download token rejected
    const tamperedToken = `${Buffer.from(JSON.stringify({ foo: 'bar' })).toString('base64url')}.bad-sig`;
    const tamperedDl = await fetch(`${srv.baseUrl}/api/distribution/download?token=${encodeURIComponent(tamperedToken)}`);
    assert.equal(tamperedDl.status, 403);

    // 7. Malformed percent-encoded cookie must not crash auth middleware with 500
    const badCookieRes = await fetch(`${srv.baseUrl}/api/account/me`, {
      headers: { Cookie: 'framino_session=%E0%A4%A; broken=%ZZ' },
    });
    assert.equal(badCookieRes.status, 401);
  } finally {
    await srv.close();
  }
});
