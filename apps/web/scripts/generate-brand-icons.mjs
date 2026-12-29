// @ts-check
/**
 * Reproducible Framino brand icon & full favicon asset generator.
 *
 * Uses workspace playwright-core + Chromium to rasterize the canonical 64x64 vector brand mark
 * into exact-dimension PNGs and packs a real multi-size ICO (16, 32, 48 px), plus emits
 * favicon.svg, site.webmanifest, and synchronized brand lockup SVGs.
 *
 * Usage: node apps/web/scripts/generate-brand-icons.mjs
 */

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { APP_ROOT, REPO_ROOT } from '../src/config.mjs';
import {
  BRAND_COLORS,
  renderBrandLockupSvg,
  renderBrandTileSvg,
} from '../src/web/brand-mark.mjs';

const PUBLIC_DIR = resolve(APP_ROOT, 'public');
const BRAND_DIR = resolve(PUBLIC_DIR, 'brand');
const DOCS_DIR = resolve(REPO_ROOT, 'docs');

async function loadPlaywright() {
  const candidates = [
    resolve(REPO_ROOT, 'packages', 'openfilm', 'node_modules', 'playwright-core', 'index.mjs'),
    resolve(REPO_ROOT, 'packages', 'openfilm', 'node_modules', 'playwright-core', 'index.js'),
    resolve(REPO_ROOT, 'node_modules', 'playwright-core', 'index.mjs'),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return import(pathToFileURL(candidate).href);
    }
  }
  throw new Error('Could not locate playwright-core in workspace node_modules.');
}

function findChromeExecutable() {
  const localAppData = process.env.LOCALAPPDATA ?? '';
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    localAppData ? join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe') : '',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) return candidate;
  }
  return undefined;
}

/**
 * Pack PNG buffers into a standard multi-size .ico container (Vista+ PNG-in-ICO format).
 * @param {Array<{ size: number, png: Buffer }>} entries
 */
function buildMultiSizeIco(entries) {
  const header = Buffer.alloc(6 + 16 * entries.length);
  header.writeUInt16LE(0, 0); // Reserved
  header.writeUInt16LE(1, 2); // Icon type = 1
  header.writeUInt16LE(entries.length, 4);

  let offset = header.length;
  entries.forEach(({ size, png }, index) => {
    const pos = 6 + 16 * index;
    header.writeUInt8(size >= 256 ? 0 : size, pos);     // Width
    header.writeUInt8(size >= 256 ? 0 : size, pos + 1); // Height
    header.writeUInt8(0, pos + 2);                      // Color palette count
    header.writeUInt8(0, pos + 3);                      // Reserved
    header.writeUInt16LE(1, pos + 4);                   // Color planes
    header.writeUInt16LE(32, pos + 6);                  // Bits per pixel
    header.writeUInt32LE(png.length, pos + 8);          // Payload byte length
    header.writeUInt32LE(offset, pos + 12);             // Payload offset
    offset += png.length;
  });

  return Buffer.concat([header, ...entries.map((entry) => entry.png)]);
}

/**
 * Rasterize an SVG string to an exact square PNG via Chromium.
 * @param {any} browser
 * @param {string} svg
 * @param {number} size
 * @param {boolean} omitBackground
 * @returns {Promise<Buffer>}
 */
async function rasterizeSvg(browser, svg, size, omitBackground) {
  const page = await browser.newPage({
    viewport: { width: size, height: size },
    deviceScaleFactor: 1,
  });
  const html = `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;padding:0;background:transparent;overflow:hidden}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`;
  await page.setContent(html, { waitUntil: 'load' });
  const png = await page.screenshot({
    clip: { x: 0, y: 0, width: size, height: size },
    omitBackground,
  });
  await page.close();
  return Buffer.from(png);
}

