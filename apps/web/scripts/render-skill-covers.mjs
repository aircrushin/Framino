// @ts-check
/**
 * Reproducible local cover renderer for all 30 Framino motion components and 5 launch templates.
 *
 * Public repository boundary:
 * - The 5 free MIT components and 1 free template (`saas-product-launch`) are rendered directly from
 *   their authoritative runnable OpenFilm source (`skills/framino-launch/motion.mjs`) by driving
 *   `window.film.frame(t)` to each hero keyframe in headless Chromium.
 * - The 25 Launch Kit paid components and 4 paid templates are rendered as static showcase keyframe
 *   illustrations derived strictly from the public catalog metadata (`skills/framino-launch/catalog.mjs`).
 *   No private runnable component source or `window.film` implementation for paid slugs exists here.
 *
 * Usage:
 *   node apps/web/scripts/render-skill-covers.mjs [--only slug1,slug2] [--templates-only] [--components-only]
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { APP_ROOT, REPO_ROOT } from '../src/config.mjs';
import { COMPONENT_CATALOG, TEMPLATE_CATALOG } from '../../../skills/framino-launch/catalog.mjs';
import { buildTemplate, normalizeScene, renderPage } from '../../../skills/framino-launch/motion.mjs';

const WIDTH = 1280;
const HEIGHT = 720;
const PUBLIC_DIR = resolve(APP_ROOT, 'public');
const FONTS_DIR = join(PUBLIC_DIR, 'fonts');
const MEDIA_DIR = join(PUBLIC_DIR, 'media');
const SKILL_COVERS_DIR = join(MEDIA_DIR, 'skill-covers');
const TEMPLATE_COVERS_DIR = join(MEDIA_DIR, 'template-covers');

const { values } = parseArgs({
  options: {
    only: { type: 'string' },
    'templates-only': { type: 'boolean', default: false },
    'components-only': { type: 'boolean', default: false },
  },
  strict: true,
});

const MIME = /** @type {Record<string, string>} */ ({
  '.html': 'text/html; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
});

/** @param {string} str */
function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function loadPlaywright() {
  const candidates = [
    resolve(REPO_ROOT, 'packages', 'openfilm', 'node_modules', 'playwright-core', 'index.mjs'),
    resolve(REPO_ROOT, 'packages', 'openfilm', 'node_modules', 'playwright-core', 'index.js'),
    resolve(REPO_ROOT, 'node_modules', 'playwright-core', 'index.mjs'),
  ];
  for (const p of candidates) {
    if (existsSync(p)) return import(pathToFileURL(p).href);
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

/** @param {string} workRoot */
async function startAssetServer(workRoot) {
  const server = createServer((req, res) => {
    const rawPath = (req.url ?? '/').split('?')[0];
    const clean = decodeURIComponent(rawPath).replace(/^\/+/, '');
    if (clean.includes('..')) {
      res.statusCode = 403;
      res.end('forbidden');
      return;
    }
    let target = join(workRoot, clean);
    if (clean.startsWith('fonts/')) {
      target = join(FONTS_DIR, clean.slice('fonts/'.length));
    } else if (clean.startsWith('media/')) {
      target = join(MEDIA_DIR, clean.slice('media/'.length));
    }
    if (!existsSync(target) || !statSync(target).isFile()) {
      res.statusCode = 404;
      res.end('not found');
      return;
    }
    res.statusCode = 200;
    res.setHeader('Content-Type', MIME[extname(target).toLowerCase()] ?? 'application/octet-stream');
    res.end(readFileSync(target));
  });
  await new Promise((res) => server.listen(0, '127.0.0.1', () => res(undefined)));
  const addr = /** @type {import('node:net').AddressInfo} */ (server.address());
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise((res) => server.close(() => res(undefined))),
  };
}

/** @param {string} pngPath @param {string} webpPath */
function encodeWebp(pngPath, webpPath) {
  const res = spawnSync(
    'ffmpeg',
    ['-y', '-i', pngPath, '-c:v', 'libwebp', '-quality', '88', '-compression_level', '6', webpPath],
    { encoding: 'utf8' },
  );
  if (res.status !== 0) {
    throw new Error(`ffmpeg libwebp failed for ${webpPath}: ${res.stderr}`);
  }
  const raw = execFileSync(
    'ffprobe',
    ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'json', webpPath],
    { encoding: 'utf8' },
  );
  const parsed = JSON.parse(raw);
  const st = parsed.streams?.[0] ?? {};
  if (Number(st.width) !== WIDTH || Number(st.height) !== HEIGHT) {
    throw new Error(`Unexpected cover dimensions for ${webpPath}: ${st.width}x${st.height}`);
  }
  return statSync(webpPath).size;
}

// ---------------------------------------------------------------------------
// Shared static cover design shell (mirrors Framino Studio & OpenFilm tokens)
// ---------------------------------------------------------------------------
const SHARED_COVER_CSS = `
@font-face {
  font-family: "Newsreader";
  font-style: normal;
  font-weight: 200 800;
  src: url("/fonts/newsreader-latin-opsz-normal.woff2") format("woff2");
}
@font-face {
  font-family: "Geist";
  font-style: normal;
  font-weight: 100 900;
  src: url("/fonts/geist-latin-wght-normal.woff2") format("woff2");
}
@font-face {
  font-family: "Geist Mono";
  font-style: normal;
  font-weight: 100 900;
  src: url("/fonts/geist-mono-latin-wght-normal.woff2") format("woff2");
}
* { box-sizing: border-box; margin: 0; padding: 0; -webkit-font-smoothing: antialiased; }
html, body {
  width: 1280px;
  height: 720px;
  overflow: hidden;
  font-family: "Geist", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
}
.mono { font-family: "Geist Mono", ui-monospace, SFMono-Regular, Menlo, monospace; font-variant-numeric: tabular-nums; }
.tabular { font-variant-numeric: tabular-nums; }
.stage {
  position: relative;
  width: 1280px;
  height: 720px;
  overflow: hidden;
  background: var(--bg, #F5F7F1);
  color: var(--ink, #141916);
}
.stage.dark {
  --bg: #0E1110;
  --surface: #171B19;
  --surface-2: #1F2522;
  --ink: #F2F5F2;
  --ink-2: rgba(242, 245, 242, 0.72);
  --ink-muted: rgba(242, 245, 242, 0.44);
  --border: rgba(255, 255, 255, 0.11);
  --border-strong: rgba(255, 255, 255, 0.21);
  --accent: #8BA58E;
  --accent-deep: #64836D;
  --accent-soft: rgba(139, 165, 142, 0.16);
  --accent-border: rgba(139, 165, 142, 0.36);
  --grid-line: rgba(255, 255, 255, 0.045);
  --shadow: 0 28px 68px rgba(0, 0, 0, 0.52), 0 4px 14px rgba(0, 0, 0, 0.32);
}
.stage.light {
  --bg: #F5F7F1;
  --surface: #FCFDFB;
  --surface-2: #ECEFE6;
  --ink: #141916;
  --ink-2: rgba(20, 25, 22, 0.68);
  --ink-muted: rgba(20, 25, 22, 0.46);
  --border: rgba(20, 25, 22, 0.10);
  --border-strong: rgba(20, 25, 22, 0.18);
  --accent: #64836D;
  --accent-deep: #34483A;
  --accent-soft: rgba(100, 131, 109, 0.12);
  --accent-border: rgba(100, 131, 109, 0.30);
  --grid-line: rgba(20, 25, 22, 0.05);
  --shadow: 0 24px 60px rgba(18, 28, 22, 0.11), 0 3px 10px rgba(18, 28, 22, 0.06);
}
.ambient-grid {
  position: absolute; inset: 0; pointer-events: none;
  background-image:
    linear-gradient(to right, var(--grid-line) 1px, transparent 1px),
    linear-gradient(to bottom, var(--grid-line) 1px, transparent 1px);
  background-size: 64px 64px;
  mask-image: radial-gradient(ellipse 86% 86% at 50% 50%, #000 42%, transparent 100%);
}
.ambient-wash {
  position: absolute; inset: 0; pointer-events: none;
  background: radial-gradient(ellipse 80% 70% at 50% 34%, var(--accent-soft), transparent 72%);
}
.eyebrow {
  display: inline-flex; align-items: center; gap: 9px;
  padding: 6px 14px; border-radius: 999px;
  font-size: 13px; font-weight: 600; letter-spacing: 0.12em; text-transform: uppercase;
  color: var(--accent); background: var(--accent-soft); border: 1px solid var(--accent-border);
}
.eyebrow-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--accent); }
.progress-rail {
  position: absolute; left: 0; right: 0; bottom: 0; height: 4px; background: var(--border); z-index: 20;
}
.progress-fill { height: 100%; background: var(--accent); }
.safe {
  position: relative; z-index: 4; width: 100%; height: 100%;
  padding: 96px 86px 88px 86px;
}
`;

/** @param {{ theme: 'dark' | 'light', extraCss?: string, body: string, progress?: number }} opts */
function wrapCoverHtml({ theme, extraCss = '', body, progress = 64 }) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<style>${SHARED_COVER_CSS}
${extraCss}</style></head>
<body>
<main class="stage ${theme}">
  <div class="ambient-grid"></div>
  <div class="ambient-wash"></div>
  ${body}
  <div class="progress-rail"><div class="progress-fill" style="width:${progress}%"></div></div>
