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
    const url = String(input);
    capturedRequests.push({ url, init });
    if (url.includes('/v1/payment_intents/')) {
      return new Response(
        JSON.stringify({ id: 'pi_test_001', latest_charge: 'ch_test_001' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes('/v1/charges/')) {
      return new Response(
        JSON.stringify({ id: 'ch_test_001', payment_intent: 'pi_test_001' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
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

test('burned verification codes still count, and a full challenge table does not drop a live code', async () => {
  const srv = await startCommerceServer();
  try {
    /** @type {Array<{ challengeId: string, devPreviewCode: string }>} */
    const issued = [];
    for (let i = 0; i < 5; i += 1) {
      const res = await fetch(`${srv.baseUrl}/api/auth/request-code`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'limited@example.com' }),
      });
      assert.equal(res.status, 200);
      issued.push(await res.json());
    }
    const burned = issued[4];
    const wrongCode = burned.devPreviewCode === '000000' ? '000001' : '000000';
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const guess = await fetch(`${srv.baseUrl}/api/auth/verify-code`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challengeId: burned.challengeId, code: wrongCode }),
      });
      assert.equal(guess.status, 401);
    }
    const sixth = await fetch(`${srv.baseUrl}/api/auth/request-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.50' },
      body: JSON.stringify({ email: 'limited@example.com' }),
    });
    assert.equal(sixth.status, 400);
    assert.match(await sixth.json().then((body) => body.error), /Too many verification codes/);

    const stillValid = await fetch(`${srv.baseUrl}/api/auth/verify-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ challengeId: issued[0].challengeId, code: issued[0].devPreviewCode }),
    });
    assert.equal(stillValid.status, 200);
  } finally {
    await srv.close();
  }

  const ipServer = await startCommerceServer();
  try {
    for (let i = 0; i < 20; i += 1) {
      const res = await fetch(`${ipServer.baseUrl}/api/auth/request-code`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: `ip-${i}@example.com` }),
      });
      assert.equal(res.status, 200, `request ${i} should be inside the per-IP window`);
    }
    const blocked = await fetch(`${ipServer.baseUrl}/api/auth/request-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '198.51.100.20' },
      body: JSON.stringify({ email: 'ip-overflow@example.com' }),
    });
    assert.equal(blocked.status, 400);
    assert.match(await blocked.json().then((body) => body.error), /this network/);
  } finally {
    await ipServer.close();
  }

  const capServer = await startCommerceServer();
  try {
    const keeperRes = await fetch(`${capServer.baseUrl}/api/auth/request-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'keeper@example.com' }),
    });
    assert.equal(keeperRes.status, 200);
    const keeper = await keeperRes.json();
    const now = Date.now();
    for (let i = 0; i < 499; i += 1) {
      capServer.app.store.saveAuthChallenge({
        id: `chl_fill_${i}`,
        email: `fill-${i}@example.com`,
        codeHash: 'ab'.repeat(32),
        createdAt: new Date(now).toISOString(),
        expiresAt: new Date(now + 10 * 60 * 1000).toISOString(),
        used: false,
        attempts: 0,
        clientIp: '',
      });
    }
    const overflow = await fetch(`${capServer.baseUrl}/api/auth/request-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'overflow@example.com' }),
    });
    assert.equal(overflow.status, 400);
    assert.match(await overflow.json().then((body) => body.error), /outstanding/);
    const keeperVerify = await fetch(`${capServer.baseUrl}/api/auth/verify-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ challengeId: keeper.challengeId, code: keeper.devPreviewCode }),
    });
    assert.equal(keeperVerify.status, 200);
  } finally {
    await capServer.close();
  }
});

