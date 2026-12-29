// @ts-check
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_ROOT } from '../config.mjs';

/**
 * @typedef {'published' | 'pending_render'} ShowcaseStatus
 *
 * @typedef {object} ShowcaseEntry
 * @property {string} id
 * @property {number} slot
 * @property {string} title
 * @property {string} product
 * @property {string} category
 * @property {'16:9' | '9:16'} aspectRatio
 * @property {ShowcaseStatus} status
 * @property {string} summary
 * @property {string} productionNotes
 * @property {string[]} componentsUsed
 * @property {string} renderCostLabel
 * @property {string | null} videoPath
 * @property {string | null} posterPath
 * @property {string | null} mediaFile
 * @property {{ width: number, height: number, fps: number, durationSec: number, codec: string, bytes: number, sha256: string } | null} verifiedMedia
 * @property {string} reproducibleCommand
 */

const MEDIA_DIR = join(APP_ROOT, 'public', 'media');
const BUILD_MANIFEST_PATH = fileURLToPath(new URL('../../dist/showcase-manifest.json', import.meta.url));

/** @type {Map<string, { mtimeMs: number, bytes: number, sha256: string }>} */
const probeCache = new Map();

/** @type {Map<string, { mediaFile: string, posterFile: string | null, posterExists: boolean, bytes: number, sha256: string }> | null | undefined} */
let buildManifestCache;

/** @param {string} filename @param {boolean} [bypassCache] */
function probeLocalMediaFile(filename, bypassCache = false) {
  const fullPath = join(MEDIA_DIR, filename);
  if (!existsSync(fullPath)) return null;
  const st = statSync(fullPath);
  if (!st.isFile() || st.size === 0) return null;
  if (!bypassCache) {
    const cached = probeCache.get(fullPath);
    if (cached && cached.mtimeMs === st.mtimeMs && cached.bytes === st.size) {
      return { fullPath, bytes: cached.bytes, sha256: cached.sha256 };
    }
  }
  const sha256 = createHash('sha256').update(readFileSync(fullPath)).digest('hex');
  probeCache.set(fullPath, { mtimeMs: st.mtimeMs, bytes: st.size, sha256 });
  return { fullPath, bytes: st.size, sha256 };
}

/**
 * Read the build-time verified showcase manifest emitted by `scripts/build.mjs` when static media
 * files are served directly by CDN and excluded from the serverless function bundle.
 */
function loadBuildVerifiedManifest() {
  if (buildManifestCache !== undefined) return buildManifestCache;
  if (!existsSync(BUILD_MANIFEST_PATH)) {
    buildManifestCache = null;
    return null;
  }
  try {
    const parsed = JSON.parse(readFileSync(BUILD_MANIFEST_PATH, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.entries)) {
      buildManifestCache = null;
      return null;
    }
    /** @type {Map<string, { mediaFile: string, posterFile: string | null, posterExists: boolean, bytes: number, sha256: string }>} */
    const map = new Map();
    for (const item of parsed.entries) {
      if (item && typeof item.id === 'string' && typeof item.sha256 === 'string' && typeof item.bytes === 'number') {
        map.set(item.id, {
          mediaFile: String(item.mediaFile ?? ''),
          posterFile: typeof item.posterFile === 'string' ? item.posterFile : null,
          posterExists: Boolean(item.posterExists),
          bytes: item.bytes,
          sha256: item.sha256,
        });
      }
    }
    buildManifestCache = map;
    return map;
  } catch {
    buildManifestCache = null;
    return null;
  }
}

/**
 * Ten-slot Showcase ledger (Issue #6 / Gate 8).
 * Rules enforced by code and tests:
 * 1. Only entries whose MP4 exists on disk and passes SHA-256 verification are published.
 * 2. Slots without a real rendered film are explicitly labeled "pending_render" (Pending real render).
 * 3. Every `componentsUsed` entry must be a canonical component ID from `skills/framino-launch/catalog.mjs`.
 * 4. Zero fabricated videos, zero fake metrics, and zero fabricated user testimonials.
 */
