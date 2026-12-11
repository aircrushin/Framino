// @ts-check
import { DEFERRED_ROADMAP, formatUsd, PRODUCTS } from '../../commerce/catalog.mjs';
import { buildBreadcrumbJsonLd, buildSeoMeta } from '../../growth/seo.mjs';
import { esc, renderLayout } from '../layout.mjs';

/**
 * @typedef {import('../../config.mjs').WebConfig} WebConfig
 */

/** @param {{ config: WebConfig, searchParams: URLSearchParams, signedInEmail?: string | null }} params */
export function renderPricingPage({ config, searchParams, signedInEmail = null }) {
  const freeSku = PRODUCTS.free;
  const kitSku = PRODUCTS['launch-kit'];
  const cancelled = searchParams.get('checkout') === 'cancelled';

  let modeNoticeClass = 'is-warn';
  let modeNoticeText = 'Checkout is currently disabled until a verified payment provider is configured. Free open-source components and local Studio are available now.';
  if (config.paymentMode === 'test') {
    modeNoticeClass = 'is-mint';
    modeNoticeText = `Checkout is running in verified test mode (${config.paymentProvider}). Completing test checkout triggers a real signed webhook and mints a test-mode Ed25519 offline license without charging a real card.`;
  } else if (config.paymentMode === 'live') {
    modeNoticeClass = 'is-mint';
    modeNoticeText = `Live checkout is active via ${config.paymentProvider}. One-time $29 purchase grants server-verified access and an Ed25519 offline license certificate for Launch Kit v${kitSku.currentVersion}.`;
  }

  const deferredRowsHtml = DEFERRED_ROADMAP.map((item) => `
    <tr>
      <td><strong>${esc(item.name)}</strong></td>
      <td class="mono">${esc(item.plannedPrice)}</td>
      <td><span class="pill pill-pending">Not for sale</span></td>
      <td>${esc(item.note)}</td>
    </tr>`).join('');

  const bodyHtml = `
  <section class="page-header">
    <div class="container">
      <nav class="breadcrumbs" aria-label="Breadcrumb">
        <a href="/">Home</a> <span>/</span> <span aria-current="page">Pricing</span>
      </nav>
      <h1>Two tiers. One-time purchase. Offline rights included.</h1>
      <p>
        Start with the MIT-licensed Free toolkit on your machine. Upgrade once to Launch Kit ($29) when you want all 30 motion components, 5 launch templates, and commercial output rights.
      </p>
    </div>
  </section>

  <section class="band" style="padding-top: 36px;">
    <div class="container">
      ${cancelled ? `<div class="notice-box is-warn" style="margin-bottom: 18px;">You returned from checkout. This page does not confirm payment or entitlement state. <a href="/account" style="text-decoration: underline;">Check the order in your account</a>.</div>` : ''}
      <div class="notice-box ${modeNoticeClass}" style="margin-bottom: 28px;">
        <strong>Commerce runtime mode (${esc(config.paymentMode)} / ${esc(config.paymentProvider)}):</strong> ${esc(modeNoticeText)}
      </div>

      <div class="pricing-grid">
        <article class="tier-panel">
          <div style="display: flex; justify-content: space-between; align-items: center; gap: 10px;">
            <h2 style="font-size: 22px;">${esc(freeSku.name)}</h2>
            <span class="pill pill-live">MIT License</span>
          </div>
          <div class="tier-price">$0<span class="tier-price-note">no account required</span></div>
          <p style="color: var(--ink-secondary);">${esc(freeSku.tagline)}</p>
          <ul class="check-list">
            ${freeSku.highlights.map((h) => `<li>${esc(h)}</li>`).join('')}
          </ul>
          <p style="font-size: 13.5px; color: var(--ink-muted); padding-top: 8px; border-top: 1px solid var(--hairline);">${esc(freeSku.rightsSummary)}</p>
          <div style="margin-top: auto; padding-top: 8px; display: flex; gap: 10px; flex-wrap: wrap;">
            <a class="btn btn-secondary" href="/docs#quickstart">Install locally</a>
            <a class="btn btn-secondary" href="/skills?access=free">Preview 5 free components</a>
          </div>
        </article>

        <article class="tier-panel tier-panel-featured">
          <div style="display: flex; justify-content: space-between; align-items: center; gap: 10px;">
            <h2 style="font-size: 22px;">${esc(kitSku.name)}</h2>
            <span class="pill pill-paid">v${esc(kitSku.currentVersion)} · One-time</span>
          </div>
          <div class="tier-price">${formatUsd(kitSku.priceCents)}<span class="tier-price-note">one-time USD · perpetual offline</span></div>
          <p style="color: var(--ink-secondary);">${esc(kitSku.tagline)}</p>
          <ul class="check-list">
            ${kitSku.highlights.map((h) => `<li>${esc(h)}</li>`).join('')}
          </ul>
          <p style="font-size: 13.5px; color: var(--ink-muted); padding-top: 8px; border-top: 1px solid var(--hairline);">${esc(kitSku.rightsSummary)}</p>

          <form class="form-stack" style="margin-top: auto; padding-top: 12px; border-top: 1px solid var(--hairline);" data-checkout-form>
            <div class="field-group">
              <label class="field-label" for="checkout-email">License holder email</label>
              <input class="field-input" id="checkout-email" name="email" type="email" required autocomplete="email" placeholder="founder@yourproduct.dev" value="${esc(signedInEmail ?? '')}">
            </div>
            <button type="submit" class="btn btn-primary"${config.paymentMode === 'disabled' ? ' disabled' : ''}>
              ${config.paymentMode === 'test' ? `Start test checkout (${formatUsd(kitSku.priceCents)})` : config.paymentMode === 'live' ? `Buy Launch Kit · ${formatUsd(kitSku.priceCents)}` : 'Checkout disabled until provider configured'}
            </button>
            <div class="notice-box" data-checkout-status hidden></div>
            <p style="font-size: 12.5px; color: var(--ink-muted);">
              Entitlements are minted exclusively after server-side webhook signature verification. Already purchased? <a href="/account" style="text-decoration: underline;">Sign in at /account</a>.
            </p>
          </form>
        </article>
      </div>
    </div>
  </section>

  <section class="band">
    <div class="container">
      <h2 style="margin-bottom: 16px;">Entitlement and offline rights specification</h2>
      <div class="data-table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Capability</th>
              <th>Framino Free ($0)</th>
              <th>Launch Kit ($29 one-time)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Native motion components</td>
              <td>5 components (MIT open source)</td>
              <td>30 original components across 6 categories</td>
            </tr>
            <tr>
              <td>Complete launch video templates</td>
              <td>1 template (30s, 6 scenes, 16:9 &amp; 9:16)</td>
              <td>5 complete templates (16:9 &amp; 9:16)</td>
            </tr>
            <tr>
              <td>Framino Studio &amp; local 1080p MP4 render</td>
              <td>Included</td>
              <td>Included</td>
            </tr>
            <tr>
              <td>Commercial video output rights</td>
              <td>MIT core code</td>
              <td>Commercial product &amp; client launch films permitted</td>
            </tr>
            <tr>
              <td>Offline version guarantee</td>
              <td>Local open-source repo</td>
              <td>Perpetual offline use of v${esc(kitSku.currentVersion)} with Ed25519 signed license</td>
            </tr>
            <tr>
              <td>Private artifact delivery</td>
              <td>Public GitHub skill install</td>
              <td>Short-lived signed tar.gz download + SHA-256 checksums</td>
            </tr>
            <tr>
              <td>Paid AI video generation models</td>
              <td>Optional BYOK (your own API key &amp; budget gate)</td>
              <td>Optional BYOK (your own API key &amp; budget gate)</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </section>

  <section class="band band-mint">
    <div class="container">
      <h2 style="margin-bottom: 10px;">Explicitly deferred (not open for purchase)</h2>
      <p style="color: var(--ink-secondary); max-width: 64ch; margin-bottom: 20px;">
        Per the Framino 2.0 execution contract, these products are deferred until Launch Kit ships through all ten release gates. None can be added to checkout.
      </p>
      <div class="data-table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Deferred scope</th>
              <th>Planned model</th>
              <th>Status</th>
              <th>Boundary note</th>
            </tr>
          </thead>
          <tbody>
            ${deferredRowsHtml}
          </tbody>
        </table>
      </div>
    </div>
  </section>
  `;

  const seo = buildSeoMeta({
    publicUrl: config.publicUrl,
    path: '/pricing',
    title: 'Pricing: Free & $29 Launch Kit | Framino',
    description: 'Framino Free ($0, MIT) and Framino Launch Kit ($29 one-time). 30 motion components, 5 templates, commercial output rights, and perpetual offline use for your purchased version.',
    ogImageSlug: 'pricing',
    jsonLd: [
      buildBreadcrumbJsonLd(config.publicUrl, [
        { name: 'Home', path: '/' },
        { name: 'Pricing', path: '/pricing' },
      ]),
      {
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: kitSku.name,
        description: kitSku.tagline,
        sku: kitSku.id,
        offers: {
          '@type': 'Offer',
          priceCurrency: 'USD',
          price: '29.00',
          availability: config.paymentMode === 'live' ? 'https://schema.org/InStock' : 'https://schema.org/PreOrder',
          url: `${config.publicUrl}/pricing`,
        },
      },
    ],
  });

  return renderLayout({ config, seo, currentPath: '/pricing', bodyHtml, signedInEmail });
}
