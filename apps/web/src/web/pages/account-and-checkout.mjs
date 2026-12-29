// @ts-check
import { formatUsd } from '../../commerce/catalog.mjs';
import { createArtifactStorage } from '../../commerce/artifact-storage.mjs';
import { buildUtmUrl, LAUNCH_CHANNEL_ASSETS } from '../../growth/launch-kit-assets.mjs';
import { buildBreadcrumbJsonLd, buildSeoMeta } from '../../growth/seo.mjs';
import { DEFAULT_LOCALE, fmt, getMessages } from '../../i18n/index.mjs';
import { esc, renderLayout } from '../layout.mjs';

/**
 * @typedef {import('../../config.mjs').WebConfig} WebConfig
 * @typedef {import('../../commerce/store.mjs').CommerceStoreAdapter} CommerceStoreAdapter
 * @typedef {import('../../commerce/artifact-storage.mjs').ArtifactStorageAdapter} ArtifactStorageAdapter
 * @typedef {import('../../growth/analytics.mjs').FunnelAnalytics} FunnelAnalytics
 * @typedef {import('../../i18n/index.mjs').Locale} Locale
 */

/**
 * Render the buyer account, entitlements, Ed25519 license, and private download portal (/account).
 * @param {{ config: WebConfig, store: CommerceStoreAdapter, artifactStorage?: ArtifactStorageAdapter, searchParams: URLSearchParams, signedInEmail: string | null, locale?: Locale }} params
 */
