// @ts-check
import { CATEGORY_LABELS, getAllCatalogEntries, getCatalogStats } from '../../catalog/skills-catalog.mjs';
import { getShowcaseSummary } from '../../catalog/showcase.mjs';
import { formatUsd, PRODUCTS } from '../../commerce/catalog.mjs';
import { buildSeoMeta, buildSoftwareJsonLd } from '../../growth/seo.mjs';
import {
  DEFAULT_LOCALE,
  fmt,
  getCategoryLabel,
  getComponentCopy,
  getMessages,
} from '../../i18n/index.mjs';
import { esc, renderLayout } from '../layout.mjs';

/**
 * @typedef {import('../../config.mjs').WebConfig} WebConfig
 * @typedef {import('../../i18n/index.mjs').Locale} Locale
 */

const CHAPTERS = Object.freeze([
  { tc: '00:00', sec: 0, key: /** @type {const} */ ('brandReveal') },
  { tc: '00:04', sec: 4, key: /** @type {const} */ ('titleReveal') },
  { tc: '00:08', sec: 8, key: /** @type {const} */ ('productBrowser') },
  { tc: '00:15', sec: 15, key: /** @type {const} */ ('metricCount') },
  { tc: '00:20', sec: 20, key: /** @type {const} */ ('editableScenes') },
  { tc: '00:25', sec: 25, key: /** @type {const} */ ('closingCta') },
]);

