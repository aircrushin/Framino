// @ts-check
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { APP_ROOT, resolvePublicUrl } from '../src/config.mjs';
import { getMotionProtocol, renderComponentPreview } from '../src/catalog/protocol-consumer.mjs';
import { getAllCatalogEntries, getCatalogStats, getTemplateCatalogEntries } from '../src/catalog/skills-catalog.mjs';
import { getShowcaseSummary } from '../src/catalog/showcase.mjs';
import { renderOgCardSvg, renderRobotsTxt, renderSitemapXml } from '../src/growth/seo.mjs';
import { COMPONENT_CATALOG, TEMPLATE_CATALOG } from '../../../skills/framino-launch/catalog.mjs';

const PUBLIC_DIR = resolve(APP_ROOT, 'public');
const DIST_DIR = resolve(APP_ROOT, 'dist');
const DIST_PUBLIC = resolve(DIST_DIR, 'public');
const PUBLIC_URL = resolvePublicUrl(process.env).url;

/** @param {string} relPath */
function assertExists(relPath) {
  const full = join(PUBLIC_DIR, relPath);
  if (!existsSync(full) || statSync(full).size === 0) {
    throw new Error(`Missing required public asset: public/${relPath}`);
  }
}

/** Walk a directory and collect all relative file paths. */
/** @param {string} dir @param {string} [prefix] */
function listFiles(dir, prefix = '') {
  /** @type {string[]} */
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(full, rel));
    else if (entry.isFile()) out.push(rel);
  }
  return out;
}

// 1. Validate required static assets
const requiredAssets = [
  'styles/framino.css',
  'js/site.js',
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
  'fonts/OFL.txt',
  'fonts/newsreader-latin-opsz-normal.woff2',
  'fonts/newsreader-latin-opsz-italic.woff2',
  'fonts/newsreader-latin-ext-opsz-normal.woff2',
  'fonts/geist-latin-wght-normal.woff2',
  'fonts/geist-latin-ext-wght-normal.woff2',
  'fonts/geist-extra-wght-normal.woff2',
  'fonts/geist-mono-latin-wght-normal.woff2',
  'fonts/geist-mono-latin-ext-wght-normal.woff2',
  'media/studio-hero.webp',
  'media/studio-agent.webp',
  'media/studio-timeline.webp',
  'media/framino-launch-16x9.mp4',
  'media/framino-launch-16x9-poster.jpg',
  'media/framino-vertical-9x16.mp4',
  'media/framino-vertical-9x16-poster.jpg',
];
for (const asset of requiredAssets) assertExists(asset);

// 2. Verify shared motion protocol consumption, authoritative catalog alignment, and live free preview rendering
const protocol = getMotionProtocol();
const stats = getCatalogStats();
const webEntries = getAllCatalogEntries();
const webTemplates = getTemplateCatalogEntries();
if (stats.totalComponents !== 30 || stats.liveFreeCount !== 5 || stats.paidCatalogCount !== 25) {
  throw new Error(
    `Unexpected catalog counts: total=${stats.totalComponents}, free=${stats.liveFreeCount}, paid=${stats.paidCatalogCount}`
  );
}
const webBySlug = new Map(webEntries.map((entry) => [entry.slug, entry]));
if (webBySlug.size !== COMPONENT_CATALOG.length) {
  throw new Error(`Catalog size mismatch: web=${webBySlug.size}, authoritative=${COMPONENT_CATALOG.length}`);
}
for (const def of COMPONENT_CATALOG) {
  const entry = webBySlug.get(def.id);
  if (!entry) {
    throw new Error(`Website catalog missing authoritative component slug: ${def.id}`);
  }
  if (
    entry.category !== def.category ||
    entry.access !== def.access ||
    entry.duration !== def.duration ||
    entry.aspectRatios.join(',') !== def.aspectRatios.join(',')
  ) {
    throw new Error(`Website catalog drifted on component: ${def.id}`);
  }
}
if (webTemplates.length !== TEMPLATE_CATALOG.length) {
  throw new Error(`Template catalog size mismatch: web=${webTemplates.length}, authoritative=${TEMPLATE_CATALOG.length}`);
}
for (const def of COMPONENT_CATALOG) {
  assertExists(`media/skill-covers/${def.id}.webp`);
}
for (const tpl of TEMPLATE_CATALOG) {
  assertExists(`media/template-covers/${tpl.id}.webp`);
}
for (const comp of protocol.components) {
  const preview = renderComponentPreview(comp.id, { aspectRatio: '16:9' });
  if (!preview.html.includes('window.film')) {
    throw new Error(`Component ${comp.id} preview did not emit deterministic window.film contract`);
  }
}