</main>
</body></html>`;
}

/**
 * Deterministic decorative QR-like finder & data matrix SVG for qr-download-outro cover.
 * Purely geometric showcase visual derived from the URL string hash.
 * @param {string} seedText
 */
function renderDeterministicQrSvg(seedText) {
  const size = 21;
  let hash = 2166136261;
  for (let i = 0; i < seedText.length; i++) {
    hash ^= seedText.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  /** @type {string[]} */
  const rects = [];
  const isFinder = (/** @type {number} */ r, /** @type {number} */ c) => {
    const inBox = (/** @type {number} */ r0, /** @type {number} */ c0) => r >= r0 && r < r0 + 7 && c >= c0 && c < c0 + 7;
    return inBox(0, 0) || inBox(0, size - 7) || inBox(size - 7, 0);
  };
  const drawFinder = (/** @type {number} */ r0, /** @type {number} */ c0) => {
    rects.push(`<rect x="${c0}" y="${r0}" width="7" height="7" rx="0.6" fill="#141916"/>`);
    rects.push(`<rect x="${c0 + 1}" y="${r0 + 1}" width="5" height="5" rx="0.3" fill="#F5F7F1"/>`);
    rects.push(`<rect x="${c0 + 2}" y="${r0 + 2}" width="3" height="3" rx="0.3" fill="#34483A"/>`);
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (isFinder(r, c)) continue;
      if ((r === 7 && c <= 7) || (c === 7 && r <= 7) || (r === 7 && c >= size - 8) || (c === size - 8 && r <= 7) || (r === size - 8 && c <= 7) || (c === 7 && r >= size - 8)) {
        continue;
      }
      if (r === 6 || c === 6) {
        if ((r + c) % 2 === 0) rects.push(`<rect x="${c}" y="${r}" width="0.92" height="0.92" rx="0.16" fill="#141916"/>`);
        continue;
      }
      hash = (Math.imul(hash ^ (r * 31 + c * 17), 1664525) + 1013904223) >>> 0;
      if ((hash & 7) < 4) {
        rects.push(`<rect x="${c}" y="${r}" width="0.92" height="0.92" rx="0.16" fill="#141916"/>`);
      }
    }
  }
  return `<svg viewBox="-1.5 -1.5 ${size + 3} ${size + 3}" width="232" height="232" xmlns="http://www.w3.org/2000/svg">
    <rect x="-1.5" y="-1.5" width="${size + 3}" height="${size + 3}" rx="1.4" fill="#F5F7F1"/>
    ${rects.join('')}
  </svg>`;
}

/**
 * Build the bespoke static showcase HTML for each of the 25 Launch Kit paid components.
 * Strictly consumes public catalog metadata (`def.props`, `def.category`, `def.description`).
 * @param {any} def
 */
function buildPaidComponentCoverHtml(def) {
  const p = def.props;
  switch (def.id) {
    // -----------------------------------------------------------------------
    // TYPOGRAPHY (5 paid)
    // -----------------------------------------------------------------------
    case 'kinetic-statement': {
      const words = String(p.title).split(' ');
      const highlight = String(p.highlightWord || '').toLowerCase();
      const wordHtml = words.map((w, idx) => {
        const isHit = w.toLowerCase() === highlight || (idx === words.length - 1 && !words.some((x) => x.toLowerCase() === highlight));
        return isHit
          ? `<span class="kw-hit"><span class="kw-sweep"></span><span class="kw-txt">${esc(w)}</span></span>`
          : `<span class="kw-word">${esc(w)}</span>`;
      }).join(' ');
      return wrapCoverHtml({
        theme: 'dark',
        progress: 68,
        extraCss: `
          .ks-wrap { display:flex; flex-direction:column; justify-content:center; align-items:center; text-align:center; gap:28px; }
          .ks-kicker-row { display:flex; align-items:center; gap:14px; }
          .ks-ticks { display:flex; gap:5px; }
          .ks-ticks span { width:22px; height:4px; border-radius:2px; background:var(--border-strong); }
          .ks-ticks span.on { background:var(--accent); }
          .ks-title { font-size:94px; font-weight:700; letter-spacing:-0.048em; line-height:1.02; color:#F5F7F4; max-width:1040px; display:flex; flex-wrap:wrap; justify-content:center; gap:10px 22px; }
          .kw-word { display:inline-block; }
          .kw-hit { position:relative; display:inline-block; padding:4px 24px 8px; border-radius:16px; color:#0E1110; }
          .kw-sweep { position:absolute; inset:0; border-radius:16px; background:linear-gradient(125deg, #A9C4AC 0%, #8BA58E 55%, #6B8B73 100%); box-shadow:0 16px 40px rgba(139,165,142,0.34); }
          .kw-txt { position:relative; z-index:2; }
          .ks-sub { font-size:26px; color:var(--ink-2); letter-spacing:-0.015em; }
          .ks-cadence { display:flex; align-items:center; gap:10px; padding:8px 18px; border-radius:999px; background:rgba(255,255,255,0.04); border:1px solid var(--border); font-size:13px; color:var(--accent); letter-spacing:0.08em; }
          .ks-bar { width:76px; height:4px; border-radius:2px; background:var(--border-strong); overflow:hidden; }
          .ks-bar i { display:block; width:74%; height:100%; background:var(--accent); }
        `,
        body: `
          <div class="safe ks-wrap">
            <div class="ks-kicker-row">
              <span class="eyebrow"><span class="eyebrow-dot"></span>${esc(p.kicker)}</span>
              <div class="ks-ticks"><span class="on"></span><span class="on"></span><span class="on"></span><span></span></div>
            </div>
            <h1 class="ks-title">${wordHtml}</h1>
            <p class="ks-sub">${esc(p.subtitle)}</p>
            <div class="ks-cadence mono"><span>WORD 04 / 04</span><span class="ks-bar"><i></i></span><span>SWEEP 100%</span></div>
          </div>`,
      });
    }

    case 'split-headline': {
      return wrapCoverHtml({
        theme: 'light',
        progress: 62,
        extraCss: `
          .sh-grid { display:grid; grid-template-columns:1.15fr 1px 0.85fr; gap:0 52px; align-items:center; height:100%; }
          .sh-rule-v { width:1px; height:84%; background:linear-gradient(to bottom, transparent, var(--border-strong) 18%, var(--accent) 50%, var(--border-strong) 82%, transparent); }
          .sh-left { display:flex; flex-direction:column; gap:24px; }
          .sh-tag { font-size:13px; letter-spacing:0.16em; color:var(--accent-deep); font-weight:600; display:flex; align-items:center; gap:10px; }
          .sh-tag::before { content:""; width:28px; height:2px; background:var(--accent); }
          .sh-h1 { font-size:96px; font-weight:700; letter-spacing:-0.055em; line-height:0.96; color:#131815; }
          .sh-right { display:flex; flex-direction:column; gap:28px; padding-left:4px; }
          .sh-index { font-size:13px; color:var(--ink-muted); letter-spacing:0.12em; }
          .sh-thesis { font-size:28px; line-height:1.42; color:var(--ink-2); letter-spacing:-0.015em; font-weight:400; }
          .sh-foot { padding-top:20px; border-top:1px solid var(--border-strong); font-size:13px; letter-spacing:0.12em; color:var(--accent-deep); }
          .sh-reg { position:absolute; width:18px; height:18px; border-color:var(--border-strong); border-style:solid; border-width:0; }
          .sh-r1 { top:72px; right:64px; border-top-width:1.5px; border-right-width:1.5px; }
          .sh-r2 { bottom:68px; left:64px; border-bottom-width:1.5px; border-left-width:1.5px; }
        `,
        body: `
          <div class="sh-reg sh-r1"></div><div class="sh-reg sh-r2"></div>
          <div class="safe">
            <div class="sh-grid">
              <div class="sh-left">
                <div class="sh-tag mono">${esc(p.tag)}</div>
                <h1 class="sh-h1">${esc(p.title)}</h1>
              </div>
              <div class="sh-rule-v"></div>
              <div class="sh-right">
                <div class="sh-index mono">SWISS GRID · 12 COL · 01</div>
                <p class="sh-thesis">${esc(p.subtitle)}</p>
                <div class="sh-foot mono">${esc(p.footnote)}</div>
              </div>
            </div>
          </div>`,
      });
    }

    case 'editorial-quote': {
      const initials = String(p.author || 'AC').split(/\s+/).map((s) => s[0]).join('').slice(0, 2).toUpperCase();
      return wrapCoverHtml({
        theme: 'light',
        progress: 65,
        extraCss: `
          .eq-wrap { display:flex; align-items:center; justify-content:center; }
          .eq-card { width:100%; max-width:1040px; padding:54px 64px; background:var(--surface); border:1px solid var(--border-strong); border-radius:24px; box-shadow:var(--shadow); display:flex; flex-direction:column; gap:30px; position:relative; }
          .eq-mark { position:absolute; top:22px; right:48px; font-size:136px; line-height:1; font-weight:700; color:var(--accent); opacity:0.18; font-family:Georgia, serif; }
          .eq-bar { width:72px; height:4px; border-radius:999px; background:var(--accent); }
          .eq-quote { font-size:39px; font-weight:600; letter-spacing:-0.032em; line-height:1.24; color:#141916; max-width:900px; }
          .eq-attr { display:flex; align-items:center; justify-content:space-between; padding-top:24px; border-top:1px solid var(--border); }
          .eq-person { display:flex; align-items:center; gap:16px; }
          .eq-avatar { width:50px; height:50px; border-radius:50%; background:#34483A; color:#F5F7F1; display:grid; place-items:center; font-size:17px; font-weight:600; }
          .eq-name { font-size:20px; font-weight:600; color:#141916; }
          .eq-role { font-size:15px; color:var(--ink-2); margin-top:2px; }
          .eq-pill { padding:7px 14px; border-radius:999px; background:var(--accent-soft); border:1px solid var(--accent-border); color:var(--accent-deep); font-size:12.5px; letter-spacing:0.08em; text-transform:uppercase; }
        `,
        body: `
          <div class="safe eq-wrap">
            <div class="eq-card">
              <div class="eq-mark">&ldquo;</div>
              <div class="eq-bar"></div>
              <blockquote class="eq-quote">&ldquo;${esc(p.title)}&rdquo;</blockquote>
              <div class="eq-attr">
                <div class="eq-person">
                  <div class="eq-avatar mono">${esc(initials)}</div>
                  <div>
                    <div class="eq-name">${esc(p.author)}</div>
                    <div class="eq-role">${esc(p.role)}</div>
                  </div>
                </div>
                <span class="eq-pill mono">${esc(p.subtitle)}</span>
              </div>
            </div>
          </div>`,
      });
    }

    case 'chapter-opener': {
      return wrapCoverHtml({
        theme: 'dark',
        progress: 58,
        extraCss: `
          .co-wrap { display:flex; flex-direction:column; justify-content:center; gap:30px; }
          .co-top { display:flex; align-items:baseline; gap:44px; }
          .co-num { font-size:210px; font-weight:700; letter-spacing:-0.06em; line-height:0.86; color:transparent; -webkit-text-stroke:2.5px var(--accent); position:relative; }
          .co-num span { position:absolute; inset:0; color:var(--accent); opacity:0.20; -webkit-text-stroke:0; }
          .co-right { display:flex; flex-direction:column; gap:16px; padding-bottom:10px; }
          .co-label { font-size:15px; letter-spacing:0.22em; color:var(--accent); font-weight:500; }
          .co-title { font-size:74px; font-weight:700; letter-spacing:-0.045em; line-height:1.02; color:#F4F7F4; }
          .co-hairline { width:100%; height:2px; background:linear-gradient(to right, var(--accent) 0%, var(--accent) 42%, var(--border-strong) 42%, var(--border) 100%); }
          .co-bottom { display:flex; justify-content:space-between; align-items:center; }
          .co-sub { font-size:24px; color:var(--ink-2); }
          .co-meta { font-size:13px; letter-spacing:0.14em; color:var(--ink-muted); }
        `,
        body: `
          <div class="safe co-wrap">
            <div class="co-top">
              <div class="co-num mono tabular">${esc(p.chapterNumber)}<span>${esc(p.chapterNumber)}</span></div>
              <div class="co-right">
                <div class="co-label mono">${esc(p.sectionLabel)} · ${esc(p.chapterNumber)}</div>
                <h1 class="co-title">${esc(p.title)}</h1>
              </div>
            </div>
            <div class="co-hairline"></div>
            <div class="co-bottom">
              <p class="co-sub">${esc(p.subtitle)}</p>
              <span class="co-meta mono">SLATE 01 / 04</span>
            </div>
          </div>`,
      });
    }

    case 'feature-headline-stack': {
      /** @type {string[]} */
      const lines = Array.isArray(p.lines) ? p.lines : ['Design once.', 'Render locally.', 'Edit everything.'];
      const rows = lines.map((line, i) => {
        const active = i === 1;
        return `
          <div class="fhs-row ${active ? 'active' : ''}">
            <span class="fhs-idx mono">0${i + 1}</span>
            <span class="fhs-text">${esc(line)}</span>
            ${active ? '<span class="fhs-pill mono">ACTIVE BEAT</span>' : ''}
          </div>`;
      }).join('');
      return wrapCoverHtml({
        theme: 'dark',
        progress: 66,
        extraCss: `
          .fhs-wrap { display:flex; flex-direction:column; justify-content:center; gap:26px; }
          .fhs-head { display:flex; align-items:center; justify-content:space-between; }
          .fhs-kicker { font-size:15px; color:var(--ink-2); }
          .fhs-stack { position:relative; padding-left:38px; display:flex; flex-direction:column; gap:14px; }
          .fhs-rail { position:absolute; left:0; top:8px; bottom:8px; width:4px; border-radius:4px; background:var(--border-strong); }
          .fhs-rail-hi { position:absolute; left:0; top:34%; height:32%; width:4px; border-radius:4px; background:var(--accent); box-shadow:0 0 18px rgba(139,165,142,0.55); }
          .fhs-row { display:flex; align-items:center; gap:26px; padding:18px 26px; border-radius:16px; border:1px solid transparent; }
          .fhs-row.active { background:rgba(139,165,142,0.12); border-color:var(--accent-border); }
          .fhs-idx { font-size:16px; color:var(--ink-muted); width:30px; }
          .fhs-row.active .fhs-idx { color:var(--accent); font-weight:600; }
          .fhs-text { font-size:66px; font-weight:700; letter-spacing:-0.045em; line-height:1.05; color:rgba(242,245,242,0.28); }
          .fhs-row.active .fhs-text { color:#FFFFFF; }
          .fhs-pill { margin-left:auto; padding:6px 14px; border-radius:999px; background:var(--accent); color:#0E1110; font-size:12px; font-weight:600; letter-spacing:0.1em; }
        `,
        body: `
          <div class="safe fhs-wrap">
            <div class="fhs-head">
              <span class="eyebrow"><span class="eyebrow-dot"></span>${esc(p.title)}</span>
              <span class="fhs-kicker">${esc(p.subtitle)}</span>
            </div>
            <div class="fhs-stack">
              <div class="fhs-rail"></div>
              <div class="fhs-rail-hi"></div>
              ${rows}
            </div>
          </div>`,
      });
    }

    // -----------------------------------------------------------------------
    // PRODUCT UI (7 paid)
    // -----------------------------------------------------------------------
    case 'mobile-device-showcase': {
      /** @type {string[]} */
      const highlights = Array.isArray(p.highlights) ? p.highlights : ['Instant offline sync', 'Touch-first timeline review', 'One-tap vertical export'];
      return wrapCoverHtml({
        theme: 'light',
        progress: 64,
        extraCss: `
          .md-grid { display:grid; grid-template-columns:360px 1fr; gap:64px; align-items:center; height:100%; }
          .md-phone-stage { display:flex; justify-content:center; align-items:center; }
          .md-bezel { width:262px; height:524px; border-radius:44px; background:#141916; padding:11px; box-shadow:0 28px 64px rgba(18,28,22,0.24), inset 0 0 0 2px rgba(255,255,255,0.14); position:relative; }
          .md-screen { width:100%; height:100%; border-radius:34px; background:linear-gradient(170deg, #1B211D 0%, #121614 100%); overflow:hidden; display:flex; flex-direction:column; padding:16px 16px 18px; gap:14px; color:#F2F5F2; }
          .md-island { width:76px; height:20px; border-radius:999px; background:#070908; margin:0 auto 2px; }
          .md-app-head { display:flex; align-items:center; justify-content:space-between; font-size:12px; font-weight:600; }
          .md-app-badge { padding:3px 8px; border-radius:999px; background:rgba(139,165,142,0.2); color:#A7C2AA; font-size:10px; }
          .md-preview-box { border-radius:16px; background:linear-gradient(135deg, #2A3B2F 0%, #18211B 100%); border:1px solid rgba(139,165,142,0.3); padding:18px 14px; display:flex; flex-direction:column; gap:8px; }
          .md-preview-box strong { font-size:18px; letter-spacing:-0.03em; }
          .md-preview-box span { font-size:11px; color:rgba(242,245,242,0.68); }
          .md-wave { display:flex; align-items:flex-end; gap:4px; height:36px; margin-top:4px; }
          .md-wave i { flex:1; border-radius:3px; background:#8BA58E; }
          .md-tracks { display:flex; flex-direction:column; gap:8px; margin-top:auto; }
          .md-tr { height:24px; border-radius:7px; background:rgba(255,255,255,0.06); display:flex; gap:4px; padding:3px; }
          .md-tr span { border-radius:5px; height:100%; }
          .md-cta-mini { padding:10px; border-radius:12px; background:#8BA58E; color:#0E1110; text-align:center; font-size:12px; font-weight:700; }
          .md-copy { display:flex; flex-direction:column; gap:20px; }
          .md-h1 { font-size:66px; font-weight:700; letter-spacing:-0.045em; line-height:1.03; color:#141916; }
          .md-sub { font-size:22px; color:var(--ink-2); line-height:1.42; max-width:580px; }
          .md-list { list-style:none; display:flex; flex-direction:column; gap:12px; margin-top:8px; }
          .md-list li { display:flex; align-items:center; gap:14px; font-size:19px; font-weight:500; color:#1E2922; padding:12px 18px; background:var(--surface); border:1px solid var(--border); border-radius:12px; }
          .md-check { width:24px; height:24px; border-radius:50%; background:var(--accent-soft); border:1px solid var(--accent-border); color:var(--accent-deep); display:grid; place-items:center; font-size:13px; font-weight:700; flex-shrink:0; }
        `,
        body: `
          <div class="safe">
            <div class="md-grid">
              <div class="md-phone-stage">
                <div class="md-bezel">
                  <div class="md-screen">
                    <div class="md-island"></div>
                    <div class="md-app-head"><span>${esc(p.appName)}</span><span class="md-app-badge mono">9:16 LIVE</span></div>
                    <div class="md-preview-box">
                      <strong>Launch Cut #04</strong>
                      <span>1080×1920 · 24fps · 00:18.4</span>
                      <div class="md-wave">
                        <i style="height:42%"></i><i style="height:78%"></i><i style="height:54%"></i><i style="height:96%"></i><i style="height:65%"></i><i style="height:84%"></i><i style="height:46%"></i><i style="height:90%"></i><i style="height:62%"></i><i style="height:74%"></i>
                      </div>
                    </div>
                    <div class="md-tracks">
                      <div class="md-tr"><span style="width:36%;background:#557D69"></span><span style="width:44%;background:#8BA58E"></span><span style="width:18%;background:#34483A"></span></div>
                      <div class="md-tr"><span style="width:52%;background:#9B835C"></span><span style="width:38%;background:rgba(155,131,92,0.45)"></span></div>
                      <div class="md-tr"><span style="width:28%;background:#718BA5"></span><span style="width:48%;background:#718BA5"></span></div>
                    </div>
                    <div class="md-cta-mini">Export 1080p Vertical MP4</div>
                  </div>
                </div>
              </div>
              <div class="md-copy">
                <span class="eyebrow" style="align-self:flex-start"><span class="eyebrow-dot"></span>${esc(p.badge)}</span>
                <h1 class="md-h1">${esc(p.title)}</h1>
                <p class="md-sub">${esc(p.subtitle)}</p>
                <ul class="md-list">
                  ${highlights.map((h) => `<li><span class="md-check">&#10003;</span><span>${esc(h)}</span></li>`).join('')}
                </ul>
              </div>
            </div>
          </div>`,
      });
    }

    case 'ui-spotlight-zoom': {
      return wrapCoverHtml({
        theme: 'dark',
        progress: 68,
        extraCss: `
          .uz-stage { position:relative; width:100%; height:100%; }
          .uz-bg-ui { position:absolute; inset:112px 92px 86px 92px; border-radius:18px; border:1px solid var(--border-strong); background:#141816; overflow:hidden; opacity:0.52; filter:blur(0.4px); display:grid; grid-template-rows:44px 1fr; }
          .uz-bar { background:#1A201D; border-bottom:1px solid var(--border); display:flex; align-items:center; gap:8px; padding:0 18px; }
          .uz-bar i { width:10px; height:10px; border-radius:50%; background:var(--border-strong); }
          .uz-body { display:grid; grid-template-columns:200px 1fr 260px; }
          .uz-col { border-right:1px solid var(--border); padding:20px; display:flex; flex-direction:column; gap:12px; }
          .uz-skel { height:14px; border-radius:6px; background:rgba(255,255,255,0.08); }
          .uz-loupe {
            position:absolute; left:140px; top:126px; width:470px; height:470px; border-radius:50%;
            background:linear-gradient(145deg, #1E2521 0%, #141916 100%);
            border:3px solid #8BA58E;
            box-shadow:0 32px 80px rgba(0,0,0,0.7), 0 0 0 12px rgba(139,165,142,0.12);
            overflow:hidden; display:flex; flex-direction:column; justify-content:center; padding:48px 54px; gap:16px;
          }
          .uz-reticle { position:absolute; inset:22px; border-radius:50%; border:1px dashed rgba(139,165,142,0.35); pointer-events:none; }
          .uz-loupe-head { display:flex; justify-content:space-between; align-items:center; font-size:13px; color:#8BA58E; letter-spacing:0.1em; }
          .uz-field { background:#0F1311; border:1px solid var(--border-strong); border-radius:10px; padding:12px 14px; display:flex; justify-content:space-between; align-items:center; }
          .uz-field span { font-size:13px; color:var(--ink-2); }
          .uz-field strong { font-size:15px; color:#FFFFFF; }
          .uz-swatch { display:inline-flex; align-items:center; gap:8px; }
          .uz-swatch i { width:16px; height:16px; border-radius:4px; background:#64836D; border:1px solid rgba(255,255,255,0.25); }
          .uz-callout {
            position:absolute; right:88px; top:200px; width:470px;
            background:#1A201D; border:1.5px solid var(--accent-border); border-radius:20px;
            padding:30px 32px; box-shadow:var(--shadow); display:flex; flex-direction:column; gap:14px;
          }
          .uz-zoom-pill { align-self:flex-start; padding:5px 12px; border-radius:999px; background:var(--accent); color:#0E1110; font-size:12px; font-weight:700; letter-spacing:0.08em; }
          .uz-callout h2 { font-size:34px; font-weight:700; letter-spacing:-0.035em; color:#FFFFFF; line-height:1.12; }
          .uz-callout p { font-size:18px; color:var(--ink-2); line-height:1.45; }
          .uz-callout-foot { padding-top:14px; border-top:1px solid var(--border); font-size:13px; color:var(--accent); }
          .uz-leader { position:absolute; left:608px; top:340px; width:114px; height:2px; background:var(--accent); }
          .uz-leader::before { content:""; position:absolute; left:-6px; top:-5px; width:12px; height:12px; border-radius:50%; background:var(--accent); }
        `,
        body: `
          <div class="uz-stage">
            <div class="uz-bg-ui">
              <div class="uz-bar"><i></i><i></i><i></i><span class="mono" style="font-size:12px;color:var(--ink-muted);margin-left:10px">framino.studio / film.html</span></div>
              <div class="uz-body">
                <div class="uz-col"><div class="uz-skel" style="width:70%"></div><div class="uz-skel" style="width:90%"></div><div class="uz-skel" style="width:56%"></div><div class="uz-skel" style="width:82%"></div></div>
                <div class="uz-col"><div class="uz-skel" style="height:240px;border-radius:12px"></div><div class="uz-skel" style="height:96px;border-radius:12px"></div></div>
                <div class="uz-col"><div class="uz-skel" style="width:60%"></div><div class="uz-skel" style="height:44px"></div><div class="uz-skel" style="height:44px"></div></div>
              </div>
            </div>
            <div class="uz-loupe">
              <div class="uz-reticle"></div>
              <div class="uz-loupe-head mono"><span>INSPECTOR · 1.65×</span><span>X:${p.focusX}% Y:${p.focusY}%</span></div>
              <div class="uz-field"><span>accentColor</span><strong class="uz-swatch mono"><i></i>#64836D</strong></div>
              <div class="uz-field"><span>duration</span><strong class="mono">5.50s</strong></div>
              <div class="uz-field"><span>aspectRatio</span><strong class="mono">16:9 / 9:16</strong></div>
              <div class="uz-field"><span>frameReadsOverrides</span><strong class="mono" style="color:#8BA58E">true</strong></div>
            </div>
            <div class="uz-leader"></div>
            <div class="uz-callout">
              <span class="uz-zoom-pill mono">OPTICAL ZOOM · ${p.zoomScale}×</span>
              <h2>${esc(p.calloutTitle)}</h2>
              <p>${esc(p.calloutBody)}</p>
              <div class="uz-callout-foot mono">${esc(p.title)}</div>
            </div>
          </div>`,
      });
    }

    case 'feature-card-grid': {
      /** @type {Array<{ badge: string, heading: string, body: string }>} */
      const cards = Array.isArray(p.cards) ? p.cards.slice(0, 3) : [];
      const icons = [
        '<svg width="32" height="32" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="4" y="6" width="24" height="20" rx="4"/><line x1="4" y1="13" x2="28" y2="13"/><circle cx="16" cy="20" r="3"/></svg>',
        '<svg width="32" height="32" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="3" y="7" width="17" height="12" rx="2.5"/><rect x="21" y="5" width="8" height="22" rx="2.5"/></svg>',
        '<svg width="32" height="32" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.9"><line x1="5" y1="10" x2="27" y2="10"/><line x1="5" y1="16" x2="27" y2="16"/><line x1="5" y1="22" x2="27" y2="22"/><circle cx="12" cy="10" r="2.5" fill="currentColor"/><circle cx="21" cy="16" r="2.5" fill="currentColor"/><circle cx="15" cy="22" r="2.5" fill="currentColor"/></svg>',
      ];
      return wrapCoverHtml({
        theme: 'light',
        progress: 64,
        extraCss: `
          .fcg-wrap { display:flex; flex-direction:column; justify-content:center; gap:28px; }
          .fcg-head { display:flex; align-items:flex-end; justify-content:space-between; gap:24px; }
          .fcg-h1 { font-size:50px; font-weight:700; letter-spacing:-0.04em; line-height:1.06; color:#141916; margin-top:10px; }
          .fcg-sub { font-size:18px; color:var(--ink-2); max-width:420px; text-align:right; }
          .fcg-grid { display:grid; grid-template-columns:repeat(3,1fr); gap:22px; }
          .fcg-card { background:var(--surface); border:1px solid var(--border-strong); border-radius:20px; padding:28px 26px; display:flex; flex-direction:column; gap:16px; box-shadow:var(--shadow); }
          .fcg-card.featured { background:#161B18; color:#F2F5F2; border-color:#64836D; transform:translateY(-8px); box-shadow:0 26px 56px rgba(20,30,24,0.22); }
          .fcg-top { display:flex; justify-content:space-between; align-items:center; }
          .fcg-icon { width:52px; height:52px; border-radius:14px; background:var(--accent-soft); color:var(--accent-deep); display:grid; place-items:center; }
          .fcg-card.featured .fcg-icon { background:rgba(139,165,142,0.18); color:#8BA58E; }
          .fcg-badge { font-size:13px; color:var(--ink-muted); letter-spacing:0.1em; }
          .fcg-card.featured .fcg-badge { color:#8BA58E; }
          .fcg-card h3 { font-size:23px; font-weight:650; letter-spacing:-0.025em; }
          .fcg-card p { font-size:15.5px; line-height:1.48; color:var(--ink-2); }
          .fcg-card.featured p { color:rgba(242,245,242,0.74); }
          .fcg-bar { margin-top:auto; height:4px; border-radius:4px; background:var(--border); overflow:hidden; }
          .fcg-bar i { display:block; height:100%; background:var(--accent); }
          .fcg-card.featured .fcg-bar { background:rgba(255,255,255,0.12); }
        `,
        body: `
          <div class="safe fcg-wrap">
            <div class="fcg-head">
              <div>
                <span class="eyebrow"><span class="eyebrow-dot"></span>${esc(p.eyebrow)}</span>
                <h1 class="fcg-h1">${esc(p.title)}</h1>
              </div>
              <p class="fcg-sub">${esc(p.subtitle)}</p>
            </div>
            <div class="fcg-grid">
              ${cards.map((c, idx) => `
                <div class="fcg-card ${idx === 1 ? 'featured' : ''}">
                  <div class="fcg-top">
                    <div class="fcg-icon">${icons[idx % icons.length]}</div>
                    <span class="fcg-badge mono">${esc(c.badge)}</span>
                  </div>
                  <h3>${esc(c.heading)}</h3>
                  <p>${esc(c.body)}</p>
                  <div class="fcg-bar"><i style="width:${idx === 1 ? 100 : 72}%"></i></div>
                </div>`).join('')}
            </div>
          </div>`,
      });
    }

    case 'command-palette-demo': {
      /** @type {Array<{ name: string, category: string, keys: string }>} */
      const actions = Array.isArray(p.actions) ? p.actions : [];
      return wrapCoverHtml({
        theme: 'dark',
        progress: 72,
        extraCss: `
          .cp-wrap { display:flex; flex-direction:column; align-items:center; justify-content:center; gap:22px; }
          .cp-header { text-align:center; }
          .cp-header h1 { font-size:44px; font-weight:700; letter-spacing:-0.04em; color:#F4F7F4; }
          .cp-modal { width:860px; background:#151917; border:1.5px solid rgba(139,165,142,0.34); border-radius:20px; overflow:hidden; box-shadow:0 32px 84px rgba(0,0,0,0.65); }
          .cp-input-row { display:flex; align-items:center; gap:14px; padding:20px 24px; border-bottom:1px solid var(--border); background:#1A1F1C; }
          .cp-prompt { color:var(--accent); font-size:20px; font-weight:700; }
          .cp-typed { font-size:21px; color:#FFFFFF; letter-spacing:-0.01em; }
          .cp-cursor { display:inline-block; width:2.5px; height:24px; background:var(--accent); vertical-align:-4px; margin-left:4px; }
          .cp-kbd { margin-left:auto; padding:5px 10px; border-radius:7px; background:#0E1110; border:1px solid var(--border-strong); color:var(--ink-2); font-size:12px; }
          .cp-list { padding:12px; display:flex; flex-direction:column; gap:6px; }
          .cp-item { display:flex; align-items:center; justify-content:space-between; padding:15px 18px; border-radius:12px; border:1px solid transparent; }
          .cp-item.selected { background:rgba(139,165,142,0.16); border-color:var(--accent-border); }
          .cp-item-l { display:flex; align-items:center; gap:14px; }
          .cp-dot { width:10px; height:10px; border-radius:50%; background:var(--border-strong); }
          .cp-item.selected .cp-dot { background:var(--accent); }
          .cp-name { font-size:18px; font-weight:500; color:var(--ink-2); }
          .cp-item.selected .cp-name { color:#FFFFFF; font-weight:600; }
          .cp-cat { font-size:12px; padding:3px 9px; border-radius:999px; background:rgba(255,255,255,0.06); color:var(--ink-muted); }
          .cp-item.selected .cp-cat { background:rgba(139,165,142,0.22); color:#B4CCB6; }
          .cp-keys { font-size:12px; padding:4px 9px; border-radius:6px; border:1px solid var(--border-strong); color:var(--ink-2); background:#0E1110; }
          .cp-toast { display:flex; align-items:center; gap:10px; padding:11px 20px; border-radius:999px; background:rgba(139,165,142,0.15); border:1px solid var(--accent-border); color:#B4CCB6; font-size:14px; }
          .cp-ok { width:9px; height:9px; border-radius:50%; background:#6EE7B7; }
        `,
        body: `
          <div class="safe cp-wrap">
            <div class="cp-header"><h1>${esc(p.title)}</h1></div>
            <div class="cp-modal">
              <div class="cp-input-row">
                <span class="cp-prompt mono">&gt;</span>
                <span class="cp-typed mono">${esc(p.query)}<span class="cp-cursor"></span></span>
                <span class="cp-kbd mono">${esc(p.shortcut)}</span>
              </div>
              <div class="cp-list">
                ${actions.map((a, idx) => `
                  <div class="cp-item ${idx === 0 ? 'selected' : ''}">
                    <div class="cp-item-l">
                      <span class="cp-dot"></span>
                      <span class="cp-name">${esc(a.name)}</span>
                      <span class="cp-cat mono">${esc(a.category)}</span>
                    </div>
                    <span class="cp-keys mono">${esc(a.keys)}</span>
                  </div>`).join('')}
              </div>
            </div>
            <div class="cp-toast mono"><span class="cp-ok"></span>${esc(p.statusText)}</div>
          </div>`,
      });
    }

    case 'code-snippet-reveal': {
      /** @type {string[]} */
      const lines = Array.isArray(p.lines) ? p.lines : [];
      const colorize = (/** @type {string} */ line) => {
        const escaped = esc(line);
        return escaped
          .replace(/\b(import|from|await|const|export)\b/g, '<span class="ck">$1</span>')
          .replace(/(&quot;[^&]*?&quot;)/g, '<span class="cs">$1</span>')
          .replace(/\b(createTemplateProject)\b/g, '<span class="cf">$1</span>');
      };
      return wrapCoverHtml({
        theme: 'dark',
        progress: 70,
        extraCss: `
          .cs-wrap { display:flex; flex-direction:column; justify-content:center; gap:20px; }
          .cs-head { display:flex; align-items:baseline; justify-content:space-between; }
          .cs-head h1 { font-size:44px; font-weight:700; letter-spacing:-0.04em; color:#F4F7F4; }
          .cs-head p { font-size:18px; color:var(--ink-2); }
          .cs-win { background:#131715; border:1px solid var(--border-strong); border-radius:18px; overflow:hidden; box-shadow:var(--shadow); }
          .cs-chrome { display:flex; align-items:center; justify-content:space-between; padding:13px 20px; background:#1A1F1C; border-bottom:1px solid var(--border); }
          .cs-dots { display:flex; gap:8px; }
          .cs-dots i { width:11px; height:11px; border-radius:50%; background:var(--border-strong); }
          .cs-tab { padding:5px 14px; border-radius:8px; background:#131715; border:1px solid var(--border); font-size:13px; color:#D8E2DA; }
          .cs-body { padding:20px 0; display:flex; flex-direction:column; }
          .cs-line { display:grid; grid-template-columns:64px 1fr; padding:5px 24px 5px 18px; font-size:19px; line-height:1.5; border-left:3px solid transparent; }
          .cs-line.focus { background:rgba(139,165,142,0.13); border-left-color:var(--accent); }
          .cs-ln { color:var(--ink-muted); text-align:right; padding-right:22px; user-select:none; }
          .cs-code { color:#E4EAE5; white-space:pre; }
          .ck { color:#93C5FD; } .cs { color:#A7F3D0; } .cf { color:#FDE68A; }
          .cs-term { display:flex; align-items:center; gap:12px; padding:14px 22px; background:#0F1311; border-top:1px solid var(--border); font-size:14.5px; color:#8BA58E; }
          .cs-ok-pill { padding:3px 9px; border-radius:6px; background:rgba(110,231,183,0.16); color:#6EE7B7; font-weight:700; font-size:12px; }
        `,
        body: `
          <div class="safe cs-wrap">
            <div class="cs-head">
              <h1>${esc(p.title)}</h1>
              <p>${esc(p.subtitle)}</p>
            </div>
            <div class="cs-win">
              <div class="cs-chrome">
                <div class="cs-dots"><i></i><i></i><i></i></div>
                <span class="cs-tab mono">${esc(p.filename)}</span>
                <span class="mono" style="font-size:12px;color:var(--ink-muted)">UTF-8 · ESM</span>
              </div>
              <div class="cs-body mono">
                ${lines.map((line, i) => `
                  <div class="cs-line ${i === 3 ? 'focus' : ''}">
                    <span class="cs-ln">${String(i + 1).padStart(2, '0')}</span>
                    <span class="cs-code">${colorize(line)}</span>
                  </div>`).join('')}
              </div>
              <div class="cs-term mono"><span class="cs-ok-pill">PASS</span><span>${esc(p.outputBadge)}</span></div>
            </div>
          </div>`,
      });
    }

    case 'notification-toast-stack': {
      /** @type {Array<{ title: string, detail: string, time: string, tag: string }>} */
      const events = Array.isArray(p.events) ? p.events : [];
      return wrapCoverHtml({
        theme: 'light',
        progress: 68,
        extraCss: `
          .nt-grid { display:grid; grid-template-columns:0.88fr 1.12fr; gap:52px; align-items:center; height:100%; }
          .nt-left { display:flex; flex-direction:column; gap:18px; }
          .nt-left h1 { font-size:58px; font-weight:700; letter-spacing:-0.045em; line-height:1.04; color:#141916; }
          .nt-left p { font-size:20px; color:var(--ink-2); line-height:1.45; }
          .nt-stack { display:flex; flex-direction:column; gap:16px; }
          .nt-card {
            background:var(--surface); border:1px solid var(--border-strong); border-radius:18px;
            padding:22px 24px; box-shadow:var(--shadow); display:flex; align-items:flex-start; gap:16px;
          }
          .nt-card.newest { border-color:var(--accent); box-shadow:0 22px 52px rgba(52,72,58,0.16); transform:translateX(-10px); }
          .nt-card.older { opacity:0.86; }
          .nt-badge { padding:5px 10px; border-radius:8px; font-size:11.5px; font-weight:700; letter-spacing:0.08em; background:var(--accent-soft); color:var(--accent-deep); border:1px solid var(--accent-border); flex-shrink:0; margin-top:2px; }
          .nt-card.newest .nt-badge { background:#34483A; color:#F5F7F1; border-color:#34483A; }
          .nt-main { flex:1; min-width:0; }
          .nt-top { display:flex; justify-content:space-between; align-items:center; gap:12px; }
          .nt-title { font-size:19px; font-weight:650; color:#141916; }
          .nt-time { font-size:12.5px; color:var(--ink-muted); }
          .nt-detail { font-size:15px; color:var(--ink-2); margin-top:5px; }
        `,
        body: `
          <div class="safe">
            <div class="nt-grid">
              <div class="nt-left">
                <span class="eyebrow" style="align-self:flex-start"><span class="eyebrow-dot"></span>${esc(p.eyebrow)}</span>
                <h1>${esc(p.title)}</h1>
                <p>${esc(p.subtitle)}</p>
              </div>
              <div class="nt-stack">
                ${events.map((ev, idx) => `
                  <div class="nt-card ${idx === 0 ? 'newest' : idx === 2 ? 'older' : ''}">
                    <span class="nt-badge mono">${esc(ev.tag)}</span>
                    <div class="nt-main">
                      <div class="nt-top">
                        <span class="nt-title">${esc(ev.title)}</span>
                        <span class="nt-time mono">${esc(ev.time)}</span>
                      </div>
                      <div class="nt-detail">${esc(ev.detail)}</div>
                    </div>
                  </div>`).join('')}
              </div>
            </div>
          </div>`,
      });
    }

    case 'before-after-split': {
      return wrapCoverHtml({
        theme: 'light',
        progress: 56,
        extraCss: `
          .ba-shell { position:relative; width:100%; height:100%; display:grid; grid-template-columns:52% 48%; }
          .ba-pane { padding:126px 56px 108px 68px; display:flex; flex-direction:column; justify-content:space-between; position:relative; }
          .ba-before { background:#ECEFE7; color:#3B463F; }
          .ba-after { background:#131715; color:#F2F5F2; padding-left:64px; }
          .ba-pill { align-self:flex-start; padding:6px 14px; border-radius:999px; font-size:12.5px; font-weight:700; letter-spacing:0.12em; }
          .ba-before .ba-pill { background:rgba(20,25,22,0.08); color:#4A564E; border:1px solid rgba(20,25,22,0.14); }
          .ba-after .ba-pill { background:rgba(139,165,142,0.2); color:#B4CCB6; border:1px solid rgba(139,165,142,0.38); }
          .ba-mock { border-radius:16px; padding:22px; display:flex; flex-direction:column; gap:12px; margin:20px 0; }
          .ba-before .ba-mock { background:rgba(255,255,255,0.65); border:1.5px dashed rgba(20,25,22,0.22); }
          .ba-after .ba-mock { background:#1B211D; border:1px solid rgba(139,165,142,0.34); box-shadow:0 20px 50px rgba(0,0,0,0.45); }
          .ba-row { height:18px; border-radius:6px; background:rgba(20,25,22,0.12); }
          .ba-after .ba-row { background:rgba(255,255,255,0.10); }
          .ba-bars { display:flex; gap:8px; height:42px; align-items:flex-end; margin-top:6px; }
          .ba-bars span { flex:1; border-radius:5px; }
          .ba-metric { font-size:19px; font-weight:600; line-height:1.35; }
          .ba-sub { font-size:14px; opacity:0.72; margin-top:6px; }
          .ba-divider { position:absolute; top:0; bottom:0; left:52%; width:3px; background:#64836D; z-index:10; transform:translateX(-50%); box-shadow:0 0 24px rgba(100,131,109,0.5); }
          .ba-handle { position:absolute; top:50%; left:52%; transform:translate(-50%,-50%); z-index:12; width:56px; height:56px; border-radius:50%; background:#FCFDFB; border:3px solid #34483A; color:#141916; display:grid; place-items:center; font-size:18px; font-weight:700; box-shadow:0 12px 32px rgba(0,0,0,0.32); }
        `,
        body: `
          <div class="ba-shell">
            <div class="ba-pane ba-before">
              <span class="ba-pill mono">${esc(p.beforeLabel)}</span>
              <div class="ba-mock">
                <div class="ba-row" style="width:74%"></div>
                <div class="ba-row" style="width:52%"></div>
                <div class="ba-bars">
                  <span style="height:45%;background:rgba(20,25,22,0.14)"></span>
                  <span style="height:80%;background:rgba(20,25,22,0.10)"></span>
                  <span style="height:30%;background:rgba(20,25,22,0.16)"></span>
                  <span style="height:60%;background:rgba(20,25,22,0.12)"></span>
                </div>
                <div class="mono" style="font-size:12px;color:#66756B">manual_v7_final_FINAL.prproj</div>
              </div>
              <div>
                <div class="ba-metric">${esc(p.beforeMetric)}</div>
                <div class="ba-sub">Fragmented tools · Slow iteration</div>
              </div>
            </div>
            <div class="ba-pane ba-after">
              <span class="ba-pill mono">${esc(p.afterLabel)}</span>
              <div class="ba-mock">
                <div class="ba-row" style="width:62%;background:#8BA58E"></div>
                <div class="ba-row" style="width:88%"></div>
                <div class="ba-bars">
                  <span style="height:52%;background:#557D69"></span>
                  <span style="height:78%;background:#8BA58E"></span>
                  <span style="height:96%;background:#B4CCB6"></span>
                  <span style="height:88%;background:#64836D"></span>
                </div>
                <div class="mono" style="font-size:12px;color:#8BA58E">film.html · 1080p deterministic</div>
              </div>
              <div>
                <div class="ba-metric">${esc(p.afterMetric)}</div>
                <div class="ba-sub">${esc(p.title)}</div>
              </div>
            </div>
            <div class="ba-divider"></div>
            <div class="ba-handle mono">&lsaquo; &rsaquo;</div>
          </div>`,
      });
    }

    // -----------------------------------------------------------------------
    // DATA VISUALIZATION (4 paid)
    // -----------------------------------------------------------------------
    case 'bar-chart-race': {
      /** @type {Array<{ label: string, value: number, display?: string, accent?: boolean }>} */
      const bars = Array.isArray(p.bars) ? p.bars : [];
      const maxVal = Math.max(100, ...bars.map((b) => Number(b.value) || 0));
      return wrapCoverHtml({
        theme: 'dark',
        progress: 70,
        extraCss: `
          .bc-wrap { display:flex; flex-direction:column; justify-content:center; gap:26px; }
          .bc-head { display:flex; align-items:flex-end; justify-content:space-between; gap:24px; }
          .bc-head h1 { font-size:50px; font-weight:700; letter-spacing:-0.04em; color:#F4F7F4; margin-top:10px; }
          .bc-sub { font-size:16px; color:var(--ink-2); max-width:380px; text-align:right; }
          .bc-chart { background:#141816; border:1px solid var(--border-strong); border-radius:20px; padding:32px 36px; display:flex; flex-direction:column; gap:20px; position:relative; }
          .bc-gridlines { position:absolute; inset:28px 36px 28px 270px; display:grid; grid-template-columns:repeat(4,1fr); pointer-events:none; }
          .bc-gridlines i { border-right:1px dashed rgba(255,255,255,0.08); }
          .bc-row { position:relative; z-index:2; display:grid; grid-template-columns:230px 1fr 94px; align-items:center; gap:20px; }
          .bc-label { font-size:18px; font-weight:500; color:var(--ink-2); }
          .bc-row.top .bc-label { color:#FFFFFF; font-weight:650; }
          .bc-track { height:42px; border-radius:10px; background:rgba(255,255,255,0.05); overflow:hidden; }
          .bc-fill { height:100%; border-radius:10px; background:rgba(255,255,255,0.18); }
          .bc-row.top .bc-fill { background:linear-gradient(90deg, #557D69 0%, #8BA58E 70%, #B4CCB6 100%); box-shadow:0 0 24px rgba(139,165,142,0.3); }
          .bc-val { font-size:18px; font-weight:600; text-align:right; color:var(--ink-2); }
          .bc-row.top .bc-val { color:#B4CCB6; }
        `,
        body: `
          <div class="safe bc-wrap">
            <div class="bc-head">
              <div>
                <span class="eyebrow"><span class="eyebrow-dot"></span>${esc(p.eyebrow)}</span>
                <h1>${esc(p.title)}</h1>
              </div>
              <p class="bc-sub">${esc(p.subtitle)}</p>
            </div>
            <div class="bc-chart">
              <div class="bc-gridlines"><i></i><i></i><i></i><i></i></div>
              ${bars.map((b, idx) => {
                const pct = Math.max(12, Math.round((Number(b.value) / maxVal) * 100));
                return `
                <div class="bc-row ${b.accent || idx === 0 ? 'top' : ''}">
                  <span class="bc-label">${esc(b.label)}</span>
                  <div class="bc-track"><div class="bc-fill" style="width:${pct}%"></div></div>
                  <span class="bc-val mono">${esc(b.display ?? `${b.value}${p.unit || ''}`)}</span>
                </div>`;
              }).join('')}
            </div>
          </div>`,
      });
    }

    case 'line-trend-chart': {
      /** @type {Array<{ label: string, value: number }>} */
      const pts = Array.isArray(p.points) ? p.points : [
        { label: 'W1', value: 18 }, { label: 'W2', value: 31 }, { label: 'W3', value: 44 },
        { label: 'W4', value: 62 }, { label: 'W5', value: 79 }, { label: 'W6', value: 96 },
      ];
      const maxY = 105;
      const w = 960;
      const h = 290;
      const padX = 36;
      const padY = 26;
      const coords = pts.map((pt, idx) => {
        const x = padX + (idx / Math.max(1, pts.length - 1)) * (w - padX * 2);
        const y = h - padY - (Number(pt.value) / maxY) * (h - padY * 2);
        return { x: Math.round(x), y: Math.round(y), label: pt.label, value: pt.value };
      });
      const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x} ${c.y}`).join(' ');
      const areaPath = `${linePath} L${coords[coords.length - 1].x} ${h - padY} L${coords[0].x} ${h - padY} Z`;
      const last = coords[coords.length - 1];
      return wrapCoverHtml({
        theme: 'light',
        progress: 72,
        extraCss: `
          .lt-wrap { display:flex; flex-direction:column; justify-content:center; gap:22px; }
          .lt-head { display:flex; align-items:flex-end; justify-content:space-between; }
          .lt-head h1 { font-size:50px; font-weight:700; letter-spacing:-0.04em; color:#141916; margin-top:10px; }
          .lt-peak-pill { padding:10px 18px; border-radius:999px; background:#1C2A21; color:#F5F7F1; font-size:15px; font-weight:600; display:inline-flex; align-items:center; gap:8px; }
          .lt-peak-pill i { width:8px; height:8px; border-radius:50%; background:#8BA58E; }
          .lt-card { background:var(--surface); border:1px solid var(--border-strong); border-radius:20px; padding:26px 34px 20px; box-shadow:var(--shadow); }
          .lt-svg { width:100%; height:auto; display:block; overflow:visible; }
        `,
        body: `
          <div class="safe lt-wrap">
            <div class="lt-head">
              <div>
                <span class="eyebrow"><span class="eyebrow-dot"></span>${esc(p.eyebrow)}</span>
                <h1>${esc(p.title)}</h1>
              </div>
              <span class="lt-peak-pill mono"><i></i>${esc(p.peakLabel)}</span>
            </div>
            <div class="lt-card">
              <svg class="lt-svg" viewBox="0 0 ${w} ${h + 26}">
                <defs>
                  <linearGradient id="ltGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="#64836D" stop-opacity="0.30"/>
                    <stop offset="100%" stop-color="#64836D" stop-opacity="0.01"/>
                  </linearGradient>
                </defs>
                ${[0.2, 0.45, 0.7, 0.95].map((f) => {
                  const y = Math.round(padY + f * (h - padY * 2));
                  return `<line x1="${padX}" y1="${y}" x2="${w - padX}" y2="${y}" stroke="rgba(20,25,22,0.10)" stroke-dasharray="5 5"/>`;
                }).join('')}
                <path d="${areaPath}" fill="url(#ltGrad)"/>
                <path d="${linePath}" fill="none" stroke="#34483A" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>
                ${coords.map((c, idx) => `
                  <circle cx="${c.x}" cy="${c.y}" r="${idx === coords.length - 1 ? 9 : 5.5}" fill="${idx === coords.length - 1 ? '#34483A' : '#FCFDFB'}" stroke="#34483A" stroke-width="3"/>
                  <text x="${c.x}" y="${h + 14}" text-anchor="middle" font-family="Geist Mono, monospace" font-size="14" fill="#66756B">${esc(c.label)}</text>
                `).join('')}
                <circle cx="${last.x}" cy="${last.y}" r="18" fill="#64836D" fill-opacity="0.18"/>
              </svg>
            </div>
          </div>`,
      });
    }

    case 'kpi-bento-grid': {
      /** @type {Array<{ label: string, value: number, prefix?: string, suffix?: string, note: string }>} */
      const metrics = Array.isArray(p.metrics) ? p.metrics.slice(0, 3) : [];
      return wrapCoverHtml({
        theme: 'light',
        progress: 66,
        extraCss: `
          .kpi-wrap { display:flex; flex-direction:column; justify-content:center; gap:28px; }
          .kpi-head { display:flex; align-items:flex-end; justify-content:space-between; }
          .kpi-head h1 { font-size:52px; font-weight:700; letter-spacing:-0.04em; color:#141916; margin-top:10px; }
          .kpi-sub { font-size:17px; color:var(--ink-2); max-width:420px; text-align:right; }
          .kpi-grid { display:grid; grid-template-columns:repeat(3,1fr); gap:22px; }
          .kpi-tile { background:var(--surface); border:1px solid var(--border-strong); border-radius:20px; padding:32px 28px; box-shadow:var(--shadow); display:flex; flex-direction:column; gap:14px; }
          .kpi-lbl { font-size:12.5px; letter-spacing:0.12em; color:var(--ink-muted); font-weight:600; }
          .kpi-val { font-size:84px; font-weight:700; letter-spacing:-0.055em; line-height:0.96; color:#1C2A21; }
          .kpi-val span { font-size:44px; color:var(--accent); font-weight:600; }
          .kpi-rule { height:4px; border-radius:4px; background:var(--surface-2); overflow:hidden; margin-top:4px; }
          .kpi-rule i { display:block; height:100%; background:var(--accent); }
          .kpi-note { font-size:15.5px; color:var(--ink-2); }
        `,
        body: `
          <div class="safe kpi-wrap">
            <div class="kpi-head">
              <div>
                <span class="eyebrow"><span class="eyebrow-dot"></span>${esc(p.eyebrow)}</span>
                <h1>${esc(p.title)}</h1>
              </div>
              <p class="kpi-sub">${esc(p.subtitle)}</p>
            </div>
            <div class="kpi-grid">
              ${metrics.map((m, idx) => `
                <div class="kpi-tile">
                  <div class="kpi-lbl mono">${esc(m.label)}</div>
                  <div class="kpi-val tabular">${m.prefix ? `<span>${esc(m.prefix)}</span>` : ''}${esc(String(m.value))}${m.suffix ? `<span>${esc(m.suffix)}</span>` : ''}</div>
                  <div class="kpi-rule"><i style="width:${[86, 100, 68][idx] ?? 80}%"></i></div>
                  <div class="kpi-note">${esc(m.note)}</div>
                </div>`).join('')}
            </div>
          </div>`,
      });
    }

    case 'donut-breakdown': {
      /** @type {Array<{ label: string, value: number, accent?: boolean }>} */
      const segments = Array.isArray(p.segments) ? p.segments : [
        { label: 'Story & Craft', value: 64, accent: true },
        { label: 'Review & Polish', value: 22 },
        { label: 'Export & Delivery', value: 14 },
      ];
      const total = segments.reduce((s, x) => s + Number(x.value || 0), 0) || 100;
      const colors = ['#8BA58E', '#5A768C', '#A68D67', '#7F7096'];
      const r = 136;
      const circ = 2 * Math.PI * r;
      let offset = 0;
      const arcs = segments.map((seg, i) => {
        const frac = Number(seg.value) / total;
        const len = Math.max(0, frac * circ - 8);
        const dashOffset = -offset;
        offset += frac * circ;
        return `<circle cx="180" cy="180" r="${r}" fill="none" stroke="${colors[i % colors.length]}" stroke-width="34" stroke-linecap="round" stroke-dasharray="${len.toFixed(1)} ${circ.toFixed(1)}" stroke-dashoffset="${dashOffset.toFixed(1)}" transform="rotate(-90 180 180)"/>`;
      }).join('');
      const primaryPct = Math.round((Number(segments[0]?.value ?? 64) / total) * 100);
      return wrapCoverHtml({
        theme: 'dark',
        progress: 68,
        extraCss: `
          .db-grid { display:grid; grid-template-columns:390px 1fr; gap:64px; align-items:center; height:100%; }
          .db-ring-box { position:relative; width:360px; height:360px; display:grid; place-items:center; margin:0 auto; }
          .db-center { position:absolute; text-align:center; display:flex; flex-direction:column; gap:6px; }
          .db-pct { font-size:74px; font-weight:700; letter-spacing:-0.05em; color:#FFFFFF; line-height:1; }
          .db-cap { font-size:13px; letter-spacing:0.14em; color:var(--accent); }
          .db-right { display:flex; flex-direction:column; gap:22px; }
          .db-right h1 { font-size:52px; font-weight:700; letter-spacing:-0.04em; line-height:1.05; color:#F4F7F4; }
          .db-legend { display:flex; flex-direction:column; gap:14px; margin-top:6px; }
          .db-item { display:flex; align-items:center; justify-content:space-between; padding:16px 20px; border-radius:14px; background:#161B18; border:1px solid var(--border); }
          .db-item-l { display:flex; align-items:center; gap:14px; font-size:19px; font-weight:500; color:#EDF2EE; }
          .db-swatch { width:14px; height:14px; border-radius:4px; }
          .db-item-val { font-size:20px; font-weight:600; color:var(--accent); }
        `,
        body: `
          <div class="safe">
            <div class="db-grid">
              <div class="db-ring-box">
                <svg width="360" height="360" viewBox="0 0 360 360">
                  <circle cx="180" cy="180" r="${r}" fill="none" stroke="rgba(255,255,255,0.07)" stroke-width="34"/>
                  ${arcs}
                </svg>
                <div class="db-center">
                  <span class="db-pct tabular">${primaryPct}%</span>
                  <span class="db-cap mono">${esc(p.centerLabel)}</span>
                </div>
              </div>
              <div class="db-right">
                <h1>${esc(p.title)}</h1>
                <div class="db-legend">
                  ${segments.map((seg, i) => `
                    <div class="db-item">
                      <span class="db-item-l"><i class="db-swatch" style="background:${colors[i % colors.length]}"></i>${esc(seg.label)}</span>
                      <span class="db-item-val mono">${Math.round((Number(seg.value) / total) * 100)}%</span>
                    </div>`).join('')}
                </div>
              </div>
            </div>
          </div>`,
      });
    }

    // -----------------------------------------------------------------------
    // TRANSITIONS (4 paid — shown mid-sweep over a subtle live two-scene cut)
    // -----------------------------------------------------------------------
    case 'curtain-wipe': {
      return wrapCoverHtml({
        theme: 'light',
        progress: 50,
        extraCss: `
          .cw-scene-a { position:absolute; inset:0; padding:110px 88px; display:flex; flex-direction:column; justify-content:center; gap:16px; background:#F3F5EE; }
          .cw-ghost-h { font-size:66px; font-weight:700; letter-spacing:-0.04em; color:rgba(20,25,22,0.28); text-align:right; }
          .cw-ghost-p { font-size:22px; color:rgba(20,25,22,0.22); text-align:right; }
          .cw-curtain-2 { position:absolute; top:0; bottom:0; left:0; width:64%; background:#1C2A21; }
          .cw-curtain-1 { position:absolute; top:0; bottom:0; left:0; width:58%; background:${esc(p.panelColor || '#141816')}; display:flex; flex-direction:column; justify-content:center; padding-left:96px; gap:18px; box-shadow:24px 0 60px rgba(0,0,0,0.38); }
          .cw-edge { position:absolute; top:0; bottom:0; left:58%; width:8px; background:#8BA58E; box-shadow:0 0 28px rgba(139,165,142,0.65); }
          .cw-stamp { font-size:64px; font-weight:700; letter-spacing:0.18em; color:#F4F7F4; }
          .cw-meta { font-size:15px; letter-spacing:0.18em; color:#8BA58E; }
          .cw-arrow { position:absolute; top:50%; left:64%; transform:translate(-50%,-50%); width:58px; height:58px; border-radius:50%; background:#8BA58E; color:#0E1110; display:grid; place-items:center; font-size:24px; font-weight:700; box-shadow:0 10px 28px rgba(0,0,0,0.32); }
        `,
        body: `
          <div class="cw-scene-a">
            <div class="cw-ghost-h">Scene 02 &rarr;</div>
            <div class="cw-ghost-p">Next studio cut</div>
          </div>
          <div class="cw-curtain-2"></div>
          <div class="cw-curtain-1">
            <span class="cw-meta mono">CURTAIN WIPE · 1.0S OVERLAY</span>
            <div class="cw-stamp mono">${esc(p.label || 'FRAMINO')}</div>
            <span class="cw-meta mono" style="opacity:0.65">DIRECTION: ${esc(String(p.direction || 'left').toUpperCase())}</span>
          </div>
          <div class="cw-edge"></div>
          <div class="cw-arrow">&rarr;</div>`,
      });
    }

    case 'iris-aperture': {
      return wrapCoverHtml({
        theme: 'dark',
        progress: 50,
        extraCss: `
          .ia-stage { position:relative; width:100%; height:100%; background:#101311; display:grid; place-items:center; }
          .ia-ring-outer { position:absolute; width:560px; height:560px; border-radius:50%; border:1px dashed rgba(139,165,142,0.28); }
          .ia-ring-mid { position:absolute; width:462px; height:462px; border-radius:50%; border:2px solid rgba(139,165,142,0.58); box-shadow:0 0 0 18px rgba(139,165,142,0.06); }
          .ia-window {
            position:relative; z-index:4; width:416px; height:416px; border-radius:50%; overflow:hidden;
            background:linear-gradient(155deg, #F5F7F1 0%, #DCE9DD 100%);
            display:flex; flex-direction:column; align-items:center; justify-content:center; text-align:center; padding:42px; gap:12px;
            box-shadow:inset 0 0 42px rgba(20,25,22,0.16);
          }
          .ia-kicker { font-size:12px; letter-spacing:0.16em; color:#34483A; font-weight:600; }
          .ia-title { font-size:44px; font-weight:700; letter-spacing:-0.04em; color:#141916; line-height:1.06; }
          .ia-sub { font-size:15px; color:#48564D; }
          .ia-tick { position:absolute; color:rgba(139,165,142,0.65); font-size:12px; letter-spacing:0.14em; }
          .ia-t1 { top:76px; right:96px; }
          .ia-t2 { bottom:76px; left:96px; }
          .ia-cross-h { position:absolute; width:640px; height:1px; background:linear-gradient(90deg, transparent, rgba(139,165,142,0.35) 18%, transparent 32%, transparent 68%, rgba(139,165,142,0.35) 82%, transparent); }
          .ia-cross-v { position:absolute; height:640px; width:1px; background:linear-gradient(180deg, transparent, rgba(139,165,142,0.35) 18%, transparent 32%, transparent 68%, rgba(139,165,142,0.35) 82%, transparent); }
        `,
        body: `
          <div class="ia-stage">
            <div class="ia-cross-h"></div>
            <div class="ia-cross-v"></div>
            <div class="ia-ring-outer"></div>
            <div class="ia-ring-mid"></div>
            <div class="ia-window">
              <span class="ia-kicker mono">OPTICAL APERTURE</span>
              <div class="ia-title">Scene Cut</div>
              <div class="ia-sub">Concentric iris mask at midpoint</div>
            </div>
            <span class="ia-tick ia-t1 mono">IRIS · f/1.4 · 50%</span>
            <span class="ia-tick ia-t2 mono">OVERLAY TRACK · TRANSPARENT</span>
          </div>`,
      });
    }

    case 'kinetic-title-bridge': {
      return wrapCoverHtml({
        theme: 'light',
        progress: 52,
        extraCss: `
          .ktb-bg { position:absolute; inset:0; background:linear-gradient(180deg, #E8EDE4 0%, #F5F7F1 50%, #E1E8DF 100%); display:flex; justify-content:space-between; padding:116px 88px; opacity:0.55; }
          .ktb-bg-box { width:46%; height:100%; border-radius:16px; border:1px solid rgba(20,25,22,0.14); background:#FFFFFF; }
          .ktb-band {
            position:absolute; left:-40px; right:-40px; top:50%; transform:translateY(-50%) rotate(-3.2deg);
            height:284px; background:#141816; border-top:6px solid #8BA58E; border-bottom:6px solid #8BA58E;
            box-shadow:0 30px 80px rgba(0,0,0,0.45); display:flex; align-items:center; justify-content:center; gap:52px; overflow:hidden;
          }
          .ktb-ghost { font-size:132px; font-weight:800; letter-spacing:-0.05em; color:transparent; -webkit-text-stroke:1.5px rgba(139,165,142,0.28); white-space:nowrap; }
          .ktb-main { font-size:146px; font-weight:800; letter-spacing:-0.05em; color:#F5F7F1; white-space:nowrap; }
          .ktb-tag { position:absolute; top:20px; left:50%; transform:translateX(-50%); font-size:13px; letter-spacing:0.22em; color:#8BA58E; }
        `,
        body: `
          <div class="ktb-bg"><div class="ktb-bg-box"></div><div class="ktb-bg-box"></div></div>
          <div class="ktb-band">
            <span class="ktb-tag mono">ACT BRIDGE · 1.2S INTERSTITIAL</span>
            <span class="ktb-ghost">LIVE DEMO</span>
            <span class="ktb-main">${esc(p.title || 'NEXT')}</span>
            <span class="ktb-ghost">LIVE DEMO</span>
          </div>`,
      });
    }

    case 'shutter-blinds': {
      const slats = [86, 74, 62, 48, 34, 22];
      return wrapCoverHtml({
        theme: 'light',
        progress: 50,
        extraCss: `
          .sb-under { position:absolute; inset:0; background:linear-gradient(135deg, #F5F7F1 0%, #DCE9DD 100%); display:flex; align-items:center; justify-content:flex-end; padding-right:108px; }
          .sb-under-copy { text-align:right; }
          .sb-under-copy strong { display:block; font-size:58px; font-weight:700; letter-spacing:-0.04em; color:#1C2A21; }
          .sb-under-copy span { font-size:18px; color:#48564D; }
          .sb-slats { position:absolute; inset:0; display:grid; grid-template-columns:repeat(6,1fr); }
          .sb-slot { position:relative; height:100%; overflow:hidden; }
          .sb-bar { position:absolute; top:0; bottom:0; left:0; background:#141816; border-right:3px solid #8BA58E; box-shadow:10px 0 28px rgba(0,0,0,0.28); }
          .sb-label { position:absolute; left:86px; top:50%; transform:translateY(-50%); z-index:8; background:rgba(20,24,22,0.92); border:1px solid rgba(139,165,142,0.4); border-radius:14px; padding:18px 24px; color:#F2F5F2; }
          .sb-label strong { display:block; font-size:24px; letter-spacing:-0.02em; }
          .sb-label span { font-size:13px; color:#8BA58E; letter-spacing:0.12em; }
        `,
        body: `
          <div class="sb-under">
            <div class="sb-under-copy"><strong>Next Scene</strong><span>Staggered shutter reveal</span></div>
          </div>
          <div class="sb-slats">
            ${slats.map((w) => `<div class="sb-slot"><div class="sb-bar" style="width:${w}%"></div></div>`).join('')}
          </div>
          <div class="sb-label">
            <span class="mono">6 SLATS · EASE-IN-OUT-QUART</span>
            <strong>Shutter Blinds</strong>
          </div>`,
      });
    }

    // -----------------------------------------------------------------------
    // BRANDING (3 paid)
    // -----------------------------------------------------------------------
    case 'logo-wall-marquee': {
      const brands = Array.isArray(p.brands) ? p.brands : ['OpenFilm', 'Claude Code', 'Codex', 'FFmpeg', 'Chromium', 'TypeScript'];
      const rowA = [...brands, brands[0]];
      const rowB = [...brands.slice(3), ...brands.slice(0, 4)];
      const makeRow = (/** @type {string[]} */ items, /** @type {number} */ offsetPx) => `
        <div class="lm-row" style="transform:translateX(${offsetPx}px)">
          ${items.map((name, i) => `<div class="lm-tile ${i === 2 ? 'hi' : ''}"><span class="lm-glyph"></span><span>${esc(name)}</span></div>`).join('')}
        </div>`;
      return wrapCoverHtml({
        theme: 'light',
        progress: 60,
        extraCss: `
          .lm-wrap { display:flex; flex-direction:column; justify-content:center; align-items:center; text-align:center; gap:26px; }
          .lm-h1 { font-size:54px; font-weight:700; letter-spacing:-0.04em; color:#141916; }
          .lm-sub { font-size:20px; color:var(--ink-2); }
          .lm-band { width:100%; overflow:hidden; display:flex; flex-direction:column; gap:18px; mask-image:linear-gradient(90deg, transparent 0%, #000 12%, #000 88%, transparent 100%); padding:10px 0; }
          .lm-row { display:flex; gap:18px; width:max-content; }
          .lm-tile { display:inline-flex; align-items:center; gap:12px; padding:18px 28px; border-radius:16px; background:var(--surface); border:1px solid var(--border-strong); box-shadow:var(--shadow); font-size:21px; font-weight:600; color:#1E2A22; white-space:nowrap; }
          .lm-tile.hi { background:#1C2A21; color:#F5F7F1; border-color:#34483A; }
          .lm-glyph { width:12px; height:12px; border-radius:3px; background:var(--accent); }
          .lm-tile.hi .lm-glyph { background:#8BA58E; }
        `,
        body: `
          <div class="safe lm-wrap">
            <span class="eyebrow"><span class="eyebrow-dot"></span>${esc(p.eyebrow)}</span>
            <h1 class="lm-h1">${esc(p.title)}</h1>
            <p class="lm-sub">${esc(p.subtitle)}</p>
            <div class="lm-band">
              ${makeRow(rowA, -60)}
              ${makeRow(rowB, -140)}
            </div>
          </div>`,
      });
    }

    case 'brand-manifesto': {
      return wrapCoverHtml({
        theme: 'dark',
        progress: 64,
        extraCss: `
          .bm-frame { position:relative; width:100%; height:100%; border:1px solid var(--border-strong); border-radius:18px; padding:44px 56px; display:flex; flex-direction:column; justify-content:space-between; background:rgba(255,255,255,0.02); }
          .bm-top, .bm-bottom { display:flex; justify-content:space-between; align-items:center; font-size:13px; letter-spacing:0.18em; color:var(--accent); }
          .bm-bottom { color:var(--ink-muted); border-top:1px solid var(--border); padding-top:20px; }
          .bm-center { display:flex; flex-direction:column; gap:20px; align-items:center; text-align:center; padding:12px 0; }
          .bm-center h1 { font-size:66px; font-weight:700; letter-spacing:-0.045em; line-height:1.05; color:#FFFFFF; max-width:920px; }
          .bm-rule { width:84px; height:3px; border-radius:999px; background:var(--accent); }
          .bm-center p { font-size:23px; color:var(--ink-2); }
          .bm-c { position:absolute; width:16px; height:16px; border-color:var(--accent); border-style:solid; border-width:0; }
          .bm-c1 { top:-1px; left:-1px; border-top-width:2px; border-left-width:2px; }
          .bm-c2 { top:-1px; right:-1px; border-top-width:2px; border-right-width:2px; }
          .bm-c3 { bottom:-1px; left:-1px; border-bottom-width:2px; border-left-width:2px; }
          .bm-c4 { bottom:-1px; right:-1px; border-bottom-width:2px; border-right-width:2px; }
        `,
        body: `
          <div class="safe">
            <div class="bm-frame">
              <div class="bm-c bm-c1"></div><div class="bm-c bm-c2"></div><div class="bm-c bm-c3"></div><div class="bm-c bm-c4"></div>
              <div class="bm-top mono"><span>${esc(p.brandName)}</span><span>${esc(p.edition)}</span></div>
              <div class="bm-center">
                <h1>${esc(p.title)}</h1>
                <div class="bm-rule"></div>
                <p>${esc(p.subtitle)}</p>
              </div>
              <div class="bm-bottom mono"><span>${esc(p.footerNote)}</span><span>OPENFILM NATIVE</span></div>
            </div>
          </div>`,
      });
    }

    case 'product-badge-lockup': {
      return wrapCoverHtml({
        theme: 'dark',
        progress: 62,
        extraCss: `
          .pbl-wrap { display:flex; flex-direction:column; align-items:center; justify-content:center; text-align:center; gap:20px; }
          .pbl-emblem { width:124px; height:124px; border-radius:30px; background:linear-gradient(145deg, #2B3B30 0%, #17211B 100%); border:2px solid #8BA58E; display:grid; place-items:center; font-size:50px; font-weight:800; letter-spacing:-0.05em; color:#F5F7F1; box-shadow:0 24px 60px rgba(0,0,0,0.55), 0 0 0 12px rgba(139,165,142,0.10); }
          .pbl-title { font-size:74px; font-weight:700; letter-spacing:-0.048em; line-height:1.0; color:#FFFFFF; }
          .pbl-sub { font-size:24px; color:var(--ink-2); }
          .pbl-meta { margin-top:6px; padding:10px 22px; border-radius:999px; background:#171C19; border:1px solid var(--border-strong); font-size:13.5px; letter-spacing:0.14em; color:var(--accent); }
        `,
        body: `
          <div class="safe pbl-wrap">
            <span class="eyebrow"><span class="eyebrow-dot"></span>${esc(p.badgeText)}</span>
            <div class="pbl-emblem mono">${esc(p.initials)}</div>
            <h1 class="pbl-title">${esc(p.title)}</h1>
            <p class="pbl-sub">${esc(p.subtitle)}</p>
            <div class="pbl-meta mono">${esc(p.meta)}</div>
          </div>`,
      });
    }

    // -----------------------------------------------------------------------
    // CTA (2 paid)
    // -----------------------------------------------------------------------
    case 'pricing-tier-reveal': {
      /** @type {Array<{ name: string, price: string, cadence: string, summary: string, highlight?: boolean, bullet1: string, bullet2: string, bullet3: string }>} */
      const tiers = Array.isArray(p.tiers) ? p.tiers.slice(0, 2) : [];
      return wrapCoverHtml({
        theme: 'light',
        progress: 68,
        extraCss: `
          .pt-wrap { display:flex; flex-direction:column; justify-content:center; gap:24px; }
          .pt-head { text-align:center; display:flex; flex-direction:column; align-items:center; gap:8px; }
          .pt-head h1 { font-size:48px; font-weight:700; letter-spacing:-0.04em; color:#141916; }
          .pt-grid { display:grid; grid-template-columns:1fr 1fr; gap:24px; max-width:980px; width:100%; margin:0 auto; }
          .pt-card { background:var(--surface); border:1px solid var(--border-strong); border-radius:20px; padding:28px 30px; box-shadow:var(--shadow); display:flex; flex-direction:column; gap:14px; }
          .pt-card.hi { background:#161B18; color:#F2F5F2; border:2px solid #64836D; box-shadow:0 26px 60px rgba(20,30,24,0.22); }
          .pt-top { display:flex; justify-content:space-between; align-items:baseline; }
          .pt-name { font-size:22px; font-weight:650; }
          .pt-cad { font-size:12.5px; letter-spacing:0.08em; text-transform:uppercase; color:var(--ink-muted); }
          .pt-card.hi .pt-cad { color:#8BA58E; }
          .pt-price { font-size:56px; font-weight:700; letter-spacing:-0.045em; line-height:1; }
          .pt-sum { font-size:15px; color:var(--ink-2); }
          .pt-card.hi .pt-sum { color:rgba(242,245,242,0.72); }
          .pt-ul { list-style:none; display:flex; flex-direction:column; gap:9px; padding-top:10px; border-top:1px solid var(--border); }
          .pt-card.hi .pt-ul { border-top-color:rgba(255,255,255,0.12); }
          .pt-ul li { display:flex; align-items:center; gap:10px; font-size:15px; }
          .pt-ul li::before { content:""; width:7px; height:7px; border-radius:50%; background:var(--accent); flex-shrink:0; }
        `,
        body: `
          <div class="safe pt-wrap">
            <div class="pt-head">
              <span class="eyebrow"><span class="eyebrow-dot"></span>${esc(p.eyebrow)}</span>
              <h1>${esc(p.title)}</h1>
            </div>
            <div class="pt-grid">
              ${tiers.map((t) => `
                <div class="pt-card ${t.highlight ? 'hi' : ''}">
                  <div class="pt-top"><span class="pt-name">${esc(t.name)}</span><span class="pt-cad mono">${esc(t.cadence)}</span></div>
                  <div class="pt-price tabular">${esc(t.price)}</div>
                  <div class="pt-sum">${esc(t.summary)}</div>
                  <ul class="pt-ul">
                    <li>${esc(t.bullet1)}</li>
                    <li>${esc(t.bullet2)}</li>
                    <li>${esc(t.bullet3)}</li>
                  </ul>
                </div>`).join('')}
            </div>
          </div>`,
      });
    }

    case 'qr-download-outro': {
      const qrSvg = renderDeterministicQrSvg(String(p.url || 'https://framino.dev/launch'));
      return wrapCoverHtml({
        theme: 'dark',
        progress: 74,
        extraCss: `
          .qr-grid { display:grid; grid-template-columns:1.18fr 0.82fr; gap:56px; align-items:center; height:100%; }
          .qr-left { display:flex; flex-direction:column; gap:20px; }
          .qr-left h1 { font-size:66px; font-weight:700; letter-spacing:-0.048em; line-height:1.02; color:#FFFFFF; }
          .qr-left p { font-size:22px; color:var(--ink-2); line-height:1.42; max-width:560px; }
          .qr-cmd { display:inline-flex; align-items:center; gap:12px; align-self:flex-start; padding:14px 22px; border-radius:14px; background:#171D19; border:1px solid var(--accent-border); font-size:17px; color:#E7EFE8; }
          .qr-cmd b { color:var(--accent); }
          .qr-url { font-size:15px; color:var(--ink-muted); letter-spacing:0.04em; }
          .qr-right { display:flex; justify-content:center; }
          .qr-card { background:#181D1A; border:1.5px solid var(--accent-border); border-radius:26px; padding:26px; display:flex; flex-direction:column; align-items:center; gap:16px; box-shadow:0 28px 70px rgba(0,0,0,0.55); }
          .qr-box { padding:14px; border-radius:16px; background:#F5F7F1; }
          .qr-cap { font-size:12.5px; letter-spacing:0.14em; color:var(--accent); }
        `,
        body: `
          <div class="safe">
            <div class="qr-grid">
              <div class="qr-left">
                <span class="eyebrow" style="align-self:flex-start"><span class="eyebrow-dot"></span>${esc(p.badge)}</span>
                <h1>${esc(p.title)}</h1>
                <p>${esc(p.subtitle)}</p>
                <div class="qr-cmd mono"><b>$</b><span>${esc(p.command)}</span></div>
                <div class="qr-url mono">${esc(p.url)}</div>
              </div>
              <div class="qr-right">
                <div class="qr-card">
                  <div class="qr-box">${qrSvg}</div>
                  <span class="qr-cap mono">SCAN · OPEN DOCS</span>
                </div>
              </div>
            </div>
          </div>`,
      });
    }

    default:
      throw new Error(`No paid cover renderer defined for component: ${def.id}`);
  }
}

/**
 * Build a multi-scene storyboard/timeline cover HTML for any of the 5 templates.
 * For `saas-product-launch`, every scene thumbnail is a real rendered PNG from `buildTemplate('saas-product-launch')`.
 * For the 4 paid templates, scene thumbnails are the bespoke static covers of their constituent components.
 * @param {{ template: any, heroImageUrl: string, stripItems: Array<{ slug: string, label: string, imgUrl: string, isOverlay?: boolean }> }} opts
 */
function buildTemplateCoverHtml({ template, heroImageUrl, stripItems }) {
  const isDark = template.id !== 'website-showcase';
  const badgeText = template.overlayCount > 0
    ? `${template.duration}S · ${template.sceneCount} SCENES · ${template.overlayCount} OVERLAY`
    : `${template.duration}S · ${template.sceneCount} SCENES`;
  return wrapCoverHtml({
    theme: isDark ? 'dark' : 'light',
    progress: 70,
    extraCss: `
      .tpl-wrap { position:relative; z-index:4; width:100%; height:100%; padding:82px 64px 56px; display:flex; flex-direction:column; gap:18px; }
      .tpl-top { display:grid; grid-template-columns:1.38fr 0.62fr; gap:24px; flex:1; min-height:0; align-items:stretch; }
      .tpl-hero-frame { position:relative; border-radius:16px; overflow:hidden; border:1.5px solid var(--border-strong); background:#0E1110; box-shadow:var(--shadow); }
      .tpl-hero-frame img { width:100%; height:100%; object-fit:cover; display:block; }
      .tpl-info { background:var(--surface); border:1px solid var(--border-strong); border-radius:16px; padding:24px 24px 20px; display:flex; flex-direction:column; gap:12px; box-shadow:var(--shadow); }
      .tpl-kicker { font-size:11.5px; letter-spacing:0.14em; color:var(--accent); font-weight:600; }
      .tpl-info h1 { font-size:32px; font-weight:700; letter-spacing:-0.038em; line-height:1.1; color:var(--ink); }
      .tpl-info p { font-size:14.5px; line-height:1.48; color:var(--ink-2); }
      .tpl-specs { margin-top:auto; padding-top:12px; border-top:1px solid var(--border); display:flex; flex-direction:column; gap:6px; font-size:12px; color:var(--ink-muted); }
      .tpl-specs strong { color:var(--ink); }
      .tpl-strip-box { background:var(--surface); border:1px solid var(--border-strong); border-radius:14px; padding:12px 14px; display:flex; flex-direction:column; gap:9px; }
      .tpl-strip-head { display:flex; justify-content:space-between; align-items:center; font-size:11.5px; letter-spacing:0.1em; color:var(--ink-muted); }
      .tpl-strip { display:grid; grid-template-columns:repeat(${stripItems.length}, 1fr); gap:10px; }
      .tpl-clip { display:flex; flex-direction:column; gap:5px; min-width:0; }
      .tpl-thumb { position:relative; aspect-ratio:16/9; border-radius:7px; overflow:hidden; border:1px solid var(--border-strong); background:#111412; }
      .tpl-thumb.overlay { border-color:var(--accent); box-shadow:0 0 0 1px var(--accent-border); }
      .tpl-thumb img { width:100%; height:100%; object-fit:cover; display:block; }
      .tpl-slug { font-size:10.5px; color:var(--ink-2); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    `,
    body: `
      <div class="tpl-wrap">
        <div class="tpl-top">
          <div class="tpl-hero-frame">
            <img src="${esc(heroImageUrl)}" alt="${esc(template.name)}"/>
          </div>
          <div class="tpl-info">
            <span class="tpl-kicker mono">${esc(badgeText)}</span>
            <h1>${esc(template.name)}</h1>
            <p>${esc(template.description)}</p>
            <div class="tpl-specs mono">
              <div>FORMAT: <strong>film.html · 16:9 &amp; 9:16</strong></div>
              <div>ID: <strong>${esc(template.id)}</strong></div>
            </div>
          </div>
        </div>
        <div class="tpl-strip-box">
          <div class="tpl-strip-head mono"><span>STORYBOARD TIMELINE TRACK</span><span>00:00 &rarr; 00:${String(template.duration).padStart(2, '0')}</span></div>
          <div class="tpl-strip">
            ${stripItems.map((item, idx) => `
              <div class="tpl-clip">
                <div class="tpl-thumb ${item.isOverlay ? 'overlay' : ''}"><img src="${esc(item.imgUrl)}" alt="${esc(item.slug)}"/></div>
                <span class="tpl-slug mono">${String(idx + 1).padStart(2, '0')} ${esc(item.label)}</span>
              </div>`).join('')}
          </div>
        </div>
      </div>`,
  });
}

/**
 * Render a real free OpenFilm motion component HTML via `window.film.frame(t)` in headless Chromium.
 * @param {any} page
 * @param {string} baseUrl
 * @param {string} workRoot
 * @param {string} name
 * @param {any} scene
 * @param {number} heroSec
 */
async function captureRealFreeScene(page, baseUrl, workRoot, name, scene, heroSec) {
  const html = renderPage(scene);
  const relHtml = `scenes/${name}.html`;
  writeFileSync(join(workRoot, relHtml), html, 'utf8');
  await page.goto(`${baseUrl}/${relHtml}`, { waitUntil: 'load' });
  await page.evaluate(async (/** @type {number} */ t) => {
    const w = /** @type {any} */ (window);
    if (!w.film || typeof w.film.frame !== 'function') {
      throw new Error('Rendered free component missing window.film.frame(t)');
    }
    await Promise.resolve(typeof w.film.ready === 'function' ? w.film.ready() : w.film.ready);
    w.film.frame(t);
  }, heroSec);
  await page.waitForTimeout(80);
  const pngPath = join(workRoot, 'out', `${name}.png`);
  await page.screenshot({ path: pngPath, type: 'png' });
  return pngPath;
}

/**
 * Render a static showcase cover HTML page in headless Chromium after fonts finish loading.
 * @param {any} page
 * @param {string} baseUrl
 * @param {string} workRoot
 * @param {string} name
 * @param {string} html
 */
async function captureStaticCoverHtml(page, baseUrl, workRoot, name, html) {
  const relHtml = `static/${name}.html`;
  writeFileSync(join(workRoot, relHtml), html, 'utf8');
  await page.goto(`${baseUrl}/${relHtml}`, { waitUntil: 'networkidle' });
  await page.evaluate(async () => {
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
  });
  await page.waitForTimeout(60);
  const pngPath = join(workRoot, 'out', `${name}.png`);
  await page.screenshot({ path: pngPath, type: 'png' });
  return pngPath;
}

/** Hero capture overrides for the 5 real MIT free components (safe-area friendly, visually vibrant). */
const FREE_HERO_SPECS = /** @type {Record<string, { heroSec: number, props: Record<string, any> }>} */ ({
  'title-reveal': {
    heroSec: 2.6,
    props: {
      eyebrow: 'Release 2.0',
      title: 'From idea to film.',
      subtitle: 'Keep every scene editable in native OpenFilm Studio.',
      background: '#F5F7F1',
      accentColor: '#64836D',
      align: 'left',
      showGrid: true,
    },
  },
  'product-browser-reveal': {
    heroSec: 4.4,
    props: {
      eyebrow: '',
      title: '',
      subtitle: 'Framino Studio · Interactive timeline & 1080p local export',
      label: 'Framino Studio',
      url: 'app.framino.dev/studio',
      screenshot: 'assets/studio-hero.webp',
      background: '#111412',
      accentColor: '#8BA58E',
    },
  },
  'metric-count': {
    heroSec: 3.1,
    props: {
      eyebrow: 'VERIFIED METRIC',
      title: 'Made for creative control.',
      subtitle: 'Deterministic local render with zero cloud queue.',
      value: 100,
      unit: '%',
      delta: 'Local render · 0 cloud queue',
      background: '#F5F7F1',
      accentColor: '#64836D',
    },
  },
  'brand-reveal': {
    heroSec: 2.6,
    props: {
      initials: 'FR',
      eyebrow: 'LAUNCH KIT',
      title: 'Framino',
      subtitle: 'The agent-native video creation toolkit.',
      background: '#0E1110',
      accentColor: '#8BA58E',
    },
  },
  'cta-card': {
    heroSec: 1.85,
    props: {
      eyebrow: 'START FREE',
      title: 'Get started with Framino',
      subtitle: 'Five free components, local Studio, and 1080p export.',
      action: 'Explore the toolkit',
      url: 'framino.dev/launch',
      background: '#F5F7F1',
      accentColor: '#64836D',
    },
  },
});

const PAID_TEMPLATE_HERO_SLUG = /** @type {Record<string, string>} */ ({
  'website-showcase': 'ui-spotlight-zoom',
  'feature-announcement': 'command-palette-demo',
  'app-introduction': 'mobile-device-showcase',
  'brand-launch-film': 'brand-manifesto',
});

async function main() {
  const onlySet = values.only
    ? new Set(values.only.split(',').map((s) => s.trim()).filter(Boolean))
    : null;
  const renderComponents = !values['templates-only'];
  const renderTemplates = !values['components-only'];

  mkdirSync(SKILL_COVERS_DIR, { recursive: true });
  mkdirSync(TEMPLATE_COVERS_DIR, { recursive: true });

  const workRoot = mkdtempSync(join(tmpdir(), 'framino-skill-covers-'));
  mkdirSync(join(workRoot, 'scenes'), { recursive: true });
  mkdirSync(join(workRoot, 'static'), { recursive: true });
  mkdirSync(join(workRoot, 'assets'), { recursive: true });
  mkdirSync(join(workRoot, 'out'), { recursive: true });

  // Copy real Framino Studio capture so product-browser-reveal & saas-product-launch render real product UI
  copyFileSync(join(MEDIA_DIR, 'studio-hero.webp'), join(workRoot, 'assets', 'studio-hero.webp'));

  const server = await startAssetServer(workRoot);
  const playwright = await loadPlaywright();
  const executablePath = findChromeExecutable();
  const browser = await playwright.chromium.launch({
    headless: true,
    executablePath,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });

  /** @type {Array<{ kind: string, id: string, source: string, bytes: number }>} */
  const summary = [];

  try {
    const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });

    if (renderComponents) {
      for (const def of COMPONENT_CATALOG) {
        if (onlySet && !onlySet.has(def.id)) continue;
        const outWebp = join(SKILL_COVERS_DIR, `${def.id}.webp`);
        let pngPath;
        let sourceKind;
        if (def.access === 'free') {
          const spec = FREE_HERO_SPECS[def.id];
          const scene = normalizeScene({
            id: def.id,
            aspectRatio: '16:9',
            duration: def.duration,
            props: spec.props,
          });
          pngPath = await captureRealFreeScene(page, server.baseUrl, workRoot, `comp-${def.id}`, scene, spec.heroSec);
          sourceKind = 'real-source-frame';
        } else {
          const html = buildPaidComponentCoverHtml(def);
          pngPath = await captureStaticCoverHtml(page, server.baseUrl, workRoot, `comp-${def.id}`, html);
          sourceKind = 'catalog-contract-keyframe';
        }
        const bytes = encodeWebp(pngPath, outWebp);
        summary.push({ kind: 'component', id: def.id, source: sourceKind, bytes });
        console.error(`[render-skill-covers] component ${def.id} (${sourceKind}): ${bytes}B`);
      }
    }

    if (renderTemplates) {
      for (const tpl of TEMPLATE_CATALOG) {
        if (onlySet && !onlySet.has(tpl.id)) continue;
        const outWebp = join(TEMPLATE_COVERS_DIR, `${tpl.id}.webp`);
        let heroImageUrl;
        /** @type {Array<{ slug: string, label: string, imgUrl: string, isOverlay?: boolean }>} */
        let stripItems = [];
        let sourceKind;

        if (tpl.id === 'saas-product-launch') {
          const built = buildTemplate('saas-product-launch', {
            aspectRatio: '16:9',
            product: 'Framino',
            screenshot: 'assets/studio-hero.webp',
          });
          for (let i = 0; i < built.scenes.length; i++) {
            const sc = built.scenes[i];
            const heroSec = sc.id === 'cta-card' ? 1.85 : Math.min(sc.duration * 0.58, sc.duration - 0.6);
            const sceneKey = `tpl-free-s${i + 1}-${sc.id}`;
            await captureRealFreeScene(page, server.baseUrl, workRoot, sceneKey, sc, heroSec);
            stripItems.push({
              slug: sc.id,
              label: sc.id.replace(/-/g, ' '),
              imgUrl: `${server.baseUrl}/out/${sceneKey}.png`,
            });
          }
          // Hero frame: scene 3 (product-browser-reveal) from the real template
          heroImageUrl = stripItems[2].imgUrl;
          sourceKind = 'real-template-frames';
        } else {
          const heroSlug = PAID_TEMPLATE_HERO_SLUG[tpl.id] ?? tpl.componentIds[0];
          heroImageUrl = `${server.baseUrl}/media/skill-covers/${heroSlug}.webp`;
          const overlayIds = new Set(['curtain-wipe', 'iris-aperture', 'kinetic-title-bridge', 'shutter-blinds']);
          stripItems = tpl.componentIds.slice(0, 6).map((slug) => ({
            slug,
            label: slug.replace(/-/g, ' '),
            imgUrl: `${server.baseUrl}/media/skill-covers/${slug}.webp`,
            isOverlay: overlayIds.has(slug),
          }));
          sourceKind = 'catalog-storyboard-composite';
        }

        const html = buildTemplateCoverHtml({ template: tpl, heroImageUrl, stripItems });
        const pngPath = await captureStaticCoverHtml(page, server.baseUrl, workRoot, `tpl-${tpl.id}`, html);
        const bytes = encodeWebp(pngPath, outWebp);
        summary.push({ kind: 'template', id: tpl.id, source: sourceKind, bytes });
        console.error(`[render-skill-covers] template ${tpl.id} (${sourceKind}): ${bytes}B`);
      }
    }
  } finally {
    await browser.close();
    await server.close();
    try {
      rmSync(workRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {
      // Ignore transient Windows file handle lock during temp cleanup.
    }
  }

  const totalBytes = summary.reduce((acc, item) => acc + item.bytes, 0);
  console.log(JSON.stringify({
    count: summary.length,
    components: summary.filter((x) => x.kind === 'component').length,
    templates: summary.filter((x) => x.kind === 'template').length,
    resolution: `${WIDTH}x${HEIGHT}`,
    format: 'webp',
    totalBytes,
    totalKB: Math.round(totalBytes / 1024),
    items: summary,
  }, null, 2));
}

main().catch((err) => {
  console.error('[render-skill-covers] fatal:', err);
  process.exit(1);
});