test('vercel stays stateless when a data directory is set', async () => {
  const forced = loadConfig({
    VERCEL: '1',
    FRAMINO_PAYMENT_MODE: 'live',
    FRAMINO_ALLOW_LIVE_PAYMENTS: 'true',
    FRAMINO_PAYMENT_PROVIDER: 'stripe',
    FRAMINO_DATA_DIR: '/tmp/framino-not-shared',
  });
  assert.equal(forced.statelessRuntime, true);
  assert.equal(forced.paymentMode, 'disabled');

  const srv = await startCommerceServer({
    VERCEL: '1',
    FRAMINO_PAYMENT_MODE: 'test',
    FRAMINO_PAYMENT_PROVIDER: 'sandbox',
  });
  try {
    assert.equal(srv.config.statelessRuntime, true);
    assert.equal(srv.config.paymentMode, 'disabled');
    const checkout = await fetch(`${srv.baseUrl}/api/checkout/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sku: 'launch-kit', email: 'vercel@example.com' }),
    });
    assert.equal(checkout.status, 503);
    const requestCode = await fetch(`${srv.baseUrl}/api/auth/request-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'vercel@example.com' }),
    });
    assert.equal(requestCode.status, 503);
    assert.equal((await requestCode.json()).code, 'auth_unavailable');
    const verify = await fetch(`${srv.baseUrl}/api/auth/verify-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ challengeId: 'chl_missing', code: '000000' }),
    });
    assert.equal(verify.status, 503);
    assert.equal((await verify.json()).code, 'auth_unavailable');
    const webhook = await fetch(`${srv.baseUrl}/api/webhooks/stripe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 'evt_should_not_persist',
        type: 'charge.refunded',
        livemode: false,
        data: { object: { id: 'ch_local_only', payment_intent: 'pi_local_only' } },
      }),
    });
    assert.equal(webhook.status, 503);
    assert.equal((await webhook.json()).code, 'webhooks_unavailable');
    assert.equal(Object.keys(srv.app.store.state.webhookEvents).length, 0);
    assert.equal(Object.keys(srv.app.store.state.pendingReversals).length, 0);
  } finally {
    await srv.close();
  }
});

test('trusted proxy configuration separates clients and ignores forwarded headers from other peers', async () => {
  assert.throws(
    () => loadConfig({ FRAMINO_TRUSTED_PROXIES: 'not-an-ip' }),
    /FRAMINO_TRUSTED_PROXIES/,
  );
  const trusted = await startCommerceServer({ FRAMINO_TRUSTED_PROXIES: '127.0.0.1' });
  try {
    for (let i = 0; i < 20; i += 1) {
      const res = await fetch(`${trusted.baseUrl}/api/auth/request-code`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.10' },
        body: JSON.stringify({ email: `proxy-a-${i}@example.com` }),
      });
      assert.equal(res.status, 200, `client A request ${i} should be inside its own window`);
    }
    const blocked = await fetch(`${trusted.baseUrl}/api/auth/request-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.10, 127.0.0.1' },
      body: JSON.stringify({ email: 'proxy-a-extra@example.com' }),
    });
    assert.equal(blocked.status, 400);
    const otherClient = await fetch(`${trusted.baseUrl}/api/auth/request-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.20' },
      body: JSON.stringify({ email: 'proxy-b@example.com' }),
    });
    assert.equal(otherClient.status, 200);
  } finally {
    await trusted.close();
  }
});

