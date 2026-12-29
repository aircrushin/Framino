// @ts-check
/**
 * Shared HTML layout shell, strict HTML escaping, SEO/OpenGraph/hreflang/JSON-LD injection,
 * language switcher (desktop + mobile), copy toast, cinema lightbox shell, and consistent
 * Framino navigation & footer across all routes.
 */

import {
  buildLocaleUrl,
  DEFAULT_LOCALE,
  fmt,
  getMessages,
  LOCALE_META,
  SUPPORTED_LOCALES,
} from '../i18n/index.mjs';
import { renderBrandTileSvg } from './brand-mark.mjs';

/**
 * @typedef {import('../config.mjs').WebConfig} WebConfig
 * @typedef {import('../growth/seo.mjs').SeoMeta} SeoMeta
 * @typedef {import('../i18n/index.mjs').Locale} Locale
 */

/** @param {unknown} value */
export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** @param {unknown} data */
export function safeJsonLd(data) {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
}

/**
 * Render the EN / 中文 / 日本語 language switcher.
 * Works natively without JS via `?lang=` links preserving path & query params,
 * and is progressively enhanced by site.js to persist the `framino_lang` cookie.
 * @param {{ currentPath: string, searchParams?: URLSearchParams | null, locale: Locale, variant: 'desktop' | 'mobile', ariaLabel: string }} opts
 */
function renderLanguageSwitcher({ currentPath, searchParams, locale, variant, ariaLabel }) {
  const links = SUPPORTED_LOCALES.map((target) => {
    const meta = LOCALE_META[target];
    const active = target === locale;
    const href = buildLocaleUrl(currentPath, searchParams, target);
    return `<a class="lang-btn${active ? ' is-active' : ''}" href="${esc(href)}" lang="${esc(target)}" hreflang="${esc(target)}" data-lang-option="${esc(target)}" title="${esc(meta.label)}"${active ? ' aria-current="true"' : ''}>${esc(meta.short)}</a>`;
  }).join('');
  return `<div class="lang-switcher lang-switcher-${variant}" role="group" aria-label="${esc(ariaLabel)}" data-lang-switcher="${variant}">${links}</div>`;
}

/**
 * @param {{ config: WebConfig, seo: SeoMeta, currentPath: string, bodyHtml: string, signedInEmail?: string | null, locale?: Locale, searchParams?: URLSearchParams | null }} params
 */
