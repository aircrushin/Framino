// @ts-check
import { formatUsd } from '../../commerce/catalog.mjs';
import { createArtifactStorage } from '../../commerce/artifact-storage.mjs';
import { buildUtmUrl, LAUNCH_CHANNEL_ASSETS } from '../../growth/launch-kit-assets.mjs';
import { buildBreadcrumbJsonLd, buildSeoMeta } from '../../growth/seo.mjs';
import { esc, renderLayout } from '../layout.mjs';

/**
 * @typedef {import('../../config.mjs').WebConfig} WebConfig
 * @typedef {import('../../commerce/store.mjs').CommerceStoreAdapter} CommerceStoreAdapter
 * @typedef {import('../../commerce/artifact-storage.mjs').ArtifactStorageAdapter} ArtifactStorageAdapter
 * @typedef {import('../../growth/analytics.mjs').FunnelAnalytics} FunnelAnalytics
 */

/**
 * Render the buyer account, entitlements, Ed25519 license, and private download portal (/account).
 * @param {{ config: WebConfig, store: CommerceStoreAdapter, artifactStorage?: ArtifactStorageAdapter, searchParams: URLSearchParams, signedInEmail: string | null }} params
 */
export async function renderAccountPage({ config, store, artifactStorage, searchParams, signedInEmail }) {
  const prefillEmail = (searchParams.get('email') ?? '').trim();
  const checkoutSuccess = searchParams.get('checkout') === 'success';
  const orderQuery = (searchParams.get('order') ?? '').trim();

  let contentHtml = '';

  if (!signedInEmail) {
    contentHtml = `
    <div style="max-width: 520px;">
      ${checkoutSuccess ? `<div class="notice-box is-mint" style="margin-bottom: 18px;">Checkout returned for order <code>${esc(orderQuery || 'pending')}</code>. Sign in with the buyer email below to inspect your server-verified entitlement and download link.</div>` : ''}
      <div class="tier-panel">
        <h2 style="font-size: 22px;">Sign in to buyer portal</h2>
        <p style="font-size: 14.5px; color: var(--ink-secondary);">
          Passwordless email verification protects private Launch Kit downloads and Ed25519 offline license certificates.
        </p>
        <form class="form-stack" data-auth-request-form>
          <div class="field-group">
            <label class="field-label" for="auth-email">Buyer email</label>
            <input class="field-input" id="auth-email" name="email" type="email" required autocomplete="email" placeholder="founder@yourproduct.dev" value="${esc(prefillEmail)}">
          </div>
          <button type="submit" class="btn btn-primary">Request 6-digit verification code</button>
        </form>
        <form class="form-stack" data-auth-verify-form hidden style="padding-top: 14px; border-top: 1px solid var(--hairline);">
          <input type="hidden" name="challengeId" value="">
          <div class="field-group">
            <label class="field-label" for="auth-code">Verification code</label>
            <input class="field-input mono" id="auth-code" name="code" type="text" inputmode="numeric" pattern="[0-9]{6}" required placeholder="123456">
          </div>
          <button type="submit" class="btn btn-primary">Verify and open account</button>
        </form>
        <div class="notice-box" data-auth-status hidden></div>
      </div>
    </div>`;
  } else {
    const orders = await store.listOrdersByEmail(signedInEmail);
    const entitlements = await store.listEntitlementsByEmail(signedInEmail);
    const storage = artifactStorage ?? createArtifactStorage(config);
    /** @type {Map<string, { available: boolean, reason: string, fileCount: number, storage: 'local' | 's3' }>} */
    const availabilityByRelease = new Map();
    const releasePairs = [];
    for (const ent of entitlements) {
      if (ent.status !== 'active') continue;
      const key = `${ent.sku}@${ent.purchasedVersion}`;
      if (!availabilityByRelease.has(key)) {
        availabilityByRelease.set(key, { available: false, reason: '', fileCount: 0, storage: storage.mode });
        releasePairs.push({ key, sku: ent.sku, version: ent.purchasedVersion });
      }
    }
    await Promise.all(releasePairs.map(async ({ key, sku, version }) => {
      const check = await storage.checkAvailability(sku, version).catch((err) => ({
        available: false,
        reason: err instanceof Error ? err.message : 'Private storage check failed.',
        fileCount: 0,
        storage: storage.mode,
      }));
      availabilityByRelease.set(key, check);
    }));

    const entitlementRows = entitlements.length === 0
      ? `<div class="notice-box">No active Launch Kit entitlements found for <strong>${esc(signedInEmail)}</strong> yet. Entitlements activate only after a verified payment webhook. <a href="/pricing" style="text-decoration: underline;">Go to Pricing</a>.</div>`
      : entitlements.map((ent) => {
        const active = ent.status === 'active';
        const artifactCheck = availabilityByRelease.get(`${ent.sku}@${ent.purchasedVersion}`) ?? {
          available: false,
          reason: 'Private storage availability was not checked.',
          fileCount: 0,
          storage: storage.mode,
        };
        return `
        <article class="tier-panel${active ? ' tier-panel-featured' : ''}" style="gap: 14px;">
          <div style="display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap;">
            <div>
              <h3 style="font-size: 20px;">Framino Launch Kit (v${esc(ent.purchasedVersion)})</h3>
              <div class="mono" style="font-size: 12.5px; color: var(--ink-muted); margin-top: 2px;">Entitlement ${esc(ent.id)} · License ${esc(ent.licenseId)} · Order ${esc(ent.orderId)}</div>
            </div>
            <span class="pill ${active ? 'pill-live' : 'pill-danger'}">${active ? 'Active · Perpetual offline' : `Revoked (${esc(ent.revokeReason ?? 'refunded')})`}</span>
          </div>
          <p style="font-size: 14.5px; color: var(--ink-secondary);">
            Entitled versions: <span class="mono">${esc(ent.entitledVersions.join(', '))}</span>. ${active ? 'You retain perpetual offline rights to build and render commercial videos with your purchased version.' : 'Server-side downloads are disabled because this order was refunded or disputed.'}
          </p>
          ${active ? `
          <div style="display: flex; gap: 10px; flex-wrap: wrap;">
            <button type="button" class="btn btn-primary" data-request-download data-sku="${esc(ent.sku)}" data-version="${esc(ent.purchasedVersion)}">Download private package (.tar.gz)</button>
            <a class="btn btn-secondary" href="/api/account/licenses/${encodeURIComponent(ent.licenseId)}" download="framino-license-${esc(ent.licenseId)}.json">Download offline license JSON</a>
          </div>` : ''}
          ${active && !artifactCheck.available ? `<div class="notice-box is-warn" style="font-size: 13.5px;"><strong>Private storage note:</strong> ${esc(artifactCheck.reason)} Your entitlement and signed Ed25519 license are active; configure <code>FRAMINO_PRIVATE_ARTIFACTS_DIR</code> or remote S3/R2 storage to serve the private archive.</div>` : ''}
        </article>`;
      }).join('');

    const orderRows = orders.length === 0
      ? '<tr><td colspan="6" style="color: var(--ink-muted);">No orders recorded for this email.</td></tr>'
      : orders.map((o) => `
        <tr>
          <td class="mono">${esc(o.id)}</td>
          <td>${esc(o.sku)} <span class="mono">v${esc(o.productVersion)}</span></td>
          <td class="mono">${formatUsd(o.amountCents)}</td>
          <td class="mono">${esc(o.provider)} (${esc(o.mode)})</td>
          <td><span class="pill ${o.status === 'paid' ? 'pill-live' : o.status === 'pending' ? 'pill-pending' : 'pill-danger'}">${esc(o.status)}</span></td>
          <td class="mono">${esc(o.createdAt.slice(0, 19).replace('T', ' '))} UTC</td>
        </tr>`).join('');

    contentHtml = `
    <div style="display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap; margin-bottom: 24px;">
      <div>
        <div class="mono" style="font-size: 12.5px; color: var(--ink-muted);">Signed in as</div>
        <strong style="font-size: 19px;">${esc(signedInEmail)}</strong>
      </div>
      <div style="display: flex; gap: 10px;">
        <a class="btn btn-secondary btn-sm" href="/pricing">Pricing</a>
        <button type="button" class="btn btn-secondary btn-sm" data-logout-btn>Sign out</button>
      </div>
    </div>

    <div class="notice-box" data-download-status hidden style="margin-bottom: 18px;"></div>

    <h2 style="font-size: 22px; margin-bottom: 14px;">Entitlements and offline licenses</h2>
    <div style="display: flex; flex-direction: column; gap: 16px; margin-bottom: 40px;">
      ${entitlementRows}
    </div>

    <h2 style="font-size: 22px; margin-bottom: 14px;">Order ledger</h2>
    <div class="data-table-wrap" style="margin-bottom: 40px;">
      <table class="data-table">
        <thead>
          <tr>
            <th>Order ID</th>
            <th>Product</th>
            <th>Amount</th>
            <th>Provider / Mode</th>
            <th>Status</th>
            <th>Created</th>
          </tr>
        </thead>
        <tbody>
          ${orderRows}
        </tbody>
      </table>
    </div>

    <h2 style="font-size: 20px; margin-bottom: 12px;">Offline Ed25519 license public key</h2>
    <p style="color: var(--ink-secondary); max-width: 64ch; margin-bottom: 12px;">
      Verify any downloaded <code>framino-license.json</code> locally without contacting Framino servers using this Ed25519 public key (fingerprint <code>${esc(config.licenseKeyFingerprint)}</code>).
    </p>
    <div class="code-panel">
      <div class="code-panel-head">
        <span>Ed25519 Public Key PEM</span>
        <button type="button" class="btn btn-outline-dark btn-sm" data-copy-text="${esc(config.licensePublicKeyPem)}">Copy PEM</button>
      </div>
      <pre><code>${esc(config.licensePublicKeyPem)}</code></pre>
    </div>`;
  }

  const bodyHtml = `
  <section class="page-header">
    <div class="container">
      <nav class="breadcrumbs" aria-label="Breadcrumb">
        <a href="/">Home</a> <span>/</span> <span aria-current="page">Account</span>
      </nav>
      <h1>Buyer account and private downloads</h1>
      <p>
        Inspect verified orders, issue short-lived signed download links for entitled Launch Kit versions, and export Ed25519 offline license certificates.
      </p>
    </div>
  </section>
  <section class="band" data-account-portal>
    <div class="container">
      ${contentHtml}
    </div>
  </section>
  `;

  const seo = buildSeoMeta({
    publicUrl: config.publicUrl,
    path: '/account',
    title: 'Buyer Account & Private Downloads | Framino',
    description: 'Sign in to access your verified Framino Launch Kit entitlements, private versioned archives, and offline Ed25519 license certificates.',
    robots: 'noindex,nofollow',
    ogImageSlug: 'pricing',
  });

  return renderLayout({ config, seo, currentPath: '/account', bodyHtml, signedInEmail });
}

