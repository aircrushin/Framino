// @ts-check
import { getShowcaseSummary } from '../../catalog/showcase.mjs';
import { buildBreadcrumbJsonLd, buildSeoMeta } from '../../growth/seo.mjs';
import { DEFAULT_LOCALE, fmt, getMessages, getShowcaseCopy } from '../../i18n/index.mjs';
import { esc, renderLayout } from '../layout.mjs';

/**
 * @typedef {import('../../config.mjs').WebConfig} WebConfig
 * @typedef {import('../../i18n/index.mjs').Locale} Locale
 */

/** @param {number} bytes */
function formatSizeMb(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/** @param {{ config: WebConfig, signedInEmail?: string | null, locale?: Locale, searchParams?: URLSearchParams | null }} params */
export function renderShowcasePage({ config, signedInEmail = null, locale = DEFAULT_LOCALE, searchParams = null }) {
  const m = getMessages(locale);
  const summary = getShowcaseSummary();
  const wideCount = summary.published.filter((e) => e.aspectRatio === '16:9').length;
  const verticalCount = summary.published.filter((e) => e.aspectRatio === '9:16').length;

  const publishedHtml = summary.published.map((entry) => {
    const copy = getShowcaseCopy(entry.id, locale);
    const localTitle = copy?.title ?? entry.title;
    const localCategory = copy?.category ?? entry.category;
    const localSummary = copy?.summary ?? entry.summary;
    const localNotes = copy?.productionNotes ?? entry.productionNotes;
    const localCost = copy?.renderCostLabel ?? entry.renderCostLabel;
    const mInfo = entry.verifiedMedia;
    const isVertical = entry.aspectRatio === '9:16';
    const specMeta = mInfo
      ? `${mInfo.width}x${mInfo.height} · ${mInfo.fps} fps · ${mInfo.durationSec.toFixed(1)}s · ${mInfo.codec.toUpperCase()}`
      : entry.aspectRatio;
    const componentLinks = entry.componentsUsed
      .map((slug) => `<a class="pill pill-studio-chip mono" href="/skills/${encodeURIComponent(slug)}">${esc(slug)}</a>`)
      .join('');
    return `
    <article class="showcase-film-card" data-showcase-card data-aspect-ratio="${esc(entry.aspectRatio)}">
      <div class="screening-topbar">
        <div class="screening-title-group">
          <span class="screening-dot" aria-hidden="true"></span>
          <span class="screening-name">${esc(fmt(m.showcase.slotPrefix, { slot: String(entry.slot).padStart(2, '0'), category: localCategory }))}</span>
        </div>
        <div class="showcase-topbar-actions">
          <span class="pill pill-studio-chip mono">${esc(entry.aspectRatio)}</span>
          <span class="pill pill-live">${esc(m.showcase.verifiedMp4Pill)}</span>
          <button type="button" class="btn-theater"
            data-lightbox-open
            data-video-id="${esc(entry.id)}"
            data-video-src="${esc(entry.videoPath ?? '')}"
            data-video-poster="${esc(entry.posterPath ?? '')}"
            data-video-title="${esc(localTitle)}"
            data-video-meta="${esc(specMeta)}"
            data-video-ratio="${esc(entry.aspectRatio)}"
            data-video-cmd="${esc(entry.reproducibleCommand)}">
            <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="10 2 14 2 14 6"/><polyline points="6 14 2 14 2 10"/><line x1="14" y1="2" x2="9.5" y2="6.5"/><line x1="2" y1="14" x2="6.5" y2="9.5"/></svg>
            <span>${esc(m.common.theaterView)}</span>
          </button>
        </div>
      </div>
      <div class="showcase-stage-well">
        <div class="showcase-video-frame${isVertical ? ' is-vertical' : ''}">
          <video controls playsinline preload="metadata"
            data-video-id="${esc(entry.id)}"
            src="${esc(entry.videoPath ?? '')}"
            poster="${esc(entry.posterPath ?? '')}">
            ${esc(m.common.videoFallback)}
          </video>
        </div>
      </div>
      <div class="showcase-film-body">
        <h3>${esc(localTitle)}</h3>
        <p>${esc(localSummary)}</p>
        ${mInfo ? `<div class="spec-strip">
          <span>${mInfo.width}x${mInfo.height}</span>
          <span>${mInfo.fps} fps</span>
          <span>${mInfo.durationSec.toFixed(1)}s</span>
          <span>${esc(mInfo.codec.toUpperCase())}</span>
          <span>${formatSizeMb(mInfo.bytes)}</span>
          <span>sha256:${esc(mInfo.sha256.slice(0, 12))}</span>
        </div>` : ''}
        <p class="showcase-notes">${esc(localNotes)}</p>
        <div class="showcase-chips">
          ${componentLinks}
        </div>
        <details class="reproduce-details">
          <summary class="reproduce-summary">
            <span>${esc(m.showcase.reproduceToggle)} · ${esc(localCost)}</span>
            <span class="reproduce-chevron" aria-hidden="true">&#9662;</span>
          </summary>
          <div class="code-panel">
            <div class="code-panel-head">
              <span class="code-panel-label"><span class="code-dot" aria-hidden="true"></span>${esc(fmt(m.showcase.reproduceLabel, { cost: localCost }))}</span>
              <button type="button" class="btn btn-outline-dark btn-sm" data-copy-text="${esc(entry.reproducibleCommand)}" data-track="free_install_copy" data-track-label="showcase-${esc(entry.id)}">${esc(m.common.copy)}</button>
            </div>
            <pre><code>${esc(entry.reproducibleCommand)}</code></pre>
          </div>
        </details>
      </div>
    </article>`;
  }).join('');

  const pendingHtml = summary.pending.map((entry) => {
    const copy = getShowcaseCopy(entry.id, locale);
    const localTitle = copy?.title ?? entry.title;
    const localCategory = copy?.category ?? entry.category;
    const localSummary = copy?.summary ?? entry.summary;
    const localNotes = copy?.productionNotes ?? entry.productionNotes;
    return `
    <article class="template-card">
      <div class="template-card-head">
        <span class="mono" style="font-size: 12.5px; color: var(--ink-muted);">${esc(fmt(m.showcase.slotPrefix, { slot: String(entry.slot).padStart(2, '0'), category: `${entry.aspectRatio} · ${localCategory}` }))}</span>
        <span class="pill pill-pending">${esc(m.showcase.pendingBadge)}</span>
      </div>
      <h3>${esc(localTitle)}</h3>
      <p class="template-card-desc">${esc(localSummary)}</p>
      <p style="font-size: 13.5px; color: var(--ink-muted);"><strong>${esc(m.showcase.statusLabel)}</strong> ${esc(localNotes)}</p>
      <div class="template-card-pills">
        ${entry.componentsUsed.map((slug) => `<a class="pill pill-neutral mono" href="/skills/${encodeURIComponent(slug)}">${esc(slug)}</a>`).join('')}
      </div>
    </article>`;
  }).join('');

  const videoObjectsJsonLd = summary.published.map((entry) => {
    const copy = getShowcaseCopy(entry.id, locale);
    return {
      '@context': 'https://schema.org',
      '@type': 'VideoObject',
      name: copy?.title ?? entry.title,
      description: copy?.summary ?? entry.summary,
      contentUrl: `${config.publicUrl}${entry.videoPath}`,
      thumbnailUrl: entry.posterPath ? `${config.publicUrl}${entry.posterPath}` : `${config.publicUrl}/og/showcase.svg`,
      uploadDate: '2026-12-10',
      duration: `PT${Math.round(entry.verifiedMedia?.durationSec ?? 30)}S`,
    };
  });

  const pendingHeading = summary.pendingCount === 1
    ? fmt(m.showcase.pendingHeadingSingular, { count: summary.pendingCount })
    : fmt(m.showcase.pendingHeadingPlural, { count: summary.pendingCount });

  const bodyHtml = `
  <section class="page-header">
    <div class="container">
      <nav class="breadcrumbs" aria-label="${esc(m.common.breadcrumbAria)}">
        <a href="/">${esc(m.nav.home)}</a> <span>/</span> <span aria-current="page">${esc(m.nav.showcase)}</span>
      </nav>
      <h1>${esc(m.showcase.heading)}</h1>
      <p>
        ${esc(m.showcase.lead)}
      </p>
      <div class="header-pills">
        <span class="pill pill-live">${esc(fmt(m.showcase.publishedCountPill, { published: summary.publishedCount, total: summary.totalSlots }))}</span>
        ${summary.pendingCount > 0 ? `<span class="pill pill-pending">${esc(fmt(m.showcase.pendingCountPill, { pending: summary.pendingCount }))}</span>` : ''}
        <span class="pill pill-neutral">${esc(fmt(m.showcase.totalSlotsPill, { total: summary.totalSlots }))}</span>
      </div>
    </div>
  </section>

  <section class="band" data-showcase-gallery>
    <div class="container">
      <div class="section-head">
        <div>
          <h2>${esc(m.showcase.publishedHeading)}</h2>
          <p class="section-sub">${esc(m.showcase.publishedSub)}</p>
        </div>
        <a class="btn btn-secondary" href="/docs#quickstart">${esc(m.showcase.renderOwnBtn)} <span aria-hidden="true">&#8594;</span></a>
      </div>

      <div class="showcase-filter-bar">
        <div class="filter-pills" role="group" aria-label="${esc(m.showcase.filterRatioAria)}">
          <button type="button" class="filter-pill" data-showcase-ratio-filter="all" aria-pressed="true">${esc(fmt(m.showcase.filterAll, { count: summary.publishedCount }))}</button>
          <button type="button" class="filter-pill" data-showcase-ratio-filter="16:9" aria-pressed="false">${esc(fmt(m.showcase.filterWide, { count: wideCount }))}</button>
          <button type="button" class="filter-pill" data-showcase-ratio-filter="9:16" aria-pressed="false">${esc(fmt(m.showcase.filterVertical, { count: verticalCount }))}</button>
        </div>
        <span class="skills-count" data-showcase-count>${esc(fmt(m.showcase.shownFilmsCount, { visible: summary.publishedCount, total: summary.publishedCount }))}</span>
      </div>

      <div class="showcase-gallery-grid">
        ${publishedHtml}
      </div>
    </div>
  </section>

  ${summary.pending.length > 0 ? `
  <section class="band band-subtle">
    <div class="container">
      <div class="section-head">
        <div>
          <h2>${esc(pendingHeading)}</h2>
          <p class="section-sub">
            ${esc(m.showcase.pendingSub)}
          </p>
        </div>
      </div>
      <div class="template-grid">
        ${pendingHtml}
      </div>
    </div>
  </section>` : ''}
  `;

  const seo = buildSeoMeta({
    publicUrl: config.publicUrl,
    path: '/showcase',
    locale,
    title: m.showcase.seoTitle,
    description: summary.pendingCount === 0
      ? fmt(m.showcase.seoDescAll, { published: summary.publishedCount, total: summary.totalSlots })
      : fmt(m.showcase.seoDescPartial, { published: summary.publishedCount, pending: summary.pendingCount }),
    ogImageSlug: 'showcase',
    jsonLd: [
      buildBreadcrumbJsonLd(config.publicUrl, [
        { name: m.nav.home, path: '/' },
        { name: m.nav.showcase, path: '/showcase' },
      ]),
      ...videoObjectsJsonLd,
    ],
  });

  return renderLayout({ config, seo, currentPath: '/showcase', bodyHtml, signedInEmail, locale, searchParams });
}
