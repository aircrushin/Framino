// @ts-check
import { getAllCatalogEntries } from '../catalog/skills-catalog.mjs';
import { getShowcaseEntries } from '../catalog/showcase.mjs';
import { DEFAULT_LOCALE, getMessages, LOCALE_META, SUPPORTED_LOCALES } from '../i18n/index.mjs';
import { BRAND_COLORS, BRAND_PATHS, renderBrandGlyphPrimitives } from '../web/brand-mark.mjs';

/**
 * @typedef {import('../i18n/index.mjs').Locale} Locale
 *
 * @typedef {object} SeoAlternate
 * @property {string} hreflang
 * @property {string} href
 *
 * @typedef {object} SeoMeta
 * @property {Locale} locale
 * @property {string} ogLocale
 * @property {string[]} ogAlternateLocales
 * @property {SeoAlternate[]} alternates
 * @property {string} title
 * @property {string} description
 * @property {string} path
 * @property {string} canonicalUrl
 * @property {string} ogType
 * @property {string} ogImage
 * @property {string} robots
 * @property {Array<Record<string, any>>} jsonLd
 */

/** @param {string} value */
export function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Build route SEO metadata, hreflang alternates, and Schema.org structured data.
 * @param {{ publicUrl: string, path: string, title: string, description: string, locale?: Locale, ogType?: string, ogImageSlug?: string, robots?: string, jsonLd?: Array<Record<string, any>> }} opts
 * @returns {SeoMeta}
 */
export function buildSeoMeta(opts) {
  const locale = opts.locale ?? DEFAULT_LOCALE;
  const base = opts.publicUrl.replace(/\/+$/, '');
  const cleanPath = opts.path === '/' ? '/' : `/${opts.path.replace(/^\/+|\/+$/g, '')}`;
  const defaultHref = `${base}${cleanPath === '/' ? '' : cleanPath}`;
  const queryPath = cleanPath === '/' ? '/' : cleanPath;
  const canonicalUrl = locale === DEFAULT_LOCALE ? defaultHref : `${base}${queryPath}?lang=${encodeURIComponent(locale)}`;
  const ogImageSlug = opts.ogImageSlug ?? 'home';
  const ogImage = `${base}/og/${encodeURIComponent(ogImageSlug)}.svg`;
  const ogLocale = LOCALE_META[locale].ogLocale;
  const ogAlternateLocales = SUPPORTED_LOCALES
    .filter((loc) => loc !== locale)
    .map((loc) => LOCALE_META[loc].ogLocale);
  /** @type {SeoAlternate[]} */
  const alternates = [
    ...SUPPORTED_LOCALES.map((loc) => ({
      hreflang: loc,
      href: `${base}${queryPath}?lang=${encodeURIComponent(loc)}`,
    })),
    { hreflang: 'x-default', href: defaultHref },
  ];
  return {
    locale,
    ogLocale,
    ogAlternateLocales,
    alternates,
    title: opts.title,
    description: opts.description,
    path: cleanPath,
    canonicalUrl,
    ogType: opts.ogType ?? 'website',
    ogImage,
    robots: opts.robots ?? 'index,follow',
    jsonLd: opts.jsonLd ?? [],
  };
}

/** @param {string} publicUrl @param {Locale} [locale] */
export function buildSoftwareJsonLd(publicUrl, locale = DEFAULT_LOCALE) {
  const base = publicUrl.replace(/\/+$/, '');
  const m = getMessages(locale);
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'Framino',
    inLanguage: locale,
    headline: m.home.jsonLdHeadline,
    applicationCategory: 'MultimediaApplication',
    operatingSystem: 'macOS, Linux, Windows',
    url: base,
    description: m.home.jsonLdDescription,
    offers: [
      {
        '@type': 'Offer',
        name: 'Framino Free',
        price: '0',
        priceCurrency: 'USD',
        availability: 'https://schema.org/InStock',
        url: `${base}/docs`,
      },
      {
        '@type': 'Offer',
        name: 'Framino Launch Kit',
        price: '29.00',
        priceCurrency: 'USD',
        availability: 'https://schema.org/PreOrder',
        url: `${base}/pricing`,
      },
    ],
  };
}

/** @param {string} publicUrl @param {Array<{ name: string, path: string }>} crumbs */
export function buildBreadcrumbJsonLd(publicUrl, crumbs) {
  const base = publicUrl.replace(/\/+$/, '');
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((c, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: c.name,
      item: `${base}${c.path === '/' ? '' : c.path}`,
    })),
  };
}

/**
 * Build XML sitemap covering all core routes and every skill catalog detail page.
 * @param {string} publicUrl
 */
