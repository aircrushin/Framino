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

  const defaultPropsJson = JSON.stringify(
    {
      component: entry.slug,
      duration: entry.duration,
      aspectRatio: entry.aspectRatios[0] ?? '16:9',
      props: entry.defaultProps,
    },
    null,
    2
  );

  const propRowsHtml = entry.propSpecs.map((spec) => {
    const typeLabel = m.skillDetail.propTypes[spec.type] ?? spec.type;
    const localConstraint = localizePropConstraints(spec.constraints, locale);
    const localPurpose = localizePropDescription(spec.name, spec.description, locale);
    return `
    <tr>
      <td class="mono" style="font-weight: 500; color: var(--forest);">${esc(spec.name)}</td>
      <td><span class="pill pill-neutral mono">${esc(typeLabel)}</span></td>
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
          <label class="field-label" for="prop-${esc(spec.name)}">${esc(spec.name)} <span class="mono field-type-hint">(${esc(typeLabel)})</span></label>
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

      <div class="surface-card detail-controls-card">
        <h2>${esc(m.skillDetail.interactiveParamsHeading)}</h2>
        <p class="detail-controls-sub">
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
            <span class="screening-dot" aria-hidden="true"></span>
            <span class="screening-name">${esc(fmt(m.skillDetail.privateStageTitle, { slug: entry.slug, version: entry.version }))}</span>
          </div>
          <span class="pill pill-mint-dark">${esc(m.common.launchKitPriceBadge)}</span>
        </div>
        <div class="detail-cover-stage">
          <div class="detail-cover-frame">
            <img class="detail-cover-img" src="${esc(entry.coverPath)}" alt="${esc(fmt(m.skills.componentCoverAlt, { name: localName }))}" width="1280" height="720" loading="eager" decoding="async">
          </div>
        </div>
        <div class="detail-cover-footer">
          <div class="detail-cover-meta-row">
            <span class="mono detail-cover-caption">${esc(fmt(m.skillDetail.privateCoverCaption, { duration: entry.duration }))}</span>
            <span class="mono private-spec-meta">${esc(localCategory)} · ${esc(entry.aspectRatios.join(m.skillDetail.ratiosJoin))}</span>
          </div>
          <p class="private-spec-notice">
            ${esc(m.skillDetail.privateNotice)}
          </p>
        </div>
      </div>

      <div class="tier-panel tier-panel-obsidian">
        <div class="tier-obsidian-cap">${esc(m.common.launchKitOneTimeBadge)}</div>
        <div class="tier-panel-inner">
          <h2>${esc(m.skillDetail.includedHeading)}</h2>
          <p class="tier-tagline">
            ${esc(m.skillDetail.includedBody)}
          </p>
          <ul class="check-list">
            ${m.skillDetail.includedBullets.map((b) => `<li>${esc(b)}</li>`).join('')}
          </ul>
          <div class="tier-panel-actions">
            <a class="btn btn-on-dark" href="/pricing">${esc(fmt(m.home.ctaGetLaunchKit, { price: '$29' }))} <span aria-hidden="true">&#8594;</span></a>
            <a class="btn btn-outline-dark" href="/account">${esc(m.skillDetail.buyerPortalBtn)}</a>
          </div>
        </div>
      </div>
    </div>`;

  const relatedHtml = related.map((item) => {
    const relCopy = getComponentCopy(item.slug, locale);
    const relName = relCopy?.name ?? item.name;
    return `
    <a class="template-card template-card-with-cover related-card" href="/skills/${encodeURIComponent(item.slug)}">
      <div class="template-card-media">
        <img class="template-card-cover" src="${esc(item.coverPath)}" alt="${esc(fmt(m.skills.componentCoverAlt, { name: relName }))}" width="1280" height="720" loading="lazy" decoding="async">
        <span class="skill-card-badge-tl pill ${item.access === 'free' ? 'pill-live' : 'pill-paid'}">${esc(item.access === 'free' ? m.common.freeBadge : m.common.launchKitBadge)}</span>
        <span class="skill-card-badge-br mono">${item.duration}s · ${esc(item.aspectRatios.join(' / '))}</span>
      </div>
      <div class="template-card-body">
        <div class="template-card-head">
          <strong>${esc(relName)}</strong>
        </div>
        <p class="template-card-desc">${esc(relCopy?.description ?? item.description)}</p>
        <div class="skill-card-foot">
          <span class="mono skill-card-props">${esc(item.slug)} · ${item.duration}s</span>
          <span class="skill-card-cta">${esc(item.access === 'free' ? m.skills.previewBtn : m.skills.inspectBtn)} &#8594;</span>
        </div>
      </div>
    </a>`;
  }).join('');

  const bodyHtml = `
  <section class="page-header">
    <div class="container">
      <nav class="breadcrumbs" aria-label="${esc(m.common.breadcrumbAria)}">
        <a href="/">${esc(m.nav.home)}</a> <span>/</span> <a href="/skills">${esc(m.nav.skills)}</a> <span>/</span> <span aria-current="page">${esc(localName)}</span>
      </nav>
      <div class="header-pills">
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

  <section class="band band-subtle">
    <div class="container">
      <div class="section-head">
        <div>
          <h2>${esc(m.skillDetail.schemaHeading)}</h2>
          <p class="section-sub">
            ${esc(m.skillDetail.schemaSub)}
          </p>
        </div>
      </div>
      <div class="surface-card table-card">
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
    </div>
  </section>

  <section class="band">
    <div class="container">
      <div class="section-head">
        <div>
          <h2>${esc(m.skillDetail.installHeading)}</h2>
        </div>
      </div>
      <div class="code-blocks-grid">
        <div class="code-panel">
          <div class="code-panel-head">
            <span class="code-panel-label"><span class="code-dot" aria-hidden="true"></span>${esc(m.skillDetail.cliCommandLabel)}</span>
            <button type="button" class="btn btn-outline-dark btn-sm" data-copy-text="${esc(entry.installCommand)}" data-track="free_install_copy" data-track-label="skill-${esc(entry.slug)}">${esc(m.common.copy)}</button>
          </div>
          <pre><code>${esc(entry.installCommand)}</code></pre>
        </div>
        <div class="code-panel">
          <div class="code-panel-head">
            <span class="code-panel-label"><span class="code-dot" aria-hidden="true"></span>${esc(m.skillDetail.agentPromptLabel)}</span>
            <button type="button" class="btn btn-outline-dark btn-sm" data-copy-text="${esc(entry.agentPromptExample)}">${esc(m.common.copy)}</button>
          </div>
          <pre style="white-space: pre-wrap;"><code>${esc(entry.agentPromptExample)}</code></pre>
        </div>
        <div class="code-panel code-panel-span">
          <div class="code-panel-head">
            <span class="code-panel-label"><span class="code-dot" aria-hidden="true"></span>${esc(m.skillDetail.jsonConfigLabel)}</span>
            <button type="button" class="btn btn-outline-dark btn-sm" data-copy-text="${esc(defaultPropsJson)}">${esc(m.common.copy)}</button>
          </div>
          <pre><code>${esc(defaultPropsJson)}</code></pre>
        </div>
      </div>
    </div>
  </section>

  ${related.length > 0 ? `
  <section class="band band-subtle">
    <div class="container">
      <div class="section-head">
        <div>
          <h2>${esc(fmt(m.skillDetail.moreInCategory, { category: localCategory }))}</h2>
        </div>
      </div>
      <div class="template-grid">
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
