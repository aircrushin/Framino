// @ts-check
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request as httpRequest } from 'node:http';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { APP_ROOT, loadConfig, resolvePublicUrl } from '../src/config.mjs';
import { createWebApp } from '../src/app.mjs';
import { getMotionProtocol, renderComponentPreview } from '../src/catalog/protocol-consumer.mjs';
import { getAllCatalogEntries, getCatalogStats } from '../src/catalog/skills-catalog.mjs';
import { getShowcaseSummary } from '../src/catalog/showcase.mjs';

/** @param {Record<string, string>} [envOverrides] */
async function startTestServer(envOverrides = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), 'framino-web-seo-'));
  const config = loadConfig({
    PORT: '0',
    HOST: '127.0.0.1',
    FRAMINO_PUBLIC_URL: 'https://framino.dev',
    FRAMINO_PAYMENT_MODE: 'test',
    FRAMINO_PAYMENT_PROVIDER: 'sandbox',
    FRAMINO_DATA_DIR: dataDir,
    FRAMINO_EXPOSE_DEV_AUTH_CODE: 'true',
    ...envOverrides,
  });
  const app = createWebApp({ config });
  const server = createServer((req, res) => {
    void app.handler(req, res);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = /** @type {import('node:net').AddressInfo} */ (server.address());
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return {
    baseUrl,
    app,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

/** @param {string} html */
function extractJsonLdBlocks(html) {
  const matches = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  return matches.map((m) => JSON.parse(m[1]));
}

test('shared motion protocol consumer exposes 5 free live components and 30 catalog components read-only', () => {
  const protocol = getMotionProtocol();
  assert.equal(protocol.engine, 'motion');
  assert.equal(protocol.components.length, 5);
  const stats = getCatalogStats();
  assert.equal(stats.totalComponents, 30);
  assert.equal(stats.liveFreeCount, 5);
  assert.equal(stats.paidCatalogCount, 25);
  assert.equal(stats.byCategory.typography, 6);
  assert.equal(stats.byCategory.product, 8);
  assert.equal(stats.byCategory.data, 5);
  assert.equal(stats.byCategory.transitions, 4);
  assert.equal(stats.byCategory.branding, 4);
  assert.equal(stats.byCategory.cta, 3);

  for (const comp of protocol.components) {
    const rendered = renderComponentPreview(comp.id, { aspectRatio: '16:9' });
    assert.match(rendered.html, /window\.film/);
    assert.equal(rendered.scene.aspectRatio, '16:9');
  }
});

test('showcase ledger verifies all 10 real MP4 renders on disk and aligns canonical component IDs', () => {
  const summary = getShowcaseSummary({ verifyDiskOnly: true });
  const canonicalSlugs = new Set(getAllCatalogEntries().map((e) => e.slug));
  assert.equal(summary.totalSlots, 10);
  assert.equal(summary.publishedCount, 10);
  assert.equal(summary.pendingCount, 0);
  for (const entry of summary.entries) {
    for (const slug of entry.componentsUsed) {
      assert.ok(canonicalSlugs.has(slug), `Slot ${entry.slot} uses non-canonical component slug: ${slug}`);
    }
  }
  for (const entry of summary.published) {
    assert.equal(entry.status, 'published');
    assert.ok(entry.verifiedMedia);
    assert.ok(entry.verifiedMedia.bytes > 100_000);
    assert.match(entry.verifiedMedia.sha256, /^[0-9a-f]{64}$/);
    assert.ok(entry.videoPath?.endsWith('.mp4'));
    assert.ok(entry.posterPath?.endsWith('-poster.jpg'));
  }
  const slot6 = summary.entries.find((e) => e.slot === 6);
  assert.equal(slot6?.id, 'tracegrid-agent-workflow');
  assert.equal(slot6?.status, 'published');
  assert.equal(slot6?.verifiedMedia?.width, 1920);
  assert.equal(slot6?.verifiedMedia?.height, 1080);
  assert.equal(slot6?.verifiedMedia?.fps, 24);
  assert.equal(slot6?.verifiedMedia?.durationSec, 24);
});

test('all public SSR pages render valid HTML, responsive viewport, SEO tags, and JSON-LD', async () => {
  const srv = await startTestServer();
  try {
    const checks = [
      { path: '/', titleIncludes: 'From idea to film', jsonLdType: 'SoftwareApplication', mustContain: ['Framino', '/pricing', '/skills', '/showcase', '/docs', 'data-copy-toast', 'data-cinema-lightbox'] },
      { path: '/skills', titleIncludes: 'Skills', jsonLdType: 'ItemList', mustContain: ['title-reveal', 'command-palette-demo', 'code-snippet-reveal', 'bar-chart-race', 'data-catalog-reset', 'data-catalog-empty'] },
      { path: '/skills?category=typography&access=free&q=title', titleIncludes: 'Skills', jsonLdType: 'ItemList', mustContain: ['title-reveal'] },
      { path: '/skills/title-reveal', titleIncludes: 'Title Reveal', jsonLdType: 'BreadcrumbList', mustContain: ['/api/skills/title-reveal/preview', 'Default props JSON'] },
      { path: '/skills/command-palette-demo', titleIncludes: 'Command Palette Demo', jsonLdType: 'BreadcrumbList', mustContain: ['Launch Kit', '/pricing'] },
      { path: '/skills/code-snippet-reveal', titleIncludes: 'Code Snippet Reveal', jsonLdType: 'BreadcrumbList', mustContain: ['Launch Kit', '/pricing'] },
      { path: '/showcase', titleIncludes: 'Showcase', jsonLdType: 'VideoObject', mustContain: ['framino-launch-16x9.mp4', 'framino-vertical-9x16.mp4', 'livedrop-product-launch.mp4', 'sera-product-walkthrough.mp4', 'promptminder-changelog-reel.mp4', 'tracegrid-agent-workflow.mp4', 'developer-cli-launch-spot.mp4', 'mobile-vertical-onboarding.mp4', 'metrics-milestone-update.mp4', 'mixed-media-byok-commercial.mp4', '10/10 published real renders', 'data-showcase-ratio-filter="16:9"', 'data-showcase-ratio-filter="9:16"', 'data-lightbox-open'] },
      { path: '/pricing', titleIncludes: 'Pricing', jsonLdType: 'Product', mustContain: ['$29', 'Launch Kit', 'Creator Kit', 'Ads Kit', 'All Access'] },
      { path: '/docs', titleIncludes: 'Documentation', jsonLdType: 'HowTo', mustContain: ['Codex', 'Claude Code', 'openfilm'] },
      { path: '/launch', titleIncludes: 'Launch', jsonLdType: 'BreadcrumbList', mustContain: ['Product Hunt', 'Hacker News', 'utm_source='] },
    ];

    for (const check of checks) {
      const res = await fetch(`${srv.baseUrl}${check.path}`);
      assert.equal(res.status, 200, `Expected 200 for ${check.path}`);
      assert.match(res.headers.get('content-type') ?? '', /text\/html/);
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(res.headers.get('x-frame-options'), 'DENY');
      assert.match(res.headers.get('vary') ?? '', /Accept-Language/i);
      assert.match(res.headers.get('vary') ?? '', /Cookie/i);
      const html = await res.text();
      assert.match(html, /<html lang="en">/);
      assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
      assert.match(html, /<link rel="canonical" href="https:\/\/framino\.dev/);
      assert.match(html, /<link rel="alternate" hreflang="zh-CN" href="https:\/\/framino\.dev/);
      assert.match(html, /<link rel="alternate" hreflang="ja" href="https:\/\/framino\.dev/);
      assert.match(html, /<link rel="alternate" hreflang="x-default" href="https:\/\/framino\.dev/);
      assert.match(html, /property="og:locale" content="en_US"/);
      assert.match(html, /property="og:title"/);
      assert.match(html, /property="og:image" content="https:\/\/framino\.dev\/og\//);
      assert.match(html, /name="twitter:card" content="summary_large_image"/);
      assert.match(html, /<link rel="icon" href="\/favicon\.svg" type="image\/svg\+xml">/);
      assert.match(html, /<link rel="icon" href="\/favicon\.ico" sizes="32x32">/);
      assert.match(html, /<link rel="icon" href="\/favicon-32x32\.png" sizes="32x32" type="image\/png">/);
      assert.match(html, /<link rel="apple-touch-icon" href="\/apple-touch-icon\.png" sizes="180x180">/);
      assert.match(html, /<link rel="manifest" href="\/site\.webmanifest">/);
      assert.match(html, /<meta name="theme-color"/);
      assert.ok(!html.toLowerCase().includes('openfilm.dev'), `${check.path} must never link to openfilm.dev`);
      assert.ok(html.includes(check.titleIncludes), `${check.path} should include ${check.titleIncludes}`);
      for (const needle of check.mustContain) {
        assert.ok(html.includes(needle), `${check.path} missing expected content: ${needle}`);
      }
      const jsonLd = extractJsonLdBlocks(html);
      assert.ok(jsonLd.length >= 1, `${check.path} should emit JSON-LD`);
      const types = jsonLd.map((b) => b['@type']);
      assert.ok(types.includes(check.jsonLdType), `${check.path} JSON-LD missing ${check.jsonLdType}; found ${types.join(', ')}`);
    }

    // /account must be noindex & no-store
    const accRes = await fetch(`${srv.baseUrl}/account`);
    assert.equal(accRes.status, 200);
    assert.match(accRes.headers.get('cache-control') ?? '', /no-store/);
    const accHtml = await accRes.text();
    assert.match(accHtml, /<meta name="robots" content="noindex,nofollow">/);
  } finally {
    await srv.close();
  }
});

test('SEO endpoints (robots.txt, sitemap.xml, Open Graph SVGs) and preview/static security work', async () => {
  const srv = await startTestServer();
  try {
    const robots = await fetch(`${srv.baseUrl}/robots.txt`);
    assert.equal(robots.status, 200);
    const robotsText = await robots.text();
    assert.match(robotsText, /Sitemap: https:\/\/framino\.dev\/sitemap\.xml/);
    assert.match(robotsText, /Disallow: \/account/);
    assert.match(robotsText, /Disallow: \/api\//);

    const sitemap = await fetch(`${srv.baseUrl}/sitemap.xml`);
    assert.equal(sitemap.status, 200);
    const sitemapXml = await sitemap.text();
    assert.match(sitemapXml, /https:\/\/framino\.dev\/skills\/title-reveal/);
    assert.match(sitemapXml, /https:\/\/framino\.dev\/pricing/);
    assert.ok(!sitemapXml.includes('/account'), 'sitemap must not index /account');
    assert.ok(!sitemapXml.includes('/checkout/'), 'sitemap must not index /checkout');

    const ogHome = await fetch(`${srv.baseUrl}/og/home.svg`);
    assert.equal(ogHome.status, 200);
    assert.match(ogHome.headers.get('content-type') ?? '', /image\/svg\+xml/);
    assert.match(await ogHome.text(), /From idea to film\./);

    const ogSkill = await fetch(`${srv.baseUrl}/og/skill-title-reveal.svg`);
    assert.equal(ogSkill.status, 200);
    assert.match(await ogSkill.text(), /Title Reveal/);

    // Free component preview renders HTML with SAMEORIGIN frame header
    const previewFree = await fetch(`${srv.baseUrl}/api/skills/title-reveal/preview?ratio=9:16&prop_title=Launch+Demo`);
    assert.equal(previewFree.status, 200);
    assert.equal(previewFree.headers.get('x-frame-options'), 'SAMEORIGIN');
    const previewHtml = await previewFree.text();
    assert.match(previewHtml, /window\.film/);
    assert.match(previewHtml, /Launch Demo/);

    // Paid component preview MUST return 403 and never expose source
    for (const paidSlug of ['command-palette-demo', 'code-snippet-reveal']) {
      const previewPaid = await fetch(`${srv.baseUrl}/api/skills/${paidSlug}/preview`);
      assert.equal(previewPaid.status, 403);
      const paidBody = await previewPaid.json();
      assert.equal(paidBody.code, 'paid_component_private');
    }

    // Byte-range streaming for real MP4 showcase
    const rangeRes = await fetch(`${srv.baseUrl}/media/framino-launch-16x9.mp4`, {
      headers: { Range: 'bytes=0-1023' },
    });
    assert.equal(rangeRes.status, 206);
    assert.equal(rangeRes.headers.get('content-type'), 'video/mp4');
    assert.match(rangeRes.headers.get('content-range') ?? '', /^bytes 0-1023\//);
    const chunk = new Uint8Array(await rangeRes.arrayBuffer());
    assert.equal(chunk.length, 1024);

    // Path traversal blocked
    const travRes = await fetch(`${srv.baseUrl}/%2e%2e/package.json`);
    assert.equal(travRes.status, 404);

    // XSS escaping on search query and 404 path
    const xssPayload = '<script>alert(1)</script>';
    const xssRes = await fetch(`${srv.baseUrl}/skills?q=${encodeURIComponent(xssPayload)}`);
    const xssHtml = await xssRes.text();
    assert.ok(!xssHtml.includes(xssPayload), 'raw script tag must never appear in HTML');
    assert.ok(xssHtml.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));

    const notFound = await fetch(`${srv.baseUrl}/missing/%3Cimg%20src=x%20onerror=1%3E`);
    assert.equal(notFound.status, 404);
    const nfHtml = await notFound.text();
    assert.ok(!nfHtml.includes('<img src=x onerror=1>'));
  } finally {
    await srv.close();
  }
});

test('public URL resolution prioritizes FRAMINO_PUBLIC_URL, Vercel production/preview URLs, then request Host / local fallback', async () => {
  assert.deepEqual(
    resolvePublicUrl({ FRAMINO_PUBLIC_URL: 'https://custom.example.com/', VERCEL_PROJECT_PRODUCTION_URL: 'framino.vercel.app', VERCEL_URL: 'framino-abc.vercel.app' }),
    { url: 'https://custom.example.com', configured: true },
  );
  assert.deepEqual(
    resolvePublicUrl({ VERCEL: '1', VERCEL_ENV: 'production', VERCEL_PROJECT_PRODUCTION_URL: 'framino.vercel.app', VERCEL_URL: 'framino-abc.vercel.app' }),
    { url: 'https://framino.vercel.app', configured: true },
  );
  assert.deepEqual(
    resolvePublicUrl({ VERCEL: '1', VERCEL_ENV: 'preview', VERCEL_PROJECT_PRODUCTION_URL: 'framino.vercel.app', VERCEL_URL: 'framino-preview-123.vercel.app' }),
    { url: 'https://framino-preview-123.vercel.app', configured: true },
  );
  assert.deepEqual(
    resolvePublicUrl({}, '127.0.0.1', 4173),
    { url: 'http://127.0.0.1:4173', configured: false },
  );

  // Vercel-deployed config derives canonical, OG, sitemap, robots, and OG SVG badge from Vercel URL with zero openfilm.dev references.
  const vercelSrv = await startTestServer({
    FRAMINO_PUBLIC_URL: '',
    VERCEL: '1',
    VERCEL_ENV: 'production',
    VERCEL_PROJECT_PRODUCTION_URL: 'framino.vercel.app',
    VERCEL_URL: 'framino-abc.vercel.app',
  });
  try {
    const homeHtml = await (await fetch(`${vercelSrv.baseUrl}/`)).text();
    assert.match(homeHtml, /<link rel="canonical" href="https:\/\/framino\.vercel\.app">/);
    assert.match(homeHtml, /property="og:url" content="https:\/\/framino\.vercel\.app"/);
    assert.ok(!homeHtml.toLowerCase().includes('openfilm.dev'));

    const robotsText = await (await fetch(`${vercelSrv.baseUrl}/robots.txt`)).text();
    assert.match(robotsText, /Sitemap: https:\/\/framino\.vercel\.app\/sitemap\.xml/);
    assert.ok(!robotsText.toLowerCase().includes('openfilm.dev'));

    const ogSvg = await (await fetch(`${vercelSrv.baseUrl}/og/home.svg`)).text();
    assert.ok(ogSvg.includes('framino.vercel.app'), 'OG SVG badge should reflect deployed Vercel host');
    assert.ok(!ogSvg.toLowerCase().includes('openfilm.dev'));
  } finally {
    await vercelSrv.close();
  }

  // Local unconfigured server falls back to validated request Host header.
  const localSrv = await startTestServer({ FRAMINO_PUBLIC_URL: '' });
  try {
    const html = await new Promise((resolveBody, rejectBody) => {
      const parsed = new URL(`${localSrv.baseUrl}/`);
      const req = httpRequest(
        { hostname: parsed.hostname, port: parsed.port, path: '/', headers: { Host: 'localhost:4173' } },
        (res) => {
          let body = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => { body += chunk; });
          res.on('end', () => resolveBody(body));
        },
      );
      req.on('error', rejectBody);
      req.end();
    });
    assert.match(html, /<link rel="canonical" href="http:\/\/localhost:4173">/);
  } finally {
    await localSrv.close();
  }
});

test('self-hosted Newsreader, Geist, and Geist Mono WOFF2 fonts serve with immutable cache and preload links', async () => {
  const srv = await startTestServer();
  try {
    const homeRes = await fetch(`${srv.baseUrl}/`);
    assert.equal(homeRes.status, 200);
    const html = await homeRes.text();
    assert.ok(html.includes('<link rel="preload" href="/fonts/newsreader-latin-opsz-normal.woff2" as="font" type="font/woff2" crossorigin>'));
    assert.ok(html.includes('<link rel="preload" href="/fonts/geist-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>'));
    assert.ok(!html.toLowerCase().includes('ibm-plex'), 'HTML should not reference legacy IBM Plex fonts');

    const cssRes = await fetch(`${srv.baseUrl}/styles/framino.css`);
    assert.equal(cssRes.status, 200);
    const css = await cssRes.text();
    assert.match(css, /font-family:\s*"Newsreader"/);
    assert.match(css, /font-family:\s*"Geist"/);
    assert.match(css, /font-family:\s*"Geist Mono"/);
    assert.ok(!css.includes('IBM Plex'), 'CSS should not reference legacy IBM Plex fonts');

    const fontFiles = [
      '/fonts/newsreader-latin-opsz-normal.woff2',
      '/fonts/newsreader-latin-opsz-italic.woff2',
      '/fonts/geist-latin-wght-normal.woff2',
      '/fonts/geist-mono-latin-wght-normal.woff2',
    ];
    for (const fontPath of fontFiles) {
      const res = await fetch(`${srv.baseUrl}${fontPath}`);
      assert.equal(res.status, 200, `Expected 200 for ${fontPath}`);
      assert.equal(res.headers.get('content-type'), 'font/woff2');
      assert.match(res.headers.get('cache-control') ?? '', /max-age=31536000.*immutable/);
      const buf = new Uint8Array(await res.arrayBuffer());
      assert.ok(buf.length > 10_000, `${fontPath} unexpectedly small`);
      // WOFF2 file signature: 'wOF2'
      assert.equal(String.fromCharCode(buf[0], buf[1], buf[2], buf[3]), 'wOF2');
    }
  } finally {
    await srv.close();
  }
});

test('brand icon and full favicon suite serve 200 OK with exact MIME types, dimensions, and manifest metadata', async () => {
  const srv = await startTestServer();
  try {
    const svgRes = await fetch(`${srv.baseUrl}/favicon.svg`);
    assert.equal(svgRes.status, 200);
    assert.match(svgRes.headers.get('content-type') ?? '', /^image\/svg\+xml/);
    const svgBody = await svgRes.text();
    assert.match(svgBody, /<svg[^>]+viewBox="0 0 64 64"/);
    assert.match(svgBody, /prefers-color-scheme:\s*dark/);
    assert.match(svgBody, /#141916/);
    assert.match(svgBody, /#98B59C/);

    const icoRes = await fetch(`${srv.baseUrl}/favicon.ico`);
    assert.equal(icoRes.status, 200);
    assert.match(icoRes.headers.get('content-type') ?? '', /^image\/(?:x-icon|vnd\.microsoft\.icon)/);
    const icoBuf = Buffer.from(await icoRes.arrayBuffer());
    assert.ok(icoBuf.length > 100, 'favicon.ico should be non-empty');
    assert.equal(icoBuf.readUInt16LE(0), 0, 'ICO reserved header must be 0');
    assert.equal(icoBuf.readUInt16LE(2), 1, 'ICO type must be 1 (icon)');
    const icoCount = icoBuf.readUInt16LE(4);
    assert.ok(icoCount >= 2, `favicon.ico should pack at least 2 sizes, got ${icoCount}`);

    /** @type {Array<[string, number, number]>} */
    const pngChecks = [
      ['/favicon-16x16.png', 16, 16],
      ['/favicon-32x32.png', 32, 32],
      ['/apple-touch-icon.png', 180, 180],
      ['/icon-192.png', 192, 192],
      ['/icon-512.png', 512, 512],
    ];
    const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    for (const [assetPath, expectedW, expectedH] of pngChecks) {
      const res = await fetch(`${srv.baseUrl}${assetPath}`);
      assert.equal(res.status, 200, `Expected 200 for ${assetPath}`);
      assert.match(res.headers.get('content-type') ?? '', /^image\/png/, `Expected image/png for ${assetPath}`);
      const buf = Buffer.from(await res.arrayBuffer());
      assert.ok(buf.subarray(0, 8).equals(pngSig), `${assetPath} must have valid PNG signature`);
      assert.equal(buf.readUInt32BE(16), expectedW, `${assetPath} width mismatch`);
      assert.equal(buf.readUInt32BE(20), expectedH, `${assetPath} height mismatch`);
    }

    const manifestRes = await fetch(`${srv.baseUrl}/site.webmanifest`);
    assert.equal(manifestRes.status, 200);
    assert.match(manifestRes.headers.get('content-type') ?? '', /^application\/(?:manifest\+json|json)/);
    const manifestText = await manifestRes.text();
    assert.ok(!manifestText.toLowerCase().includes('openfilm.dev'), 'site.webmanifest must not reference openfilm.dev');
    const manifest = JSON.parse(manifestText);
    assert.equal(manifest.name, 'Framino');
    assert.equal(manifest.short_name, 'Framino');
    assert.equal(manifest.theme_color, '#141916');
    assert.equal(manifest.background_color, '#F5F6F0');
    assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 2);
    assert.ok(manifest.icons.some((i) => i.src === '/icon-192.png' && i.sizes === '192x192'));
    assert.ok(manifest.icons.some((i) => i.src === '/icon-512.png' && i.sizes === '512x512'));
  } finally {
    await srv.close();
  }
});

test('dist/public build output exists with SEO files, self-hosted fonts, brand icons, OG cards, and all 10 verified MP4s', () => {
  const distDir = join(APP_ROOT, 'dist', 'public');
  if (!existsSync(distDir)) {
    // Only assert if build has already run in this environment
    return;
  }
  for (const rel of [
    'styles/framino.css',
    'js/site.js',
    'fonts/OFL.txt',
    'fonts/newsreader-latin-opsz-normal.woff2',
    'fonts/newsreader-latin-opsz-italic.woff2',
    'fonts/geist-latin-wght-normal.woff2',
    'fonts/geist-mono-latin-wght-normal.woff2',
    'favicon.svg',
    'favicon.ico',
    'favicon-16x16.png',
    'favicon-32x32.png',
    'apple-touch-icon.png',
    'icon-192.png',
    'icon-512.png',
    'site.webmanifest',
    'brand/mark.svg',
    'brand/logo-light.svg',
    'brand/logo-dark.svg',
    'sitemap.xml',
    'robots.txt',
    'og/home.svg',
    'media/framino-launch-16x9.mp4',
    'media/tracegrid-agent-workflow.mp4',
    'media/tracegrid-agent-workflow-poster.jpg',
    'media/skill-covers/title-reveal.webp',
    'media/skill-covers/kinetic-statement.webp',
    'media/template-covers/saas-product-launch.webp',
  ]) {
    assert.ok(existsSync(join(distDir, rel)), `dist/public missing ${rel}`);
  }
  for (const entry of getAllCatalogEntries()) {
    const rel = entry.coverPath.replace(/^\//, '');
    assert.ok(existsSync(join(distDir, rel)), `dist/public missing component cover ${rel}`);
  }
});
