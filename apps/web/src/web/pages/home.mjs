// @ts-check
import { CATEGORY_LABELS, getAllCatalogEntries, getCatalogStats } from '../../catalog/skills-catalog.mjs';
import { getShowcaseSummary } from '../../catalog/showcase.mjs';
import { formatUsd, PRODUCTS } from '../../commerce/catalog.mjs';
import { buildSeoMeta, buildSoftwareJsonLd } from '../../growth/seo.mjs';
import { esc, renderLayout } from '../layout.mjs';

/**
 * @typedef {import('../../config.mjs').WebConfig} WebConfig
 */

const CHAPTERS = Object.freeze([
  { tc: '00:00', sec: 0, label: 'Brand reveal' },
  { tc: '00:04', sec: 4, label: 'Title reveal' },
  { tc: '00:08', sec: 8, label: 'Product browser' },
  { tc: '00:15', sec: 15, label: 'Metric count' },
  { tc: '00:20', sec: 20, label: 'Editable scenes' },
  { tc: '00:25', sec: 25, label: 'Closing CTA' },
]);

/** @param {{ config: WebConfig, signedInEmail?: string | null }} params */
export function renderHomePage({ config, signedInEmail = null }) {
  const showcase = getShowcaseSummary();
  const wideFilm = showcase.entries.find((e) => e.id === 'framino-launch-16x9') ?? showcase.published[0];
  const tallFilm = showcase.entries.find((e) => e.id === 'framino-vertical-9x16') ?? showcase.published[1];
  const catalogStats = getCatalogStats();
  const freeComponents = getAllCatalogEntries().filter((e) => e.access === 'free' && e.availability === 'live');
  const defaultComponent = freeComponents.find((c) => c.slug === 'title-reveal') ?? freeComponents[0];

  const wideMeta = wideFilm?.verifiedMedia
    ? `${wideFilm.verifiedMedia.width}x${wideFilm.verifiedMedia.height} · ${wideFilm.verifiedMedia.fps} fps · ${wideFilm.verifiedMedia.durationSec.toFixed(1)}s · H.264 · $0 model spend`
    : '1920x1080 · 24 fps · 30.0s · H.264';
  const tallMeta = tallFilm?.verifiedMedia
    ? `${tallFilm.verifiedMedia.width}x${tallFilm.verifiedMedia.height} · ${tallFilm.verifiedMedia.fps} fps · ${tallFilm.verifiedMedia.durationSec.toFixed(1)}s · H.264 · $0 model spend`
    : '1080x1920 · 24 fps · 30.0s · H.264';

  const quickStartCmd = 'node skills/framino-launch/launch.mjs create ./my-launch --product Framino --ratio 16:9';

  const chapterButtonsHtml = CHAPTERS.map((ch, idx) => `
    <button type="button" class="chapter-btn${idx === 0 ? ' is-active' : ''}" data-chapter-time="${ch.sec}">
      <span class="chapter-tc">${ch.tc}</span>
      <span class="chapter-label">${esc(ch.label)}</span>
    </button>`).join('');

  const componentTabRows = freeComponents.map((comp) => `
    <button type="button" class="component-tab-row${comp.slug === defaultComponent.slug ? ' is-active' : ''}" data-select-component="${esc(comp.slug)}" data-component-duration="${comp.duration}">
      <div>
        <div style="font-weight: 600; font-size: 15px;">${esc(comp.name)}</div>
        <div class="mono" style="font-size: 12px; color: var(--ink-muted);">${esc(comp.slug)} · ${comp.duration}s</div>
      </div>
      <span class="pill pill-live">Free · v${esc(comp.version)}</span>
    </button>`).join('');

  const categoryCells = Object.entries(CATEGORY_LABELS).map(([key, label]) => `
    <a class="category-cell" href="/skills?category=${encodeURIComponent(key)}">
      <span class="category-cell-count">${catalogStats.byCategory[key] ?? 0}</span>
      <span class="category-cell-name">${esc(label)}</span>
    </a>`).join('');

  const freeProduct = PRODUCTS.free;
  const kitProduct = PRODUCTS['launch-kit'];

  const bodyHtml = `
  <section class="hero-section">
    <div class="container">
      <div class="hero-header">
        <div>
          <p class="hero-positioning">Framino: The Agent-Native Video Creation Toolkit</p>
          <h1 class="hero-title">From idea to film. Without the friction.</h1>
        </div>
        <div class="hero-aside">
          <p class="hero-lead">
            Give Codex or Claude Code a local project folder and ship editable 1080p launch films at near-zero cost. Every scene stays readable in OpenFilm and editable in Framino Studio.
          </p>
          <div class="hero-actions">
            <a class="btn btn-primary" href="/pricing">Get Launch Kit · ${formatUsd(kitProduct.priceCents)}</a>
            <a class="btn btn-secondary" href="/docs#quickstart">Start free locally</a>
            <a class="nav-link" href="/showcase">Watch ${showcase.publishedCount} verified renders</a>
          </div>
          <div class="cli-bar">
            <code>${esc(quickStartCmd)}</code>
            <button type="button" class="btn btn-mint btn-sm" data-copy-text="${esc(quickStartCmd)}" data-track="free_install_copy" data-track-label="home-hero">Copy</button>
          </div>
        </div>
      </div>

      <div class="screening-stage" data-screening-stage>
        <div class="screening-topbar">
          <div class="screening-title-group">
            <span class="screening-dot" aria-hidden="true"></span>
            <span class="screening-name">Real local render output</span>
            <span class="screening-meta" data-screening-meta>${esc(wideMeta)}</span>
          </div>
          <div class="ratio-switch" role="group" aria-label="Aspect ratio">
            <button type="button" class="ratio-btn" aria-pressed="true"
              data-ratio-option="16:9"
              data-video-id="framino-launch-16x9"
              data-src="${esc(wideFilm?.videoPath ?? '')}"
              data-poster="${esc(wideFilm?.posterPath ?? '')}"
              data-meta="${esc(wideMeta)}"
              data-cmd="${esc(wideFilm?.reproducibleCommand ?? quickStartCmd)}">16:9 Widescreen</button>
            <button type="button" class="ratio-btn" aria-pressed="false"
              data-ratio-option="9:16"
              data-video-id="framino-vertical-9x16"
              data-src="${esc(tallFilm?.videoPath ?? '')}"
              data-poster="${esc(tallFilm?.posterPath ?? '')}"
              data-meta="${esc(tallMeta)}"
              data-cmd="${esc(tallFilm?.reproducibleCommand ?? quickStartCmd)}">9:16 Vertical</button>
          </div>
        </div>
        <div class="screening-viewport">
          <div class="screening-video-frame" data-video-frame>
            ${wideFilm?.status === 'published' && wideFilm.videoPath ? `<video controls playsinline preload="metadata"
              data-video-id="framino-launch-16x9"
              src="${esc(wideFilm.videoPath)}"
              poster="${esc(wideFilm.posterPath ?? '')}">
              Your browser does not support HTML5 video playback.
            </video>` : '<p>The verified widescreen render is pending checksum verification.</p>'}
              Your browser does not support HTML5 video playback.
            </video>
          </div>
        </div>
        <div class="chapter-rail" aria-label="Jump to rendered scene">
          ${chapterButtonsHtml}
        </div>
        <div class="screening-footer">
          <span>Rendered with native OpenFilm pages, Chromium, and ffmpeg (zero third-party video API calls).</span>
          <div style="display: flex; align-items: center; gap: 10px; max-width: 100%;">
            <code data-screening-cmd style="max-width: 48ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${esc(wideFilm?.reproducibleCommand ?? quickStartCmd)}</code>
            <button type="button" class="btn btn-outline-dark btn-sm" data-screening-copy data-copy-text="${esc(wideFilm?.reproducibleCommand ?? quickStartCmd)}" data-track="free_install_copy" data-track-label="home-screening">Copy command</button>
          </div>
        </div>
      </div>
    </div>
  </section>

  <section class="band">
    <div class="container">
      <div class="section-head">
        <div>
          <h2>Built around editable projects, not locked video prompts.</h2>
          <p class="section-sub">
            Coding agents write deterministic scenes directly to disk. You inspect every cut in Framino Studio and render crisp 1080p MP4 files locally.
          </p>
        </div>
        <a class="btn btn-secondary" href="/docs">Read Codex and Claude Code docs</a>
      </div>

      <div class="sequence-grid">
        <div class="sequence-step">
          <span class="step-index">01 / Agent assembly</span>
          <h3>Brief Codex or Claude Code</h3>
          <p>Your agent reads the Framino skill manifest, routes existing screenshots and native motion scenes first, and writes a plain film.html timeline.</p>
        </div>
        <div class="sequence-step">
          <span class="step-index">02 / Studio refinement</span>
          <h3>Keep the final cut editable</h3>
          <p>Open the exact same directory in Framino Studio to adjust clip timing, swap product captures, or tighten typography without regenerating footage.</p>
        </div>
        <div class="sequence-step">
          <span class="step-index">03 / Local 1080p render</span>
          <h3>Export without cloud render bills</h3>
          <p>Pure motion and product demos cost $0 in model spend. Optional BYOK video generation stays behind explicit budget and plan approval.</p>
        </div>
      </div>

      <div class="studio-split">
        <div>
          <h3 style="font-size: 24px;">One folder shared by your agent and your editor</h3>
          <p style="color: var(--ink-secondary); margin-top: 12px;">
            Every generated launch project is standard OpenFilm source: typed motion pages with deterministic window.film.frame(t), real local assets, and a timeline you can reopen months later.
          </p>
          <ul class="spec-list">
            <li><span>Timeline format</span><strong>film.html + native motion pages</strong></li>
            <li><span>Supported agents</span><strong>Codex and Claude Code</strong></li>
            <li><span>Output formats</span><strong>1920x1080 (16:9) and 1080x1920 (9:16)</strong></li>
            <li><span>Paid model calls</span><strong>Optional BYOK behind approval gate</strong></li>
          </ul>
        </div>
        <figure class="studio-frame" style="margin: 0;">
          <img src="/media/studio-hero.webp" alt="Framino Studio workspace showing preview monitor, timeline tracks, and inspector" width="1280" height="800" loading="lazy">
          <figcaption class="studio-caption">
            <span>Framino Studio desktop and browser editor</span>
            <span class="mono">OpenFilm native timeline</span>
          </figcaption>
        </figure>
      </div>
    </div>
  </section>

  <section class="band band-mint">
    <div class="container">
      <div class="section-head">
        <div>
          <h2>Inspect live deterministic motion components.</h2>
          <p class="section-sub">
            Five open-source components run live right here via the shared motion protocol. Launch Kit expands the library to 30 components across six production categories.
          </p>
        </div>
        <a class="btn btn-primary" href="/skills">Browse all ${catalogStats.totalComponents} components</a>
      </div>

      <div class="workbench-grid" data-component-workbench data-component-slug="${esc(defaultComponent.slug)}" data-component-duration="${defaultComponent.duration}">
        <div class="preview-stage-box">
          <div class="screening-topbar">
            <div class="screening-title-group">
              <span class="screening-dot" aria-hidden="true"></span>
              <span class="screening-name">Live protocol preview (window.film.frame(t))</span>
            </div>
            <div class="ratio-switch" role="group" aria-label="Preview ratio">
              <button type="button" class="ratio-btn" data-preview-ratio="16:9" aria-pressed="true">16:9</button>
              <button type="button" class="ratio-btn" data-preview-ratio="9:16" aria-pressed="false">9:16</button>
            </div>
          </div>
          <div class="preview-iframe-wrap">
            <div class="preview-iframe-shell" data-preview-shell>
              <iframe data-preview-frame title="Live Framino motion component preview" sandbox="allow-scripts allow-same-origin" src="/api/skills/${encodeURIComponent(defaultComponent.slug)}/preview?ratio=16:9"></iframe>
            </div>
          </div>
          <div class="scrubber-bar">
            <button type="button" class="btn btn-on-dark btn-sm" data-preview-play>Play</button>
            <input type="range" min="0" max="${defaultComponent.duration}" step="0.04" value="1.60" aria-label="Preview timeline scrubber" data-preview-scrubber>
            <span class="scrubber-time" data-preview-time>1.60s / ${defaultComponent.duration.toFixed(1)}s</span>
            <a class="btn btn-outline-dark btn-sm" data-preview-detail-link href="/skills/${encodeURIComponent(defaultComponent.slug)}">Inspect props</a>
          </div>
        </div>

        <div>
          <p style="font-size: 14px; font-weight: 600; color: var(--forest); margin-bottom: 10px;">5 live open-source components (v${esc(catalogStats.registryVersion)})</p>
          <div class="component-tabs" role="list">
            ${componentTabRows}
          </div>
        </div>
      </div>

      <div class="category-ledger" aria-label="Launch Kit 30-component category breakdown">
        ${categoryCells}
      </div>
    </div>
  </section>

  <section class="band band-forest">
    <div class="container">
      <div class="section-head">
        <div>
          <h2>Start free. Buy Launch Kit once, keep it offline forever.</h2>
          <p class="section-sub" style="color: rgba(245, 247, 241, 0.8);">
            No recurring subscription. No runtime license server phone-home. Every purchased version ships with a signed Ed25519 offline certificate.
          </p>
        </div>
        <a class="btn btn-outline-dark" href="/pricing">Full pricing and rights</a>
      </div>

      <div class="pricing-grid">
        <article class="tier-panel">
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <h3>${esc(freeProduct.name)}</h3>
            <span class="pill pill-live">MIT Open Source</span>
          </div>
          <div class="tier-price">$0<span class="tier-price-note">local forever</span></div>
          <p>${esc(freeProduct.tagline)}</p>
          <ul class="check-list">
            ${freeProduct.highlights.map((h) => `<li>${esc(h)}</li>`).join('')}
          </ul>
          <div style="margin-top: auto; padding-top: 8px;">
            <a class="btn btn-outline-dark" href="/docs#quickstart">Install Free locally</a>
          </div>
        </article>

        <article class="tier-panel tier-panel-featured">
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <h3>${esc(kitProduct.name)}</h3>
            <span class="pill pill-paid">One-time purchase</span>
          </div>
          <div class="tier-price">${formatUsd(kitProduct.priceCents)}<span class="tier-price-note">one-time · v${esc(kitProduct.currentVersion)}</span></div>
          <p>${esc(kitProduct.tagline)}</p>
          <ul class="check-list">
            ${kitProduct.highlights.map((h) => `<li>${esc(h)}</li>`).join('')}
          </ul>
          <div style="margin-top: auto; padding-top: 8px; display: flex; gap: 10px; flex-wrap: wrap;">
            <a class="btn btn-primary" href="/pricing">Get Launch Kit</a>
            <a class="btn btn-secondary" href="/skills?access=paid">View all 30 components</a>
          </div>
        </article>
      </div>
    </div>
  </section>
  `;

  const seo = buildSeoMeta({
    publicUrl: config.publicUrl,
    path: '/',
    title: 'Framino — The Agent-Native Video Creation Toolkit',
    description: 'From idea to film. Without the friction. Use Codex or Claude Code to build editable 1080p launch videos locally with deterministic motion components and Framino Studio.',
    ogImageSlug: 'home',
    jsonLd: [buildSoftwareJsonLd(config.publicUrl)],
  });

  return renderLayout({ config, seo, currentPath: '/', bodyHtml, signedInEmail });
}