/** @param {{ config: WebConfig, signedInEmail?: string | null, locale?: Locale, searchParams?: URLSearchParams | null }} params */
export function renderHomePage({ config, signedInEmail = null, locale = DEFAULT_LOCALE, searchParams = null }) {
  const m = getMessages(locale);
  const showcase = getShowcaseSummary();
  const wideFilm = showcase.entries.find((e) => e.id === 'framino-launch-16x9') ?? showcase.published[0];
  const tallFilm = showcase.entries.find((e) => e.id === 'framino-vertical-9x16') ?? showcase.published[1];
  const catalogStats = getCatalogStats();
  const freeComponents = getAllCatalogEntries().filter((e) => e.access === 'free' && e.availability === 'live');
  const defaultComponent = freeComponents.find((c) => c.slug === 'title-reveal') ?? freeComponents[0];

  const wideMeta = wideFilm?.verifiedMedia
    ? `${wideFilm.verifiedMedia.width}x${wideFilm.verifiedMedia.height} · ${wideFilm.verifiedMedia.fps} fps · ${wideFilm.verifiedMedia.durationSec.toFixed(1)}s · ${m.home.screeningMetaSuffix}`
    : '1920x1080 · 24 fps · 30.0s · H.264';
  const tallMeta = tallFilm?.verifiedMedia
    ? `${tallFilm.verifiedMedia.width}x${tallFilm.verifiedMedia.height} · ${tallFilm.verifiedMedia.fps} fps · ${tallFilm.verifiedMedia.durationSec.toFixed(1)}s · ${m.home.screeningMetaSuffix}`
    : '1080x1920 · 24 fps · 30.0s · H.264';

  const quickStartCmd = 'node skills/framino-launch/launch.mjs create ./my-launch --product Framino --ratio 16:9';

  const chapterButtonsHtml = CHAPTERS.map((ch, idx) => `
    <button type="button" class="chapter-btn${idx === 0 ? ' is-active' : ''}" data-chapter-time="${ch.sec}">
      <span class="chapter-tc">${ch.tc}</span>
      <span class="chapter-label">${esc(m.home.chapters[ch.key])}</span>
    </button>`).join('');

  const componentTabRows = freeComponents.map((comp) => {
    const compCopy = getComponentCopy(comp.slug, locale);
    return `
    <button type="button" class="component-tab-row${comp.slug === defaultComponent.slug ? ' is-active' : ''}" data-select-component="${esc(comp.slug)}" data-component-duration="${comp.duration}">
      <div>
        <div style="font-weight: 600; font-size: 15px;">${esc(compCopy?.name ?? comp.name)}</div>
        <div class="mono" style="font-size: 12px; color: var(--ink-muted);">${esc(comp.slug)} · ${comp.duration}s</div>
      </div>
      <span class="pill pill-live">${esc(fmt(m.home.freeVersionPill, { version: comp.version }))}</span>
    </button>`;
  }).join('');

  const categoryCells = Object.keys(CATEGORY_LABELS).map((key) => `
    <a class="category-cell" href="/skills?category=${encodeURIComponent(key)}">
      <span class="category-cell-count">${catalogStats.byCategory[key] ?? 0}</span>
      <span class="category-cell-name">${esc(getCategoryLabel(key, locale))}</span>
    </a>`).join('');

  const kitProduct = PRODUCTS['launch-kit'];
  const freeCopy = m.products.free;
  const kitCopy = m.products.launchKit;

  const bodyHtml = `
  <section class="hero-section">
    <div class="container">
      <div class="hero-header">
        <div>
          <p class="hero-positioning">${esc(m.home.positioning)}</p>
          <h1 class="hero-title">${esc(m.home.heroTitle)}</h1>
        </div>
        <div class="hero-aside">
          <p class="hero-lead">
            ${esc(m.home.heroLead)}
          </p>
          <div class="hero-actions">
            <a class="btn btn-primary" href="/pricing">${esc(fmt(m.home.ctaGetLaunchKit, { price: formatUsd(kitProduct.priceCents) }))}</a>
            <a class="btn btn-secondary" href="/docs#quickstart">${esc(m.home.ctaStartFree)}</a>
            <a class="nav-link" href="/showcase">${esc(fmt(m.home.ctaWatchShowcase, { count: showcase.publishedCount }))}</a>
          </div>
          <div class="cli-bar">
            <code>${esc(quickStartCmd)}</code>
            <button type="button" class="btn btn-mint btn-sm" data-copy-text="${esc(quickStartCmd)}" data-track="free_install_copy" data-track-label="home-hero">${esc(m.common.copy)}</button>
          </div>
        </div>
      </div>

      <div class="screening-stage" data-screening-stage>
        <div class="screening-topbar">
          <div class="screening-title-group">
            <span class="screening-dot" aria-hidden="true"></span>
            <span class="screening-name">${esc(m.home.screeningTitle)}</span>
            <span class="screening-meta" data-screening-meta>${esc(wideMeta)}</span>
          </div>
          <div class="ratio-switch" role="group" aria-label="${esc(m.home.ratioAria)}">
            <button type="button" class="ratio-btn" aria-pressed="true"
              data-ratio-option="16:9"
              data-video-id="framino-launch-16x9"
              data-src="${esc(wideFilm?.videoPath ?? '')}"
              data-poster="${esc(wideFilm?.posterPath ?? '')}"
              data-meta="${esc(wideMeta)}"
              data-cmd="${esc(wideFilm?.reproducibleCommand ?? quickStartCmd)}">${esc(m.home.ratio16x9)}</button>
            <button type="button" class="ratio-btn" aria-pressed="false"
              data-ratio-option="9:16"
              data-video-id="framino-vertical-9x16"
              data-src="${esc(tallFilm?.videoPath ?? '')}"
              data-poster="${esc(tallFilm?.posterPath ?? '')}"
              data-meta="${esc(tallMeta)}"
              data-cmd="${esc(tallFilm?.reproducibleCommand ?? quickStartCmd)}">${esc(m.home.ratio9x16)}</button>
          </div>
        </div>
        <div class="screening-viewport">
          <div class="screening-video-frame" data-video-frame>
            ${wideFilm?.status === 'published' && wideFilm.videoPath ? `<video controls playsinline preload="metadata"
              data-video-id="framino-launch-16x9"
              src="${esc(wideFilm.videoPath)}"
              poster="${esc(wideFilm.posterPath ?? '')}">
              ${esc(m.common.videoFallback)}
            </video>` : `<p>${esc(m.common.pendingWidescreen)}</p>`}
          </div>
        </div>
        <div class="chapter-rail" aria-label="${esc(m.home.chapterRailAria)}">
          ${chapterButtonsHtml}
        </div>
        <div class="screening-footer">
          <span>${esc(m.home.screeningFooterNote)}</span>
          <div style="display: flex; align-items: center; gap: 10px; max-width: 100%;">
            <code data-screening-cmd style="max-width: 48ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${esc(wideFilm?.reproducibleCommand ?? quickStartCmd)}</code>
            <button type="button" class="btn btn-outline-dark btn-sm" data-screening-copy data-copy-text="${esc(wideFilm?.reproducibleCommand ?? quickStartCmd)}" data-track="free_install_copy" data-track-label="home-screening">${esc(m.common.copyCommand)}</button>
          </div>
        </div>
      </div>
    </div>
  </section>

  <section class="band">
    <div class="container">
      <div class="section-head">
        <div>
          <h2>${esc(m.home.workflowHeading)}</h2>
          <p class="section-sub">
            ${esc(m.home.workflowSub)}
          </p>
        </div>
        <a class="btn btn-secondary" href="/docs">${esc(m.home.readDocsBtn)}</a>
      </div>

      <div class="sequence-grid">
        <div class="sequence-step">
          <span class="step-index">${esc(m.home.step1Index)}</span>
          <h3>${esc(m.home.step1Title)}</h3>
          <p>${esc(m.home.step1Body)}</p>
        </div>
        <div class="sequence-step">
          <span class="step-index">${esc(m.home.step2Index)}</span>
          <h3>${esc(m.home.step2Title)}</h3>
          <p>${esc(m.home.step2Body)}</p>
        </div>
        <div class="sequence-step">
          <span class="step-index">${esc(m.home.step3Index)}</span>
          <h3>${esc(m.home.step3Title)}</h3>
          <p>${esc(m.home.step3Body)}</p>
        </div>
      </div>

      <div class="studio-split">
        <div>
          <h3 style="font-size: 24px;">${esc(m.home.studioHeading)}</h3>
          <p style="color: var(--ink-secondary); margin-top: 12px;">
            ${esc(m.home.studioBody)}
          </p>
          <ul class="spec-list">
            <li><span>${esc(m.home.specTimelineLabel)}</span><strong>${esc(m.home.specTimelineValue)}</strong></li>
            <li><span>${esc(m.home.specAgentsLabel)}</span><strong>${esc(m.home.specAgentsValue)}</strong></li>
            <li><span>${esc(m.home.specOutputLabel)}</span><strong>${esc(m.home.specOutputValue)}</strong></li>
            <li><span>${esc(m.home.specByokLabel)}</span><strong>${esc(m.home.specByokValue)}</strong></li>
          </ul>
        </div>
        <figure class="studio-frame" style="margin: 0;">
          <img src="/media/studio-hero.webp" alt="${esc(m.home.studioImgAlt)}" width="1280" height="800" loading="lazy">
          <figcaption class="studio-caption">
            <span>${esc(m.home.studioCaptionLeft)}</span>
            <span class="mono">${esc(m.home.studioCaptionRight)}</span>
          </figcaption>
        </figure>
      </div>
    </div>
  </section>

  <section class="band band-mint">
    <div class="container">
      <div class="section-head">
        <div>
          <h2>${esc(m.home.workbenchHeading)}</h2>
          <p class="section-sub">
            ${esc(m.home.workbenchSub)}
          </p>
        </div>
        <a class="btn btn-primary" href="/skills">${esc(fmt(m.home.browseAllComponents, { count: catalogStats.totalComponents }))}</a>
      </div>

      <div class="workbench-grid" data-component-workbench data-component-slug="${esc(defaultComponent.slug)}" data-component-duration="${defaultComponent.duration}">
        <div class="preview-stage-box">
          <div class="screening-topbar">
            <div class="screening-title-group">
              <span class="screening-dot" aria-hidden="true"></span>
              <span class="screening-name">${esc(m.home.liveProtocolTitle)}</span>
            </div>
            <div class="ratio-switch" role="group" aria-label="${esc(m.home.previewRatioAria)}">
              <button type="button" class="ratio-btn" data-preview-ratio="16:9" aria-pressed="true">16:9</button>
              <button type="button" class="ratio-btn" data-preview-ratio="9:16" aria-pressed="false">9:16</button>
            </div>
          </div>
          <div class="preview-iframe-wrap">
            <div class="preview-iframe-shell" data-preview-shell>
              <iframe data-preview-frame title="${esc(m.home.previewIframeTitle)}" sandbox="allow-scripts allow-same-origin" src="/api/skills/${encodeURIComponent(defaultComponent.slug)}/preview?ratio=16:9"></iframe>
            </div>
          </div>
          <div class="scrubber-bar">
            <button type="button" class="btn btn-on-dark btn-sm" data-preview-play>${esc(m.common.play)}</button>
            <input type="range" min="0" max="${defaultComponent.duration}" step="0.04" value="1.60" aria-label="${esc(m.home.previewScrubberAria)}" data-preview-scrubber>
            <span class="scrubber-time" data-preview-time>1.60s / ${defaultComponent.duration.toFixed(1)}s</span>
            <a class="btn btn-outline-dark btn-sm" data-preview-detail-link href="/skills/${encodeURIComponent(defaultComponent.slug)}">${esc(m.home.inspectProps)}</a>
          </div>
        </div>

        <div>
          <p style="font-size: 14px; font-weight: 600; color: var(--forest); margin-bottom: 10px;">${esc(fmt(m.home.liveComponentsHeading, { version: catalogStats.registryVersion }))}</p>
          <div class="component-tabs" role="list">
            ${componentTabRows}
          </div>
        </div>
      </div>

      <div class="category-ledger" aria-label="${esc(m.home.categoryLedgerAria)}">
        ${categoryCells}
      </div>
    </div>
  </section>

  <section class="band band-forest">
    <div class="container">
      <div class="section-head">
        <div>
          <h2>${esc(m.home.pricingHeading)}</h2>
          <p class="section-sub" style="color: rgba(245, 247, 241, 0.8);">
            ${esc(m.home.pricingSub)}
          </p>
        </div>
        <a class="btn btn-outline-dark" href="/pricing">${esc(m.home.fullPricingBtn)}</a>
      </div>

      <div class="pricing-grid">
        <article class="tier-panel">
          <div style="display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap;">
            <h3>${esc(freeCopy.name)}</h3>
            <span class="pill pill-live">${esc(m.home.mitOpenSource)}</span>
          </div>
          <div class="tier-price">$0<span class="tier-price-note">${esc(m.home.localForever)}</span></div>
          <p>${esc(freeCopy.tagline)}</p>
          <ul class="check-list">
            ${freeCopy.highlights.map((h) => `<li>${esc(h)}</li>`).join('')}
          </ul>
          <div style="margin-top: auto; padding-top: 8px;">
            <a class="btn btn-outline-dark" href="/docs#quickstart">${esc(m.home.installFreeBtn)}</a>
          </div>
        </article>

        <article class="tier-panel tier-panel-featured">
          <div style="display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap;">
            <h3>${esc(kitCopy.name)}</h3>
            <span class="pill pill-paid">${esc(m.home.oneTimePurchase)}</span>
          </div>
          <div class="tier-price">${formatUsd(kitProduct.priceCents)}<span class="tier-price-note">${esc(fmt(m.home.oneTimeVersion, { version: kitProduct.currentVersion }))}</span></div>
          <p>${esc(kitCopy.tagline)}</p>
          <ul class="check-list">
            ${kitCopy.highlights.map((h) => `<li>${esc(h)}</li>`).join('')}
          </ul>
          <div style="margin-top: auto; padding-top: 8px; display: flex; gap: 10px; flex-wrap: wrap;">
            <a class="btn btn-primary" href="/pricing">${esc(m.home.getLaunchKitBtn)}</a>
            <a class="btn btn-secondary" href="/skills?access=paid">${esc(m.home.viewAll30Btn)}</a>
          </div>
        </article>
      </div>
    </div>
  </section>
  `;

  const seo = buildSeoMeta({
    publicUrl: config.publicUrl,
    path: '/',
    locale,
    title: m.home.seoTitle,
    description: m.home.seoDescription,
    ogImageSlug: 'home',
    jsonLd: [buildSoftwareJsonLd(config.publicUrl, locale)],
  });

  return renderLayout({ config, seo, currentPath: '/', bodyHtml, signedInEmail, locale, searchParams });
}
