// @ts-check
import { getAllCatalogEntries, getCatalogEntry } from '../../catalog/skills-catalog.mjs';
import { buildBreadcrumbJsonLd, buildSeoMeta } from '../../growth/seo.mjs';
import {
  DEFAULT_LOCALE,
  fmt,
  getCategoryLabel,
  getComponentCopy,
  getMessages,
  localizePropConstraints,
  localizePropDescription,
} from '../../i18n/index.mjs';
import { esc, renderLayout } from '../layout.mjs';

/**
 * @typedef {import('../../config.mjs').WebConfig} WebConfig
 * @typedef {import('../../i18n/index.mjs').Locale} Locale
 */

/** @param {{ config: WebConfig, slug: string, signedInEmail?: string | null, locale?: Locale, searchParams?: URLSearchParams | null }} params */
export function renderSkillDetailPage({ config, slug, signedInEmail = null, locale = DEFAULT_LOCALE, searchParams = null }) {
  const entry = getCatalogEntry(slug);
  if (!entry) return null;

  const m = getMessages(locale);
  const compCopy = getComponentCopy(entry.slug, locale);
  const localName = compCopy?.name ?? entry.name;
  const localDesc = compCopy?.description ?? entry.description;
  const localCategory = getCategoryLabel(entry.category, locale);

  const isLive = entry.availability === 'live' && entry.access === 'free';
  const related = getAllCatalogEntries()
    .filter((item) => item.category === entry.category && item.slug !== entry.slug)
    .slice(0, 4);

  const propRowsHtml = entry.propSpecs.map((spec) => {
    const typeLabel = m.skillDetail.propTypes[spec.type] ?? spec.type;
    const localConstraint = localizePropConstraints(spec.constraints, locale);
    const localPurpose = localizePropDescription(spec.name, spec.description, locale);
    return `
    <tr>
      <td class="mono" style="font-weight: 500; color: var(--forest);">${esc(spec.name)}</td>
      <td class="mono">${esc(typeLabel)}</td>
      <td class="mono">${esc(spec.defaultValue === '' ? m.common.emptyValue : String(spec.defaultValue))}</td>
      <td>${esc(localConstraint)}</td>
      <td>${esc(localPurpose)}</td>
    </tr>`;
  }).join('');

  const liveControlsHtml = isLive
    ? entry.propSpecs
      .filter((spec) => spec.type === 'text' || spec.type === 'color' || spec.type === 'number' || spec.type === 'enum' || spec.type === 'boolean')
      .map((spec) => {
        const typeLabel = m.skillDetail.propTypes[spec.type] ?? spec.type;
        return `
        <div class="field-group">
          <label class="field-label" for="prop-${esc(spec.name)}">${esc(spec.name)} <span class="mono" style="color: var(--ink-muted); font-weight: 400;">(${esc(typeLabel)})</span></label>
          <input class="field-input" id="prop-${esc(spec.name)}" type="${spec.type === 'number' ? 'number' : 'text'}" value="${esc(String(spec.defaultValue))}" data-prop-input="${esc(spec.name)}">
        </div>`;
      })
      .join('')
    : '';

  const stageSectionHtml = isLive
    ? `
    <div class="workbench-grid" data-component-workbench data-component-slug="${esc(entry.slug)}" data-component-duration="${entry.duration}">
      <div class="preview-stage-box">
        <div class="screening-topbar">
          <div class="screening-title-group">
            <span class="screening-dot" aria-hidden="true"></span>
            <span class="screening-name">${esc(fmt(m.skillDetail.livePreviewTitle, { slug: entry.slug, version: entry.version }))}</span>
          </div>
          <div class="ratio-switch" role="group" aria-label="${esc(m.home.ratioAria)}">
            <button type="button" class="ratio-btn" data-preview-ratio="16:9" aria-pressed="true">16:9</button>
            <button type="button" class="ratio-btn" data-preview-ratio="9:16" aria-pressed="false">9:16</button>
          </div>
        </div>
        <div class="preview-iframe-wrap">
          <div class="preview-iframe-shell" data-preview-shell>
            <iframe data-preview-frame title="${esc(fmt(m.skillDetail.liveIframeTitle, { name: localName }))}" sandbox="allow-scripts allow-same-origin" src="/api/skills/${encodeURIComponent(entry.slug)}/preview?ratio=16:9"></iframe>
          </div>
        </div>
        <div class="scrubber-bar">
          <button type="button" class="btn btn-on-dark btn-sm" data-preview-play>${esc(m.common.play)}</button>
          <input type="range" min="0" max="${entry.duration}" step="0.04" value="1.60" aria-label="${esc(m.skillDetail.scrubAria)}" data-preview-scrubber>
          <span class="scrubber-time" data-preview-time>1.60s / ${entry.duration.toFixed(1)}s</span>
        </div>
      </div>

      <div class="tier-panel" style="padding: 22px;">
        <h2 style="font-size: 18px;">${esc(m.skillDetail.interactiveParamsHeading)}</h2>
        <p style="font-size: 14px; color: var(--ink-secondary);">
          ${esc(m.skillDetail.interactiveParamsBody)}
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
            <span class="screening-name">${esc(fmt(m.skillDetail.privateStageTitle, { slug: entry.slug, version: entry.version }))}</span>
          </div>
          <span class="pill pill-paid">${esc(m.common.launchKitPriceBadge)}</span>
        </div>
        <div style="padding: 36px 28px; background: var(--well);">
          <div style="border: 1px solid var(--studio-border); padding: 28px; border-radius: 4px; background: var(--studio-bg);">
            <div class="mono" style="font-size: 12px; color: var(--studio-accent); margin-bottom: 10px;">${esc(localCategory)} · ${entry.duration}s · ${esc(entry.aspectRatios.join(m.skillDetail.ratiosJoin))}</div>
            <h2 style="color: var(--cream); font-size: 26px;">${esc(localName)}</h2>
            <p style="color: var(--studio-text-2); margin-top: 10px; max-width: 48ch;">${esc(localDesc)}</p>
            <p style="color: var(--studio-text-2); font-size: 13.5px; margin-top: 22px; padding-top: 16px; border-top: 1px solid var(--studio-border);">
              ${esc(m.skillDetail.privateNotice)}
            </p>
          </div>
        </div>
      </div>

      <div class="tier-panel tier-panel-featured" style="padding: 24px;">
        <h2 style="font-size: 20px;">${esc(m.skillDetail.includedHeading)}</h2>
        <p style="font-size: 14.5px; color: var(--ink-secondary);">
          ${esc(m.skillDetail.includedBody)}
        </p>
        <ul class="check-list">
          ${m.skillDetail.includedBullets.map((b) => `<li>${esc(b)}</li>`).join('')}
        </ul>
        <div style="display: flex; gap: 10px; flex-wrap: wrap; margin-top: 6px;">
          <a class="btn btn-primary" href="/pricing">${esc(fmt(m.home.ctaGetLaunchKit, { price: '$29' }))}</a>
          <a class="btn btn-secondary" href="/account">${esc(m.skillDetail.buyerPortalBtn)}</a>
        </div>
      </div>
    </div>`;

  const relatedHtml = related.map((item) => {
    const relCopy = getComponentCopy(item.slug, locale);
    return `
    <a class="pending-slot" href="/skills/${encodeURIComponent(item.slug)}">
      <div class="pending-slot-head">
        <strong>${esc(relCopy?.name ?? item.name)}</strong>
        <span class="pill ${item.access === 'free' ? 'pill-live' : 'pill-paid'}">${esc(item.access === 'free' ? m.common.freeBadge : m.common.launchKitBadge)}</span>
      </div>
      <p style="font-size: 14px; color: var(--ink-secondary);">${esc(relCopy?.description ?? item.description)}</p>
      <span class="mono" style="font-size: 12px; color: var(--ink-muted);">${esc(item.slug)} · ${item.duration}s</span>
    </a>`;
  }).join('');

  const bodyHtml = `
  <section class="page-header">
    <div class="container">
      <nav class="breadcrumbs" aria-label="${esc(m.common.breadcrumbAria)}">
        <a href="/">${esc(m.nav.home)}</a> <span>/</span> <a href="/skills">${esc(m.nav.skills)}</a> <span>/</span> <span aria-current="page">${esc(localName)}</span>
      </nav>
      <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-top: 14px;">
        <span class="pill ${entry.access === 'free' ? 'pill-live' : 'pill-paid'}">${esc(entry.access === 'free' ? m.common.freeOpenSourceBadge : m.common.launchKitOneTimeBadge)}</span>
        <span class="pill pill-neutral">${esc(localCategory)}</span>
        <span class="pill pill-neutral mono">v${esc(entry.version)} · ${entry.duration}s · ${esc(entry.aspectRatios.join(' / '))}</span>
      </div>
      <h1>${esc(localName)}</h1>
      <p>${esc(localDesc)}</p>
    </div>
  </section>

  <section class="band">
    <div class="container">
      ${stageSectionHtml}
    </div>
  </section>

  <section class="band">
    <div class="container">
      <h2 style="margin-bottom: 18px;">${esc(m.skillDetail.schemaHeading)}</h2>
      <p style="color: var(--ink-secondary); margin-bottom: 20px; max-width: 62ch;">
        ${esc(m.skillDetail.schemaSub)}
      </p>
      <div class="data-table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>${esc(m.skillDetail.colParameter)}</th>
              <th>${esc(m.skillDetail.colType)}</th>
              <th>${esc(m.skillDetail.colDefault)}</th>
              <th>${esc(m.skillDetail.colValidation)}</th>
              <th>${esc(m.skillDetail.colPurpose)}</th>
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
      <h2 style="margin-bottom: 18px;">${esc(m.skillDetail.installHeading)}</h2>
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 20px;">
        <div class="code-panel">
          <div class="code-panel-head">
            <span>${esc(m.skillDetail.cliCommandLabel)}</span>
            <button type="button" class="btn btn-outline-dark btn-sm" data-copy-text="${esc(entry.installCommand)}" data-track="free_install_copy" data-track-label="skill-${esc(entry.slug)}">${esc(m.common.copy)}</button>
          </div>
          <pre><code>${esc(entry.installCommand)}</code></pre>
        </div>
        <div class="code-panel">
          <div class="code-panel-head">
            <span>${esc(m.skillDetail.agentPromptLabel)}</span>
            <button type="button" class="btn btn-outline-dark btn-sm" data-copy-text="${esc(entry.agentPromptExample)}">${esc(m.common.copy)}</button>
          </div>
          <pre><code>${esc(entry.agentPromptExample)}</code></pre>
        </div>
      </div>
    </div>
  </section>

  ${related.length > 0 ? `
  <section class="band">
    <div class="container">
      <h2 style="margin-bottom: 18px;">${esc(fmt(m.skillDetail.moreInCategory, { category: localCategory }))}</h2>
      <div class="pending-grid">
        ${relatedHtml}
      </div>
    </div>
  </section>` : ''}
  `;

  const seo = buildSeoMeta({
    publicUrl: config.publicUrl,
    path: `/skills/${entry.slug}`,
    locale,
    title: fmt(m.skillDetail.seoTitle, { name: localName, category: localCategory }),
    description: fmt(m.skillDetail.seoDescription, {
      description: localDesc,
      duration: entry.duration,
      ratios: entry.aspectRatios.join(m.skillDetail.ratiosJoin),
    }),
    ogImageSlug: `skill-${entry.slug}`,
    jsonLd: [
      buildBreadcrumbJsonLd(config.publicUrl, [
        { name: m.nav.home, path: '/' },
        { name: m.nav.skills, path: '/skills' },
        { name: localName, path: `/skills/${entry.slug}` },
      ]),
    ],
  });

  return renderLayout({ config, seo, currentPath: `/skills/${entry.slug}`, bodyHtml, signedInEmail, locale, searchParams });
}