export async function renderAccountPage({ config, store, artifactStorage, searchParams, signedInEmail, locale = DEFAULT_LOCALE }) {
  const m = getMessages(locale);
  const prefillEmail = (searchParams.get('email') ?? '').trim();
  const checkoutSuccess = searchParams.get('checkout') === 'success';
  const orderQuery = (searchParams.get('order') ?? '').trim();

  let contentHtml = '';

  if (!signedInEmail) {
    contentHtml = `
    <div style="max-width: 520px;">
      ${checkoutSuccess ? `<div class="notice-box is-mint" style="margin-bottom: 18px;">${esc(m.account.checkoutReturnedPrefix)} <code>${esc(orderQuery || m.account.pendingOrder)}</code>${esc(m.account.checkoutReturnedSuffix)}</div>` : ''}
      <div class="tier-panel">
        <h2 style="font-size: 22px;">${esc(m.account.signInHeading)}</h2>
        <p style="font-size: 14.5px; color: var(--ink-secondary);">
          ${esc(m.account.signInBody)}
        </p>
        <form class="form-stack" data-auth-request-form>
          <div class="field-group">
            <label class="field-label" for="auth-email">${esc(m.account.buyerEmailLabel)}</label>
            <input class="field-input" id="auth-email" name="email" type="email" required autocomplete="email" placeholder="${esc(m.pricing.emailPlaceholder)}" value="${esc(prefillEmail)}">
          </div>
          <button type="submit" class="btn btn-primary">${esc(m.account.requestCodeBtn)}</button>
        </form>
        <form class="form-stack" data-auth-verify-form hidden style="padding-top: 14px; border-top: 1px solid var(--hairline);">
          <input type="hidden" name="challengeId" value="">
          <div class="field-group">
            <label class="field-label" for="auth-code">${esc(m.account.codeLabel)}</label>
            <input class="field-input mono" id="auth-code" name="code" type="text" inputmode="numeric" pattern="[0-9]{6}" required placeholder="123456">
          </div>
          <button type="submit" class="btn btn-primary">${esc(m.account.verifyBtn)}</button>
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
      ? `<div class="notice-box">${esc(m.account.noEntitlementsPrefix)} <strong>${esc(signedInEmail)}</strong> ${esc(m.account.noEntitlementsSuffix)} <a href="/pricing" style="text-decoration: underline;">${esc(m.account.goToPricing)}</a>.</div>`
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
              <h3 style="font-size: 20px;">${esc(fmt(m.account.kitTitle, { version: ent.purchasedVersion }))}</h3>
              <div class="mono" style="font-size: 12.5px; color: var(--ink-muted); margin-top: 2px;">${esc(fmt(m.account.entitlementMeta, { id: ent.id, licenseId: ent.licenseId, orderId: ent.orderId }))}</div>
            </div>
            <span class="pill ${active ? 'pill-live' : 'pill-danger'}">${esc(active ? m.account.activePerpetualPill : fmt(m.account.revokedPill, { reason: ent.revokeReason ?? 'refunded' }))}</span>
          </div>
          <p style="font-size: 14.5px; color: var(--ink-secondary);">
            ${esc(m.account.entitledVersionsPrefix)} <span class="mono">${esc(ent.entitledVersions.join(', '))}</span>. ${esc(active ? m.account.activeRightsNote : m.account.revokedRightsNote)}
          </p>
          ${active ? `
          <div style="display: flex; gap: 10px; flex-wrap: wrap;">
            <button type="button" class="btn btn-primary" data-request-download data-sku="${esc(ent.sku)}" data-version="${esc(ent.purchasedVersion)}">${esc(m.account.downloadArchiveBtn)}</button>
            <a class="btn btn-secondary" href="/api/account/licenses/${encodeURIComponent(ent.licenseId)}" download="framino-license-${esc(ent.licenseId)}.json">${esc(m.account.downloadLicenseBtn)}</a>
          </div>` : ''}
          ${active && !artifactCheck.available ? `<div class="notice-box is-warn" style="font-size: 13.5px;"><strong>${esc(m.account.privateStorageNoteLabel)}</strong> ${esc(artifactCheck.reason)} ${esc(m.account.privateStorageNoteTail)}</div>` : ''}
        </article>`;
      }).join('');

    const orderRows = orders.length === 0
      ? `<tr><td colspan="6" style="color: var(--ink-muted);">${esc(m.account.noOrders)}</td></tr>`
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
        <div class="mono" style="font-size: 12.5px; color: var(--ink-muted);">${esc(m.account.signedInAs)}</div>
        <strong style="font-size: 19px;">${esc(signedInEmail)}</strong>
      </div>
      <div style="display: flex; gap: 10px;">
        <a class="btn btn-secondary btn-sm" href="/pricing">${esc(m.nav.pricing)}</a>
        <button type="button" class="btn btn-secondary btn-sm" data-logout-btn>${esc(m.account.signOutBtn)}</button>
      </div>
    </div>

    <div class="notice-box" data-download-status hidden style="margin-bottom: 18px;"></div>

    <h2 style="font-size: 22px; margin-bottom: 14px;">${esc(m.account.entitlementsHeading)}</h2>
    <div style="display: flex; flex-direction: column; gap: 16px; margin-bottom: 40px;">
      ${entitlementRows}
    </div>

    <h2 style="font-size: 22px; margin-bottom: 14px;">${esc(m.account.orderLedgerHeading)}</h2>
    <div class="surface-card table-card" style="margin-bottom: 40px;">
      <div class="data-table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>${esc(m.account.colOrderId)}</th>
              <th>${esc(m.account.colProduct)}</th>
              <th>${esc(m.account.colAmount)}</th>
              <th>${esc(m.account.colProviderMode)}</th>
              <th>${esc(m.account.colStatus)}</th>
              <th>${esc(m.account.colCreated)}</th>
            </tr>
          </thead>
          <tbody>
            ${orderRows}
          </tbody>
        </table>
      </div>
    </div>

    <h2 style="font-size: 20px; margin-bottom: 12px;">${esc(m.account.publicKeyHeading)}</h2>
    <p style="color: var(--ink-secondary); max-width: 64ch; margin-bottom: 12px;">
      ${esc(m.account.publicKeyLeadBefore)}<code>framino-license.json</code>${esc(m.account.publicKeyLeadMiddle)}<code>${esc(config.licenseKeyFingerprint)}</code>${esc(m.account.publicKeyLeadAfter)}
    </p>
    <div class="code-panel">
      <div class="code-panel-head">
        <span>${esc(m.account.publicKeyPanelTitle)}</span>
        <button type="button" class="btn btn-outline-dark btn-sm" data-copy-text="${esc(config.licensePublicKeyPem)}">${esc(m.account.copyPemBtn)}</button>
      </div>
      <pre><code>${esc(config.licensePublicKeyPem)}</code></pre>
    </div>`;
  }

  const bodyHtml = `
  <section class="page-header">
    <div class="container">
      <nav class="breadcrumbs" aria-label="${esc(m.common.breadcrumbAria)}">
        <a href="/">${esc(m.nav.home)}</a> <span>/</span> <span aria-current="page">${esc(m.nav.account)}</span>
      </nav>
      <h1>${esc(m.account.heading)}</h1>
      <p>
        ${esc(m.account.lead)}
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
    locale,
    title: m.account.seoTitle,
    description: m.account.seoDescription,
    robots: 'noindex,nofollow',
    ogImageSlug: 'pricing',
  });

  return renderLayout({ config, seo, currentPath: '/account', bodyHtml, signedInEmail, locale, searchParams });
}

/**
 * Render the transparent Sandbox Test Checkout page (/checkout/test).
 * Only available when FRAMINO_PAYMENT_MODE=test and FRAMINO_PAYMENT_PROVIDER=sandbox.
 * Never fakes payment success without running real signed webhook verification.
 * @param {{ config: WebConfig, store: CommerceStoreAdapter, sessionId: string, signedInEmail: string | null, locale?: Locale, searchParams?: URLSearchParams | null }} params
 */
