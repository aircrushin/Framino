// @ts-check
import { getShowcaseSummary } from '../../catalog/showcase.mjs';
import { buildBreadcrumbJsonLd, buildSeoMeta } from '../../growth/seo.mjs';
import { esc, renderLayout } from '../layout.mjs';

/**
 * @typedef {import('../../config.mjs').WebConfig} WebConfig
 */

/** @param {number} bytes */
function formatSizeMb(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/** @param {{ config: WebConfig, signedInEmail?: string | null }} params */
export function renderShowcasePage({ config, signedInEmail = null }) {
  const summary = getShowcaseSummary();

  const publishedHtml = summary.published.map((entry) => {
    const m = entry.verifiedMedia;
    const isVertical = entry.aspectRatio === '9:16';
    const componentLinks = entry.componentsUsed
      .map((slug) => `<a class="pill pill-neutral mono" style="background: var(--studio-panel); color: var(--studio-text); border-color: var(--studio-border);" href="/skills/${encodeURIComponent(slug)}">${esc(slug)}</a>`)
      .join('');
    return `
    <article class="showcase-film-card">
      <div class="screening-topbar">
        <div class="screening-title-group">
          <span class="screening-dot" aria-hidden="true"></span>
          <span class="screening-name">Slot ${String(entry.slot).padStart(2, '0')} · ${esc(entry.category)}</span>
        </div>
        <span class="pill pill-live">Verified MP4</span>
      </div>
      <div class="screening-viewport" style="min-height: 280px;">
        <div class="screening-video-frame${isVertical ? ' is-vertical' : ''}">
          <video controls playsinline preload="metadata"
            data-video-id="${esc(entry.id)}"
            src="${esc(entry.videoPath ?? '')}"
            poster="${esc(entry.posterPath ?? '')}">
            Your browser does not support HTML5 video playback.
          </video>
        </div>
      </div>
      <div class="showcase-film-body">
        <h3>${esc(entry.title)}</h3>
        <p>${esc(entry.summary)}</p>
        ${m ? `<div class="spec-strip">
          <span>${m.width}x${m.height}</span>
          <span>${m.fps} fps</span>
          <span>${m.durationSec.toFixed(1)}s</span>
          <span>${esc(m.codec.toUpperCase())}</span>
          <span>${formatSizeMb(m.bytes)}</span>
          <span>sha256:${esc(m.sha256.slice(0, 12))}</span>
        </div>` : ''}
        <p style="font-size: 13.5px;">${esc(entry.productionNotes)}</p>
        <div style="display: flex; flex-wrap: wrap; gap: 6px;">
          ${componentLinks}
        </div>
        <div class="code-panel">
          <div class="code-panel-head">
            <span>Reproduce locally (${esc(entry.renderCostLabel)})</span>
            <button type="button" class="btn btn-outline-dark btn-sm" data-copy-text="${esc(entry.reproducibleCommand)}" data-track="free_install_copy" data-track-label="showcase-${esc(entry.id)}">Copy</button>
          </div>
          <pre><code>${esc(entry.reproducibleCommand)}</code></pre>
        </div>
      </div>
    </article>`;
  }).join('');

  const pendingHtml = summary.pending.map((entry) => `
    <article class="pending-slot">
      <div class="pending-slot-head">
        <span class="mono" style="font-size: 12.5px; color: var(--ink-muted);">Slot ${String(entry.slot).padStart(2, '0')} · ${esc(entry.aspectRatio)} · ${esc(entry.category)}</span>
        <span class="pill pill-pending">Pending real render</span>
      </div>
      <h3 style="font-size: 18px;">${esc(entry.title)}</h3>
      <p style="font-size: 14.5px; color: var(--ink-secondary);">${esc(entry.summary)}</p>
      <p style="font-size: 13.5px; color: var(--ink-muted);"><strong>Status:</strong> ${esc(entry.productionNotes)}</p>
      <div style="display: flex; flex-wrap: wrap; gap: 6px; margin-top: 4px;">
        ${entry.componentsUsed.map((slug) => `<a class="pill pill-neutral mono" href="/skills/${encodeURIComponent(slug)}">${esc(slug)}</a>`).join('')}
      </div>
    </article>`).join('');

  const videoObjectsJsonLd = summary.published.map((entry) => ({
    '@context': 'https://schema.org',
    '@type': 'VideoObject',
    name: entry.title,
    description: entry.summary,
    contentUrl: `${config.publicUrl}${entry.videoPath}`,
    thumbnailUrl: entry.posterPath ? `${config.publicUrl}${entry.posterPath}` : `${config.publicUrl}/og/showcase.svg`,
    uploadDate: '2026-12-10',
    duration: `PT${Math.round(entry.verifiedMedia?.durationSec ?? 30)}S`,
  }));

  const bodyHtml = `
  <section class="page-header">
    <div class="container">
      <nav class="breadcrumbs" aria-label="Breadcrumb">
        <a href="/">Home</a> <span>/</span> <span aria-current="page">Showcase</span>
      </nav>
      <h1>Verified renders and 10-slot showcase ledger</h1>
      <p>
        Every published showcase item requires an actual local MP4 file verified by ffprobe and SHA-256 checksum. Slots without a completed render stay explicitly marked pending. Zero synthetic thumbnails, zero fabricated testimonials.
      </p>
      <div style="display: flex; gap: 10px; flex-wrap: wrap; margin-top: 18px;">
        <span class="pill pill-live">${summary.publishedCount}/${summary.totalSlots} published real renders</span>
        ${summary.pendingCount > 0 ? `<span class="pill pill-pending">${summary.pendingCount} pending real renders</span>` : ''}
        <span class="pill pill-neutral">${summary.totalSlots} total launch showcase slots</span>
      </div>
    </div>
  </section>

  <section class="band">
    <div class="container">
      <div class="section-head">
        <div>
          <h2>Published local renders</h2>
          <p class="section-sub">Generated from the Framino Launch Kit template and rendered via openfilm render at 24 fps with zero paid video model calls.</p>
        </div>
        <a class="btn btn-secondary" href="/docs#quickstart">Render your own locally</a>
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
          <h2>Pending render queue (${summary.pendingCount} remaining slot${summary.pendingCount === 1 ? '' : 's'})</h2>
          <p class="section-sub">
            Slots without verified external product documentation and captures stay explicitly pending until their real MP4 is rendered locally and verified by ffprobe and SHA-256.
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
    title: 'Showcase: Real Rendered Films | Framino',
    description: summary.pendingCount === 0
      ? `Watch all ${summary.publishedCount} real 1080p launch videos built with Framino (${summary.publishedCount}/${summary.totalSlots} verified local renders).`
      : `Watch real 1080p launch videos built with Framino (${summary.publishedCount} published verified renders, ${summary.pendingCount} slots pending real render).`,
    ogImageSlug: 'showcase',
    jsonLd: [
      buildBreadcrumbJsonLd(config.publicUrl, [
        { name: 'Home', path: '/' },
        { name: 'Showcase', path: '/showcase' },
      ]),
      ...videoObjectsJsonLd,
    ],
  });

  return renderLayout({ config, seo, currentPath: '/showcase', bodyHtml, signedInEmail });
}