const RAW_SHOWCASE_SLOTS = Object.freeze([
  {
    id: 'framino-launch-16x9',
    slot: 1,
    title: 'Framino Launch Kit Overview (16:9)',
    product: 'Framino',
    category: 'Product Launch',
    aspectRatio: /** @type {'16:9'} */ ('16:9'),
    summary: 'Six-scene widescreen product film generated natively from Framino Launch Kit v0.1 with real Studio UI capture and zero paid model calls.',
    productionNotes: 'Built with launch.mjs create and rendered locally via openfilm render (24 fps, 720 frames, H.264 yuv420p). Placeholder metric clearly marked inside scene 4.',
    componentsUsed: ['brand-reveal', 'title-reveal', 'product-browser-reveal', 'metric-count', 'cta-card'],
    renderCostLabel: '$0 model API spend (native motion)',
    mediaFile: 'framino-launch-16x9.mp4',
    posterFile: 'framino-launch-16x9-poster.jpg',
    expectedMedia: {
      width: 1920,
      height: 1080,
      fps: 24,
      durationSec: 30,
      codec: 'h264',
      bytes: 1436842,
      sha256: '9180c81cc2e07589f23d873716df737488a9be480e9c317e150773cdd869e590',
    },
    reproducibleCommand: 'node skills/framino-launch/launch.mjs create ./demo-16x9 --product Framino --ratio 16:9 --screenshot landing/assets/studio-hero.webp --accent "#64836D" && (cd ./demo-16x9 && openfilm render --fps 24)',
  },
  {
    id: 'framino-vertical-9x16',
    slot: 2,
    title: 'Framino Agent Workspace Cut (9:16)',
    product: 'Framino',
    category: 'Social Vertical',
    aspectRatio: /** @type {'9:16'} */ ('9:16'),
    summary: 'Vertical 1080x1920 launch cut built from the same six-scene Launch Kit template featuring Framino Studio and live agent context.',
    productionNotes: 'Rendered from native OpenFilm motion pages in portrait 9:16 orientation via openfilm render and verified with ffprobe.',
    componentsUsed: ['brand-reveal', 'title-reveal', 'product-browser-reveal', 'metric-count', 'cta-card'],
    renderCostLabel: '$0 model API spend (native motion)',
    mediaFile: 'framino-vertical-9x16.mp4',
    posterFile: 'framino-vertical-9x16-poster.jpg',
    expectedMedia: {
      width: 1080,
      height: 1920,
      fps: 24,
      durationSec: 30,
      codec: 'h264',
      bytes: 2122268,
      sha256: '7e3b8bf8aed580da31ad88426bd25dbe872d2482f8913e3d41b84553e98489bf',
    },
    reproducibleCommand: 'node skills/framino-launch/launch.mjs create ./demo-9x16 --product Framino --ratio 9:16 --screenshot landing/assets/studio-agent.webp --accent "#34483A" && (cd ./demo-9x16 && openfilm render --fps 24)',
  },
  {
    id: 'livedrop-product-launch',
    slot: 3,
    title: 'LiveDrop Launch Film',
    product: 'LiveDrop',
    category: 'Product Launch',
    aspectRatio: /** @type {'16:9'} */ ('16:9'),
    summary: 'Five-scene 16:9 product launch film for LiveDrop showcasing real-time QR event photo walls, zero-app browser guest uploads, and host moderation.',
    productionNotes: 'Built with Framino free Launch Kit components using verified LiveDrop product copy and real Playwright homepage capture; rendered locally via openfilm render (1920x1080, 24 fps, H.264 yuv420p) and verified with ffprobe.',
    componentsUsed: ['brand-reveal', 'title-reveal', 'product-browser-reveal', 'metric-count', 'cta-card'],
    renderCostLabel: '$0 model API spend (native motion)',
    mediaFile: 'livedrop-product-launch.mp4',
    posterFile: 'livedrop-product-launch-poster.jpg',
    expectedMedia: {
      width: 1920,
      height: 1080,
      fps: 24,
      durationSec: 24,
      codec: 'h264',
      bytes: 1513164,
      sha256: '0abdfe3092ed1867731d97ba20fe8c97fa4c7e7d86fa7d02b354ee539539b69e',
    },
    reproducibleCommand: 'node apps/web/scripts/render-showcase.mjs --slots 3 --livedrop-img <livedrop-home.png> --crop-livedrop-top',
  },
  {
    id: 'sera-product-walkthrough',
    slot: 4,
    title: 'Sera Interactive Walkthrough',
    product: 'Sera',
    category: 'Product Walkthrough',
    aspectRatio: /** @type {'16:9'} */ ('16:9'),
    summary: 'Five-scene 16:9 product walkthrough for Sera covering anonymous sexual health Q&A, AI NPC conversation practice, and local STI/PrEP/PEP clinic discovery.',
    productionNotes: 'Built with Framino free Launch Kit components using verified Sera product documentation and real hero capture; rendered locally via openfilm render (1920x1080, 24 fps, H.264 yuv420p) and verified with ffprobe.',
    componentsUsed: ['brand-reveal', 'title-reveal', 'product-browser-reveal', 'metric-count', 'cta-card'],
    renderCostLabel: '$0 model API spend (native motion)',
    mediaFile: 'sera-product-walkthrough.mp4',
    posterFile: 'sera-product-walkthrough-poster.jpg',
    expectedMedia: {
      width: 1920,
      height: 1080,
      fps: 24,
      durationSec: 24,
      codec: 'h264',
      bytes: 1231770,
      sha256: '4688f1f6399e043ec0ca522278bc4f5e923a9d8078c95e5a50f924975640d9f7',
    },
    reproducibleCommand: 'node apps/web/scripts/render-showcase.mjs --slots 4 --sera-img <sera-hero.png>',
  },
  {
    id: 'promptminder-changelog-reel',
    slot: 5,
    title: 'PromptMinder Release Changelog',
    product: 'PromptMinder',
    category: 'Changelog & Release',
    aspectRatio: /** @type {'16:9'} */ ('16:9'),
    summary: 'Five-scene 16:9 monochrome release reel for PromptMinder highlighting version diffs, four-state team approval workflows, and local Agent Skill ZIP export.',
    productionNotes: 'Built with Framino free Launch Kit components using verified PromptMinder README specifications and real Retina workspace screenshot; rendered locally via openfilm render (1920x1080, 24 fps, H.264 yuv420p).',
    componentsUsed: ['brand-reveal', 'title-reveal', 'product-browser-reveal', 'metric-count', 'cta-card'],
    renderCostLabel: '$0 model API spend (native motion)',
    mediaFile: 'promptminder-changelog-reel.mp4',
    posterFile: 'promptminder-changelog-reel-poster.jpg',
    expectedMedia: {
      width: 1920,
      height: 1080,
      fps: 24,
      durationSec: 24,
      codec: 'h264',
      bytes: 1494022,
      sha256: '6d5887b11110200a05393be35df5cc94b115d010a4eb7aadd080dd7684016777',
    },
    reproducibleCommand: 'node apps/web/scripts/render-showcase.mjs --slots 5 --promptminder-img <promptminder-main.png>',
  },
  {
    id: 'tracegrid-agent-workflow',
    slot: 6,
    title: 'TraceGrid Agent Replay Launch',
    product: 'TraceGrid',
    category: 'AI Workflow',
    aspectRatio: /** @type {'16:9'} */ ('16:9'),
    summary: 'Original five-scene 16:9 developer tool launch film for TraceGrid (original showcase concept) demonstrating deterministic local coding-agent trace replay, patch diffs, and offline JSONL inspection.',
    productionNotes: 'Original Framino showcase concept built natively with the five free MIT Launch Kit components and an original Chromium-rendered workbench frame; rendered locally via openfilm render (1920x1080, 24 fps, H.264 yuv420p) and verified with ffprobe.',
    componentsUsed: ['brand-reveal', 'title-reveal', 'product-browser-reveal', 'metric-count', 'cta-card'],
    renderCostLabel: '$0 model API spend (native motion)',
    mediaFile: 'tracegrid-agent-workflow.mp4',
    posterFile: 'tracegrid-agent-workflow-poster.jpg',
    expectedMedia: {
      width: 1920,
      height: 1080,
      fps: 24,
      durationSec: 24,
      codec: 'h264',
      bytes: 1841832,
      sha256: '0289e41d4dbf82b358051f20d7fabc008e8f9ba3c83d7c64c3a3f63413318cb6',
    },
    reproducibleCommand: 'node apps/web/scripts/render-showcase.mjs --slots 6',
  },
  {
    id: 'developer-cli-launch-spot',
    slot: 7,
    title: 'Developer CLI Tool Launch',
    product: 'Framino CLI',
    category: 'Developer Tooling',
    aspectRatio: /** @type {'16:9'} */ ('16:9'),
    summary: 'Five-scene 16:9 developer launch reel demonstrating Codex and Claude Code assembling editable film.html folders via launch.mjs and openfilm render.',
    productionNotes: 'Built natively with Framino free Launch Kit components and real Studio + Agent capture (studio-agent.webp); rendered locally at 1920x1080 24 fps H.264 and verified with ffprobe.',
    componentsUsed: ['brand-reveal', 'title-reveal', 'product-browser-reveal', 'metric-count', 'cta-card'],
    renderCostLabel: '$0 model API spend (native motion)',
    mediaFile: 'developer-cli-launch-spot.mp4',
    posterFile: 'developer-cli-launch-spot-poster.jpg',
    expectedMedia: {
      width: 1920,
      height: 1080,
      fps: 24,
      durationSec: 24,
      codec: 'h264',
      bytes: 1494498,
      sha256: 'e3f0c9e5e08e4f8631d71eaac9f124c12fa5bece45832b3b912367593baf4064',
    },
    reproducibleCommand: 'node apps/web/scripts/render-showcase.mjs --slots 7',
  },
  {
    id: 'mobile-vertical-onboarding',
    slot: 8,
    title: 'Mobile Vertical Onboarding Cut',
    product: 'Framino Launch Kit',
    category: 'Social Vertical',
    aspectRatio: /** @type {'9:16'} */ ('9:16'),
    summary: 'Portrait 1080x1920 creator onboarding cut for Reels, Shorts, and X showing one brief becoming an editable dual-ratio OpenFilm cut.',
    productionNotes: 'Built natively in 9:16 portrait orientation with Framino free Launch Kit components and real Studio timeline capture; rendered locally via openfilm render and verified with ffprobe.',
    componentsUsed: ['brand-reveal', 'title-reveal', 'product-browser-reveal', 'metric-count', 'cta-card'],
    renderCostLabel: '$0 model API spend (native motion)',
    mediaFile: 'mobile-vertical-onboarding.mp4',
    posterFile: 'mobile-vertical-onboarding-poster.jpg',
    expectedMedia: {
      width: 1080,
      height: 1920,
      fps: 24,
      durationSec: 24,
      codec: 'h264',
      bytes: 1085924,
      sha256: 'b35dcdbab16d64404ab3ef8f9bba8f4d0737e16e2a0368d7c2eb6e2091866da8',
    },
    reproducibleCommand: 'node apps/web/scripts/render-showcase.mjs --slots 8',
  },
  {
    id: 'metrics-milestone-update',
    slot: 9,
    title: 'Quarterly Engineering Metrics Update',
    product: 'Framino Open Source',
    category: 'Data & Metrics',
    aspectRatio: /** @type {'16:9'} */ ('16:9'),
    summary: 'Five-scene 16:9 architecture milestone update presenting verified repository figures (30 specified components across 6 categories, 5 MIT free live modules, 5 templates).',
    productionNotes: 'Built natively with Framino free Launch Kit components using strictly verifiable repository architecture counts (zero fabricated growth figures); rendered locally at 1920x1080 24 fps H.264.',
    componentsUsed: ['brand-reveal', 'title-reveal', 'product-browser-reveal', 'metric-count', 'cta-card'],
    renderCostLabel: '$0 model API spend (native motion)',
    mediaFile: 'metrics-milestone-update.mp4',
    posterFile: 'metrics-milestone-update-poster.jpg',
    expectedMedia: {
      width: 1920,
      height: 1080,
      fps: 24,
      durationSec: 24,
      codec: 'h264',
      bytes: 1277509,
      sha256: '756e7b7e9f714a8ea356007b4448f57a4120e64b803e7989af0d0259dc18dca8',
    },
    reproducibleCommand: 'node apps/web/scripts/render-showcase.mjs --slots 9',
  },
  {
    id: 'mixed-media-byok-commercial',
    slot: 10,
    title: 'Mixed-Media BYOK Workflow Demo',
    product: 'Framino Studio + BYOK',
    category: 'Mixed Media',
    aspectRatio: /** @type {'16:9'} */ ('16:9'),
    summary: 'Native Studio + BYOK workflow demonstration showing how Framino pairs $0 local motion scenes with fail-closed, approval-gated BYOK video generation and crash-safe task ledgers.',
    productionNotes: 'Explicitly labeled native workflow demonstration rendered at $0 model API spend with real Studio workspace capture (studio-hero.webp) — no synthetic or fabricated external model clips claimed.',
    componentsUsed: ['brand-reveal', 'title-reveal', 'product-browser-reveal', 'metric-count', 'cta-card'],
    renderCostLabel: '$0 model API spend (native workflow demo)',
    mediaFile: 'mixed-media-byok-commercial.mp4',
    posterFile: 'mixed-media-byok-commercial-poster.jpg',
    expectedMedia: {
      width: 1920,
      height: 1080,
      fps: 24,
      durationSec: 24,
      codec: 'h264',
      bytes: 1471629,
      sha256: 'e344faf6c865acf5248d501b0eb9150267de275871c5929e949bbb453e99cfc3',
    },
    reproducibleCommand: 'node apps/web/scripts/render-showcase.mjs --slots 10',
  },
]);

