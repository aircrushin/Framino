// @ts-check
import { DEFERRED_ROADMAP, formatUsd, PRODUCTS } from '../../commerce/catalog.mjs';
import { buildBreadcrumbJsonLd, buildSeoMeta } from '../../growth/seo.mjs';
import { DEFAULT_LOCALE, fmt, getMessages } from '../../i18n/index.mjs';
import { esc, renderLayout } from '../layout.mjs';

/**
 * @typedef {import('../../config.mjs').WebConfig} WebConfig
 * @typedef {import('../../i18n/index.mjs').Locale} Locale
 */

/** @param {{ config: WebConfig, searchParams: URLSearchParams, signedInEmail?: string | null, locale?: Locale }} params */
export function renderPricingPage({ config, searchParams, signedInEmail = null, locale = DEFAULT_LOCALE }) {
  const m = getMessages(locale);
  const kitSku = PRODUCTS['launch-kit'];
  const freeCopy = m.products.free;
  const kitCopy = m.products.launchKit;
  const cancelled = searchParams.get('checkout') === 'cancelled';

  let modeNoticeClass = 'is-warn';
  let modeNoticeText = m.pricing.modeDisabledText;
  if (config.paymentMode === 'test') {
    modeNoticeClass = 'is-mint';
    modeNoticeText = fmt(m.pricing.modeTestText, { provider: config.paymentProvider });
  } else if (config.paymentMode === 'live') {
    modeNoticeClass = 'is-mint';
    modeNoticeText = fmt(m.pricing.modeLiveText, { provider: config.paymentProvider, version: kitSku.currentVersion });
  }

  const checkoutBtnText = config.paymentMode === 'test'
    ? fmt(m.pricing.btnTestCheckout, { price: formatUsd(kitSku.priceCents) })
    : config.paymentMode === 'live'
      ? fmt(m.pricing.btnLiveCheckout, { price: formatUsd(kitSku.priceCents) })
      : m.pricing.btnDisabledCheckout;

  const comparisonRowsHtml = m.pricing.comparisonRows.map((row) => `
    <tr>
      <td style="font-weight: 500; color: var(--ink);">${esc(row.capability)}</td>
      <td>${esc(row.free)}</td>
      <td style="color: var(--ink); font-weight: 500;">${esc(fmt(row.kit, { version: kitSku.currentVersion }))}</td>
    </tr>`).join('');

  const faqHtml = m.pricing.faqs.map((item) => `
    <article class="faq-item">
      <h3>${esc(item.q)}</h3>
      <p>${esc(item.a)}</p>
    </article>`).join('');

  const deferredRowsHtml = DEFERRED_ROADMAP.map((item) => {
    const defCopy = /** @type {Record<string, { name: string, plannedPrice: string, note: string }>} */ (m.products.deferred)[item.id];
    return `
    <tr>
      <td><strong>${esc(defCopy?.name ?? item.name)}</strong></td>
      <td class="mono">${esc(defCopy?.plannedPrice ?? item.plannedPrice)}</td>
      <td><span class="pill pill-pending">${esc(m.pricing.notForSalePill)}</span></td>
      <td>${esc(defCopy?.note ?? item.note)}</td>
    </tr>`;
  }).join('');

  const bodyHtml = `
  <section class="page-header page-header-centered">
    <div class="container">
      <nav class="breadcrumbs" aria-label="${esc(m.common.breadcrumbAria)}">
        <a href="/">${esc(m.nav.home)}</a> <span>/</span> <span aria-current="page">${esc(m.nav.pricing)}</span>
      </nav>
      <h1>${esc(m.pricing.heading)}</h1>
      <p>
        ${esc(m.pricing.lead)}
      </p>
    </div>
  </section>

  <section class="band" style="padding-top: 36px;">
    <div class="container">
      ${cancelled ? `<div class="notice-box is-warn" style="margin-bottom: 16px;">${esc(m.pricing.cancelledPrefix)} <a href="/account" style="text-decoration: underline;">${esc(m.pricing.cancelledLink)}</a>.</div>` : ''}
      <div class="notice-box ${modeNoticeClass}" style="margin-bottom: 32px;">
        <strong>${esc(fmt(m.pricing.modeNoticeLabel, { mode: config.paymentMode, provider: config.paymentProvider }))}</strong> ${esc(modeNoticeText)}
      </div>

      <div class="pricing-grid">
        <article class="tier-panel">
          <div class="tier-panel-head">
            <h2 style="font-size: 22px;">${esc(freeCopy.name)}</h2>
            <span class="pill pill-live">${esc(m.pricing.mitLicensePill)}</span>
          </div>
          <div class="tier-price">$0<span class="tier-price-note">${esc(m.pricing.noAccountRequired)}</span></div>
          <p class="tier-tagline">${esc(freeCopy.tagline)}</p>
          <ul class="check-list">
            ${freeCopy.highlights.map((h) => `<li>${esc(h)}</li>`).join('')}
          </ul>
          <p class="tier-rights-note">${esc(freeCopy.rightsSummary)}</p>
          <div class="tier-panel-actions">
            <a class="btn btn-secondary" href="/docs#quickstart">${esc(m.pricing.installLocallyBtn)}</a>
            <a class="btn btn-secondary" href="/skills?access=free">${esc(m.pricing.preview5FreeBtn)}</a>
          </div>
        </article>

        <article class="tier-panel tier-panel-obsidian">
          <div class="tier-obsidian-cap">${esc(m.pricing.oneTimeUsdNote)}</div>
          <div class="tier-panel-inner">
            <div class="tier-panel-head">
              <h2 style="font-size: 22px;">${esc(kitCopy.name)}</h2>
              <span class="pill pill-mint-dark">${esc(fmt(m.pricing.versionOneTimePill, { version: kitSku.currentVersion }))}</span>
            </div>
            <div class="tier-price">${formatUsd(kitSku.priceCents)}<span class="tier-price-note">${esc(m.pricing.oneTimeUsdNote)}</span></div>
            <p class="tier-tagline">${esc(kitCopy.tagline)}</p>
            <ul class="check-list">
              ${kitCopy.highlights.map((h) => `<li>${esc(h)}</li>`).join('')}
            </ul>
            <p class="tier-rights-note">${esc(kitCopy.rightsSummary)}</p>

            <form class="form-stack tier-checkout-form" data-checkout-form>
              <div class="field-group">
                <label class="field-label" for="checkout-email">${esc(m.pricing.emailLabel)}</label>
                <input class="field-input field-input-dark" id="checkout-email" name="email" type="email" required autocomplete="email" placeholder="${esc(m.pricing.emailPlaceholder)}" value="${esc(signedInEmail ?? '')}">
              </div>
              <button type="submit" class="btn btn-on-dark"${config.paymentMode === 'disabled' ? ' disabled' : ''}>
                ${esc(checkoutBtnText)}
              </button>
              <div class="notice-box" data-checkout-status hidden></div>
              <p class="tier-webhook-note">
                ${esc(m.pricing.webhookFootnote)} <a href="/account" style="text-decoration: underline;">${esc(m.pricing.signInAtAccount)}</a>.
              </p>
            </form>
          </div>
        </article>
      </div>
    </div>
  </section>

  <section class="band band-subtle">
    <div class="container">
      <div class="section-head">
        <div>
          <h2>${esc(m.pricing.tableHeading)}</h2>
        </div>
      </div>
      <div class="surface-card table-card">
        <div class="data-table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>${esc(m.pricing.colCapability)}</th>
                <th>${esc(m.pricing.colFree)}</th>
                <th>${esc(m.pricing.colKit)}</th>
              </tr>
            </thead>
            <tbody>
              ${comparisonRowsHtml}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  </section>

  <section class="band">
    <div class="container">
      <div class="section-head">
        <div>
          <h2>${esc(m.pricing.faqHeading)}</h2>
        </div>
      </div>
      <div class="faq-grid">
        ${faqHtml}
      </div>
    </div>
  </section>

  <section class="band band-subtle">
    <div class="container">
      <div class="section-head">
        <div>
          <h2>${esc(m.pricing.deferredHeading)}</h2>
          <p class="section-sub">
            ${esc(m.pricing.deferredSub)}
          </p>
        </div>
      </div>
      <div class="surface-card table-card">
        <div class="data-table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>${esc(m.pricing.colDeferredScope)}</th>
                <th>${esc(m.pricing.colPlannedModel)}</th>
                <th>${esc(m.pricing.colStatus)}</th>
                <th>${esc(m.pricing.colBoundaryNote)}</th>
              </tr>
            </thead>
            <tbody>
              ${deferredRowsHtml}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  </section>
  `;

  const seo = buildSeoMeta({
    publicUrl: config.publicUrl,
    path: '/pricing',
    locale,
    title: m.pricing.seoTitle,
    description: m.pricing.seoDescription,
    ogImageSlug: 'pricing',
    jsonLd: [
      buildBreadcrumbJsonLd(config.publicUrl, [
        { name: m.nav.home, path: '/' },
        { name: m.nav.pricing, path: '/pricing' },
      ]),
      {
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: kitCopy.name,
        description: kitCopy.tagline,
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

  return renderLayout({ config, seo, currentPath: '/pricing', bodyHtml, signedInEmail, locale, searchParams });
}
