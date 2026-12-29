// @ts-check
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { APP_ROOT, loadConfig, REPO_ROOT } from '../src/config.mjs';
import { createWebApp } from '../src/app.mjs';
import { getMessages } from '../src/i18n/index.mjs';

const SCREENSHOT_DIR = resolve(APP_ROOT, 'docs', 'screenshots');
const WRITE_SCREENSHOTS = process.argv.includes('--screenshots');

async function loadPlaywright() {
  const candidates = [
    resolve(REPO_ROOT, 'packages', 'openfilm', 'node_modules', 'playwright-core', 'index.mjs'),
    resolve(REPO_ROOT, 'packages', 'openfilm', 'node_modules', 'playwright-core', 'index.js'),
    resolve(REPO_ROOT, 'node_modules', 'playwright-core', 'index.mjs'),
  ];
  for (const path of candidates) {
    if (existsSync(path)) {
      return import(pathToFileURL(path).href);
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
  for (const p of candidates) {
    if (p && existsSync(p)) return p;
  }
  return undefined;
}

async function main() {
  const playwright = await loadPlaywright();
  const executablePath = findChromeExecutable();
  if (WRITE_SCREENSHOTS) {
    mkdirSync(SCREENSHOT_DIR, { recursive: true });
  }

  const rootDir = mkdtempSync(join(tmpdir(), 'framino-browser-verify-'));
  const dataDir = join(rootDir, 'data');
  const artifactsDir = join(rootDir, 'private-artifacts');
  const kitDir = join(artifactsDir, 'launch-kit', '1.0.0');
  mkdirSync(kitDir, { recursive: true });
  writeFileSync(join(kitDir, 'SKILL.md'), '# Framino Launch Kit v1.0.0\nVerified test fixture.\n', 'utf8');

  const server = createServer((req, res) => {
    void appRef.handler(req, res);
  });
  /** @type {ReturnType<typeof createWebApp>} */
  let appRef;
  await new Promise((resolveListen) => {
    server.listen(0, '127.0.0.1', () => resolveListen(undefined));
  });
  const addr = /** @type {import('node:net').AddressInfo} */ (server.address());
  const port = addr.port;
  const baseUrl = `http://127.0.0.1:${port}`;
  const liveConfig = loadConfig({
    PORT: String(port),
    HOST: '127.0.0.1',
    FRAMINO_PUBLIC_URL: baseUrl,
    FRAMINO_PAYMENT_MODE: 'test',
    FRAMINO_PAYMENT_PROVIDER: 'sandbox',
    FRAMINO_TEST_WEBHOOK_SECRET: randomBytes(24).toString('hex'),
    FRAMINO_SESSION_SECRET: randomBytes(24).toString('hex'),
    FRAMINO_DATA_DIR: dataDir,
    FRAMINO_PRIVATE_ARTIFACTS_DIR: artifactsDir,
    FRAMINO_EXPOSE_DEV_AUTH_CODE: 'true',
  });
  appRef = createWebApp({ config: liveConfig });

  const browser = await playwright.chromium.launch({
    headless: true,
    executablePath,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });

  /** @type {Array<Record<string, unknown>>} */
  const results = [];
  /** @type {string[]} */
  const failures = [];

  try {
    const routes = [
      { path: '/', desktopShot: 'home-desktop.png', mobileShot: 'home-mobile.png' },
      { path: '/skills', desktopShot: 'skills-desktop.png', mobileShot: null },
      { path: '/skills/title-reveal', desktopShot: 'skill-detail-desktop.png', mobileShot: null },
      { path: '/showcase', desktopShot: 'showcase-desktop.png', mobileShot: null },
      { path: '/pricing', desktopShot: 'pricing-desktop.png', mobileShot: 'pricing-mobile.png' },
      { path: '/docs', desktopShot: 'docs-desktop.png', mobileShot: null },
      { path: '/account', desktopShot: null, mobileShot: null },
      { path: '/launch', desktopShot: null, mobileShot: null },
    ];

    for (const viewport of [
      { name: 'desktop', width: 1440, height: 900 },
      { name: 'mobile', width: 375, height: 812 },
    ]) {
      const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height }, locale: 'en-US' });
      const page = await context.newPage();

      for (const route of routes) {
        /** @type {string[]} */
        const consoleErrors = [];
        /** @type {string[]} */
        const pageErrors = [];
        /** @type {string[]} */
        const failedRequests = [];

        const onConsole = (/** @type {any} */ msg) => {
          if (msg.type() === 'error') consoleErrors.push(msg.text());
        };
        const onPageError = (/** @type {any} */ err) => pageErrors.push(String(err));
        const onResponse = (/** @type {any} */ res) => {
          if (res.status() >= 400 && !res.url().includes('/api/analytics/')) {
            failedRequests.push(`${res.status()} ${res.url()}`);
          }
        };

        page.on('console', onConsole);
        page.on('pageerror', onPageError);
        page.on('response', onResponse);

        const response = await page.goto(`${baseUrl}${route.path}`, { waitUntil: 'networkidle' });
        await page.waitForTimeout(350);

        const metrics = await page.evaluate(async () => {
          await document.fonts.ready;
          const loadedFonts = [...document.fonts]
            .filter((f) => f.status === 'loaded')
            .map((f) => `${f.family.replace(/^"|"$/g, '')}:${f.style}`);
          const docEl = document.documentElement;
          const overflow = docEl.scrollWidth - window.innerWidth;
          const h1 = document.querySelector('h1')?.textContent?.trim() ?? '';
          const imgs = [...document.querySelectorAll('img')];
          // Scroll lazy images into view briefly to verify every asset decodes cleanly
          for (const img of imgs) {
            if (!img.complete || img.naturalWidth === 0) {
              img.loading = 'eager';
              img.scrollIntoView({ behavior: 'instant', block: 'center' });
              await new Promise((r) => {
                if (img.complete && img.naturalWidth > 0) return r(null);
                img.addEventListener('load', () => r(null), { once: true });
                img.addEventListener('error', () => r(null), { once: true });
                setTimeout(() => r(null), 1500);
              });
            }
          }
          window.scrollTo(0, 0);
          const brokenImages = imgs.filter((img) => !img.complete || img.naturalWidth === 0).map((img) => img.getAttribute('src'));
          return {
            title: document.title,
            h1,
            innerWidth: window.innerWidth,
            scrollWidth: docEl.scrollWidth,
            overflow,
            brokenImages,
            loadedFonts: [...new Set(loadedFonts)].sort(),
          };
        });

        let extra = {};
        if (route.path === '/skills/title-reveal' && viewport.name === 'desktop') {
          const frameEl = await page.$('iframe[data-preview-frame]');
          const frame = frameEl ? await frameEl.contentFrame() : null;
          const hasFilmContract = frame ? await frame.evaluate(() => {
            const previewWindow = /** @type {Window & { film?: { frame?: unknown } }} */ (window);
            return Boolean(previewWindow.film && typeof previewWindow.film.frame === 'function');
          }) : false;
          extra = { previewIframeLoaded: hasFilmContract };
          if (!hasFilmContract) failures.push('desktop /skills/title-reveal: live motion preview iframe missing window.film.frame');
        }

        if (route.path === '/showcase' && viewport.name === 'desktop') {
          const videoMeta = await page.evaluate(async () => {
            const video = document.querySelector('video');
            if (!video) return null;
            if (video.readyState < 1) {
              await new Promise((res) => {
                video.addEventListener('loadedmetadata', () => res(null), { once: true });
                setTimeout(() => res(null), 2500);
              });
            }
            return {
              readyState: video.readyState,
              videoWidth: video.videoWidth,
              videoHeight: video.videoHeight,
              duration: Math.round(video.duration || 0),
            };
          });
          extra = { firstVideo: videoMeta };
          if (!videoMeta || videoMeta.videoWidth !== 1920 || videoMeta.videoHeight !== 1080) {
            failures.push(`desktop /showcase: video metadata invalid (${JSON.stringify(videoMeta)})`);
          }
        }

        const shotName = viewport.name === 'desktop' ? route.desktopShot : route.mobileShot;
        if (WRITE_SCREENSHOTS && shotName) {
          await page.screenshot({ path: join(SCREENSHOT_DIR, shotName), fullPage: false });
        }

        page.off('console', onConsole);
        page.off('pageerror', onPageError);
        page.off('response', onResponse);

        const status = response?.status() ?? 0;
        if (status !== 200) failures.push(`${viewport.name} ${route.path}: HTTP ${status}`);
        if (consoleErrors.length > 0) failures.push(`${viewport.name} ${route.path}: console errors: ${consoleErrors.join('; ')}`);
        if (pageErrors.length > 0) failures.push(`${viewport.name} ${route.path}: page errors: ${pageErrors.join('; ')}`);
        if (failedRequests.length > 0) failures.push(`${viewport.name} ${route.path}: failed requests: ${failedRequests.join('; ')}`);
        if (metrics.overflow > 1) failures.push(`${viewport.name} ${route.path}: horizontal overflow ${metrics.overflow}px (scrollWidth=${metrics.scrollWidth}, innerWidth=${metrics.innerWidth})`);
        if (metrics.brokenImages.length > 0) failures.push(`${viewport.name} ${route.path}: broken images: ${metrics.brokenImages.join(', ')}`);
        if (route.path === '/' && (!metrics.loadedFonts.includes('Newsreader:normal') || !metrics.loadedFonts.includes('Geist:normal') || !metrics.loadedFonts.includes('Geist Mono:normal'))) {
          failures.push(`${viewport.name} ${route.path}: missing expected loaded webfonts: ${JSON.stringify(metrics.loadedFonts)}`);
        }

        results.push({
          viewport: `${viewport.width}x${viewport.height}`,
          path: route.path,
          status,
          overflowPx: metrics.overflow,
          brokenImages: metrics.brokenImages.length,
          consoleErrors: consoleErrors.length,
          loadedFonts: metrics.loadedFonts,
          ...extra,
        });
      }
      await context.close();
    }

    // Full interactive browser E2E: /pricing -> /checkout/test (reject bad sig + complete paid) -> /account auth -> entitlement unlocked
    const e2eContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
    const e2ePage = await e2eContext.newPage();
    await e2ePage.goto(`${baseUrl}/pricing`, { waitUntil: 'networkidle' });
    await e2ePage.fill('[data-checkout-form] input[name="email"]', 'browser-e2e@example.com');
    await Promise.all([
      e2ePage.waitForURL(/\/checkout\/test\?session_id=/),
      e2ePage.click('[data-checkout-form] button[type="submit"]'),
    ]);
    await e2ePage.waitForLoadState('networkidle');

    // Reject tampered signature in UI
    await e2ePage.click('[data-sim-action="bad_signature"]');
    await e2ePage.waitForFunction(() => {
      const el = document.querySelector('[data-sim-output]');
      return el && !el.hasAttribute('hidden') && (el.textContent || '').includes('HTTP 401');
    });
    if (WRITE_SCREENSHOTS) {
      await e2ePage.screenshot({ path: join(SCREENSHOT_DIR, 'checkout-test-desktop.png'), fullPage: false });
    }

    // Complete signed paid webhook and wait for redirect to /account
    await Promise.all([
      e2ePage.waitForURL(/\/account\?checkout=success/),
      e2ePage.click('[data-sim-action="paid"]'),
    ]);
    await e2ePage.waitForLoadState('networkidle');

    // Complete passwordless verification flow in browser
    await e2ePage.fill('[data-auth-request-form] input[name="email"]', 'browser-e2e@example.com');
    await e2ePage.click('[data-auth-request-form] button[type="submit"]');
    await e2ePage.waitForFunction(() => {
      const form = document.querySelector('[data-auth-verify-form]');
      return form && !form.hasAttribute('hidden');
    });
    await Promise.all([
      e2ePage.waitForNavigation({ waitUntil: 'networkidle' }),
      e2ePage.click('[data-auth-verify-form] button[type="submit"]'),
    ]);

    const accountUnlocked = await e2ePage.evaluate(() => ({
      hasEmail: document.body.innerText.includes('browser-e2e@example.com'),
      hasActiveBadge: document.body.innerText.includes('Active'),
      hasDownloadBtn: Boolean(document.querySelector('[data-request-download]')),
      hasLicenseLink: Boolean(document.querySelector('a[href^="/api/account/licenses/"]')),
    }));
    if (!accountUnlocked.hasEmail || !accountUnlocked.hasActiveBadge || !accountUnlocked.hasDownloadBtn || !accountUnlocked.hasLicenseLink) {
      failures.push(`browser E2E account unlock check failed: ${JSON.stringify(accountUnlocked)}`);
    }
    if (WRITE_SCREENSHOTS) {
      await e2ePage.screenshot({ path: join(SCREENSHOT_DIR, 'account-unlocked-desktop.png'), fullPage: false });
    }
    await e2eContext.close();

    // Interactive trilingual (EN -> zh-CN -> ja) desktop + mobile switcher & cross-page persistence check
    /** @type {Array<Record<string, unknown>>} */
    const i18nChecks = [];
    for (const vp of [
      { name: 'desktop', width: 1440, height: 900, switcher: '[data-lang-switcher="desktop"]' },
      { name: 'mobile', width: 375, height: 812, switcher: '[data-lang-switcher="mobile"]' },
    ]) {
      const i18nCtx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, locale: 'en-US' });
      const i18nPage = await i18nCtx.newPage();
      /** @type {string[]} */
      const i18nErrors = [];
      i18nPage.on('console', (/** @type {any} */ msg) => { if (msg.type() === 'error') i18nErrors.push(msg.text()); });
      i18nPage.on('pageerror', (/** @type {any} */ err) => i18nErrors.push(String(err)));

      await i18nPage.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
      /** @type {Array<{ lang: 'zh-CN' | 'ja' | 'en', expectedH1: string, nextPath: string, nextNeedle: string }>} */
      const i18nSteps = [
        { lang: 'zh-CN', expectedH1: getMessages('zh-CN').home.heroTitle, nextPath: '/skills', nextNeedle: getMessages('zh-CN').skills.heading },
        { lang: 'ja', expectedH1: getMessages('ja').home.heroTitle, nextPath: '/pricing', nextNeedle: getMessages('ja').pricing.heading },
        { lang: 'en', expectedH1: getMessages('en').home.heroTitle, nextPath: '/showcase', nextNeedle: getMessages('en').showcase.heading },
      ];
      for (const step of i18nSteps) {
        if (vp.name === 'mobile') {
          const drawerOpen = await i18nPage.$eval('[data-mobile-drawer]', (/** @type {Element} */ el) => el.classList.contains('is-open'));
          if (!drawerOpen) await i18nPage.click('[data-nav-toggle]');
        }
        await Promise.all([
          i18nPage.waitForNavigation({ waitUntil: 'networkidle' }),
          i18nPage.click(`${vp.switcher} [data-lang-option="${step.lang}"]`),
        ]);
        const homeCheck = await i18nPage.evaluate(() => ({
          lang: document.documentElement.lang,
          h1: document.querySelector('h1')?.textContent?.trim() ?? '',
          overflow: document.documentElement.scrollWidth - window.innerWidth,
        }));
        if (homeCheck.lang !== step.lang || !homeCheck.h1.includes(step.expectedH1) || homeCheck.overflow > 1) {
          failures.push(`i18n ${vp.name} switch to ${step.lang} failed: ${JSON.stringify(homeCheck)}`);
        }
        // Cross-page navigation preserves chosen locale via cookie
        await i18nPage.goto(`${baseUrl}${step.nextPath}`, { waitUntil: 'networkidle' });
        const nextCheck = await i18nPage.evaluate(() => ({
          lang: document.documentElement.lang,
          h1: document.querySelector('h1')?.textContent?.trim() ?? '',
          overflow: document.documentElement.scrollWidth - window.innerWidth,
        }));
        if (nextCheck.lang !== step.lang || !nextCheck.h1.includes(step.nextNeedle) || nextCheck.overflow > 1) {
          failures.push(`i18n ${vp.name} persistence on ${step.nextPath} (${step.lang}) failed: ${JSON.stringify(nextCheck)}`);
        }
        i18nChecks.push({ viewport: vp.name, lang: step.lang, homeCheck, nextPath: step.nextPath, nextCheck });
        await i18nPage.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
      }
      if (i18nErrors.length > 0) failures.push(`i18n ${vp.name} console/page errors: ${i18nErrors.join('; ')}`);
      await i18nCtx.close();
    }

    console.log(JSON.stringify({ ok: failures.length === 0, checks: results, browserE2E: accountUnlocked, i18nChecks, failures }, null, 2));
    if (failures.length > 0) {
      process.exitCode = 1;
    }
  } finally {
    await browser.close();
    await new Promise((resolveClose) => server.close(resolveClose));
    rmSync(rootDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('[verify-browser] fatal:', err);
  process.exit(1);
});
