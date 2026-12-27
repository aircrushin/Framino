// @ts-check
import { getAllCatalogEntries, getCatalogEntry } from '../../catalog/skills-catalog.mjs';
import { buildBreadcrumbJsonLd, buildSeoMeta } from '../../growth/seo.mjs';
import { esc, renderLayout } from '../layout.mjs';

/**
 * @typedef {import('../../config.mjs').WebConfig} WebConfig
 */

/** @param {{ config: WebConfig, slug: string, signedInEmail?: string | null }} params */
export function renderSkillDetailPage({ config, slug, signedInEmail = null }) {
  const entry = getCatalogEntry(slug);
  if (!entry) return null;

  const isLive = entry.availability === 'live' && entry.access === 'free';
  const related = getAllCatalogEntries()
    .filter((item) => item.category === entry.category && item.slug !== entry.slug)
    .slice(0, 4);

  const propRowsHtml = entry.propSpecs.map((spec) => `
    <tr>
      <td class="mono" style="font-weight: 500; color: var(--forest);">${esc(spec.name)}</td>
      <td class="mono">${esc(spec.type)}</td>
      <td class="mono">${esc(spec.defaultValue === '' ? '(empty)' : String(spec.defaultValue))}</td>
      <td>${esc(spec.constraints)}</td>
      <td>${esc(spec.description)}</td>
    </tr>`).join('');

  const liveControlsHtml = isLive
    ? entry.propSpecs
      .filter((spec) => spec.type === 'text' || spec.type === 'color' || spec.type === 'number' || spec.type === 'enum' || spec.type === 'boolean')
      .map((spec) => `
        <div class="field-group">
          <label class="field-label" for="prop-${esc(spec.name)}">${esc(spec.name)} <span class="mono" style="color: var(--ink-muted); font-weight: 400;">(${esc(spec.type)})</span></label>
          <input class="field-input" id="prop-${esc(spec.name)}" type="${spec.type === 'number' ? 'number' : 'text'}" value="${esc(String(spec.defaultValue))}" data-prop-input="${esc(spec.name)}">
        </div>`)
      .join('')
    : '';

  const stageSectionHtml = isLive
    ? `
    <div class="workbench-grid" data-component-workbench data-component-slug="${esc(entry.slug)}" data-component-duration="${entry.duration}">
      <div class="preview-stage-box">
        <div class="screening-topbar">
          <div class="screening-title-group">
            <span class="screening-dot" aria-hidden="true"></span>
            <span class="screening-name">Live sandboxed preview (${esc(entry.slug)} v${esc(entry.version)})</span>
          </div>
          <div class="ratio-switch" role="group" aria-label="Aspect ratio">
            <button type="button" class="ratio-btn" data-preview-ratio="16:9" aria-pressed="true">16:9</button>
            <button type="button" class="ratio-btn" data-preview-ratio="9:16" aria-pressed="false">9:16</button>
          </div>
        </div>
        <div class="preview-iframe-wrap">
          <div class="preview-iframe-shell" data-preview-shell>
            <iframe data-preview-frame title="Live preview of ${esc(entry.name)}" sandbox="allow-scripts allow-same-origin" src="/api/skills/${encodeURIComponent(entry.slug)}/preview?ratio=16:9"></iframe>
          </div>
        </div>
        <div class="scrubber-bar">
          <button type="button" class="btn btn-on-dark btn-sm" data-preview-play>Play</button>
          <input type="range" min="0" max="${entry.duration}" step="0.04" value="1.60" aria-label="Scrub frame time" data-preview-scrubber>
          <span class="scrubber-time" data-preview-time>1.60s / ${entry.duration.toFixed(1)}s</span>
        </div>
      </div>

      <div class="tier-panel" style="padding: 22px;">
        <h2 style="font-size: 18px;">Interactive parameters</h2>
        <p style="font-size: 14px; color: var(--ink-secondary);">
          Changes pass through skills/framino-launch/motion.mjs validation and update the deterministic preview.
        </p>
        <div class="form-stack">
          ${liveControlsHtml}
        </div>
      </div>
    </div>`
    : `
    <div class="workbench-grid">
      <div class="showcase-film-card">
        <div class="screening-topbar">
          <div class="screening-title-group">
            <span class="screening-dot" style="background: var(--studio-text-2);" aria-hidden="true"></span>
            <span class="screening-name">Private Launch Kit component (${esc(entry.slug)} v${esc(entry.version)})</span>
          </div>
          <span class="pill pill-paid">Launch Kit · $29</span>
        </div>
        <div style="padding: 36px 28px; background: var(--well);">
          <div style="border: 1px solid var(--studio-border); padding: 28px; border-radius: 4px; background: var(--studio-bg);">
            <div class="mono" style="font-size: 12px; color: var(--studio-accent); margin-bottom: 10px;">${esc(entry.categoryLabel)} · ${entry.duration}s · ${esc(entry.aspectRatios.join(' and '))}</div>
            <h2 style="color: var(--cream); font-size: 26px;">${esc(String(entry.defaultProps.title ?? entry.name))}</h2>
            <p style="color: var(--studio-text-2); margin-top: 10px; max-width: 48ch;">${esc(String(entry.defaultProps.subtitle ?? entry.description))}</p>
            <p style="color: var(--studio-text-2); font-size: 13.5px; margin-top: 22px; padding-top: 16px; border-top: 1px solid var(--studio-border);">
              Source code for paid Launch Kit components is never exposed in public static assets or GitHub. Entitled buyers receive a checksum-verified archive containing a signed license certificate via /account.
            </p>
          </div>
        </div>
      </div>

      <div class="tier-panel tier-panel-featured" style="padding: 24px;">
        <h2 style="font-size: 20px;">Included in Launch Kit ($29)</h2>
        <p style="font-size: 14.5px; color: var(--ink-secondary);">
          One-time purchase unlocks all 30 motion components, 5 complete launch templates, commercial output rights, and perpetual offline rights for v1.0.0.
        </p>
        <ul class="check-list">
          <li>Delivered as a checksum-verified tar.gz containing a signed license certificate</li>
          <li>Signed Ed25519 offline license certificate included</li>
          <li>Installs offline after Ed25519 signature verification via install-kit.mjs</li>
        </ul>
        <div style="display: flex; gap: 10px; flex-wrap: wrap; margin-top: 6px;">
          <a class="btn btn-primary" href="/pricing">Get Launch Kit · $29</a>
          <a class="btn btn-secondary" href="/account">Buyer download portal</a>
        </div>
      </div>
    </div>`;

  const relatedHtml = related.map((item) => `
    <a class="pending-slot" href="/skills/${encodeURIComponent(item.slug)}">
      <div class="pending-slot-head">
        <strong>${esc(item.name)}</strong>
        <span class="pill ${item.access === 'free' ? 'pill-live' : 'pill-paid'}">${item.access === 'free' ? 'Free' : 'Launch Kit'}</span>
      </div>
      <p style="font-size: 14px; color: var(--ink-secondary);">${esc(item.description)}</p>
      <span class="mono" style="font-size: 12px; color: var(--ink-muted);">${esc(item.slug)} · ${item.duration}s</span>
    </a>`).join('');

  const bodyHtml = `
  <section class="page-header">
    <div class="container">
      <nav class="breadcrumbs" aria-label="Breadcrumb">
        <a href="/">Home</a> <span>/</span> <a href="/skills">Skills</a> <span>/</span> <span aria-current="page">${esc(entry.name)}</span>
      </nav>
      <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-top: 14px;">
        <span class="pill ${entry.access === 'free' ? 'pill-live' : 'pill-paid'}">${entry.access === 'free' ? 'Free · Open Source' : 'Launch Kit · $29 one-time'}</span>
        <span class="pill pill-neutral">${esc(entry.categoryLabel)}</span>
        <span class="pill pill-neutral mono">v${esc(entry.version)} · ${entry.duration}s · ${esc(entry.aspectRatios.join(' / '))}</span>
      </div>
      <h1>${esc(entry.name)}</h1>
      <p>${esc(entry.description)}</p>
    </div>
  </section>

  <section class="band">
    <div class="container">
      ${stageSectionHtml}
    </div>
  </section>

  <section class="band">
    <div class="container">
      <h2 style="margin-bottom: 18px;">Validated parameter schema</h2>
      <p style="color: var(--ink-secondary); margin-bottom: 20px; max-width: 62ch;">
        Text fields assign strictly through textContent; raw HTML, external URLs, and arbitrary CSS are rejected by the motion protocol.
      </p>
      <div class="data-table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Parameter</th>
              <th>Type</th>
              <th>Default</th>
              <th>Validation rule</th>
              <th>Purpose</th>
            </tr>
          </thead>
          <tbody>
            ${propRowsHtml}
          </tbody>
        </table>
      </div>
    </div>
  </section>

  <section class="band band-mint">
    <div class="container">
      <h2 style="margin-bottom: 18px;">Install and agent usage</h2>
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 20px;">
        <div class="code-panel">
          <div class="code-panel-head">
            <span>CLI command</span>
            <button type="button" class="btn btn-outline-dark btn-sm" data-copy-text="${esc(entry.installCommand)}" data-track="free_install_copy" data-track-label="skill-${esc(entry.slug)}">Copy</button>
          </div>
          <pre><code>${esc(entry.installCommand)}</code></pre>
        </div>
        <div class="code-panel">
          <div class="code-panel-head">
            <span>Codex / Claude Code prompt</span>
            <button type="button" class="btn btn-outline-dark btn-sm" data-copy-text="${esc(entry.agentPromptExample)}">Copy</button>
          </div>
          <pre><code>${esc(entry.agentPromptExample)}</code></pre>
        </div>
      </div>
    </div>
  </section>

  ${related.length > 0 ? `
  <section class="band">
    <div class="container">
      <h2 style="margin-bottom: 18px;">More in ${esc(entry.categoryLabel)}</h2>
      <div class="pending-grid">
        ${relatedHtml}
      </div>
    </div>
  </section>` : ''}
  `;

  const seo = buildSeoMeta({
    publicUrl: config.publicUrl,
    path: `/skills/${entry.slug}`,
    title: `${entry.name} (${entry.categoryLabel}) | Framino Skills`,
    description: `${entry.description} Editable ${entry.duration}s OpenFilm motion component supporting ${entry.aspectRatios.join(' and ')}.`,
    ogImageSlug: `skill-${entry.slug}`,
    jsonLd: [
      buildBreadcrumbJsonLd(config.publicUrl, [
        { name: 'Home', path: '/' },
        { name: 'Skills', path: '/skills' },
        { name: entry.name, path: `/skills/${entry.slug}` },
      ]),
    ],
  });

  return renderLayout({ config, seo, currentPath: `/skills/${entry.slug}`, bodyHtml, signedInEmail });
}
