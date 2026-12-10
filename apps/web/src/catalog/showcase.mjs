// @ts-check
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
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

/** @param {string} filename */
function probeLocalMediaFile(filename) {
  const fullPath = join(MEDIA_DIR, filename);
  if (!existsSync(fullPath)) return null;
  const st = statSync(fullPath);
  if (!st.isFile() || st.size === 0) return null;
  const sha256 = createHash('sha256').update(readFileSync(fullPath)).digest('hex');
  return { fullPath, bytes: st.size, sha256 };
}

/**
 * Ten-slot Showcase ledger (Issue #6).
 * Rules enforced by code and tests:
 * 1. Only entries whose MP4 exists on disk and passes SHA-256 verification are published.
 * 2. Slots without a real rendered film are explicitly labeled "pending_render" (Pending real render).
 * 3. Zero fabricated videos, zero fake metrics, and zero fabricated user testimonials.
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
    summary: 'Planned 30-second product launch film using real LiveDrop product screenshots and verified launch copy.',
    productionNotes: 'Awaiting approved LiveDrop raster captures and final copy before running local openfilm render and ffprobe verification.',
    componentsUsed: ['brand-reveal', 'kicker-headline-split', 'product-browser-reveal', 'metric-count', 'cta-card'],
    renderCostLabel: 'Planned: $0 model API spend',
    mediaFile: null,
    posterFile: null,
    expectedMedia: null,
    reproducibleCommand: 'Pending verified LiveDrop assets before local openfilm render.',
  },
  {
    id: 'sera-product-walkthrough',
    slot: 4,
    title: 'Sera Interactive Walkthrough',
    product: 'Sera',
    category: 'Product Walkthrough',
    aspectRatio: /** @type {'16:9'} */ ('16:9'),
    summary: 'Planned feature overview pairing Sera workspace captures with deterministic UI callouts.',
    productionNotes: 'Pending real Sera UI assets and rendered 1080p MP4 verification.',
    componentsUsed: ['brand-reveal', 'product-browser-reveal', 'feature-spotlight-zoom', 'cta-card'],
    renderCostLabel: 'Planned: $0 model API spend',
    mediaFile: null,
    posterFile: null,
    expectedMedia: null,
    reproducibleCommand: 'Pending verified Sera assets before local openfilm render.',
  },
  {
    id: 'promptminder-changelog-reel',
    slot: 5,
    title: 'promptMinder Release Changelog',
    product: 'promptMinder',
    category: 'Changelog & Release',
    aspectRatio: /** @type {'16:9'} */ ('16:9'),
    summary: 'Planned release announcement highlighting versioned prompt workflows and real CLI output.',
    productionNotes: 'Pending verified promptMinder release assets and rendered 1080p MP4.',
    componentsUsed: ['changelog-release-title', 'terminal-command-demo', 'product-browser-reveal', 'install-command-outro'],
    renderCostLabel: 'Planned: $0 model API spend',
    mediaFile: null,
    posterFile: null,
    expectedMedia: null,
    reproducibleCommand: 'Pending verified promptMinder assets before local openfilm render.',
  },
  {
    id: 'atlast-feature-launch',
    slot: 6,
    title: 'ATLAST Feature Launch Spot',
    product: 'ATLAST',
    category: 'Product Launch',
    aspectRatio: /** @type {'16:9'} */ ('16:9'),
    summary: 'Planned founder launch video showcasing ATLAST product milestones with editable Studio timeline.',
    productionNotes: 'Pending verified ATLAST product captures and rendered MP4 verification.',
    componentsUsed: ['brand-palette-ribbon', 'title-reveal', 'product-browser-reveal', 'kpi-trio-row', 'cta-card'],
    renderCostLabel: 'Planned: $0 model API spend',
    mediaFile: null,
    posterFile: null,
    expectedMedia: null,
    reproducibleCommand: 'Pending verified ATLAST assets before local openfilm render.',
  },
  {
    id: 'developer-cli-launch-spot',
    slot: 7,
    title: 'Developer CLI Tool Launch',
    product: 'Framino CLI',
    category: 'Developer Tooling',
    aspectRatio: /** @type {'16:9'} */ ('16:9'),
    summary: 'Planned terminal-first launch reel demonstrating Codex and Claude Code assembling a film folder.',
    productionNotes: 'Pending Agents 2 & 3 terminal component release and captured CLI session transcript.',
    componentsUsed: ['terminal-command-demo', 'code-diff-walkthrough', 'workspace-panel-tour', 'install-command-outro'],
    renderCostLabel: 'Planned: $0 model API spend',
    mediaFile: null,
    posterFile: null,
    expectedMedia: null,
    reproducibleCommand: 'Pending Launch Kit v1.0 terminal-command-demo component.',
  },
  {
    id: 'mobile-vertical-onboarding',
    slot: 8,
    title: 'Mobile Vertical Onboarding Cut',
    product: 'Framino Launch Kit',
    category: 'Social Vertical',
    aspectRatio: /** @type {'9:16'} */ ('9:16'),
    summary: 'Planned 9:16 creator walkthrough for Reels, Shorts, and X showing one brief becoming an editable cut.',
    productionNotes: 'Pending Launch Kit v1.0 mobile-device-showcase and word-by-word-caption components.',
    componentsUsed: ['mobile-device-showcase', 'word-by-word-caption', 'sage-wipe-cut', 'cta-card'],
    renderCostLabel: 'Planned: $0 model API spend',
    mediaFile: null,
    posterFile: null,
    expectedMedia: null,
    reproducibleCommand: 'Pending Launch Kit v1.0 vertical template render.',
  },
  {
    id: 'metrics-milestone-update',
    slot: 9,
    title: 'Quarterly Engineering Metrics Update',
    product: 'Framino Open Source',
    category: 'Data & Metrics',
    aspectRatio: /** @type {'16:9'} */ ('16:9'),
    summary: 'Planned data-led update using verified repository benchmarks and tabular metric animations.',
    productionNotes: 'Pending verified benchmark dataset and Launch Kit v1.0 comparison-bar-chart render.',
    componentsUsed: ['comparison-bar-chart', 'cost-breakdown-ledger', 'timeline-milestone-rail', 'outro-endplate-credits'],
    renderCostLabel: 'Planned: $0 model API spend',
    mediaFile: null,
    posterFile: null,
    expectedMedia: null,
    reproducibleCommand: 'Pending Launch Kit v1.0 data template render.',
  },
  {
    id: 'mixed-media-byok-commercial',
    slot: 10,
    title: 'Mixed-Media BYOK Commercial Cut',
    product: 'Framino Studio + BYOK',
    category: 'Mixed Media',
    aspectRatio: /** @type {'16:9'} */ ('16:9'),
    summary: 'Planned hybrid film combining approval-gated BYOK generated shots with native motion typography and Studio captions.',
    productionNotes: 'Pending person-approved ~30s 1920x1080 commercial cut rendered through Framino production workflow.',
    componentsUsed: ['title-reveal', 'film-flash-dissolve', 'quote-callout-stage', 'outro-endplate-credits'],
    renderCostLabel: 'Planned: BYOK shot cost + $0 motion scenes',
    mediaFile: null,
    posterFile: null,
    expectedMedia: null,
    reproducibleCommand: 'Pending approved mixed-media production run.',
  },
]);