export function renderLayout({
  config,
  seo,
  currentPath,
  bodyHtml,
  signedInEmail = null,
  locale = seo.locale ?? DEFAULT_LOCALE,
  searchParams = null,
}) {
  const m = getMessages(locale);
  const navItems = [
    { href: '/skills', label: m.nav.skills },
    { href: '/showcase', label: m.nav.showcase },
    { href: '/pricing', label: m.nav.pricing },
    { href: '/docs', label: m.nav.docs },
  ];

  const navHtml = navItems.map((item) => {
    const active = currentPath === item.href || (item.href !== '/' && currentPath.startsWith(item.href + '/'));
    return `<a class="nav-link" href="${item.href}"${active ? ' aria-current="page"' : ''}>${esc(item.label)}</a>`;
  }).join('');

  const mobileNavHtml = [
    ...navItems,
    {
      href: '/account',
      label: signedInEmail ? fmt(m.nav.accountWithEmail, { email: signedInEmail }) : m.nav.account,
    },
    { href: '/launch', label: m.nav.launchAssets },
  ]
    .map((item) => {
      const active = currentPath === item.href || (item.href !== '/' && currentPath.startsWith(item.href + '/'));
      return `<a class="mobile-nav-item${active ? ' is-active' : ''}" href="${item.href}"${active ? ' aria-current="page"' : ''}><span>${esc(item.label)}</span><span class="mobile-nav-arrow" aria-hidden="true">&#8594;</span></a>`;
    })
    .join('');

  const desktopLangSwitcher = renderLanguageSwitcher({
    currentPath,
    searchParams,
    locale,
    variant: 'desktop',
    ariaLabel: m.common.languageSwitcherAria,
  });
  const mobileLangSwitcher = renderLanguageSwitcher({
    currentPath,
    searchParams,
    locale,
    variant: 'mobile',
    ariaLabel: m.common.languageSwitcherAria,
  });

  let modeRibbon = '';
  if (config.paymentMode === 'test') {
    modeRibbon = `
      <div class="mode-ribbon" role="status">
        <div class="container mode-ribbon-inner">
          <span class="mode-ribbon-text"><span class="mode-ribbon-dot" aria-hidden="true"></span><span>${esc(m.ribbon.testModeLead)} <strong>${esc(fmt(m.ribbon.testModeStrong, { provider: config.paymentProvider }))}</strong>${esc(m.ribbon.testModeTail)}</span></span>
          <a class="mode-ribbon-link" href="/pricing">${esc(m.ribbon.testModeLink)} <span aria-hidden="true">&#8594;</span></a>
        </div>
      </div>`;
  } else if (config.paymentMode === 'disabled') {
    modeRibbon = `
      <div class="mode-ribbon" role="status">
        <div class="container mode-ribbon-inner">
          <span class="mode-ribbon-text"><span class="mode-ribbon-dot" aria-hidden="true"></span><span>${esc(m.ribbon.disabledText)}</span></span>
          <a class="mode-ribbon-link" href="/docs">${esc(m.ribbon.disabledLink)} <span aria-hidden="true">&#8594;</span></a>
        </div>
      </div>`;
  }

  const hreflangLinks = seo.alternates
    .map((alt) => `<link rel="alternate" hreflang="${esc(alt.hreflang)}" href="${esc(alt.href)}">`) 
    .join('\n  ');

  const ogAltLocales = seo.ogAlternateLocales
    .map((altLoc) => `<meta property="og:locale:alternate" content="${esc(altLoc)}">`)
    .join('\n  ');

  const jsonLdScripts = seo.jsonLd
    .map((block) => `<script type="application/ld+json">${safeJsonLd(block)}</script>`)
    .join('\n  ');

  return `<!doctype html>
<html lang="${esc(locale)}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(seo.title)}</title>
  <meta name="description" content="${esc(seo.description)}">
  <meta name="robots" content="${esc(seo.robots)}">
  <link rel="canonical" href="${esc(seo.canonicalUrl)}">
  ${hreflangLinks}
  <meta property="og:site_name" content="Framino">
  <meta property="og:type" content="${esc(seo.ogType)}">
  <meta property="og:locale" content="${esc(seo.ogLocale)}">
  ${ogAltLocales}
  <meta property="og:title" content="${esc(seo.title)}">
  <meta property="og:description" content="${esc(seo.description)}">
  <meta property="og:url" content="${esc(seo.canonicalUrl)}">
  <meta property="og:image" content="${esc(seo.ogImage)}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${esc(seo.title)}">
  <meta name="twitter:description" content="${esc(seo.description)}">
  <meta name="twitter:image" content="${esc(seo.ogImage)}">
  <meta name="theme-color" content="#F5F6F0" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#141916" media="(prefers-color-scheme: dark)">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="icon" href="/favicon.ico" sizes="32x32">
  <link rel="icon" href="/favicon-32x32.png" sizes="32x32" type="image/png">
  <link rel="icon" href="/favicon-16x16.png" sizes="16x16" type="image/png">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png" sizes="180x180">
  <link rel="manifest" href="/site.webmanifest">
  <link rel="preload" href="/fonts/newsreader-latin-opsz-normal.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="preload" href="/fonts/geist-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/styles/framino.css">
  ${jsonLdScripts}
</head>
<body>
  <a class="skip-link" href="#main-content">${esc(m.common.skipToMain)}</a>
  ${modeRibbon}
  <header class="site-header">
    <div class="container nav-bar">
      <div class="nav-left">
        <a class="brand-link" href="/" aria-label="${esc(m.common.homeAria)}">
          ${renderBrandTileSvg({ size: 26, className: 'brand-mark', decorative: true })}
          <span class="brand-wordmark">Framino</span>
        </a>
        <nav class="nav-links" aria-label="${esc(m.common.primaryNavAria)}">
          ${navHtml}
        </nav>
      </div>
      <div class="nav-actions">
        ${desktopLangSwitcher}
        <a class="nav-link nav-account-link" href="/account"${currentPath === '/account' ? ' aria-current="page"' : ''}>${esc(signedInEmail ? m.nav.account : m.nav.signIn)}</a>
        <a class="btn btn-primary btn-sm" href="/pricing">${esc(m.nav.ctaLaunchKit)}</a>
      </div>
      <div class="nav-mobile-right">
        <a class="btn btn-primary btn-sm nav-mobile-cta" href="/pricing">${esc(m.nav.ctaLaunchKit)}</a>
        <button class="nav-toggle" type="button" data-nav-toggle aria-expanded="false" aria-controls="mobile-nav" aria-label="${esc(m.common.toggleNavAria)}">
          <svg class="nav-toggle-icon" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
            <line x1="3" y1="6" x2="17" y2="6"/>
            <line x1="3" y1="10" x2="17" y2="10"/>
            <line x1="3" y1="14" x2="17" y2="14"/>
          </svg>
        </button>
      </div>
    </div>
    <div class="mobile-drawer" id="mobile-nav" data-mobile-drawer>
      <div class="container mobile-drawer-links">
        <div class="mobile-lang-bar">
          <span class="mobile-lang-label">${esc(m.common.languageLabel)}</span>
          ${mobileLangSwitcher}
        </div>
        ${mobileNavHtml}
      </div>
    </div>
  </header>

  <main id="main-content">
    ${bodyHtml}
  </main>

  <footer class="site-footer">
    <div class="container">
      <div class="footer-grid">
        <div class="footer-brand-col">
          <a class="brand-link" href="/" aria-label="${esc(m.common.homeAria)}">
            ${renderBrandTileSvg({ size: 26, className: 'brand-mark', decorative: true })}
            <span class="brand-wordmark">Framino</span>
          </a>
          <p class="footer-tagline">
            ${esc(m.footer.tagline)}
          </p>
        </div>
        <div>
          <div class="footer-heading">${esc(m.footer.productHeading)}</div>
          <ul class="footer-list">
            <li><a href="/skills">${esc(m.footer.skillsCatalog)}</a></li>
            <li><a href="/showcase">${esc(m.footer.videoShowcase)}</a></li>
            <li><a href="/pricing">${esc(m.footer.pricingAndRights)}</a></li>
            <li><a href="/account">${esc(m.footer.buyerAccount)}</a></li>
          </ul>
        </div>
        <div>
          <div class="footer-heading">${esc(m.footer.docsHeading)}</div>
          <ul class="footer-list">
            <li><a href="/docs#quickstart">${esc(m.footer.quickstart)}</a></li>
            <li><a href="/docs#codex">${esc(m.footer.codexSetup)}</a></li>
            <li><a href="/docs#claude-code">${esc(m.footer.claudeCodeSetup)}</a></li>
            <li><a href="/docs#offline-install">${esc(m.footer.offlineKitInstall)}</a></li>
          </ul>
        </div>
        <div>
          <div class="footer-heading">${esc(m.footer.launchHeading)}</div>
          <ul class="footer-list">
            <li><a href="/launch">${esc(m.footer.launchChannelAssets)}</a></li>
            <li><a href="https://github.com/aircrushin/Framino" target="_blank" rel="noopener noreferrer">${esc(m.footer.githubRepo)}</a></li>
            <li><a href="/sitemap.xml">${esc(m.footer.sitemap)}</a></li>
            <li><a href="/api/commerce/status">${esc(m.footer.commerceStatusJson)}</a></li>
          </ul>
        </div>
      </div>
      <div class="footer-bottom">
        <span>${esc(m.footer.legalLine)}</span>
        <span class="mono footer-fingerprint">${esc(fmt(m.footer.keyFingerprint, { fingerprint: config.licenseKeyFingerprint }))}</span>
      </div>
    </div>
  </footer>

  <div class="copy-toast" role="status" aria-live="polite" data-copy-toast hidden></div>

  <div class="cinema-lightbox" role="dialog" aria-modal="true" aria-labelledby="lightbox-title" data-cinema-lightbox hidden>
    <div class="cinema-lightbox-backdrop" data-lightbox-close></div>
    <div class="cinema-lightbox-dialog">
      <div class="cinema-lightbox-head">
        <div class="cinema-lightbox-title-wrap">
          <span class="screening-dot" aria-hidden="true"></span>
          <h2 id="lightbox-title" class="cinema-lightbox-title" data-lightbox-title></h2>
          <span class="cinema-lightbox-meta mono" data-lightbox-meta></span>
        </div>
        <button type="button" class="cinema-lightbox-close" data-lightbox-close aria-label="${esc(m.common.closeLightbox)}">
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
            <line x1="5" y1="5" x2="15" y2="15"/>
            <line x1="15" y1="5" x2="5" y2="15"/>
          </svg>
        </button>
      </div>
      <div class="cinema-lightbox-stage">
        <div class="cinema-lightbox-frame" data-lightbox-frame>
          <video controls playsinline preload="metadata" data-lightbox-video></video>
        </div>
      </div>
      <div class="cinema-lightbox-foot" data-lightbox-foot hidden>
        <code class="cinema-lightbox-cmd" data-lightbox-cmd></code>
        <button type="button" class="btn btn-outline-dark btn-sm" data-lightbox-copy data-copy-text="">${esc(m.common.copyCommand)}</button>
      </div>
    </div>
  </div>

  <script type="application/json" id="framino-i18n">${safeJsonLd(m.client)}</script>
  <script src="/js/site.js" defer></script>
</body>
</html>
`;
}