// 3. Verify no paid component source code is present in public static assets
const paidSlugs = new Set(webEntries.filter((e) => e.access === 'paid').map((e) => e.slug));
const publicFiles = listFiles(PUBLIC_DIR);
for (const rel of publicFiles) {
  const lower = rel.toLowerCase();
  if (lower.includes('launch-kit') && (lower.endsWith('.tar.gz') || lower.endsWith('.zip') || lower.endsWith('.mjs'))) {
    throw new Error(`Forbidden private Launch Kit artifact found in public/: ${rel}`);
  }
  for (const slug of paidSlugs) {
    if (lower.includes(slug) && (lower.endsWith('.html') || lower.endsWith('.mjs') || lower.endsWith('.js'))) {
      throw new Error(`Forbidden paid component source found in public/: ${rel}`);
    }
  }
}

// 4. Verify 10-slot showcase ledger, canonical component ID alignment, and published media on disk
const showcase = getShowcaseSummary({ verifyDiskOnly: true });
if (showcase.totalSlots !== 10 || showcase.publishedCount !== 10) {
  throw new Error(`Showcase verification failed: published=${showcase.publishedCount}, total=${showcase.totalSlots}`);
}
for (const entry of showcase.entries) {
  for (const slug of entry.componentsUsed) {
    if (!webBySlug.has(slug)) {
      throw new Error(`Showcase slot ${entry.slot} (${entry.id}) references unknown component slug: ${slug}`);
    }
  }
  if (entry.status === 'published') {
    if (!entry.mediaFile || !entry.posterPath) {
      throw new Error(`Published showcase slot ${entry.slot} (${entry.id}) missing media or poster path`);
    }
    assertExists(`media/${entry.mediaFile}`);
    assertExists(`media/${entry.posterPath.replace(/^\/media\//, '')}`);
  }
}

// 5. Build dist/public for static CDN / Vercel serving and write build-verified showcase manifest
rmSync(DIST_PUBLIC, { recursive: true, force: true });
mkdirSync(DIST_PUBLIC, { recursive: true });
cpSync(PUBLIC_DIR, DIST_PUBLIC, { recursive: true });

const showcaseManifest = {
  generatedAt: new Date().toISOString(),
  publishedCount: showcase.publishedCount,
  totalSlots: showcase.totalSlots,
  entries: showcase.entries
    .filter((entry) => entry.status === 'published' && entry.verifiedMedia && entry.mediaFile)
    .map((entry) => ({
      id: entry.id,
      slot: entry.slot,
      mediaFile: entry.mediaFile,
      posterFile: entry.posterPath ? entry.posterPath.replace(/^\/media\//, '') : null,
      posterExists: Boolean(entry.posterPath),
      bytes: entry.verifiedMedia?.bytes ?? 0,
      sha256: entry.verifiedMedia?.sha256 ?? '',
    })),
};
writeFileSync(join(DIST_DIR, 'showcase-manifest.json'), JSON.stringify(showcaseManifest, null, 2) + '\n', 'utf8');

// 6. Emit static SEO files and Open Graph cards into dist/public
writeFileSync(join(DIST_PUBLIC, 'sitemap.xml'), renderSitemapXml(PUBLIC_URL), 'utf8');
writeFileSync(join(DIST_PUBLIC, 'robots.txt'), renderRobotsTxt(PUBLIC_URL), 'utf8');

const ogDir = join(DIST_PUBLIC, 'og');
mkdirSync(ogDir, { recursive: true });
const ogCards = [
  { slug: 'home', title: 'From idea to film.', subtitle: 'Without the friction. Agent-native local video creation for Codex and Claude Code.', kicker: 'FRAMINO 2.0 · LAUNCH KIT' },
  { slug: 'skills', title: 'Skills & Motion Catalog', subtitle: '30 original OpenFilm components across 6 production categories. 5 live free today.', kicker: 'SKILLS CATALOG · v0.1 / v1.0' },
  { slug: 'showcase', title: 'Verified Local Renders', subtitle: 'Real 1080p MP4 showcase films built with Codex, Claude Code, and Framino Studio.', kicker: '10-SLOT SHOWCASE LEDGER' },
  { slug: 'pricing', title: 'Free & $29 Launch Kit', subtitle: 'One-time purchase. 30 components, 5 templates, commercial rights, perpetual offline use.', kicker: 'PRICING & OFFLINE RIGHTS' },
  { slug: 'docs', title: 'Codex & Claude Code Docs', subtitle: 'Scaffold film.html locally, edit in Framino Studio, and render 1080p MP4 at $0 model spend.', kicker: 'AGENT SETUP GUIDE' },
];
for (const card of ogCards) {
  writeFileSync(join(ogDir, `${card.slug}.svg`), renderOgCardSvg({ ...card, publicUrl: PUBLIC_URL }), 'utf8');
}

const builtFiles = listFiles(DIST_PUBLIC);
console.log(
  `[framino/web build] OK: ${builtFiles.length} files in dist/public ` +
  `(components=${stats.totalComponents}, freeLive=${stats.liveFreeCount}, showcase=${showcase.publishedCount}/${showcase.totalSlots})`
);