export async function renderTestCheckoutPage({ config, store, sessionId, signedInEmail, locale = DEFAULT_LOCALE, searchParams = null }) {
  const m = getMessages(locale);
  const order = sessionId ? await store.findOrderByProviderSession(sessionId) : null;
  const entitlement = order ? await store.findEntitlementByOrder(order.id) : null;

  const bodyHtml = `
  <section class="page-header">
    <div class="container">
      <nav class="breadcrumbs" aria-label="${esc(m.common.breadcrumbAria)}">
        <a href="/">${esc(m.nav.home)}</a> <span>/</span> <a href="/pricing">${esc(m.nav.pricing)}</a> <span>/</span> <span aria-current="page">${esc(m.testCheckout.breadcrumb)}</span>
      </nav>
      <div style="margin-top: 12px;"><span class="pill pill-pending">${esc(m.testCheckout.pill)}</span></div>
      <h1>${esc(m.testCheckout.heading)}</h1>
      <p>
        ${esc(m.testCheckout.lead)}
      </p>
    </div>
  </section>
  <section class="band">
    <div class="container" style="max-width: 720px;">
      ${!order ? `
        <div class="notice-box is-danger">${esc(m.testCheckout.noSessionPrefix)} <code>${esc(sessionId || m.common.emptyValue)}</code>. <a href="/pricing" style="text-decoration: underline;">${esc(m.testCheckout.noSessionLink)}</a>.</div>
      ` : `
        <div class="tier-panel" data-test-checkout data-order-id="${esc(order.id)}">
          <div style="display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap;">
            <h2 style="font-size: 22px;">${esc(fmt(m.account.kitTitle, { version: order.productVersion }))}</h2>
            <span class="pill ${order.status === 'paid' ? 'pill-live' : 'pill-pending'}">${esc(order.status)}</span>
          </div>
          <ul class="spec-list" style="margin-top: 4px;">
            <li><span>${esc(m.testCheckout.orderIdLabel)}</span><strong class="mono">${esc(order.id)}</strong></li>
            <li><span>${esc(m.testCheckout.buyerEmailLabel)}</span><strong>${esc(order.buyerEmail)}</strong></li>
            <li><span>${esc(m.testCheckout.amountLabel)}</span><strong class="mono">${formatUsd(order.amountCents)} ${esc(m.testCheckout.amountTestSuffix)}</strong></li>
            <li><span>${esc(m.testCheckout.providerSessionLabel)}</span><strong class="mono">${esc(order.providerSessionId)}</strong></li>
            <li><span>${esc(m.testCheckout.entitlementLabel)}</span><strong class="mono">${entitlement ? `${esc(entitlement.status)} (${esc(entitlement.licenseId)})` : esc(m.testCheckout.entitlementPending)}</strong></li>
          </ul>

          <div style="display: flex; flex-wrap: wrap; gap: 10px; padding-top: 10px;">
            <button type="button" class="btn btn-primary" data-sim-action="paid">${esc(m.testCheckout.btnSendPaid)}</button>
            <button type="button" class="btn btn-secondary" data-sim-action="bad_signature">${esc(m.testCheckout.btnTestBadSig)}</button>
            <button type="button" class="btn btn-secondary" data-sim-action="refund">${esc(m.testCheckout.btnSendRefund)}</button>
            <a class="btn btn-secondary" href="/pricing?checkout=cancelled&order=${encodeURIComponent(order.id)}">${esc(m.testCheckout.btnCancel)}</a>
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
    locale,
    title: m.testCheckout.seoTitle,
    description: m.testCheckout.seoDescription,
    robots: 'noindex,nofollow',
    ogImageSlug: 'pricing',
  });

  return renderLayout({ config, seo, currentPath: '/checkout/test', bodyHtml, signedInEmail, locale, searchParams });
}

/**
 * Render the Growth & Launch Channel Assets hub (/launch).
 * @param {{ config: WebConfig, analytics: FunnelAnalytics, signedInEmail: string | null, locale?: Locale, searchParams?: URLSearchParams | null }} params
 */