/**
 * Resolve all 10 showcase entries, verifying local MP4 presence and SHA-256 on disk
 * (or against the build-time verified manifest when static media is CDN-hosted on serverless).
 * Never reports an entry as published if its real MP4 file is missing or tampered.
 * @param {{ verifyDiskOnly?: boolean }} [options]
 * @returns {ShowcaseEntry[]}
 */
export function getShowcaseEntries(options = {}) {
  const verifyDiskOnly = Boolean(options.verifyDiskOnly);
  const mediaDirExists = existsSync(MEDIA_DIR);
  const buildManifest = !verifyDiskOnly && !mediaDirExists ? loadBuildVerifiedManifest() : null;

  return RAW_SHOWCASE_SLOTS.map((slot) => {
    const probed = slot.mediaFile ? probeLocalMediaFile(slot.mediaFile, verifyDiskOnly) : null;
    const manifestItem = !probed && buildManifest ? buildManifest.get(slot.id) ?? null : null;
    const posterExists = slot.posterFile
      ? (probed ? existsSync(join(MEDIA_DIR, slot.posterFile)) : Boolean(manifestItem?.posterExists))
      : false;

    let isPublished = false;
    /** @type {ShowcaseEntry['verifiedMedia']} */
    let verifiedMedia = null;

    if (slot.expectedMedia) {
      const candidate = probed ?? (manifestItem && manifestItem.mediaFile === slot.mediaFile ? manifestItem : null);
      if (candidate && candidate.sha256 === slot.expectedMedia.sha256 && candidate.bytes === slot.expectedMedia.bytes) {
        isPublished = true;
        verifiedMedia = { ...slot.expectedMedia };
      }
    }

    return {
      id: slot.id,
      slot: slot.slot,
      title: slot.title,
      product: slot.product,
      category: slot.category,
      aspectRatio: slot.aspectRatio,
      status: isPublished ? 'published' : 'pending_render',
      summary: slot.summary,
      productionNotes: slot.productionNotes,
      componentsUsed: [...slot.componentsUsed],
      renderCostLabel: slot.renderCostLabel,
      videoPath: isPublished && slot.mediaFile ? `/media/${slot.mediaFile}` : null,
      posterPath: isPublished && posterExists && slot.posterFile ? `/media/${slot.posterFile}` : null,
      mediaFile: slot.mediaFile,
      verifiedMedia,
      reproducibleCommand: slot.reproducibleCommand,
    };
  });
}

/** @param {{ verifyDiskOnly?: boolean }} [options] */
export function getShowcaseSummary(options = {}) {
  const entries = getShowcaseEntries(options);
  const published = entries.filter((e) => e.status === 'published');
  const pending = entries.filter((e) => e.status === 'pending_render');
  return {
    totalSlots: entries.length,
    publishedCount: published.length,
    pendingCount: pending.length,
    published,
    pending,
    entries,
  };
}
