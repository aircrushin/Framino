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

  const publishedHtml = summary.published.map((entry) => {
    const copy = getShowcaseCopy(entry.id, locale);
    const localTitle = copy?.title ?? entry.title;
    const localCategory = copy?.category ?? entry.category;
    const localSummary = copy?.summary ?? entry.summary;
    const localNotes = copy?.productionNotes ?? entry.productionNotes;
    const localCost = copy?.renderCostLabel ?? entry.renderCostLabel;
    const mInfo = entry.verifiedMedia;
    const isVertical = entry.aspectRatio === '9:16';
    const componentLinks = entry.componentsUsed
      .map((slug) => `<a class="pill pill-neutral mono" style="background: var(--studio-panel); color: var(--studio-text); border-color: var(--studio-border);" href="/skills/${encodeURIComponent(slug)}">${esc(slug)}</a>`)
      .join('');
    return `
    <article class="showcase-film-card">
      <div class="screening-topbar">
        <div class="screening-title-group">
          <span class="screening-dot" aria-hidden="true"></span>
          <span class="screening-name">${esc(fmt(m.showcase.slotPrefix, { slot: String(entry.slot).padStart(2, '0'), category: localCategory }))}</span>
        </div>
        <span class="pill pill-live">${esc(m.showcase.verifiedMp4Pill)}</span>
      </div>
      <div class="screening-viewport" style="min-height: 280px;">
        <div class="screening-video-frame${isVertical ? ' is-vertical' : ''}">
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
        <p style="font-size: 13.5px;">${esc(localNotes)}</p>
        <div style="display: flex; flex-wrap: wrap; gap: 6px;">
          ${componentLinks}
        </div>
        <div class="code-panel">
          <div class="code-panel-head">
            <span>${esc(fmt(m.showcase.reproduceLabel, { cost: localCost }))}</span>
            <button type="button" class="btn btn-outline-dark btn-sm" data-copy-text="${esc(entry.reproducibleCommand)}" data-track="free_install_copy" data-track-label="showcase-${esc(entry.id)}">${esc(m.common.copy)}</button>
          </div>
          <pre><code>${esc(entry.reproducibleCommand)}</code></pre>
        </div>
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
    <article class="pending-slot">
      <div class="pending-slot-head">
        <span class="mono" style="font-size: 12.5px; color: var(--ink-muted);">${esc(fmt(m.showcase.slotPrefix, { slot: String(entry.slot).padStart(2, '0'), category: `${entry.aspectRatio} · ${localCategory}` }))}</span>
        <span class="pill pill-pending">${esc(m.showcase.pendingBadge)}</span>
      </div>
      <h3 style="font-size: 18px;">${esc(localTitle)}</h3>
      <p style="font-size: 14.5px; color: var(--ink-secondary);">${esc(localSummary)}</p>
      <p style="font-size: 13.5px; color: var(--ink-muted);"><strong>${esc(m.showcase.statusLabel)}</strong> ${esc(localNotes)}</p>
      <div style="display: flex; flex-wrap: wrap; gap: 6px; margin-top: 4px;">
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
      <div style="display: flex; gap: 10px; flex-wrap: wrap; margin-top: 18px;">
        <span class="pill pill-live">${esc(fmt(m.showcase.publishedCountPill, { published: summary.publishedCount, total: summary.totalSlots }))}</span>
        ${summary.pendingCount > 0 ? `<span class="pill pill-pending">${esc(fmt(m.showcase.pendingCountPill, { pending: summary.pendingCount }))}</span>` : ''}
        <span class="pill pill-neutral">${esc(fmt(m.showcase.totalSlotsPill, { total: summary.totalSlots }))}</span>
      </div>
    </div>
  </section>

  <section class="band">
    <div class="container">
      <div class="section-head">
        <div>
          <h2>${esc(m.showcase.publishedHeading)}</h2>
          <p class="section-sub">${esc(m.showcase.publishedSub)}</p>
        </div>
        <a class="btn btn-secondary" href="/docs#quickstart">${esc(m.showcase.renderOwnBtn)}</a>
      </div>
      <div class="showcase-published-grid">
        ${publishedHtml}
      </div>
    </div>
  </section>

  ${summary.pending.length > 0 ? `
  <section class="band band-mint">
    <div class="container">
      <div class="section-head">
        <div>
          <h2>${esc(pendingHeading)}</h2>
          <p class="section-sub">
            ${esc(m.showcase.pendingSub)}
          </p>
        </div>
      </div>
      <div class="pending-grid">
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