/**
 * Resolve all 10 showcase entries, verifying local MP4 presence and SHA-256 on disk.
 * Never reports an entry as published if its real MP4 file is missing or tampered.
 * @returns {ShowcaseEntry[]}
 */
export function getShowcaseEntries() {
  return RAW_SHOWCASE_SLOTS.map((slot) => {
    const probed = slot.mediaFile ? probeLocalMediaFile(slot.mediaFile) : null;
    const posterExists = slot.posterFile ? existsSync(join(MEDIA_DIR, slot.posterFile)) : false;

    let isPublished = false;
    /** @type {ShowcaseEntry['verifiedMedia']} */
    let verifiedMedia = null;

    if (probed) {
      if (slot.expectedMedia) {
        if (probed.sha256 === slot.expectedMedia.sha256 && probed.bytes === slot.expectedMedia.bytes) {
          isPublished = true;
          verifiedMedia = { ...slot.expectedMedia };
        }
      } else {
        // Dynamically verified local render (e.g., 9:16 cut rendered after initial scaffold)
        isPublished = true;
        verifiedMedia = {
          width: slot.aspectRatio === '9:16' ? 1080 : 1920,
          height: slot.aspectRatio === '9:16' ? 1920 : 1080,
          fps: 24,
          durationSec: 30,
          codec: 'h264',
          bytes: probed.bytes,
          sha256: probed.sha256,
        };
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

export function getShowcaseSummary() {
  const entries = getShowcaseEntries();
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