/**
 * Render the transparent Sandbox Test Checkout page (/checkout/test).
 * Only available when FRAMINO_PAYMENT_MODE=test and FRAMINO_PAYMENT_PROVIDER=sandbox.
 * Never fakes payment success without running real signed webhook verification.
 * @param {{ config: WebConfig, store: CommerceStoreAdapter, sessionId: string, signedInEmail: string | null }} params
 */
export async function renderTestCheckoutPage({ config, store, sessionId, signedInEmail }) {
  const order = sessionId ? await store.findOrderByProviderSession(sessionId) : null;
  const entitlement = order ? await store.findEntitlementByOrder(order.id) : null;

  const bodyHtml = `
  <section class="page-header">
    <div class="container">
      <nav class="breadcrumbs" aria-label="Breadcrumb">
        <a href="/">Home</a> <span>/</span> <a href="/pricing">Pricing</a> <span>/</span> <span aria-current="page">Test checkout</span>
      </nav>
      <div style="margin-top: 12px;"><span class="pill pill-pending">TEST MODE SANDBOX · NO REAL CHARGE</span></div>
      <h1>Sandbox checkout verification</h1>
      <p>
        This local test checkout exercises Framino's exact server-side webhook signature check, idempotency ledger, and Ed25519 license minting. Returning to /account without a valid signed webhook grants zero access.
      </p>
    </div>
  </section>
  <section class="band">
    <div class="container" style="max-width: 720px;">
      ${!order ? `
        <div class="notice-box is-danger">No pending test checkout session matched <code>${esc(sessionId || '(empty)')}</code>. <a href="/pricing" style="text-decoration: underline;">Start a new test session from /pricing</a>.</div>
      ` : `
        <div class="tier-panel" data-test-checkout data-order-id="${esc(order.id)}">
          <div style="display: flex; justify-content: space-between; align-items: center; gap: 12px;">
            <h2 style="font-size: 22px;">Framino Launch Kit (v${esc(order.productVersion)})</h2>
            <span class="pill ${order.status === 'paid' ? 'pill-live' : 'pill-pending'}">${esc(order.status)}</span>
          </div>
          <ul class="spec-list" style="margin-top: 4px;">
            <li><span>Order ID</span><strong class="mono">${esc(order.id)}</strong></li>
            <li><span>Buyer email</span><strong>${esc(order.buyerEmail)}</strong></li>
            <li><span>Amount</span><strong class="mono">${formatUsd(order.amountCents)} USD (test mode)</strong></li>
            <li><span>Provider session</span><strong class="mono">${esc(order.providerSessionId)}</strong></li>
            <li><span>Entitlement</span><strong class="mono">${entitlement ? `${esc(entitlement.status)} (${esc(entitlement.licenseId)})` : 'Not granted yet (awaiting signed webhook)'}</strong></li>
          </ul>

          <div style="display: flex; flex-wrap: wrap; gap: 10px; padding-top: 10px;">
            <button type="button" class="btn btn-primary" data-sim-action="paid">Send signed paid webhook</button>
            <button type="button" class="btn btn-secondary" data-sim-action="bad_signature">Test tampered signature (401)</button>
            <button type="button" class="btn btn-secondary" data-sim-action="refund">Send signed refund webhook</button>
            <a class="btn btn-secondary" href="/pricing?checkout=cancelled&order=${encodeURIComponent(order.id)}">Cancel without paying</a>
          </div>
          <div class="notice-box" data-sim-output hidden></div>
        </div>
      `}
    </div>
  </section>
  `;

  const seo = buildSeoMeta({
    publicUrl: config.publicUrl,
    path: '/checkout/test',
    title: 'Sandbox Test Checkout | Framino',
    description: 'Test-mode checkout simulator verifying signed webhooks and server-side entitlements without charging real cards.',
    robots: 'noindex,nofollow',
    ogImageSlug: 'pricing',
  });

  return renderLayout({ config, seo, currentPath: '/pricing', bodyHtml, signedInEmail });
}

