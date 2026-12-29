// @ts-check
import {
  CATEGORY_LABELS,
  getAllCatalogEntries,
  getCatalogStats,
  getTemplateCatalogEntries,
  getTemplateCoverPath,
  SKILL_PACKAGES,
} from '../../catalog/skills-catalog.mjs';
import { formatUsd } from '../../commerce/catalog.mjs';
import { buildBreadcrumbJsonLd, buildSeoMeta } from '../../growth/seo.mjs';
import {
  DEFAULT_LOCALE,
  fmt,
  getCategoryLabel,
  getComponentCopy,
  getMessages,
  getSkillPackageCopy,
  getTemplateCopy,
} from '../../i18n/index.mjs';
import { esc, renderLayout } from '../layout.mjs';

/**
 * @typedef {import('../../config.mjs').WebConfig} WebConfig
 * @typedef {import('../../i18n/index.mjs').Locale} Locale
 */

/** @param {{ config: WebConfig, searchParams: URLSearchParams, signedInEmail?: string | null, locale?: Locale }} params */
export function renderSkillsPage({ config, searchParams, signedInEmail = null, locale = DEFAULT_LOCALE }) {
  const m = getMessages(locale);
  const initialCategory = (searchParams.get('category') ?? 'all').trim().toLowerCase() || 'all';
  const initialAccess = (searchParams.get('access') ?? 'all').trim().toLowerCase() || 'all';
  const initialQuery = (searchParams.get('q') ?? '').trim();
  const normalizedQuery = initialQuery.toLowerCase();

  const allEntries = getAllCatalogEntries();
  const templates = getTemplateCatalogEntries();
  const stats = getCatalogStats();

  const localizedEntries = allEntries.map((entry) => {
    const copy = getComponentCopy(entry.slug, locale);
    const localName = copy?.name ?? entry.name;
    const localDesc = copy?.description ?? entry.description;
    const localCat = getCategoryLabel(entry.category, locale);
    const searchText = `${entry.slug} ${entry.name} ${localName} ${entry.categoryLabel} ${localCat} ${entry.description} ${localDesc} ${entry.tags.join(' ')}`.toLowerCase();
    const visible =
      (initialCategory === 'all' || entry.category === initialCategory) &&
      (initialAccess === 'all' || entry.access === initialAccess) &&
      (!normalizedQuery || searchText.includes(normalizedQuery));
    return { entry, localName, localDesc, localCat, searchText, visible };
  });
  const visibleCount = localizedEntries.filter((item) => item.visible).length;

  const packagesHtml = SKILL_PACKAGES.map((pkg) => {
    const pkgCopy = getSkillPackageCopy(pkg.id, locale);
    const templateUnit = pkg.templateCount === 1 ? m.skills.templateSingular : m.skills.templatePlural;
    const isPaid = pkg.access === 'paid';
    return `
    <article class="tier-panel pkg-card${isPaid ? ' tier-panel-featured' : ''}">
      <div class="tier-panel-head">
        <h2 class="pkg-card-title">${esc(pkgCopy?.name ?? pkg.name)}</h2>
        <span class="pill ${isPaid ? 'pill-paid' : 'pill-live'}">${esc(isPaid ? `${formatUsd(pkg.priceCents)} ${m.common.oneTimeSuffix}` : m.common.freeMitBadge)}</span>
      </div>
      <p class="pkg-card-summary">${esc(pkgCopy?.summary ?? pkg.summary)}</p>
      <div class="mono pkg-card-meta">${esc(fmt(m.skills.packageMeta, { version: pkg.version, components: pkg.componentCount, templates: pkg.templateCount, templateUnit }))}</div>
      <div class="cli-bar">
        <code>${esc(pkg.installCommand)}</code>
        <button type="button" class="btn btn-mint btn-sm" data-copy-text="${esc(pkg.installCommand)}" data-track="free_install_copy" data-track-label="pkg-${esc(pkg.id)}">${esc(m.common.copy)}</button>
      </div>
    </article>`;
  }).join('');

  const templatesHtml = templates.map((tpl) => {
    const tplCopy = getTemplateCopy(tpl.id, locale);
    const meta = tpl.overlayCount > 0
      ? fmt(m.skills.templateOverlayMeta, {
        duration: tpl.duration,
        scenes: tpl.sceneCount,
        overlays: tpl.overlayCount,
        ratios: tpl.aspectRatios.join(' / '),
      })
      : fmt(m.skills.templateMeta, {
        duration: tpl.duration,
        scenes: tpl.sceneCount,
        ratios: tpl.aspectRatios.join(' / '),
      });
    const componentPills = tpl.componentIds
      .map((slug) => `<a class="pill pill-neutral mono" href="/skills/${encodeURIComponent(slug)}">${esc(slug)}</a>`)
      .join('');
    const tplName = tplCopy?.name ?? tpl.name;
    const tplCover = getTemplateCoverPath(tpl.id);
    return `
    <article class="template-card template-card-with-cover" data-template-id="${esc(tpl.id)}">
      <div class="template-card-media">
        <img class="template-card-cover" src="${esc(tplCover)}" alt="${esc(fmt(m.skills.templateCoverAlt, { name: tplName }))}" width="1280" height="720" loading="lazy" decoding="async">
        <span class="skill-card-badge-tl pill ${tpl.access === 'free' ? 'pill-live' : 'pill-paid'}">${esc(tpl.access === 'free' ? m.common.freeLiveBadge : m.common.launchKitBadge)}</span>
        <span class="skill-card-badge-br mono">${esc(meta)}</span>
      </div>
      <div class="template-card-body">
        <div class="template-card-head">
          <div>
            <h3>${esc(tplName)}</h3>
            <div class="mono template-card-meta">${esc(tpl.id)} · ${esc(meta)}</div>
          </div>
        </div>
        <p class="template-card-desc">${esc(tplCopy?.description ?? tpl.description)}</p>
        <div class="template-card-pills">
          ${componentPills}
        </div>
      </div>
    </article>`;
  }).join('');

  const categorySidebarBtns = [
    { id: 'all', label: fmt(m.skills.allCategories, { count: stats.totalComponents }), count: null },
    ...Object.keys(CATEGORY_LABELS).map((id) => ({
      id,
      label: getCategoryLabel(id, locale),
      count: stats.byCategory[id] ?? 0,
    })),
  ]
    .map((item) => `
      <button type="button" class="facet-btn" data-filter-category="${esc(item.id)}" aria-pressed="${initialCategory === item.id ? 'true' : 'false'}">
        <span>${esc(item.label)}</span>
        ${item.count !== null ? `<span class="facet-count mono">${item.count}</span>` : ''}
      </button>`)
    .join('');

  const accessSidebarBtns = [
    { id: 'all', label: m.skills.allTiers, count: stats.totalComponents },
    { id: 'free', label: fmt(m.skills.freeLiveCount, { count: stats.liveFreeCount }), count: stats.liveFreeCount },
    { id: 'paid', label: fmt(m.skills.launchKitCount, { count: stats.paidCatalogCount }), count: stats.paidCatalogCount },
  ]
    .map((item) => `
      <button type="button" class="facet-btn" data-filter-access="${esc(item.id)}" aria-pressed="${initialAccess === item.id ? 'true' : 'false'}">
        <span>${esc(item.label)}</span>
      </button>`)
    .join('');

  const cardsHtml = localizedEntries.map(({ entry, localName, localDesc, localCat, searchText, visible }, idx) => `
    <article class="skill-card" data-catalog-row data-category="${esc(entry.category)}" data-access="${esc(entry.access)}" data-search="${esc(searchText)}"${visible ? '' : ' hidden'}>
      <a class="skill-card-media" href="/skills/${encodeURIComponent(entry.slug)}" tabindex="-1">
        <img class="skill-card-cover" src="${esc(entry.coverPath)}" alt="${esc(fmt(m.skills.componentCoverAlt, { name: localName }))}" width="1280" height="720" loading="${idx < 6 ? 'eager' : 'lazy'}" decoding="async">
        <span class="skill-card-badge-tl pill ${entry.access === 'free' ? 'pill-live' : 'pill-paid'}">${esc(entry.access === 'free' ? m.common.freeLiveBadge : m.common.launchKitBadge)}</span>
        <span class="skill-card-badge-br mono">${entry.duration}s · ${esc(entry.aspectRatios.join(' / '))}</span>
      </a>
      <div class="skill-card-body">
        <div class="skill-card-head">
          <a class="skill-card-title" href="/skills/${encodeURIComponent(entry.slug)}">${esc(localName)}</a>
          <div class="skill-card-slug mono">${esc(entry.slug)} · ${esc(localCat)}</div>
        </div>
        <p class="skill-card-desc">${esc(localDesc)}</p>
        <div class="skill-card-foot">
          <span class="mono skill-card-props">${esc(fmt(m.skills.propsCount, { count: entry.propSpecs.length }))}</span>
          <a class="skill-card-cta" href="/skills/${encodeURIComponent(entry.slug)}">${esc(entry.access === 'free' ? m.skills.previewBtn : m.skills.inspectBtn)} <span aria-hidden="true">&#8594;</span></a>
        </div>
      </div>
    </article>`).join('');

  const bodyHtml = `
  <section class="page-header">
    <div class="container">
      <nav class="breadcrumbs" aria-label="${esc(m.common.breadcrumbAria)}">
        <a href="/">${esc(m.nav.home)}</a> <span>/</span> <span aria-current="page">${esc(m.nav.skills)}</span>
      </nav>
      <h1>${esc(m.skills.heading)}</h1>
      <p>
        ${esc(fmt(m.skills.lead, { protocolVersion: stats.protocolVersion }))}
      </p>
    </div>
  </section>

  <section class="band" data-skills-catalog data-initial-category="${esc(initialCategory)}" data-initial-access="${esc(initialAccess)}">
    <div class="container">
      <div class="skills-explorer">
        <aside class="skills-sidebar" aria-label="${esc(m.skills.filtersHeading)}">
          <div class="skills-sidebar-head">
            <span class="skills-sidebar-title">${esc(m.skills.filtersHeading)}</span>
            <button type="button" class="facet-reset-link" data-catalog-reset>${esc(m.common.resetFilters)}</button>
          </div>
          <div class="facet-group">
            <div class="facet-group-label">${esc(m.skills.tierGroupLabel)}</div>
            <div class="facet-list" role="group" aria-label="${esc(m.skills.filterTierAria)}">
              ${accessSidebarBtns}
            </div>
          </div>
          <div class="facet-group">
            <div class="facet-group-label">${esc(m.skills.categoryGroupLabel)}</div>
            <div class="facet-list" role="group" aria-label="${esc(m.skills.filterCategoryAria)}">
              ${categorySidebarBtns}
            </div>
          </div>
        </aside>

        <div class="skills-main">
          <div class="skills-main-topbar">
            <div>
              <h2>${esc(fmt(m.skills.registryHeading, { total: stats.totalComponents }))}</h2>
              <p class="skills-count" data-catalog-count>${esc(fmt(m.skills.shownCount, { visible: visibleCount, total: allEntries.length }))}</p>
            </div>
            <label class="search-field-wrap">
              <span class="sr-only">${esc(m.skills.searchLabel)}</span>
              <svg class="search-icon" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="9" cy="9" r="6"/><line x1="13.5" y1="13.5" x2="17.5" y2="17.5"/></svg>
              <input class="search-input" type="search" name="q" placeholder="${esc(m.skills.searchPlaceholder)}" value="${esc(initialQuery)}" data-catalog-search>
            </label>
          </div>

          <div class="notice-box skills-boundary-note">
            <strong>${esc(m.skills.publicBoundaryStrong)}</strong> ${esc(fmt(m.skills.publicBoundaryText, { freeCount: stats.liveFreeCount, paidCount: stats.paidCatalogCount }))}
          </div>

          <div class="skills-card-grid">
            ${cardsHtml}
          </div>

          <div class="empty-state-card" data-catalog-empty${visibleCount > 0 ? ' hidden' : ''}>
            <h3>${esc(m.skills.noMatchesTitle)}</h3>
            <p>${esc(m.skills.noMatchesBody)}</p>
            <button type="button" class="btn btn-secondary btn-sm" data-catalog-reset>${esc(m.common.resetFilters)}</button>
          </div>
        </div>
      </div>
    </div>
  </section>

  <section class="band band-subtle">
    <div class="container">
      <div class="section-head">
        <div>
          <h2>${esc(fmt(m.skills.templatesHeading, { count: templates.length }))}</h2>
          <p class="section-sub">${esc(m.skills.templatesSub)}</p>
        </div>
      </div>
      <div class="template-grid">
        ${templatesHtml}
      </div>
    </div>
  </section>

  <section class="band">
    <div class="container">
      <div class="section-head">
        <div>
          <h2>${esc(m.skills.packagesHeading)}</h2>
        </div>
      </div>
      <div class="pkg-grid">
        ${packagesHtml}
      </div>
    </div>
  </section>
  `;

  const seo = buildSeoMeta({
    publicUrl: config.publicUrl,
    path: '/skills',
    locale,
    title: m.skills.seoTitle,
    description: fmt(m.skills.seoDescription, { total: stats.totalComponents }),
    ogImageSlug: 'skills',
    jsonLd: [
      buildBreadcrumbJsonLd(config.publicUrl, [
        { name: m.nav.home, path: '/' },
        { name: m.nav.skills, path: '/skills' },
      ]),
      {
        '@context': 'https://schema.org',
        '@type': 'ItemList',
        name: m.skills.itemListName,
        numberOfItems: allEntries.length,
        itemListElement: localizedEntries.slice(0, 12).map(({ entry, localName }, idx) => ({
          '@type': 'ListItem',
          position: idx + 1,
          name: localName,
          url: `${config.publicUrl}/skills/${entry.slug}`,
        })),
      },
    ],
  });

  return renderLayout({ config, seo, currentPath: '/skills', bodyHtml, signedInEmail, locale, searchParams });
}