export function renderSitemapXml(publicUrl) {
  const base = publicUrl.replace(/\/+$/, '');
  const today = new Date().toISOString().slice(0, 10);
  const staticRoutes = [
    { path: '/', priority: '1.0', changefreq: 'weekly' },
    { path: '/skills', priority: '0.9', changefreq: 'weekly' },
    { path: '/showcase', priority: '0.9', changefreq: 'weekly' },
    { path: '/pricing', priority: '0.9', changefreq: 'weekly' },
    { path: '/docs', priority: '0.9', changefreq: 'weekly' },
    { path: '/launch', priority: '0.6', changefreq: 'monthly' },
  ];
  const skillRoutes = getAllCatalogEntries().map((entry) => ({
    path: `/skills/${entry.slug}`,
    priority: entry.access === 'free' ? '0.8' : '0.7',
    changefreq: 'monthly',
  }));
  const all = [...staticRoutes, ...skillRoutes];
  const urls = all
    .map((item) => [
      '  <url>',
      `    <loc>${escapeXml(`${base}${item.path === '/' ? '' : item.path}`)}</loc>`,
      `    <lastmod>${today}</lastmod>`,
      `    <changefreq>${item.changefreq}</changefreq>`,
      `    <priority>${item.priority}</priority>`,
      '  </url>',
    ].join('\n'))
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

/** @param {string} publicUrl */
export function renderRobotsTxt(publicUrl) {
  const base = publicUrl.replace(/\/+$/, '');
  return [
    'User-agent: *',
    'Allow: /',
    'Disallow: /api/',
    'Disallow: /checkout/',
    'Disallow: /account',
    '',
    `Sitemap: ${base}/sitemap.xml`,
    '',
  ].join('\n');
}

/** @param {string | undefined} publicUrl */
function resolveOgBadgeLabel(publicUrl) {
  if (!publicUrl) return 'framino';
  try {
    const parsed = new URL(publicUrl);
    const host = parsed.hostname.toLowerCase();
    if (!host || host === 'localhost' || host === '127.0.0.1' || host === '::1') {
      return 'framino';
    }
    return host.slice(0, 28);
  } catch {
    return 'framino';
  }
}

/**
 * Render a crisp, brand-calibrated SVG Open Graph social card (1200x630).
 * Zero gradients, zero glows: Warm Cream + Forest Green + Sage Green registration marks.
 * @param {{ title: string, subtitle: string, kicker: string, publicUrl?: string }} opts
 */
export function renderOgCardSvg({ title, subtitle, kicker, publicUrl }) {
  const safeTitle = escapeXml(title.slice(0, 62));
  const safeSub = escapeXml(subtitle.slice(0, 110));
  const safeKicker = escapeXml(kicker.slice(0, 52));
  const badgeLabel = resolveOgBadgeLabel(publicUrl);
  const safeBadge = escapeXml(badgeLabel);
  const badgeWidth = Math.min(276, Math.max(132, badgeLabel.length * 10 + 36));
  const badgeX = 1088 - badgeWidth;
  const badgeCenterX = Math.round(badgeX + badgeWidth / 2);
  const published = getShowcaseEntries().filter((e) => e.status === 'published').length;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img" aria-label="${safeTitle}">
  <rect width="1200" height="630" fill="#F5F7F1"/>
  <rect x="48" y="48" width="1104" height="534" fill="none" stroke="#34483A" stroke-opacity="0.18" stroke-width="1.5"/>
  <rect x="48" y="48" width="1104" height="84" fill="#DCE9DD" fill-opacity="0.55"/>
  <line x1="48" y1="132" x2="1152" y2="132" stroke="#34483A" stroke-opacity="0.18" stroke-width="1.5"/>
  <g transform="translate(84 71) scale(0.59375)">
    <path d="${BRAND_PATHS.tile}" fill="${BRAND_COLORS.tile}"/>
    <path d="${BRAND_PATHS.rim}" fill="none" stroke="${BRAND_COLORS.rimLight}" stroke-width="1.8"/>
    ${renderBrandGlyphPrimitives()}
  </g>
  <text x="134" y="100" font-family="Geist, Inter, -apple-system, sans-serif" font-size="30" font-weight="600" letter-spacing="-0.9" fill="#141916">Framino</text>
  <text x="1114" y="97" text-anchor="end" font-family="'Geist Mono', ui-monospace, monospace" font-size="17" fill="#34483A" fill-opacity="0.78">${safeKicker}</text>
  <text x="86" y="284" font-family="Newsreader, Georgia, serif" font-size="60" font-weight="500" letter-spacing="-1.4" fill="#141916">${safeTitle}</text>
  <text x="86" y="348" font-family="Geist, Inter, -apple-system, sans-serif" font-size="23" font-weight="400" fill="#48564D">${safeSub}</text>
  <rect x="86" y="448" width="1028" height="92" fill="#161917" rx="4"/>
  <text x="116" y="486" font-family="'Geist Mono', ui-monospace, monospace" font-size="16" fill="#8BA58E">AGENT-NATIVE VIDEO CREATION TOOLKIT</text>
  <text x="116" y="516" font-family="Geist, Inter, sans-serif" font-size="18" fill="#EFF3EE">Codex &amp; Claude Code · Editable OpenFilm Studio · Local 1080p MP4 (${published} verified showcase films)</text>
  <rect x="${badgeX}" y="468" width="${badgeWidth}" height="52" rx="3" fill="#64836D"/>
  <text x="${badgeCenterX}" y="500" text-anchor="middle" font-family="'Geist Mono', ui-monospace, monospace" font-size="15" font-weight="500" fill="#F5F6F0">${safeBadge}</text>
</svg>
`;
}