/**
 * Render the Growth & Launch Channel Assets hub (/launch).
 * @param {{ config: WebConfig, analytics: FunnelAnalytics, signedInEmail: string | null }} params
 */
export function renderLaunchHubPage({ config, analytics, signedInEmail }) {
  const funnel = analytics.getSummary();

  const assetCards = LAUNCH_CHANNEL_ASSETS.map((asset) => {
    const utmUrl = buildUtmUrl(config.publicUrl, asset);
    return `
    <article class="tier-panel" style="gap: 14px;">
      <div style="display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap;">
        <h2 style="font-size: 20px;">${esc(asset.channel)}</h2>
        <span class="pill pill-neutral mono">utm_source=${esc(asset.utmSource)}</span>
      </div>
      <div>
        <div style="font-weight: 600;">${esc(asset.title)}</div>
        <div style="font-size: 14.5px; color: var(--ink-secondary); margin-top: 4px;">${esc(asset.tagline)}</div>
      </div>
      <div class="cli-bar">
        <code>${esc(utmUrl)}</code>
        <button type="button" class="btn btn-mint btn-sm" data-copy-text="${esc(utmUrl)}" data-track="launch_asset_copy" data-track-label="utm-${esc(asset.id)}">Copy UTM URL</button>
      </div>
      <div class="code-panel">
        <div class="code-panel-head">
          <span>Launch copy draft</span>
          <button type="button" class="btn btn-outline-dark btn-sm" data-copy-text="${esc(asset.body)}" data-track="launch_asset_copy" data-track-label="copy-${esc(asset.id)}">Copy post</button>
        </div>
        <pre style="white-space: pre-wrap;"><code>${esc(asset.body)}</code></pre>
      </div>
      <ul class="check-list">
        ${asset.checklist.map((item) => `<li>${esc(item)}</li>`).join('')}
      </ul>
    </article>`;
  }).join('');

  const utmSourceRows = Object.entries(funnel.utm.bySource).length === 0
    ? '<tr><td colspan="2" style="color: var(--ink-muted);">No UTM sessions recorded yet. Open any UTM link above to verify attribution.</td></tr>'
    : Object.entries(funnel.utm.bySource)
      .map(([source, count]) => `<tr><td class="mono">${esc(source)}</td><td class="mono">${count}</td></tr>`)
      .join('');

  const bodyHtml = `
  <section class="page-header">
    <div class="container">
      <nav class="breadcrumbs" aria-label="Breadcrumb">
        <a href="/">Home</a> <span>/</span> <span aria-current="page">Launch assets</span>
      </nav>
      <h1>Launch channel kit and funnel telemetry</h1>
      <p>
        Channel-ready copy, pre-tagged UTM landing links, and first-party funnel metrics for Product Hunt, Hacker News, X, and Reddit. Grounded strictly in verified product capabilities.
      </p>
    </div>
  </section>

  <section class="band">
    <div class="container">
      <h2 style="margin-bottom: 18px;">First-party funnel snapshot (zero third-party trackers)</h2>
      <div class="data-table-wrap" style="margin-bottom: 28px;">
        <table class="data-table">
          <thead>
            <tr>
              <th>Funnel stage</th>
              <th>Count</th>
              <th>Stage conversion</th>
            </tr>
          </thead>
          <tbody>
            <tr><td>Page views</td><td class="mono">${funnel.funnels.freeInstall.pageViews}</td><td class="mono">100%</td></tr>
            <tr><td>Free install CLI copies</td><td class="mono">${funnel.funnels.freeInstall.installCommandCopies}</td><td class="mono">${funnel.funnels.freeInstall.conversionPct}% of page views</td></tr>
            <tr><td>Pricing page views</td><td class="mono">${funnel.funnels.launchKitPurchase.pricingViews}</td><td class="mono">Launch Kit funnel entry</td></tr>
            <tr><td>Checkout sessions started</td><td class="mono">${funnel.funnels.launchKitPurchase.checkoutStarts}</td><td class="mono">${funnel.funnels.launchKitPurchase.pricingToCheckoutPct}% of pricing views</td></tr>
            <tr><td>Verified paid checkouts</td><td class="mono">${funnel.funnels.launchKitPurchase.checkoutCompletes}</td><td class="mono">${funnel.funnels.launchKitPurchase.checkoutToPaidPct}% of checkouts</td></tr>
            <tr><td>Authenticated private downloads</td><td class="mono">${funnel.funnels.launchKitPurchase.privateDownloads}</td><td class="mono">Post-purchase fulfillment</td></tr>
          </tbody>
        </table>
      </div>
      <div class="data-table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>UTM source</th>
              <th>Attributed events</th>
            </tr>
          </thead>
          <tbody>
            ${utmSourceRows}
          </tbody>
        </table>
      </div>
    </div>
  </section>

  <section class="band band-mint">
    <div class="container">
      <h2 style="margin-bottom: 20px;">Channel launch drafts and checklists</h2>
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 22px;">
        ${assetCards}
      </div>
    </div>
  </section>
  `;

  const seo = buildSeoMeta({
    publicUrl: config.publicUrl,
    path: '/launch',
    title: 'Launch Channel Assets & UTM Funnel | Framino 2.0',
    description: 'Prepared Product Hunt, Hacker News, X, and Reddit launch copy, UTM campaign URLs, and first-party funnel metrics for Framino 2.0.',
    ogImageSlug: 'home',
    jsonLd: [
      buildBreadcrumbJsonLd(config.publicUrl, [
        { name: 'Home', path: '/' },
        { name: 'Launch assets', path: '/launch' },
      ]),
    ],
  });

  return renderLayout({ config, seo, currentPath: '/launch', bodyHtml, signedInEmail });
}