test('a charge-only dispute matches the order, and an earlier reversal blocks the paid grant', async () => {
  const stripeSecret = randomBytes(24).toString('hex');
  /** @type {Record<string, string>} */
  const chargesByIntent = {
    pi_early: 'ch_early',
    pi_later: 'ch_later',
  };
  let checkoutCount = 0;
  /** @type {typeof fetch} */
  const mockFetch = async (input) => {
    const url = String(input);
    if (url.includes('/v1/payment_intents/')) {
      const id = decodeURIComponent(url.split('/').pop() ?? '');
      const charge = chargesByIntent[id] ?? '';
      return new Response(JSON.stringify({ id, latest_charge: charge }), {
        status: charge ? 200 : 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('/v1/charges/')) {
      const id = decodeURIComponent(url.split('/').pop() ?? '');
      const paymentIntent = Object.entries(chargesByIntent).find(([, charge]) => charge === id)?.[0] ?? '';
      return new Response(JSON.stringify({ id, payment_intent: paymentIntent }), {
        status: paymentIntent ? 200 : 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    checkoutCount += 1;
    const id = `cs_test_race_${checkoutCount}`;
    return new Response(
      JSON.stringify({ id, url: `https://checkout.stripe.com/c/pay/${id}` }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };
  const srv = await startCommerceServer({
    FRAMINO_PAYMENT_MODE: 'test',
    FRAMINO_PAYMENT_PROVIDER: 'stripe',
    STRIPE_SECRET_KEY: ['sk', 'test', 'fixture', 'race'].join('_'),
    STRIPE_WEBHOOK_SECRET: stripeSecret,
  }, mockFetch);

  /** @param {Record<string, unknown>} payload */
  async function postStripe(payload) {
    const raw = JSON.stringify(payload);
    return fetch(`${srv.baseUrl}/api/webhooks/stripe`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'stripe-signature': signStripeWebhook(raw, stripeSecret),
      },
      body: raw,
    });
  }

  try {
    const earlyCheckout = await fetch(`${srv.baseUrl}/api/checkout/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sku: 'launch-kit', email: 'early@example.com', idempotencyKey: 'idem_early' }),
    });
    assert.equal(earlyCheckout.status, 201);
    const early = await earlyCheckout.json();

    const earlyRefund = await postStripe({
      id: 'evt_early_refund',
      type: 'charge.refunded',
      livemode: false,
      data: { object: { id: 'ch_early' } },
    });
    assert.equal(earlyRefund.status, 200);
    const earlyRefundBody = await earlyRefund.json();
    assert.equal(earlyRefundBody.deferred, true);
    assert.equal(earlyRefundBody.order, null);

    const paidAfterRefund = await postStripe({
      id: 'evt_paid_after_refund',
      type: 'checkout.session.completed',
      livemode: false,
      data: {
        object: {
          id: early.order.providerSessionId,
          payment_status: 'paid',
          payment_intent: 'pi_early',
          amount_total: 2900,
          currency: 'usd',
          customer_email: 'early@example.com',
          client_reference_id: early.order.id,
          metadata: { order_id: early.order.id, sku: 'launch-kit' },
        },
      },
    });
    assert.equal(paidAfterRefund.status, 200);
    const paidAfterBody = await paidAfterRefund.json();
    assert.equal(paidAfterBody.order.status, 'refunded');
    assert.equal(paidAfterBody.entitlement, null);

    const disputeCheckout = await fetch(`${srv.baseUrl}/api/checkout/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sku: 'launch-kit', email: 'dispute@example.com', idempotencyKey: 'idem_dispute' }),
    });
    assert.equal(disputeCheckout.status, 201);
    const disputeOrder = await disputeCheckout.json();
    const paid = await postStripe({
      id: 'evt_paid_charge',
      type: 'checkout.session.completed',
      livemode: false,
      data: {
        object: {
          id: disputeOrder.order.providerSessionId,
          payment_status: 'paid',
          payment_intent: 'pi_later',
          amount_total: 2900,
          currency: 'usd',
          customer_email: 'dispute@example.com',
          client_reference_id: disputeOrder.order.id,
          metadata: { order_id: disputeOrder.order.id, sku: 'launch-kit' },
        },
      },
    });
    assert.equal(paid.status, 200);
    assert.equal((await paid.json()).entitlement.status, 'active');

    const dispute = await postStripe({
      id: 'evt_dispute_charge_only',
      type: 'charge.dispute.created',
      livemode: false,
      data: { object: { id: 'dp_charge_only', charge: 'ch_later' } },
    });
    assert.equal(dispute.status, 200);
    const disputeBody = await dispute.json();
    assert.equal(disputeBody.order.status, 'disputed');
    assert.equal(disputeBody.entitlement.status, 'revoked');
  } finally {
    await srv.close();
  }
});

test('an in-flight reversal is stored before its Stripe lookup and blocks an overlapping paid grant', async () => {
  const stripeSecret = randomBytes(24).toString('hex');
  /** @type {Record<string, () => void>} */
  const markStarted = {};
  /** @type {Record<string, Promise<void>>} */
  const started = {};
  /** @type {Record<string, () => void>} */
  const release = {};
  /** @type {Record<string, Promise<void>>} */
  const gates = {};
  for (const name of ['charge', 'intent', 'failed-charge']) {
    started[name] = new Promise((resolveGate) => {
      markStarted[name] = resolveGate;
    });
    gates[name] = new Promise((resolveGate) => {
      release[name] = resolveGate;
    });
  }
  let checkoutCount = 0;
  /** @type {typeof fetch} */
  const mockFetch = async (input) => {
    const url = String(input);
    if (url.includes('/v1/charges/ch_overlap')) {
      markStarted.charge();
      await gates.charge;
      return new Response(JSON.stringify({ id: 'ch_overlap', payment_intent: 'pi_overlap' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('/v1/payment_intents/pi_overlap')) {
      markStarted.intent();
      await gates.intent;
      return new Response(JSON.stringify({ id: 'pi_overlap', latest_charge: 'ch_overlap' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('/v1/charges/ch_unresolved')) {
      markStarted['failed-charge']();
      await gates['failed-charge'];
      return new Response(JSON.stringify({ error: { message: 'unavailable' } }), {
        status: 502,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('/v1/payment_intents/pi_unresolved')) {
      return new Response(JSON.stringify({ id: 'pi_unresolved', latest_charge: 'ch_unresolved' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    checkoutCount += 1;
    const id = `cs_overlap_${checkoutCount}`;
    return new Response(JSON.stringify({ id, url: `https://checkout.stripe.com/c/pay/${id}` }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  const srv = await startCommerceServer({
    FRAMINO_PAYMENT_MODE: 'test',
    FRAMINO_PAYMENT_PROVIDER: 'stripe',
    STRIPE_SECRET_KEY: ['sk', 'test', 'fixture', 'overlap'].join('_'),
    STRIPE_WEBHOOK_SECRET: stripeSecret,
  }, mockFetch);

  /** @param {Record<string, unknown>} payload */
  function postStripe(payload) {
    const raw = JSON.stringify(payload);
    return fetch(`${srv.baseUrl}/api/webhooks/stripe`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'stripe-signature': signStripeWebhook(raw, stripeSecret),
      },
      body: raw,
    });
  }

  /** @param {string} email @param {string} idempotencyKey */
  async function startOrder(email, idempotencyKey) {
    const res = await fetch(`${srv.baseUrl}/api/checkout/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sku: 'launch-kit', email, idempotencyKey }),
    });
    assert.equal(res.status, 201);
    return res.json();
  }

  try {
    const first = await startOrder('overlap@example.com', 'idem_overlap');
    const reversalPromise = postStripe({
      id: 'evt_overlap_refund',
      type: 'charge.refunded',
      livemode: false,
      data: { object: { id: 'ch_overlap' } },
    });
    await started.charge;
    assert.equal(Object.keys(srv.app.store.state.pendingReversals).length, 1);
    assert.equal(srv.app.store.getWebhookEvent('stripe', 'evt_overlap_refund'), null);

    const paidPromise = postStripe({
      id: 'evt_overlap_paid',
      type: 'checkout.session.completed',
      livemode: false,
      data: {
        object: {
          id: first.order.providerSessionId,
          payment_status: 'paid',
          payment_intent: 'pi_overlap',
          amount_total: 2900,
          currency: 'usd',
          customer_email: 'overlap@example.com',
          client_reference_id: first.order.id,
          metadata: { order_id: first.order.id, sku: 'launch-kit' },
        },
      },
    });
    await started.intent;
    release.intent();
    const paid = await (await paidPromise).json();
    assert.equal(paid.order.status, 'refunded');
    assert.equal(paid.entitlement, null);
    assert.equal(Object.keys(srv.app.store.state.entitlements).length, 0);

    release.charge();
    const reversal = await (await reversalPromise).json();
    assert.equal(reversal.order.status, 'refunded');
    assert.equal(Object.keys(srv.app.store.state.entitlements).length, 0);

    const second = await startOrder('unresolved@example.com', 'idem_unresolved');
    const failedPromise = postStripe({
      id: 'evt_unresolved_refund',
      type: 'charge.refunded',
      livemode: false,
      data: { object: { id: 'ch_unresolved' } },
    });
    await started['failed-charge'];
    assert.ok(srv.app.store.state.pendingReversals['stripe:evt_unresolved_refund']);
    assert.equal(srv.app.store.getWebhookEvent('stripe', 'evt_unresolved_refund'), null);
    const paidAfterFailure = await (await postStripe({
      id: 'evt_unresolved_paid',
      type: 'checkout.session.completed',
      livemode: false,
      data: {
        object: {
          id: second.order.providerSessionId,
          payment_status: 'paid',
          payment_intent: 'pi_unresolved',
          amount_total: 2900,
          currency: 'usd',
          customer_email: 'unresolved@example.com',
          client_reference_id: second.order.id,
          metadata: { order_id: second.order.id, sku: 'launch-kit' },
        },
      },
    })).json();
    assert.equal(paidAfterFailure.order.status, 'refunded');
    assert.equal(paidAfterFailure.entitlement, null);
    release['failed-charge']();
    assert.equal((await failedPromise).status, 502);
    assert.equal(srv.app.store.getWebhookEvent('stripe', 'evt_unresolved_refund'), null);
    assert.equal(Object.keys(srv.app.store.state.entitlements).length, 0);
  } finally {
    release.charge();
    release.intent();
    release['failed-charge']();
    await srv.close();
  }
});

test('a full reversal backlog still stores the next reversal and blocks its paid webhook', async () => {
  const stripeSecret = randomBytes(24).toString('hex');
  let checkoutCount = 0;
  /** @type {typeof fetch} */
  const mockFetch = async (input) => {
    const url = String(input);
    if (url.includes('/v1/payment_intents/')) {
      const id = decodeURIComponent(url.split('/').pop() ?? '');
      const charge = id === 'pi_keep' ? 'ch_keep' : id === 'pi_overflow' ? 'ch_overflow' : '';
      return new Response(JSON.stringify({ id, latest_charge: charge }), {
        status: charge ? 200 : 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    checkoutCount += 1;
    const id = `cs_backlog_${checkoutCount}`;
    return new Response(JSON.stringify({ id, url: `https://checkout.stripe.com/c/pay/${id}` }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  const srv = await startCommerceServer({
    FRAMINO_PAYMENT_MODE: 'test',
    FRAMINO_PAYMENT_PROVIDER: 'stripe',
    STRIPE_SECRET_KEY: ['sk', 'test', 'fixture', 'backlog'].join('_'),
    STRIPE_WEBHOOK_SECRET: stripeSecret,
  }, mockFetch);

  /** @param {Record<string, unknown>} payload */
  function postStripe(payload) {
    const raw = JSON.stringify(payload);
    return fetch(`${srv.baseUrl}/api/webhooks/stripe`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'stripe-signature': signStripeWebhook(raw, stripeSecret),
      },
      body: raw,
    });
  }

  try {
    const recordedAt = new Date().toISOString();
    /** @param {string} eventId @param {string} paymentIntent @param {string} chargeId */
    const reversal = (eventId, paymentIntent, chargeId) => ({
      key: `stripe:${eventId}`,
      provider: 'stripe',
      eventId,
      action: /** @type {'refunded'} */ ('refunded'),
      orderId: '',
      providerPaymentId: paymentIntent,
      providerChargeId: chargeId,
      mode: /** @type {'test'} */ ('test'),
      recordedAt,
    });
    assert.equal(srv.app.store.savePendingReversal(reversal('evt_keep', 'pi_keep', 'ch_keep')), true);
    for (let i = 1; i < 1000; i += 1) {
      assert.equal(
        srv.app.store.savePendingReversal(reversal(`evt_fill_${i}`, `pi_fill_${i}`, `ch_fill_${i}`)),
        true,
      );
    }
    assert.equal(srv.app.store.savePendingReversal(reversal('evt_keep', 'pi_keep', 'ch_keep')), true);
    assert.equal(Object.keys(srv.app.store.state.pendingReversals).length, 1000);
    assert.ok(srv.app.store.state.pendingReversals['stripe:evt_keep']);

    const overflow = await postStripe({
      id: 'evt_overflow',
      type: 'charge.refunded',
      livemode: false,
      data: { object: { id: 'ch_overflow', payment_intent: 'pi_overflow' } },
    });
    assert.equal(overflow.status, 200);
    const overflowBody = await overflow.json();
    assert.equal(overflowBody.deferred, true);
    assert.equal(Object.keys(srv.app.store.state.pendingReversals).length, 1001);
    assert.ok(srv.app.store.state.pendingReversals['stripe:evt_overflow']);
    assert.ok(srv.app.store.getWebhookEvent('stripe', 'evt_overflow'));
    assert.ok(srv.app.store.state.pendingReversals['stripe:evt_keep']);

    const overflowCheckout = await fetch(`${srv.baseUrl}/api/checkout/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sku: 'launch-kit', email: 'overflow@example.com', idempotencyKey: 'idem_overflow' }),
    });
    assert.equal(overflowCheckout.status, 201);
    const overflowOrder = (await overflowCheckout.json()).order;
    const overflowPaid = await (await postStripe({
      id: 'evt_overflow_paid',
      type: 'checkout.session.completed',
      livemode: false,
      data: {
        object: {
          id: overflowOrder.providerSessionId,
          payment_status: 'paid',
          payment_intent: 'pi_overflow',
          amount_total: 2900,
          currency: 'usd',
          customer_email: 'overflow@example.com',
          client_reference_id: overflowOrder.id,
          metadata: { order_id: overflowOrder.id, sku: 'launch-kit' },
        },
      },
    })).json();
    assert.equal(overflowPaid.order.status, 'refunded');
    assert.equal(overflowPaid.entitlement, null);

    const checkout = await fetch(`${srv.baseUrl}/api/checkout/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sku: 'launch-kit', email: 'keep@example.com', idempotencyKey: 'idem_keep' }),
    });
    assert.equal(checkout.status, 201);
    const order = (await checkout.json()).order;
    const paid = await (await postStripe({
      id: 'evt_keep_paid',
      type: 'checkout.session.completed',
      livemode: false,
      data: {
        object: {
          id: order.providerSessionId,
          payment_status: 'paid',
          payment_intent: 'pi_keep',
          amount_total: 2900,
          currency: 'usd',
          customer_email: 'keep@example.com',
          client_reference_id: order.id,
          metadata: { order_id: order.id, sku: 'launch-kit' },
        },
      },
    })).json();
    assert.equal(paid.order.status, 'refunded');
    assert.equal(paid.entitlement, null);
    assert.equal(srv.app.store.state.pendingReversals['stripe:evt_keep'], undefined);
    assert.equal(Object.keys(srv.app.store.state.entitlements).length, 0);
  } finally {
    await srv.close();
  }
});
