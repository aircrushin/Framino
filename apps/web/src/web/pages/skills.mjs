// @ts-check
import {
  CATEGORY_LABELS,
  getAllCatalogEntries,
  getCatalogStats,
  getTemplateCatalogEntries,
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
    return `
    <article class="tier-panel${pkg.access === 'paid' ? ' tier-panel-featured' : ''}" style="gap: 12px; padding: 22px;">
      <div style="display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap;">
        <h2 style="font-size: 18px;">${esc(pkgCopy?.name ?? pkg.name)}</h2>
        <span class="pill ${pkg.access === 'free' ? 'pill-live' : 'pill-paid'}">${esc(pkg.access === 'free' ? m.common.freeMitBadge : `${formatUsd(pkg.priceCents)} ${m.common.oneTimeSuffix}`)}</span>
      </div>
      <p style="font-size: 14.5px; color: var(--ink-secondary);">${esc(pkgCopy?.summary ?? pkg.summary)}</p>
      <div class="mono" style="font-size: 12.5px; color: var(--ink-muted);">${esc(fmt(m.skills.packageMeta, { version: pkg.version, components: pkg.componentCount, templates: pkg.templateCount, templateUnit }))}</div>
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
    return `
    <article class="pending-slot" data-template-id="${esc(tpl.id)}">
      <div class="pending-slot-head">
        <div>
          <h3 style="font-size: 17px;">${esc(tplCopy?.name ?? tpl.name)}</h3>
          <div class="mono" style="font-size: 12px; color: var(--ink-muted); margin-top: 2px;">${esc(tpl.id)} · ${esc(meta)}</div>
        </div>
        <span class="pill ${tpl.access === 'free' ? 'pill-live' : 'pill-paid'}">${esc(tpl.access === 'free' ? m.common.freeLiveBadge : m.common.launchKitBadge)}</span>
      </div>
      <p style="font-size: 14.5px; color: var(--ink-secondary);">${esc(tplCopy?.description ?? tpl.description)}</p>
      <div style="display: flex; flex-wrap: wrap; gap: 6px; margin-top: auto; padding-top: 4px;">
        ${componentPills}
      </div>
    </article>`;
  }).join('');

  const categoryPills = [
    { id: 'all', label: fmt(m.skills.allCategories, { count: stats.totalComponents }) },
    ...Object.keys(CATEGORY_LABELS).map((id) => ({
      id,
      label: `${getCategoryLabel(id, locale)} (${stats.byCategory[id] ?? 0})`,
    })),
  ]
    .map((item) => `<button type="button" class="filter-pill" data-filter-category="${esc(item.id)}" aria-pressed="${initialCategory === item.id ? 'true' : 'false'}">${esc(item.label)}</button>`)
    .join('');

  const accessPills = [
    { id: 'all', label: m.skills.allTiers },
    { id: 'free', label: fmt(m.skills.freeLiveCount, { count: stats.liveFreeCount }) },
    { id: 'paid', label: fmt(m.skills.launchKitCount, { count: stats.paidCatalogCount }) },
  ]
    .map((item) => `<button type="button" class="filter-pill" data-filter-access="${esc(item.id)}" aria-pressed="${initialAccess === item.id ? 'true' : 'false'}">${esc(item.label)}</button>`)
    .join('');

  const rowsHtml = localizedEntries.map(({ entry, localName, localDesc, localCat, searchText, visible }) => `
    <article class="catalog-row" data-catalog-row data-category="${esc(entry.category)}" data-access="${esc(entry.access)}" data-search="${esc(searchText)}"${visible ? '' : ' hidden'}>
      <div>
        <a class="catalog-row-title" href="/skills/${encodeURIComponent(entry.slug)}">${esc(localName)}</a>
        <div class="catalog-row-slug">${esc(entry.slug)} · ${esc(localCat)}</div>
      </div>
      <p class="catalog-row-desc">${esc(localDesc)}</p>
      <div class="catalog-row-meta">${entry.duration}s · ${esc(entry.aspectRatios.join(' / '))}</div>
      <div style="display: flex; align-items: center; gap: 10px;">
        <span class="pill ${entry.access === 'free' ? 'pill-live' : 'pill-paid'}">${esc(entry.access === 'free' ? m.common.freeLiveBadge : m.common.launchKitBadge)}</span>
        <a class="btn btn-secondary btn-sm" href="/skills/${encodeURIComponent(entry.slug)}">${esc(entry.access === 'free' ? m.skills.previewBtn : m.skills.inspectBtn)}</a>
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

  <section class="band" style="padding-top: 36px; padding-bottom: 44px;">
    <div class="container">
      <h2 style="font-size: 20px; margin-bottom: 18px;">${esc(m.skills.packagesHeading)}</h2>
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 18px;">
        ${packagesHtml}
      </div>
    </div>
  </section>

  <section class="band band-mint" style="padding-top: 40px; padding-bottom: 48px;">
    <div class="container">
      <div style="margin-bottom: 18px;">
        <h2 style="font-size: 22px;">${esc(fmt(m.skills.templatesHeading, { count: templates.length }))}</h2>
        <p class="section-sub" style="margin-top: 6px;">${esc(m.skills.templatesSub)}</p>
      </div>
      <div class="pending-grid">
        ${templatesHtml}
      </div>
    </div>
  </section>

  <section class="band" style="padding-top: 32px;" data-skills-catalog data-initial-category="${esc(initialCategory)}" data-initial-access="${esc(initialAccess)}">
    <div class="container">
      <div style="display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; flex-wrap: wrap;">
        <div>
          <h2>${esc(fmt(m.skills.registryHeading, { total: stats.totalComponents }))}</h2>
          <p class="section-sub" style="margin-top: 6px;" data-catalog-count>${esc(fmt(m.skills.shownCount, { visible: visibleCount, total: allEntries.length }))}</p>
        </div>
        <label style="width: 100%; max-width: 300px;">
          <span class="sr-only">${esc(m.skills.searchLabel)}</span>
          <input class="search-input" type="search" name="q" placeholder="${esc(m.skills.searchPlaceholder)}" value="${esc(initialQuery)}" data-catalog-search>
        </label>
      </div>

      <div class="filter-toolbar">
        <div class="filter-pills" role="group" aria-label="${esc(m.skills.filterCategoryAria)}">
          ${categoryPills}
        </div>
        <div class="filter-pills" role="group" aria-label="${esc(m.skills.filterTierAria)}">
          ${accessPills}
        </div>
      </div>

      <div class="notice-box" style="margin: 18px 0;">
        <strong>${esc(m.skills.publicBoundaryStrong)}</strong> ${esc(fmt(m.skills.publicBoundaryText, { freeCount: stats.liveFreeCount, paidCount: stats.paidCatalogCount }))}
      </div>

      <div class="catalog-list">
        ${rowsHtml}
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
