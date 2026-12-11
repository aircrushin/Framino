// @ts-check
/**
 * Shared HTML layout shell, strict HTML escaping, SEO/OpenGraph/JSON-LD injection,
 * and consistent Framino navigation & footer across all routes.
 */

/**
 * @typedef {import('../config.mjs').WebConfig} WebConfig
 * @typedef {import('../growth/seo.mjs').SeoMeta} SeoMeta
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

const NAV_ITEMS = Object.freeze([
  { href: '/skills', label: 'Skills' },
  { href: '/showcase', label: 'Showcase' },
  { href: '/pricing', label: 'Pricing' },
  { href: '/docs', label: 'Docs' },
]);

/**
 * @param {{ config: WebConfig, seo: SeoMeta, currentPath: string, bodyHtml: string, signedInEmail?: string | null }} params
 */
export function renderLayout({ config, seo, currentPath, bodyHtml, signedInEmail = null }) {
  const navHtml = NAV_ITEMS.map((item) => {
    const active = currentPath === item.href || (item.href !== '/' && currentPath.startsWith(item.href + '/'));
    return `<a class="nav-link" href="${item.href}"${active ? ' aria-current="page"' : ''}>${esc(item.label)}</a>`;
  }).join('');

  const mobileNavHtml = [
    ...NAV_ITEMS,
    { href: '/account', label: signedInEmail ? `Account (${signedInEmail})` : 'Account' },
    { href: '/launch', label: 'Launch kit assets' },
  ]
    .map((item) => `<a href="${item.href}">${esc(item.label)}</a>`)
    .join('');

  let modeRibbon = '';
  if (config.paymentMode === 'test') {
    modeRibbon = `
      <div class="mode-ribbon" role="status">
        <div class="container mode-ribbon-inner">
          <span>Development preview: checkout runs in <strong>test mode (${esc(config.paymentProvider)})</strong>. No real charges are processed until all ten release gates pass.</span>
          <a href="/pricing">Inspect commerce status</a>
        </div>
      </div>`;
  } else if (config.paymentMode === 'disabled') {
    modeRibbon = `
      <div class="mode-ribbon" role="status">
        <div class="container mode-ribbon-inner">
          <span>Development preview: Launch Kit checkout is currently disabled pending payment provider verification. Free open-source toolkit is live locally.</span>
          <a href="/docs">Start free locally</a>
        </div>
      </div>`;
  }

  const jsonLdScripts = seo.jsonLd
    .map((block) => `<script type="application/ld+json">${safeJsonLd(block)}</script>`)
    .join('\n  ');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(seo.title)}</title>
  <meta name="description" content="${esc(seo.description)}">
  <meta name="robots" content="${esc(seo.robots)}">
  <link rel="canonical" href="${esc(seo.canonicalUrl)}">
  <meta property="og:site_name" content="Framino">
  <meta property="og:type" content="${esc(seo.ogType)}">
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
  <meta name="theme-color" content="#F5F7F1">
  <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%2334483A'/%3E%3Cg fill='none' stroke='%23F5F7F1' stroke-width='2.6' stroke-linecap='round'%3E%3Cpath d='M13 25V11a3 3 0 0 1 3-3h2'/%3E%3Cpath d='M10 16h8'/%3E%3C/g%3E%3C/svg%3E">
  <link rel="preload" href="/fonts/ibm-plex-sans-latin-var.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/styles/framino.css">
  ${jsonLdScripts}
</head>
<body>
  <a class="skip-link" href="#main-content">Skip to main content</a>
  ${modeRibbon}
  <header class="site-header">
    <div class="container nav-bar">
      <a class="brand-link" href="/" aria-label="Framino home">
        <img src="/brand/logo-light.svg" alt="Framino" width="114" height="26">
      </a>
      <nav class="nav-links" aria-label="Primary">
        ${navHtml}
      </nav>
      <div class="nav-actions">
        <a class="nav-link" href="/account"${currentPath === '/account' ? ' aria-current="page"' : ''}>${signedInEmail ? 'Account' : 'Sign in'}</a>
        <a class="btn btn-primary btn-sm" href="/pricing">Launch Kit · $29</a>
      </div>
      <button class="nav-toggle" type="button" data-nav-toggle aria-expanded="false" aria-controls="mobile-nav" aria-label="Toggle navigation">
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
          <line x1="3" y1="6" x2="17" y2="6"/>
          <line x1="3" y1="10" x2="17" y2="10"/>
          <line x1="3" y1="14" x2="17" y2="14"/>
        </svg>
      </button>
    </div>
    <div class="mobile-drawer" id="mobile-nav" data-mobile-drawer>
      <div class="container mobile-drawer-links">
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
        <div>
          <a class="brand-link" href="/">
            <img src="/brand/logo-light.svg" alt="Framino" width="114" height="26">
          </a>
          <p style="margin-top: 14px; font-size: 14.5px; color: var(--ink-secondary); max-width: 34ch;">
            The Agent-Native Video Creation Toolkit. Build editable 1080p launch videos locally with Codex, Claude Code, and Framino Studio.
          </p>
        </div>
        <div>
          <div class="footer-heading">Product</div>
          <ul class="footer-list">
            <li><a href="/skills">Skills catalog</a></li>
            <li><a href="/showcase">Video showcase</a></li>
            <li><a href="/pricing">Pricing and rights</a></li>
            <li><a href="/account">Buyer account</a></li>
          </ul>
        </div>
        <div>
          <div class="footer-heading">Documentation</div>
          <ul class="footer-list">
            <li><a href="/docs#quickstart">Quickstart</a></li>
            <li><a href="/docs#codex">Codex setup</a></li>
            <li><a href="/docs#claude-code">Claude Code setup</a></li>
            <li><a href="/docs#offline-install">Offline kit install</a></li>
          </ul>
        </div>
        <div>
          <div class="footer-heading">Launch &amp; Open Source</div>
          <ul class="footer-list">
            <li><a href="/launch">Launch channel assets</a></li>
            <li><a href="https://github.com/aircrushin/Framino" target="_blank" rel="noopener noreferrer">GitHub repository</a></li>
            <li><a href="/sitemap.xml">Sitemap</a></li>
            <li><a href="/api/commerce/status">Commerce status JSON</a></li>
          </ul>
        </div>
      </div>
      <div class="footer-bottom">
        <span>Framino 2.0 · OpenFilm core under MIT license · Purchased Launch Kit versions stay usable offline permanently.</span>
        <span class="mono">Key fingerprint: ${esc(config.licenseKeyFingerprint)}</span>
      </div>
    </div>
  </footer>
  <script src="/js/site.js" defer></script>
</body>
</html>
`;
}