export function renderLaunchHubPage({ config, analytics, signedInEmail, locale = DEFAULT_LOCALE, searchParams = null }) {
  const m = getMessages(locale);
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
        <button type="button" class="btn btn-mint btn-sm" data-copy-text="${esc(utmUrl)}" data-track="launch_asset_copy" data-track-label="utm-${esc(asset.id)}">${esc(m.launch.copyUtmBtn)}</button>
      </div>
      <div class="code-panel">
        <div class="code-panel-head">
          <span>${esc(m.launch.launchCopyDraft)}</span>
          <button type="button" class="btn btn-outline-dark btn-sm" data-copy-text="${esc(asset.body)}" data-track="launch_asset_copy" data-track-label="copy-${esc(asset.id)}">${esc(m.launch.copyPostBtn)}</button>
        </div>
        <pre style="white-space: pre-wrap;"><code>${esc(asset.body)}</code></pre>
      </div>
      <ul class="check-list">
        ${asset.checklist.map((item) => `<li>${esc(item)}</li>`).join('')}
      </ul>
    </article>`;
  }).join('');

  const utmSourceRows = Object.entries(funnel.utm.bySource).length === 0
    ? `<tr><td colspan="2" style="color: var(--ink-muted);">${esc(m.launch.noUtmSessions)}</td></tr>`
    : Object.entries(funnel.utm.bySource)
      .map(([source, count]) => `<tr><td class="mono">${esc(source)}</td><td class="mono">${count}</td></tr>`)
      .join('');

  const bodyHtml = `
  <section class="page-header">
    <div class="container">
      <nav class="breadcrumbs" aria-label="${esc(m.common.breadcrumbAria)}">
        <a href="/">${esc(m.nav.home)}</a> <span>/</span> <span aria-current="page">${esc(m.launch.breadcrumb)}</span>
      </nav>
      <h1>${esc(m.launch.heading)}</h1>
      <p>
        ${esc(m.launch.lead)}
      </p>
    </div>
  </section>

  <section class="band">
    <div class="container">
      <h2 style="margin-bottom: 18px;">${esc(m.launch.funnelHeading)}</h2>
      <div class="surface-card table-card" style="margin-bottom: 24px;">
        <div class="data-table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>${esc(m.launch.colFunnelStage)}</th>
                <th>${esc(m.launch.colCount)}</th>
                <th>${esc(m.launch.colConversion)}</th>
              </tr>
            </thead>
            <tbody>
              <tr><td>${esc(m.launch.stagePageViews)}</td><td class="mono">${funnel.funnels.freeInstall.pageViews}</td><td class="mono">100%</td></tr>
              <tr><td>${esc(m.launch.stageFreeCopies)}</td><td class="mono">${funnel.funnels.freeInstall.installCommandCopies}</td><td class="mono">${esc(fmt(m.launch.pctOfPageViews, { pct: funnel.funnels.freeInstall.conversionPct }))}</td></tr>
              <tr><td>${esc(m.launch.stagePricingViews)}</td><td class="mono">${funnel.funnels.launchKitPurchase.pricingViews}</td><td class="mono">${esc(m.launch.stagePricingNote)}</td></tr>
              <tr><td>${esc(m.launch.stageCheckoutStarts)}</td><td class="mono">${funnel.funnels.launchKitPurchase.checkoutStarts}</td><td class="mono">${esc(fmt(m.launch.pctOfPricingViews, { pct: funnel.funnels.launchKitPurchase.pricingToCheckoutPct }))}</td></tr>
              <tr><td>${esc(m.launch.stagePaidCheckouts)}</td><td class="mono">${funnel.funnels.launchKitPurchase.checkoutCompletes}</td><td class="mono">${esc(fmt(m.launch.pctOfCheckouts, { pct: funnel.funnels.launchKitPurchase.checkoutToPaidPct }))}</td></tr>
              <tr><td>${esc(m.launch.stagePrivateDownloads)}</td><td class="mono">${funnel.funnels.launchKitPurchase.privateDownloads}</td><td class="mono">${esc(m.launch.stageDownloadsNote)}</td></tr>
            </tbody>
          </table>
        </div>
      </div>
      <div class="surface-card table-card">
        <div class="data-table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>${esc(m.launch.colUtmSource)}</th>
                <th>${esc(m.launch.colAttributedEvents)}</th>
              </tr>
            </thead>
            <tbody>
              ${utmSourceRows}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  </section>

  <section class="band band-mint">
    <div class="container">
      <h2 style="margin-bottom: 20px;">${esc(m.launch.draftsHeading)}</h2>
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 22px;">
        ${assetCards}
      </div>
    </div>
  </section>
  `;

  const seo = buildSeoMeta({
    publicUrl: config.publicUrl,
    path: '/launch',
    locale,
    title: m.launch.seoTitle,
    description: m.launch.seoDescription,
    ogImageSlug: 'home',
    jsonLd: [
      buildBreadcrumbJsonLd(config.publicUrl, [
        { name: m.nav.home, path: '/' },
        { name: m.launch.breadcrumb, path: '/launch' },
      ]),
    ],
  });

  return renderLayout({ config, seo, currentPath: '/launch', bodyHtml, signedInEmail, locale, searchParams });
}
