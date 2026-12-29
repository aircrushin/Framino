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
  getShowcaseCopy,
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

const FEATURED_SHOWCASE_IDS = Object.freeze([
  'livedrop-product-launch',
  'sera-product-walkthrough',
  'tracegrid-agent-workflow',
  'mobile-vertical-onboarding',
]);

const WORKS_WITH_ICONS = Object.freeze([
  '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="4 5 1.5 8 4 11"/><polyline points="12 5 14.5 8 12 11"/><line x1="9.5" y1="3.5" x2="6.5" y2="12.5"/></svg>',
  '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="2.5" width="12" height="11" rx="2"/><polyline points="5 6.5 7 8.5 5 10.5"/><line x1="8.5" y1="10.5" x2="11.5" y2="10.5"/></svg>',
  '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="2"/><line x1="2" y1="9.5" x2="14" y2="9.5"/><line x1="6.5" y1="9.5" x2="6.5" y2="13"/></svg>',
  '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="5 3.5 13 8 5 12.5 5 3.5"/></svg>',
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

  const worksWithHtml = m.home.worksWithItems.map((label, idx) => `
    <span class="works-chip">
      ${WORKS_WITH_ICONS[idx % WORKS_WITH_ICONS.length]}
      <span>${esc(label)}</span>
    </span>`).join('');

  const chapterButtonsHtml = CHAPTERS.map((ch, idx) => `
    <button type="button" class="chapter-btn${idx === 0 ? ' is-active' : ''}" data-chapter-time="${ch.sec}">
      <span class="chapter-tc">${ch.tc}</span>
      <span class="chapter-label">${esc(m.home.chapters[ch.key])}</span>
    </button>`).join('');

  const featuredFilms = FEATURED_SHOWCASE_IDS
    .map((id) => showcase.published.find((e) => e.id === id))
    .filter(Boolean);

  const featuredShowcaseHtml = featuredFilms.map((entry) => {
    if (!entry) return '';
    const copy = getShowcaseCopy(entry.id, locale);
    const localTitle = copy?.title ?? entry.title;
    const localCategory = copy?.category ?? entry.category;
    const mInfo = entry.verifiedMedia;
    const specMeta = mInfo
      ? `${mInfo.width}x${mInfo.height} · ${mInfo.fps} fps · ${mInfo.durationSec.toFixed(0)}s`
      : entry.aspectRatio;
    const isVertical = entry.aspectRatio === '9:16';
    return `
    <article class="reel-card">
      <button type="button" class="reel-thumb-btn"
        data-lightbox-open
        data-video-id="${esc(entry.id)}"
        data-video-src="${esc(entry.videoPath ?? '')}"
        data-video-poster="${esc(entry.posterPath ?? '')}"
        data-video-title="${esc(localTitle)}"
        data-video-meta="${esc(specMeta)}"
        data-video-ratio="${esc(entry.aspectRatio)}"
        data-video-cmd="${esc(entry.reproducibleCommand)}"
        aria-label="${esc(localTitle)} — ${esc(m.common.theaterView)}">
        <div class="reel-thumb-well${isVertical ? ' is-vertical' : ''}">
          ${entry.posterPath ? `<img src="${esc(entry.posterPath)}" alt="${esc(localTitle)}" loading="lazy" width="${isVertical ? '360' : '640'}" height="${isVertical ? '640' : '360'}">` : ''}
          <span class="reel-badge-top">${esc(entry.aspectRatio)}</span>
          <span class="reel-play-badge" aria-hidden="true">
            <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><polygon points="4.5 2.8 13.2 8 4.5 13.2"/></svg>
          </span>
          <span class="reel-badge-bottom mono">${mInfo ? `${mInfo.durationSec.toFixed(0)}s · $0` : '$0'}</span>
        </div>
      </button>
      <div class="reel-card-body">
        <div class="reel-card-cat">${esc(localCategory)}</div>
        <h3 class="reel-card-title">${esc(localTitle)}</h3>
        <div class="reel-card-meta mono">${esc(specMeta)}</div>
      </div>
    </article>`;
  }).join('');

  const componentTabRows = freeComponents.map((comp) => {
    const compCopy = getComponentCopy(comp.slug, locale);
    return `
    <button type="button" class="component-tab-row${comp.slug === defaultComponent.slug ? ' is-active' : ''}" data-select-component="${esc(comp.slug)}" data-component-duration="${comp.duration}">
      <div>
        <div class="component-tab-title">${esc(compCopy?.name ?? comp.name)}</div>
        <div class="mono component-tab-slug">${esc(comp.slug)} · ${comp.duration}s</div>
      </div>
      <span class="pill pill-live">${esc(fmt(m.home.freeVersionPill, { version: comp.version }))}</span>
    </button>`;
  }).join('');

  const categoryCells = Object.keys(CATEGORY_LABELS).map((key) => `
    <a class="category-cell" href="/skills?category=${encodeURIComponent(key)}">
      <div class="category-cell-top">
        <span class="category-cell-count">${catalogStats.byCategory[key] ?? 0}</span>
        <span class="category-cell-arrow" aria-hidden="true">&#8594;</span>
      </div>
      <span class="category-cell-name">${esc(getCategoryLabel(key, locale))}</span>
    </a>`).join('');

  const faqHtml = m.pricing.faqs.map((item) => `
    <article class="faq-item">
      <h3>${esc(item.q)}</h3>
      <p>${esc(item.a)}</p>
    </article>`).join('');

  const kitProduct = PRODUCTS['launch-kit'];
  const freeCopy = m.products.free;
  const kitCopy = m.products.launchKit;

  // Subtle editorial italic emphasis on the second clause in English only;
  // preserves identical textContent and keeps CJK headings strictly upright.
  const heroTitleHtml = (() => {
    if (locale === 'en') {
      const splitAt = m.home.heroTitle.indexOf('. ');
      if (splitAt > 0 && splitAt + 2 < m.home.heroTitle.length) {
        const lead = m.home.heroTitle.slice(0, splitAt + 1);
        const tail = m.home.heroTitle.slice(splitAt + 2);
        return `${esc(lead)} <em class="hero-title-accent">${esc(tail)}</em>`;
      }
    }
    return esc(m.home.heroTitle);
  })();

  const bodyHtml = `
  <section class="hero-section">
    <div class="container">
      <div class="hero-centered">
        <div class="hero-eyebrow">
          <span class="hero-eyebrow-dot" aria-hidden="true"></span>
          <span>${esc(m.home.positioning)}</span>
        </div>
        <h1 class="hero-title">${heroTitleHtml}</h1>
        <p class="hero-lead">
          ${esc(m.home.heroLead)}
        </p>
        <div class="hero-actions">
          <a class="btn btn-primary btn-lg" href="/pricing">${esc(fmt(m.home.ctaGetLaunchKit, { price: formatUsd(kitProduct.priceCents) }))} <span aria-hidden="true">&#8594;</span></a>
          <a class="btn btn-secondary btn-lg" href="/docs#quickstart">${esc(m.home.ctaStartFree)}</a>
          <a class="btn btn-ghost" href="/showcase">${esc(fmt(m.home.ctaWatchShowcase, { count: showcase.publishedCount }))} <span aria-hidden="true">&#8594;</span></a>
        </div>
        <div class="hero-cli-wrap">
          <div class="cli-bar cli-bar-hero">
            <span class="cli-prompt" aria-hidden="true">$</span>
            <code>${esc(quickStartCmd)}</code>
            <button type="button" class="btn btn-mint btn-sm" data-copy-text="${esc(quickStartCmd)}" data-track="free_install_copy" data-track-label="home-hero">${esc(m.common.copy)}</button>
          </div>
        </div>
        <div class="works-with-bar" aria-label="${esc(m.home.worksWithLabel)}">
          <span class="works-with-label">${esc(m.home.worksWithLabel)}</span>
          <div class="works-with-list">${worksWithHtml}</div>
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
          <div class="screening-footer-cmd">
            <code data-screening-cmd>${esc(wideFilm?.reproducibleCommand ?? quickStartCmd)}</code>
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
          <h2>${esc(m.home.showcasePreviewHeading)}</h2>
          <p class="section-sub">${esc(m.home.showcasePreviewSub)}</p>
        </div>
        <a class="btn btn-secondary" href="/showcase">${esc(fmt(m.home.viewAllShowcaseBtn, { count: showcase.publishedCount }))} <span aria-hidden="true">&#8594;</span></a>
      </div>
      <div class="reel-strip-grid">
        ${featuredShowcaseHtml}
      </div>
    </div>
  </section>

  <section class="band band-subtle">
    <div class="container">
      <div class="section-head">
        <div>
          <h2>${esc(m.home.workflowHeading)}</h2>
          <p class="section-sub">
            ${esc(m.home.workflowSub)}
          </p>
        </div>
        <a class="btn btn-secondary" href="/docs">${esc(m.home.readDocsBtn)} <span aria-hidden="true">&#8594;</span></a>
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
        <div class="surface-card studio-info-card">
          <h3>${esc(m.home.studioHeading)}</h3>
          <p class="studio-info-body">
            ${esc(m.home.studioBody)}
          </p>
          <ul class="spec-list">
            <li><span>${esc(m.home.specTimelineLabel)}</span><strong>${esc(m.home.specTimelineValue)}</strong></li>
            <li><span>${esc(m.home.specAgentsLabel)}</span><strong>${esc(m.home.specAgentsValue)}</strong></li>
            <li><span>${esc(m.home.specOutputLabel)}</span><strong>${esc(m.home.specOutputValue)}</strong></li>
            <li><span>${esc(m.home.specByokLabel)}</span><strong>${esc(m.home.specByokValue)}</strong></li>
          </ul>
        </div>
        <figure class="studio-frame">
          <img src="/media/studio-hero.webp" alt="${esc(m.home.studioImgAlt)}" width="1280" height="800" loading="lazy">
          <figcaption class="studio-caption">
            <span>${esc(m.home.studioCaptionLeft)}</span>
            <span class="mono">${esc(m.home.studioCaptionRight)}</span>
          </figcaption>
        </figure>
      </div>
    </div>
  </section>

  <section class="band">
    <div class="container">
      <div class="section-head">
        <div>
          <h2>${esc(m.home.workbenchHeading)}</h2>
          <p class="section-sub">
            ${esc(m.home.workbenchSub)}
          </p>
        </div>
        <a class="btn btn-primary" href="/skills">${esc(fmt(m.home.browseAllComponents, { count: catalogStats.totalComponents }))} <span aria-hidden="true">&#8594;</span></a>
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

        <div class="surface-card workbench-list-card">
          <p class="workbench-list-heading">${esc(fmt(m.home.liveComponentsHeading, { version: catalogStats.registryVersion }))}</p>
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

  <section class="band band-subtle">
    <div class="container">
      <div class="section-head">
        <div>
          <h2>${esc(m.home.pricingHeading)}</h2>
          <p class="section-sub">
            ${esc(m.home.pricingSub)}
          </p>
        </div>
        <a class="btn btn-secondary" href="/pricing">${esc(m.home.fullPricingBtn)} <span aria-hidden="true">&#8594;</span></a>
      </div>

      <div class="pricing-grid">
        <article class="tier-panel">
          <div class="tier-panel-head">
            <h3>${esc(freeCopy.name)}</h3>
            <span class="pill pill-live">${esc(m.home.mitOpenSource)}</span>
          </div>
          <div class="tier-price">$0<span class="tier-price-note">${esc(m.home.localForever)}</span></div>
          <p class="tier-tagline">${esc(freeCopy.tagline)}</p>
          <ul class="check-list">
            ${freeCopy.highlights.map((h) => `<li>${esc(h)}</li>`).join('')}
          </ul>
          <div class="tier-panel-actions">
            <a class="btn btn-secondary" href="/docs#quickstart">${esc(m.home.installFreeBtn)}</a>
          </div>
        </article>

        <article class="tier-panel tier-panel-obsidian">
          <div class="tier-obsidian-cap">${esc(m.home.oneTimePurchase)} · v${esc(kitProduct.currentVersion)}</div>
          <div class="tier-panel-inner">
            <div class="tier-panel-head">
              <h3>${esc(kitCopy.name)}</h3>
              <span class="pill pill-mint-dark">${esc(m.home.oneTimePurchase)}</span>
            </div>
            <div class="tier-price">${formatUsd(kitProduct.priceCents)}<span class="tier-price-note">${esc(fmt(m.home.oneTimeVersion, { version: kitProduct.currentVersion }))}</span></div>
            <p class="tier-tagline">${esc(kitCopy.tagline)}</p>
            <ul class="check-list">
              ${kitCopy.highlights.map((h) => `<li>${esc(h)}</li>`).join('')}
            </ul>
            <div class="tier-panel-actions">
              <a class="btn btn-on-dark" href="/pricing">${esc(m.home.getLaunchKitBtn)} <span aria-hidden="true">&#8594;</span></a>
              <a class="btn btn-outline-dark" href="/skills?access=paid">${esc(m.home.viewAll30Btn)}</a>
            </div>
          </div>
        </article>
      </div>
    </div>
  </section>

  <section class="band">
    <div class="container">
      <div class="section-head">
        <div>
          <h2>${esc(m.home.faqHeading)}</h2>
        </div>
        <a class="btn btn-secondary btn-sm" href="/pricing">${esc(m.home.fullPricingBtn)} <span aria-hidden="true">&#8594;</span></a>
      </div>
      <div class="faq-grid">
        ${faqHtml}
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