async function main() {
  mkdirSync(PUBLIC_DIR, { recursive: true });
  mkdirSync(BRAND_DIR, { recursive: true });

  // 1. Vector SVGs (adaptive favicon, standalone mark, light & dark horizontal lockups)
  const faviconSvg = renderBrandTileSvg({ adaptiveRim: true, title: 'Framino' }) + '\n';
  const markSvg = renderBrandTileSvg({ rimColor: BRAND_COLORS.rimLight, title: 'Framino' }) + '\n';
  const logoLightSvg = renderBrandLockupSvg({ theme: 'light' });
  const logoDarkSvg = renderBrandLockupSvg({ theme: 'dark' });

  writeFileSync(join(PUBLIC_DIR, 'favicon.svg'), faviconSvg, 'utf8');
  writeFileSync(join(BRAND_DIR, 'mark.svg'), markSvg, 'utf8');
  writeFileSync(join(BRAND_DIR, 'logo-light.svg'), logoLightSvg, 'utf8');
  writeFileSync(join(BRAND_DIR, 'logo-dark.svg'), logoDarkSvg, 'utf8');

  // Synchronize root README lockups if docs/ exists
  if (existsSync(DOCS_DIR)) {
    writeFileSync(join(DOCS_DIR, 'logo-light.svg'), logoLightSvg, 'utf8');
    writeFileSync(join(DOCS_DIR, 'logo-dark.svg'), logoDarkSvg, 'utf8');
  }

  // 2. Rasterize PNGs + multi-size ICO via Chromium
  const playwright = await loadPlaywright();
  const executablePath = findChromeExecutable();
  const browser = await playwright.chromium.launch({
    headless: true,
    executablePath,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });

  try {
    const rasterTileSvg = renderBrandTileSvg({ rimColor: BRAND_COLORS.rimRaster });
    const appleTouchSvg = renderBrandTileSvg({ fullBleed: true });

    const png16 = await rasterizeSvg(browser, rasterTileSvg, 16, true);
    const png32 = await rasterizeSvg(browser, rasterTileSvg, 32, true);
    const png48 = await rasterizeSvg(browser, rasterTileSvg, 48, true);
    const png180 = await rasterizeSvg(browser, appleTouchSvg, 180, false);
    const png192 = await rasterizeSvg(browser, rasterTileSvg, 192, true);
    const png512 = await rasterizeSvg(browser, rasterTileSvg, 512, true);

    const faviconIco = buildMultiSizeIco([
      { size: 16, png: png16 },
      { size: 32, png: png32 },
      { size: 48, png: png48 },
    ]);

    writeFileSync(join(PUBLIC_DIR, 'favicon-16x16.png'), png16);
    writeFileSync(join(PUBLIC_DIR, 'favicon-32x32.png'), png32);
    writeFileSync(join(PUBLIC_DIR, 'favicon.ico'), faviconIco);
    writeFileSync(join(PUBLIC_DIR, 'apple-touch-icon.png'), png180);
    writeFileSync(join(PUBLIC_DIR, 'icon-192.png'), png192);
    writeFileSync(join(PUBLIC_DIR, 'icon-512.png'), png512);

    // 3. Web App Manifest (zero openfilm.dev references)
    const manifest = {
      name: 'Framino',
      short_name: 'Framino',
      description: 'Agent-native local video creation toolkit for Codex and Claude Code.',
      start_url: '/',
      display: 'standalone',
      background_color: BRAND_COLORS.paper,
      theme_color: BRAND_COLORS.tile,
      icons: [
        {
          src: '/icon-192.png',
          sizes: '192x192',
          type: 'image/png',
          purpose: 'any',
        },
        {
          src: '/icon-512.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'any',
        },
      ],
    };
    writeFileSync(
      join(PUBLIC_DIR, 'site.webmanifest'),
      JSON.stringify(manifest, null, 2) + '\n',
      'utf8',
    );

    const summary = [
      ['favicon.svg', Buffer.byteLength(faviconSvg, 'utf8')],
      ['favicon.ico', faviconIco.length],
      ['favicon-16x16.png', png16.length],
      ['favicon-32x32.png', png32.length],
      ['apple-touch-icon.png', png180.length],
      ['icon-192.png', png192.length],
      ['icon-512.png', png512.length],
      ['site.webmanifest', Buffer.byteLength(JSON.stringify(manifest, null, 2) + '\n', 'utf8')],
      ['brand/mark.svg', Buffer.byteLength(markSvg, 'utf8')],
      ['brand/logo-light.svg', Buffer.byteLength(logoLightSvg, 'utf8')],
      ['brand/logo-dark.svg', Buffer.byteLength(logoDarkSvg, 'utf8')],
    ];
    for (const [name, bytes] of summary) {
      console.log(`[framino/brand-icons] wrote public/${name} (${bytes} bytes)`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error('[generate-brand-icons] fatal:', err);
  process.exit(1);
});
