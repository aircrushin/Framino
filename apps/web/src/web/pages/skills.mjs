// @ts-check
import { CATEGORY_LABELS, getAllCatalogEntries, getCatalogStats, queryCatalog, SKILL_PACKAGES } from '../../catalog/skills-catalog.mjs';
import { formatUsd } from '../../commerce/catalog.mjs';
import { buildBreadcrumbJsonLd, buildSeoMeta } from '../../growth/seo.mjs';
import { esc, renderLayout } from '../layout.mjs';

/**
 * @typedef {import('../../config.mjs').WebConfig} WebConfig
 */

/** @param {{ config: WebConfig, searchParams: URLSearchParams, signedInEmail?: string | null }} params */
export function renderSkillsPage({ config, searchParams, signedInEmail = null }) {
  const initialCategory = (searchParams.get('category') ?? 'all').trim().toLowerCase() || 'all';
  const initialAccess = (searchParams.get('access') ?? 'all').trim().toLowerCase() || 'all';
  const initialQuery = (searchParams.get('q') ?? '').trim();

  const allEntries = getAllCatalogEntries();
  const filtered = queryCatalog({ category: initialCategory, access: initialAccess, q: initialQuery });
  const filteredSlugs = new Set(filtered.map((e) => e.slug));
  const stats = getCatalogStats();

  const packagesHtml = SKILL_PACKAGES.map((pkg) => `
    <article class="tier-panel${pkg.access === 'paid' ? ' tier-panel-featured' : ''}" style="gap: 12px; padding: 22px;">
      <div style="display: flex; justify-content: space-between; align-items: center; gap: 10px;">
        <h2 style="font-size: 18px;">${esc(pkg.name)}</h2>
        <span class="pill ${pkg.access === 'free' ? 'pill-live' : 'pill-paid'}">${pkg.access === 'free' ? 'Free · MIT' : `${formatUsd(pkg.priceCents)} one-time`}</span>
      </div>
      <p style="font-size: 14.5px; color: var(--ink-secondary);">${esc(pkg.summary)}</p>
      <div class="mono" style="font-size: 12.5px; color: var(--ink-muted);">v${esc(pkg.version)} · ${pkg.componentCount} motion components · ${pkg.templateCount} template${pkg.templateCount === 1 ? '' : 's'}</div>
      <div class="cli-bar">
        <code>${esc(pkg.installCommand)}</code>
        <button type="button" class="btn btn-mint btn-sm" data-copy-text="${esc(pkg.installCommand)}" data-track="free_install_copy" data-track-label="pkg-${esc(pkg.id)}">Copy</button>
      </div>
    </article>`).join('');

  const categoryPills = [
    { id: 'all', label: `All (${stats.totalComponents})` },
    ...Object.entries(CATEGORY_LABELS).map(([id, label]) => ({
      id,
      label: `${label} (${stats.byCategory[id] ?? 0})`,
    })),
  ]
    .map((item) => `<button type="button" class="filter-pill" data-filter-category="${esc(item.id)}" aria-pressed="${initialCategory === item.id ? 'true' : 'false'}">${esc(item.label)}</button>`)
    .join('');

  const accessPills = [
    { id: 'all', label: 'All tiers' },
    { id: 'free', label: `Free live (${stats.liveFreeCount})` },
    { id: 'paid', label: `Launch Kit (${stats.paidCatalogCount})` },
  ]
    .map((item) => `<button type="button" class="filter-pill" data-filter-access="${esc(item.id)}" aria-pressed="${initialAccess === item.id ? 'true' : 'false'}">${esc(item.label)}</button>`)
    .join('');

  const rowsHtml = allEntries.map((entry) => {
    const searchText = `${entry.slug} ${entry.name} ${entry.categoryLabel} ${entry.description} ${entry.tags.join(' ')}`.toLowerCase();
    const isHidden = !filteredSlugs.has(entry.slug);
    return `
    <article class="catalog-row" data-catalog-row data-category="${esc(entry.category)}" data-access="${esc(entry.access)}" data-search="${esc(searchText)}"${isHidden ? ' hidden' : ''}>
      <div>
        <a class="catalog-row-title" href="/skills/${encodeURIComponent(entry.slug)}">${esc(entry.name)}</a>
        <div class="catalog-row-slug">${esc(entry.slug)} · ${esc(entry.categoryLabel)}</div>
      </div>
      <p class="catalog-row-desc">${esc(entry.description)}</p>
      <div class="catalog-row-meta">${entry.duration}s · ${esc(entry.aspectRatios.join(' / '))}</div>
      <div style="display: flex; align-items: center; gap: 10px;">
        <span class="pill ${entry.access === 'free' ? 'pill-live' : 'pill-paid'}">${entry.access === 'free' ? 'Free live' : 'Launch Kit'}</span>
        <a class="btn btn-secondary btn-sm" href="/skills/${encodeURIComponent(entry.slug)}">${entry.access === 'free' ? 'Preview' : 'Inspect'}</a>
      </div>
    </article>`;
  }).join('');

  const bodyHtml = `
  <section class="page-header">
    <div class="container">
      <nav class="breadcrumbs" aria-label="Breadcrumb">
        <a href="/">Home</a> <span>/</span> <span aria-current="page">Skills</span>
      </nav>
      <h1>Skills and motion component catalog</h1>
      <p>
        Every component consumes the shared OpenFilm motion protocol (v${esc(stats.protocolVersion)}): deterministic window.film.frame(t), validated textContent props, and both 16:9 and 9:16 aspect ratios.
      </p>
    </div>
  </section>

  <section class="band" style="padding-top: 36px; padding-bottom: 44px;">
    <div class="container">
      <h2 style="font-size: 20px; margin-bottom: 18px;">Installable agent skill packages</h2>
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 18px;">
        ${packagesHtml}
      </div>
    </div>
  </section>

  <section class="band" style="padding-top: 32px;" data-skills-catalog data-initial-category="${esc(initialCategory)}" data-initial-access="${esc(initialAccess)}">
    <div class="container">
      <div style="display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; flex-wrap: wrap;">
        <div>
          <h2>Component registry (${stats.totalComponents} components)</h2>
          <p class="section-sub" style="margin-top: 6px;" data-catalog-count>${filtered.length} of ${allEntries.length} components shown</p>
        </div>
        <label style="width: 100%; max-width: 300px;">
          <span class="sr-only">Search components</span>
          <input class="search-input" type="search" name="q" placeholder="Search by slug, category, or tag..." value="${esc(initialQuery)}" data-catalog-search>
        </label>
      </div>

      <div class="filter-toolbar">
        <div class="filter-pills" role="group" aria-label="Filter by category">
          ${categoryPills}
        </div>
        <div class="filter-pills" role="group" aria-label="Filter by tier">
          ${accessPills}
        </div>
      </div>

      <div class="notice-box" style="margin: 18px 0;">
        <strong>Public repository boundary:</strong> the ${stats.liveFreeCount} open-source components run live in your browser right now. The ${stats.paidCatalogCount} Launch Kit components list verified schemas and specifications here; their source code is never exposed in public static assets and is distributed exclusively via signed offline release archives to entitled buyers.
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
    title: 'Skills & Motion Components Catalog | Framino',
    description: `Browse ${stats.totalComponents} Framino motion components across Typography, Product UI, Data, Transitions, Branding, and CTA. Live preview for 5 free components and full spec for the $29 Launch Kit.`,
    ogImageSlug: 'skills',
    jsonLd: [
      buildBreadcrumbJsonLd(config.publicUrl, [
        { name: 'Home', path: '/' },
        { name: 'Skills', path: '/skills' },
      ]),
      {
        '@context': 'https://schema.org',
        '@type': 'ItemList',
        name: 'Framino Skills and Motion Components',
        numberOfItems: allEntries.length,
        itemListElement: allEntries.slice(0, 12).map((entry, idx) => ({
          '@type': 'ListItem',
          position: idx + 1,
          name: entry.name,
          url: `${config.publicUrl}/skills/${entry.slug}`,
        })),
      },
    ],
  });

  return renderLayout({ config, seo, currentPath: '/skills', bodyHtml, signedInEmail });
}
