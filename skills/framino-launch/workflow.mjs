// @ts-check
/**
 * Framino 2.0 Structured Agent Workflow Pipeline.
 *
 * Orchestrates the 11-stage production pipeline from natural-language user intent
 * without adding any standalone LLM runtime (driven directly by the user's own
 * Codex or Claude Code agent, or invoked deterministically via CLI):
 *
 *   Idea -> Brief -> Script -> Storyboard -> Scene Classification ->
 *   Component Selection -> Parameter Generation -> Asset Preparation ->
 *   Project Assembly -> Studio -> Export
 *
 * Defaults to a complete zero-paid-API promotional workflow using native OpenFilm
 * motion pages (`window.film.frame(t)`), while integrating seamlessly with the
 * Production Scene Router, Phase 2 Production Manifest (`0.2`), Project Adapter
 * (`adapter.mjs`), Asset Pipeline (`assets.mjs`), and Generation Ledger (`ledger.mjs`).
 */
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { defaultRegistryAdapter, validateComponentParams } from './registry.mjs';
import { classifyShot, planRoutes } from './router.mjs';
import {
  inspectShotLedger,
  preparePaidPlan,
  recordPlanApprovalInManifest,
  recoverProject,
  verifyPlanApproval,
} from './ledger-bridge.mjs';
import {
  MANIFEST_PATH,
  ManifestError,
  assetId,
  newManifest,
  problemsIn,
  readManifest,
  sceneId,
  shotId,
  toMs,
  writeManifest,
} from '../../packages/framino-production/src/manifest.mjs';
import {
  FILM_FILE,
  assertStable,
  filmHtml,
  readFilmAt,
  readFilmFile,
} from '../../packages/framino-production/src/film.mjs';
import { assemble, readAssembly } from '../../packages/framino-production/src/adapter.mjs';
import { validate as validateAssetFile } from '../../packages/framino-production/src/assets.mjs';
import { writeAtomic } from '../../packages/openfilm/studio/server/atomic.mjs';

export const WORKFLOW_STAGES = Object.freeze([
  'idea',
  'brief',
  'script',
  'storyboard',
  'scene-classification',
  'component-selection',
  'parameter-generation',
  'asset-preparation',
  'project-assembly',
  'studio',
  'export',
]);

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;
const ALLOWED_SCREENSHOT_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const SUPPORTED_RATIOS = Object.freeze(['16:9', '9:16']);

const isRecord = (/** @type {unknown} */ x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const clipText = (/** @type {unknown} */ value, /** @type {number} */ max = 160) => {
  const str = String(value ?? '').replace(/\s+/g, ' ').trim();
  return str.length <= max ? str : `${str.slice(0, max - 1).trimEnd()}…`;
};

/**
 * Convert arbitrary product/project name into a valid Phase 2 project_id ([a-z0-9-], 1..64 chars).
 * @param {string} input
 * @returns {string}
 */
export function slugifyProjectId(input) {
  const slug = String(input ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
    .replace(/-+$/g, '');
  return slug || 'framino-launch';
}

/** Extract a clean product name candidate from natural-language idea text. @param {string} text */
function extractProductFromIdea(text) {
  const quoted = /["']([A-Za-z0-9][A-Za-z0-9 ._-]{1,36})["']/.exec(text);
  if (quoted) return quoted[1].trim();
  const forMatch = /\bfor\s+([A-Z][A-Za-z0-9_-]*(?:\s+[A-Z][A-Za-z0-9_-]*){0,2})/.exec(text);
  if (forMatch) return forMatch[1].trim();
  return 'Framino';
}

/** Extract duration in seconds from natural-language idea text. @param {string} text */
function extractDurationFromIdea(text) {
  const match = /\b(\d{1,3})\s*(?:-?\s*seconds?|-?\s*secs?|s)\b/i.exec(text);
  if (!match) return null;
  const n = Number(match[1]);
  return Number.isFinite(n) && n >= 5 && n <= 180 ? n : null;
}

/** Extract aspect ratio hint from natural-language idea text. @param {string} text */
function extractAspectRatioFromIdea(text) {
  if (/\b9\s*:\s*16\b|\b(vertical|portrait|tiktok|reels?|shorts?)\b/i.test(text)) return '9:16';
  if (/\b16\s*:\s*9\b|\b(landscape|widescreen|youtube|web)\b/i.test(text)) return '16:9';
  return null;
}

/** Extract target platform from natural-language idea text. @param {string} text @param {string} ratio */
function extractPlatformFromIdea(text, ratio) {
  const lower = text.toLowerCase();
  if (/\btiktok\b/.test(lower)) return 'tiktok';
  if (/\breels?\b|\binstagram\b/.test(lower)) return 'instagram-reels';
  if (/\bshorts?\b/.test(lower)) return 'youtube-shorts';
  if (/\bproduct\s*hunt\b/.test(lower)) return 'product-hunt';
  if (/\blinkedin\b/.test(lower)) return 'linkedin';
  if (/\byoutube\b/.test(lower)) return 'youtube';
  return ratio === '9:16' ? 'youtube-shorts' : 'youtube';
}

/** Extract target audience from natural-language idea text. @param {string} text */
function extractAudienceFromIdea(text) {
  const match = /\b(?:targeting|aimed at|built for)\s+([^,.;\n]{3,60})/i.exec(text);
  if (match) return clipText(match[1], 80);
  if (/\b(developer|engineer|coder|dev)s?\b/i.test(text)) return 'developers and technical teams';
  if (/\b(founder|startup|indie)s?\b/i.test(text)) return 'founders and independent builders';
  if (/\b(creator|filmmaker|designer)s?\b/i.test(text)) return 'creators and designers';
  return 'founders and product teams';
}

/* -------------------------------------------------------------------------- */
/* Stages 1 & 2: Idea -> Brief                                                */
/* -------------------------------------------------------------------------- */

/**
 * Stage 1 & 2: Convert natural-language user intent into a normalized production Brief.
 * Pure and deterministic — no external LLM runtime required.
 *
 * @param {string | Record<string, any>} ideaInput
 * @param {{
 *   projectId?: string,
 *   product?: string,
 *   title?: string,
 *   audience?: string,
 *   platform?: string,
 *   aspectRatio?: string,
 *   durationSec?: number,
 *   language?: string,
 *   style?: string,
 *   accentColor?: string,
 *   background?: string,
 *   screenshot?: string,
 *   headline?: string,
 *   tagline?: string,
 *   ctaAction?: string,
 *   verifiedMetric?: { value: number, unit?: string, title?: string, subtitle?: string } | null,
 *   budgetCents?: number,
 *   limits?: { max_generated_seconds?: number, max_takes_per_shot?: number },
 * }} [options]
 */
export function ideaToBrief(ideaInput, options = {}) {
  const raw = typeof ideaInput === 'string'
    ? { idea: ideaInput.trim() }
    : (isRecord(ideaInput) ? ideaInput : null);
  if (!raw) throw new TypeError('Expected an idea string or brief object');

  const idea = String(raw.idea ?? options.headline ?? '').trim();
  if (!idea) throw new TypeError('A non-empty idea description is required');

  const missingFields = [];
  const explicitProduct = options.product ?? raw.product;
  const product = clipText(explicitProduct || extractProductFromIdea(idea), 60);
  if (!explicitProduct) missingFields.push('product');

  const explicitRatio = options.aspectRatio ?? raw.aspectRatio ?? raw.aspect_ratio;
  const aspect_ratio = explicitRatio ?? extractAspectRatioFromIdea(idea) ?? '16:9';
  if (!SUPPORTED_RATIOS.includes(aspect_ratio)) {
    throw new RangeError(`Unsupported aspectRatio "${aspect_ratio}". Supported: ${SUPPORTED_RATIOS.join(', ')}`);
  }
  if (!explicitRatio) missingFields.push('aspect_ratio');

  const explicitDuration = options.durationSec ?? raw.durationSec ?? raw.duration_sec;
  const duration_sec = explicitDuration !== undefined
    ? Number(explicitDuration)
    : (extractDurationFromIdea(idea) ?? 30);
  if (!Number.isFinite(duration_sec) || duration_sec < 3 || duration_sec > 300) {
    throw new RangeError('Brief duration_sec must be between 3 and 300 seconds');
  }

  const accentColor = options.accentColor ?? raw.accentColor ?? '#64836D';
  const background = options.background ?? raw.background ?? '#F5F7F1';
  if (!HEX_COLOR_RE.test(accentColor)) throw new TypeError(`Invalid accentColor hex: ${accentColor}`);
  if (!HEX_COLOR_RE.test(background)) throw new TypeError(`Invalid background hex: ${background}`);

  const budgetCents = options.budgetCents ?? raw.budgetCents ?? 0;
  if (!Number.isInteger(budgetCents) || budgetCents < 0) {
    throw new TypeError('budgetCents must be a non-negative integer USD cents amount');
  }

  const verifiedMetric = options.verifiedMetric ?? raw.verifiedMetric ?? null;
  if (verifiedMetric !== null) {
    if (!isRecord(verifiedMetric) || !Number.isFinite(verifiedMetric.value)) {
      throw new TypeError('verifiedMetric must be an object with a finite numeric value');
    }
  } else {
    missingFields.push('verifiedMetric');
  }

  const screenshot = options.screenshot ?? raw.screenshot ?? '';
  if (screenshot && typeof screenshot !== 'string') {
    throw new TypeError('screenshot must be a local file path string');
  }
  if (!screenshot) missingFields.push('screenshot');

  const platform = options.platform ?? raw.platform ?? extractPlatformFromIdea(idea, aspect_ratio);
  const audience = options.audience ?? raw.audience ?? extractAudienceFromIdea(idea);
  const language = options.language ?? raw.language ?? 'en';
  const style = options.style ?? raw.style ?? 'clean editorial motion graphics';
  const project_id = slugifyProjectId(options.projectId ?? raw.project_id ?? raw.projectId ?? `${product}-launch`);
  const title = clipText(options.title ?? raw.title ?? `${product} Launch Film`, 100);
  const video = aspect_ratio === '9:16'
    ? { width: 1080, height: 1920, fps: 30 }
    : { width: 1920, height: 1080, fps: 30 };

  return {
    stage: 'brief',
    project_id,
    title,
    product,
    idea,
    audience,
    platform,
    language,
    duration_sec: toMs(duration_sec),
    aspect_ratio,
    style,
    video,
    brand: {
      accentColor,
      background,
      initials: clipText(product.replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase() || 'FR', 4),
    },
    screenshot,
    headline: clipText(options.headline ?? raw.headline ?? `Meet ${product}.`, 120),
    tagline: clipText(options.tagline ?? raw.tagline ?? idea, 140),
    ctaAction: clipText(options.ctaAction ?? raw.ctaAction ?? `Try ${product}`, 60),
    verifiedMetric: verifiedMetric
      ? {
        value: verifiedMetric.value,
        unit: clipText(verifiedMetric.unit ?? '%', 16),
        title: clipText(verifiedMetric.title ?? 'Verified impact.', 120),
        subtitle: clipText(verifiedMetric.subtitle ?? `Verified metric for ${product}.`, 140),
        isPlaceholder: false,
      }
      : {
        value: 100,
        unit: '%',
        title: 'Made for creative control.',
        subtitle: 'Demo metric: replace with your verified data.',
        isPlaceholder: true,
      },
    budgetCents,
    limits: {
      max_generated_seconds: options.limits?.max_generated_seconds ?? raw.limits?.max_generated_seconds ?? 45,
      max_takes_per_shot: options.limits?.max_takes_per_shot ?? raw.limits?.max_takes_per_shot ?? 3,
    },
    missingFields,
  };
}

/* -------------------------------------------------------------------------- */
/* Stage 3: Brief -> Script                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Distribute a target total duration across weighted beats with millisecond precision.
 * @param {number[]} weights
 * @param {number} totalDurationSec
 */
function allocateDurations(weights, totalDurationSec) {
  if (!weights.length) return [];
  const sum = weights.reduce((a, b) => a + b, 0);
  const targetMs = Math.round(totalDurationSec * 1000);
  const floorMs = 500;
  const raw = weights.map((w) => Math.max(floorMs, Math.round((w / sum) * targetMs)));
  let drift = raw.reduce((a, b) => a + b, 0) - targetMs;
  if (drift > 0) {
    for (let i = raw.length - 1; i >= 0 && drift > 0; i--) {
      const room = raw[i] - floorMs;
      if (room <= 0) continue;
      const take = Math.min(room, drift);
      raw[i] -= take;
      drift -= take;
    }
  } else if (drift < 0) {
    raw[raw.length - 1] += -drift;
  }
  return raw.map((ms) => ms / 1000);
}

/**
 * Render `production/script.md` from a structured script.
 * @param {ReturnType<typeof ideaToBrief>} brief
 * @param {any[]} scenes
 */
function formatScriptMarkdown(brief, scenes) {
  const lines = [
    `# ${brief.title} — Script`,
    '',
    `- **Project ID:** \`${brief.project_id}\``,
    `- **Product:** ${brief.product}`,
    `- **Audience:** ${brief.audience}`,
    `- **Platform / Ratio:** ${brief.platform} (${brief.aspect_ratio})`,
    `- **Target Duration:** ${brief.duration_sec}s`,
    `- **Budget Cap:** ${brief.budgetCents} cents ($${(brief.budgetCents / 100).toFixed(2)})`,
    '',
  ];
  for (const scene of scenes) {
    lines.push(`## ${scene.scene_id} — ${scene.title} (${scene.duration_sec}s)`);
    lines.push('');
    lines.push(`- **Goal:** ${scene.goal}`);
    lines.push(`- **On-screen headline:** ${scene.headline}`);
    if (scene.subtitle) lines.push(`- **On-screen subtitle:** ${scene.subtitle}`);
    if (scene.voiceover) lines.push(`- **Voiceover:** ${scene.voiceover}`);
    lines.push('');
  }
  return `${lines.join('\n')}\n`;
}

/**
 * Stage 3: Build a structured script from the Brief (or normalize custom beats authored
 * by Codex / Claude Code).
 *
 * @param {ReturnType<typeof ideaToBrief>} brief
 * @param {{ customBeats?: Record<string, any>[] | null }} [options]
 */
export function briefToScript(brief, { customBeats = null } = {}) {
  const defaultWeights = [4, 5, 8, 4, 5, 4];
  const durations = allocateDurations(defaultWeights, brief.duration_sec);

  /** @type {Record<string, any>[]} */
  const rawBeats = Array.isArray(customBeats) && customBeats.length > 0
    ? customBeats
    : [
      {
        title: 'Brand Opening',
        sceneHint: 'brand-logo',
        goal: `Introduce ${brief.product} with a crisp geometric brand reveal`,
        headline: brief.product,
        subtitle: `Built for ${brief.audience}.`,
        voiceover: `Meet ${brief.product}, built for ${brief.audience}.`,
        duration_sec: durations[0],
        componentId: 'brand-reveal',
        props: { initials: brief.brand.initials },
      },
      {
        title: 'Core Promise',
        sceneHint: 'title-card',
        goal: 'State the core value proposition clearly',
        headline: brief.headline,
        subtitle: brief.tagline,
        voiceover: brief.tagline,
        duration_sec: durations[1],
        componentId: 'title-reveal',
      },
      {
        title: 'Product Walkthrough',
        sceneHint: 'product-ui',
        goal: `Show ${brief.product} in an editable browser frame`,
        headline: 'Your workflow, in one place.',
        subtitle: brief.screenshot ? `${brief.product} live view.` : `${brief.product} interface preview.`,
        voiceover: `See how ${brief.product} brings the entire workflow into one place.`,
        duration_sec: durations[2],
        componentId: 'product-browser-reveal',
        props: { label: brief.product },
      },
      {
        title: 'Proof & Metric',
        sceneHint: 'metric-kpi',
        goal: 'Highlight a clear quantitative outcome (explicitly flagged when placeholder)',
        headline: brief.verifiedMetric.title,
        subtitle: brief.verifiedMetric.subtitle,
        voiceover: brief.verifiedMetric.isPlaceholder
          ? 'Designed for full creative control from first draft to final cut.'
          : `${brief.verifiedMetric.value}${brief.verifiedMetric.unit} — ${brief.verifiedMetric.subtitle}`,
        duration_sec: durations[3],
        componentId: 'metric-count',
        props: { value: brief.verifiedMetric.value, unit: brief.verifiedMetric.unit },
      },
      {
        title: 'Editorial Control',
        sceneHint: 'title-card',
        goal: 'Reinforce editability and repeatability',
        headline: 'Create freely.',
        subtitle: 'Keep every scene, caption, and asset editable.',
        voiceover: 'Keep every scene, caption, and asset editable in Studio.',
        duration_sec: durations[4],
        componentId: 'title-reveal',
      },
      {
        title: 'Call to Action',
        sceneHint: 'cta-ending',
        goal: 'Close with a clear next step',
        headline: `Get started with ${brief.product}`,
        subtitle: 'Make something worth sharing.',
        voiceover: `Get started with ${brief.product} today.`,
        duration_sec: durations[5],
        componentId: 'cta-card',
        props: { action: brief.ctaAction },
      },
    ];

  const scenes = rawBeats.map((beat, idx) => {
    const dur = beat.duration_sec !== undefined ? toMs(Number(beat.duration_sec)) : toMs(brief.duration_sec / rawBeats.length);
    if (!Number.isFinite(dur) || dur < 0.5 || dur > 120) {
      throw new RangeError(`Beat ${idx + 1} duration_sec must be between 0.5 and 120 seconds`);
    }
    return {
      scene_id: beat.scene_id ?? sceneId(idx + 1),
      order: idx + 1,
      title: clipText(beat.title ?? `Scene ${idx + 1}`, 80),
      sceneHint: beat.sceneHint ?? beat.sceneType ?? null,
      goal: clipText(beat.goal ?? beat.visual_description ?? `Present ${brief.product}`, 160),
      headline: clipText(beat.headline ?? beat.title ?? brief.product, 160),
      subtitle: clipText(beat.subtitle ?? '', 160),
      voiceover: clipText(beat.voiceover ?? beat.subtitle ?? beat.headline ?? '', 240),
      duration_sec: dur,
      componentId: beat.componentId ?? null,
      props: isRecord(beat.props) ? { ...beat.props } : {},
      existingAsset: beat.existingAsset ?? null,
      requiresGenerative: beat.requiresGenerative === true,
      generativeOptional: beat.generativeOptional === true,
      fallbackComponentId: beat.fallbackComponentId ?? null,
      estimatedCents: beat.estimatedCents,
      provider: beat.provider ?? null,
      model: beat.model ?? null,
      override: beat.override ?? null,
      visual_description: beat.visual_description ?? null,
      generation_prompt: beat.generation_prompt ?? null,
    };
  });

  const totalDurationSec = toMs(scenes.reduce((acc, s) => acc + s.duration_sec, 0));
  return {
    stage: 'script',
    title: brief.title,
    totalDurationSec,
    scenes,
    markdown: formatScriptMarkdown(brief, scenes),
  };
}

/* -------------------------------------------------------------------------- */
/* Stage 4: Script -> Storyboard                                              */
/* -------------------------------------------------------------------------- */

/**
 * Render `production/storyboard.md` from storyboard shots.
 * @param {ReturnType<typeof ideaToBrief>} brief
 * @param {any[]} shots
 * @param {any[] | null} [routes]
 */
export function formatStoryboardMarkdown(brief, shots, routes = null) {
  const routeByShot = new Map((routes ?? []).map((r) => [r.shot_id, r]));
  const lines = [
    `# ${brief.title} — Storyboard`,
    '',
    `- **Project ID:** \`${brief.project_id}\``,
    `- **Aspect Ratio:** ${brief.aspect_ratio} (${brief.video.width}x${brief.video.height} @ ${brief.video.fps}fps)`,
    `- **Shots:** ${shots.length}`,
    '',
  ];
  for (const shot of shots) {
    const r = routeByShot.get(shot.shot_id);
    lines.push(`## ${shot.shot_id} (${shot.scene_id}) — ${shot.duration_sec}s`);
    lines.push('');
    lines.push(`- **Visual:** ${shot.visual_description}`);
    lines.push(`- **Composition:** ${shot.composition} · **Camera:** ${shot.camera_movement} (${shot.camera_angle}) · **Lighting:** ${shot.lighting}`);
    lines.push(`- **Prompt / Spec:** ${shot.generation_prompt}`);
    if (shot.subtitle) lines.push(`- **Subtitle:** ${shot.subtitle}`);
    if (r) {
      const target = r.route === 'motion'
        ? `motion (${r.componentId}@${r.version})`
        : r.route === 'reuse'
          ? `reuse (${r.asset_id})`
          : r.route;
      lines.push(`- **Route:** ${target} · **Reason:** \`${r.reason}\` · **Cost:** ${r.estimatedCents === null ? 'unknown' : `${r.estimatedCents} cents`}`);
    }
    lines.push('');
  }
  return `${lines.join('\n')}\n`;
}

/**
 * Stage 4: Convert structured Script into Phase-2-compliant Storyboard scenes and shots.
 *
 * @param {ReturnType<typeof ideaToBrief>} brief
 * @param {ReturnType<typeof briefToScript>} script
 */
export function scriptToStoryboard(brief, script) {
  /** @type {{ scene_id: string, title: string, shots: string[] }[]} */
  const scenes = [];
  /** @type {Record<string, any>[]} */
  const shots = [];

  script.scenes.forEach((beat, index) => {
    const sid = shotId(index + 1);
    const scId = beat.scene_id ?? sceneId(index + 1);
    scenes.push({ scene_id: scId, title: beat.title, shots: [sid] });

    const visualDescription = beat.visual_description
      ?? `${beat.title}: ${beat.headline}${beat.subtitle ? ` — ${beat.subtitle}` : ''}`;
    const generationPrompt = beat.generation_prompt
      ?? `${brief.style}; ${visualDescription}; aspect ${brief.aspect_ratio}; accent ${brief.brand.accentColor}`;

    shots.push({
      shot_id: sid,
      scene_id: scId,
      order: index + 1,
      duration_sec: beat.duration_sec,
      visual_description: clipText(visualDescription, 220),
      camera_movement: beat.requiresGenerative ? 'cinematic dolly' : 'clean editorial ease',
      camera_angle: 'eye level',
      lighting: 'balanced studio light',
      composition: 'centered editorial grid',
      generation_prompt: clipText(generationPrompt, 280),
      reference_assets: [],
      voiceover: beat.voiceover ?? '',
      subtitle: beat.subtitle || beat.headline,
      aspect_ratio: brief.aspect_ratio,
      status: 'planned',
      takes: [],
      selected_take: null,
      // Workflow & routing hints
      sceneHint: beat.sceneHint,
      headline: beat.headline,
      copySubtitle: beat.subtitle,
      componentId: beat.componentId,
      props: beat.props,
      existingAsset: beat.existingAsset,
      requiresGenerative: beat.requiresGenerative,
      generativeOptional: beat.generativeOptional,
      fallbackComponentId: beat.fallbackComponentId,
      estimatedCents: beat.estimatedCents,
      provider: beat.provider,
      model: beat.model,
      override: beat.override,
    });
  });

  const totalDurationSec = toMs(shots.reduce((acc, s) => acc + s.duration_sec, 0));
  return {
    stage: 'storyboard',
    scenes,
    shots,
    totalDurationSec,
    markdown: formatStoryboardMarkdown(brief, shots),
  };
}

/* -------------------------------------------------------------------------- */
/* Stage 5: Storyboard -> Scene Classification                                */
/* -------------------------------------------------------------------------- */

/**
 * Stage 5: Classify every storyboard shot to determine motion suitability and candidate component.
 * @param {ReturnType<typeof scriptToStoryboard>} storyboard
 */
export function classifyStoryboard(storyboard) {
  const items = storyboard.shots.map((shot) => ({
    shot_id: shot.shot_id,
    scene_id: shot.scene_id,
    ...classifyShot({
      ...shot,
      sceneType: shot.sceneHint ?? undefined,
    }),
  }));
  return {
    stage: 'scene-classification',
    items,
  };
}

/* -------------------------------------------------------------------------- */
/* Stages 6 & 7: Component Selection, Routing & Parameter Generation          */
/* -------------------------------------------------------------------------- */

/**
 * Generate typed motion props for a selected component from brief + shot copy.
 * @param {string} componentId
 * @param {Record<string, any>} shot
 * @param {ReturnType<typeof ideaToBrief>} brief
 * @param {string} projectScreenshotRel
 */
function buildMotionProps(componentId, shot, brief, projectScreenshotRel) {
  /** @type {Record<string, any>} */
  const base = {
    title: clipText(shot.headline ?? brief.product, 160),
    subtitle: clipText(shot.copySubtitle ?? shot.subtitle ?? '', 160),
    background: brief.brand.background,
    accentColor: brief.brand.accentColor,
  };
  if (componentId === 'metric-count') {
    base.value = shot.props?.value ?? brief.verifiedMetric.value;
    base.unit = clipText(shot.props?.unit ?? brief.verifiedMetric.unit, 16);
  } else if (componentId === 'product-browser-reveal') {
    base.label = clipText(shot.props?.label ?? brief.product, 160);
    base.screenshot = shot.props?.screenshot ?? projectScreenshotRel ?? '';
  } else if (componentId === 'brand-reveal') {
    base.initials = clipText(shot.props?.initials ?? brief.brand.initials, 4);
  } else if (componentId === 'cta-card') {
    base.action = clipText(shot.props?.action ?? brief.ctaAction, 160);
  }
  return { ...base, ...(isRecord(shot.props) ? shot.props : {}) };
}

/**
 * Stages 6 & 7: Run Scene Router, select components, generate and strictly validate
 * motion parameters, and calculate full budget estimates.
 *
 * @param {ReturnType<typeof ideaToBrief>} brief
 * @param {ReturnType<typeof scriptToStoryboard>} storyboard
 * @param {ReturnType<typeof classifyStoryboard>} classification
 * @param {{
 *   budgetCents?: number,
 *   approved?: boolean,
 *   approval?: Record<string, any> | null,
 *   manifest?: Record<string, any> | null,
 *   overrides?: Record<string, any> | null,
 *   adapter?: ReturnType<typeof import('./registry.mjs').createRegistryAdapter>,
 * }} [options]
 */
export function selectComponentsAndParams(brief, storyboard, classification, {
  budgetCents = brief.budgetCents,
  approved = false,
  approval = null,
  manifest = null,
  overrides = null,
  adapter = defaultRegistryAdapter,
} = {}) {
  const classByShot = new Map(classification.items.map((c) => [c.shot_id, c]));
  const screenshotExt = brief.screenshot ? extname(brief.screenshot).toLowerCase() : '';
  const projectScreenshotRel = brief.screenshot && ALLOWED_SCREENSHOT_EXTS.has(screenshotExt)
    ? `assets/product${screenshotExt}`
    : '';

  // Build router inputs with generated candidate motion props so strict param validation can run during routing
  const routableShots = storyboard.shots.map((shot) => {
    const cls = classByShot.get(shot.shot_id);
    const override = isRecord(overrides) ? overrides[shot.shot_id] : null;
    const candidateComponentId = override?.componentId
      ?? shot.componentId
      ?? (cls?.motionSuitable ? cls.suggestedComponentId : null);
    const generatedProps = candidateComponentId
      ? buildMotionProps(candidateComponentId, shot, brief, projectScreenshotRel)
      : undefined;

    return {
      shot_id: shot.shot_id,
      scene_id: shot.scene_id,
      duration_sec: shot.duration_sec,
      aspect_ratio: shot.aspect_ratio,
      visual_description: shot.visual_description,
      generation_prompt: shot.generation_prompt,
      sceneType: shot.sceneHint ?? cls?.sceneType,
      existingAsset: shot.existingAsset,
      componentId: shot.componentId ?? undefined,
      props: generatedProps,
      requiresGenerative: shot.requiresGenerative,
      generativeOptional: shot.generativeOptional,
      fallbackComponentId: shot.fallbackComponentId ?? undefined,
      estimatedCents: shot.estimatedCents,
      provider: shot.provider ?? undefined,
      model: shot.model ?? undefined,
      override: shot.override ?? undefined,
    };
  });

  const routePlan = planRoutes(routableShots, {
    budgetCents,
    approved,
    approval,
    manifest,
    overrides,
    autoSelectMotion: true,
    strictMotionParams: true,
    adapter,
  });

  /** @type {Record<string, any>[]} */
  const selections = [];
  /** @type {Record<string, any>[]} */
  const generatedScenes = [];
  /** @type {{ shot_id: string, errors: any[] }[]} */
  const parameterErrors = [];

  const shotById = new Map(storyboard.shots.map((s) => [s.shot_id, s]));
  for (const route of routePlan.routes) {
    const shot = shotById.get(route.shot_id);
    if (route.route === 'motion' && route.componentId) {
      const rawProps = buildMotionProps(route.componentId, shot, brief, projectScreenshotRel);
      const validated = validateComponentParams({
        id: route.componentId,
        duration: shot.duration_sec,
        aspectRatio: shot.aspect_ratio,
        props: rawProps,
      }, { adapter });
      if (!validated.ok) {
        parameterErrors.push({ shot_id: route.shot_id, errors: validated.errors });
      } else {
        generatedScenes.push({
          shot_id: route.shot_id,
          scene_id: shot.scene_id,
          scene: validated.scene,
        });
      }
      selections.push({
        shot_id: route.shot_id,
        route: 'motion',
        componentId: route.componentId,
        version: route.version,
        valid: validated.ok,
        props: validated.ok ? validated.scene?.props : rawProps,
        errors: validated.errors,
      });
    } else {
      // A blocked route whose block is a parameter or registry error is a validation
      // failure, not a paid shot waiting on approval. Leaving it out of parameterErrors
      // let the workflow report ok and go on to assemble.
      const routeErrors = route.validationErrors ?? [];
      const paidPreview = route.reason === 'approval-required'
        || route.reason === 'manifest-approval-required'
        || route.reason === 'approval-budget-exceeded'
        || route.reason === 'approval-plan-mismatch'
        || route.reason === 'provider-confirmation-required';
      if (routeErrors.length && !paidPreview) {
        parameterErrors.push({ shot_id: route.shot_id, errors: routeErrors });
      }
      selections.push({
        shot_id: route.shot_id,
        route: route.route,
        asset_id: route.asset_id ?? null,
        componentId: null,
        reason: route.reason,
        valid: route.route !== 'blocked',
        errors: routeErrors,
      });
    }
  }

  const budgetEstimate = {
    budgetCents: routePlan.budgetCents,
    totalEstimatedCents: routePlan.totalEstimatedCents,
    reservedCents: routePlan.reservedCents,
    remainingBudgetCents: routePlan.remainingBudgetCents,
    overBudgetCents: routePlan.overBudgetCents,
    currency: 'USD',
    zeroPaidApiReady: routePlan.summary.zeroPaidApiReady,
    perShot: routePlan.routes.map((r) => ({
      shot_id: r.shot_id,
      route: r.route,
      reason: r.reason,
      estimatedCents: r.estimatedCents,
      budgetSharePct: r.budgetSharePct,
      requiresApproval: r.requiresApproval,
    })),
  };

  return {
    stage: 'parameter-generation',
    ok: parameterErrors.length === 0,
    routePlan,
    selections,
    generatedScenes,
    parameterErrors,
    budgetEstimate,
    projectScreenshotRel,
    storyboardMarkdown: formatStoryboardMarkdown(brief, storyboard.shots, routePlan.routes),
  };
}

/* -------------------------------------------------------------------------- */
/* Stages 8, 9, 10, 11: Asset Prep -> Project Assembly -> Studio -> Export    */
/* -------------------------------------------------------------------------- */

/**
 * Build a clean Phase-2-valid manifest object from workflow stages.
 * @param {ReturnType<typeof ideaToBrief>} brief
 * @param {ReturnType<typeof scriptToStoryboard>} storyboard
 * @param {ReturnType<typeof selectComponentsAndParams>} selection
 * @param {{ now?: string }} [options]
 */
function buildInitialManifest(brief, storyboard, selection, { now = new Date().toISOString() } = {}) {
  const m = newManifest({ project_id: brief.project_id, title: brief.title, now });
  m.brief = {
    idea: brief.idea,
    audience: brief.audience,
    platform: brief.platform,
    language: brief.language,
    duration_sec: brief.duration_sec,
    aspect_ratio: brief.aspect_ratio,
    style: brief.style,
    limits: { ...brief.limits },
  };
  m.video = { ...brief.video };
  m.scenes = storyboard.scenes.map((s) => ({ scene_id: s.scene_id, title: s.title, shots: [...s.shots] }));
  m.shots = storyboard.shots.map((s) => ({
    shot_id: s.shot_id,
    scene_id: s.scene_id,
    order: s.order,
    duration_sec: s.duration_sec,
    visual_description: s.visual_description,
    camera_movement: s.camera_movement,
    camera_angle: s.camera_angle,
    lighting: s.lighting,
    composition: s.composition,
    generation_prompt: s.generation_prompt,
    reference_assets: [...(s.reference_assets ?? [])],
    voiceover: s.voiceover,
    subtitle: s.subtitle,
    aspect_ratio: s.aspect_ratio,
    status: 'planned',
    takes: [],
    selected_take: null,
  }));
  m.captions = { path: 'captions/film.vtt', language: brief.language };
  // Extension metadata permitted by Integration Contract §4.2
  /** @type {any} */ (m).routing = {
    plan_hash: selection.routePlan.planHash,
    budget_cents: selection.routePlan.budgetCents,
    reserved_cents: selection.routePlan.reservedCents,
    remaining_budget_cents: selection.routePlan.remainingBudgetCents,
    approved: selection.routePlan.approved,
    approval_status: selection.routePlan.approvalStatus,
    summary: selection.routePlan.summary,
  };
  return m;
}

/**
 * Stage 10 & 11: Return compatible `openfilm` Studio and Export commands for a project folder.
 * Never claims render succeeded — these are the exact commands to open, inspect, render, and probe.
 * @param {string} root
 * @param {string} projectId
 */
function shellQuote(value) {
  return `'${String(value).split("'").join("'\\''")}'`;
}

export function studioAndExportPlan(root, projectId) {
  const folder = resolve(root);
  const expectedMp4 = join(folder, `${basename(folder)}.mp4`);
  return {
    stage: 'studio-and-export',
    studio: {
      command: `openfilm open ${shellQuote(folder)}`,
      note: 'Open in native Framino Studio to preview, tweak motion/timing, or edit captions.',
    },
    inspect: {
      command: 'openfilm look',
      cwd: folder,
      note: 'Generate contact sheet and verify deterministic frame rendering.',
    },
    export: {
      command: 'openfilm render',
      cwd: folder,
      expectedOutput: expectedMp4,
      verifyCommand: `ffprobe -v error -show_format -show_streams ${shellQuote(expectedMp4)}`,
      note: 'Render local MP4 with native OpenFilm renderer; verify streams with ffprobe.',
    },
    projectId,
  };
}

/**
 * Stages 8 & 9: Prepare local assets/pages and assemble a complete OpenFilm + Phase 2 project.
 *
 * Safety guarantees:
 *   - Refuses to overwrite an existing project directory (`EEXIST`).
 *   - Writes `film.html` ONLY via Phase 2 `adapter.mjs` / `film-doc.mjs` (`assertStable`).
 *   - Never invokes paid providers or fakes AI video outputs.
 *   - When `dryRun: true`, performs zero filesystem writes and returns the complete execution preview.
 *
 * @param {string | null} targetDir
 * @param {{
 *   brief: ReturnType<typeof ideaToBrief>,
 *   script: ReturnType<typeof briefToScript>,
 *   storyboard: ReturnType<typeof scriptToStoryboard>,
 *   classification: ReturnType<typeof classifyStoryboard>,
 *   selection: ReturnType<typeof selectComponentsAndParams>,
 * }} plan
 * @param {{
 *   dryRun?: boolean,
 *   fade?: number,
 *   approval?: Record<string, any> | null,
 *   adapter?: ReturnType<typeof import('./registry.mjs').createRegistryAdapter>,
 *   now?: string,
 * }} [options]
 */
export async function assembleWorkflowProject(targetDir, plan, {
  dryRun = false,
  fade = 0,
  approval = null,
  adapter = defaultRegistryAdapter,
  now = new Date().toISOString(),
} = {}) {
  const { brief, script, storyboard, selection } = plan;
  if (!selection.ok) {
    throw new Error(`Cannot assemble project with invalid motion parameters: ${JSON.stringify(selection.parameterErrors)}`);
  }

  // Validate optional local screenshot before touching disk
  let screenshotSource = null;
  let screenshotRel = '';
  if (brief.screenshot) {
    const ext = extname(brief.screenshot).toLowerCase();
    if (!ALLOWED_SCREENSHOT_EXTS.has(ext)) {
      throw new Error('Screenshot must be a local PNG, JPEG or WebP file');
    }
    let st;
    try {
      st = await stat(brief.screenshot);
    } catch {
      throw new Error(`Screenshot file does not exist: ${brief.screenshot}`);
    }
    if (!st.isFile()) throw new Error('Screenshot must be a local PNG, JPEG or WebP file');
    screenshotSource = resolve(brief.screenshot);
    screenshotRel = `assets/product${ext}`;
  }

  const assetPrepActions = selection.routePlan.routes.map((route) => {
    if (route.route === 'motion') {
      return {
        shot_id: route.shot_id,
        action: 'render-motion-page',
        targetPath: `scenes/${route.shot_id}.html`,
        componentId: route.componentId,
        version: route.version,
        origin: 'agent-code',
        estimatedCents: 0,
      };
    }
    if (route.route === 'reuse') {
      return {
        shot_id: route.shot_id,
        action: 'reuse-existing-asset',
        asset_id: route.asset_id,
        estimatedCents: 0,
      };
    }
    return {
      shot_id: route.shot_id,
      action: route.route === 'ai-video' ? 'pending-paid-generation' : 'blocked',
      reason: route.reason,
      estimatedCents: route.estimatedCents,
      requiresApproval: route.requiresApproval,
    };
  });

  const root = targetDir ? resolve(targetDir) : null;
  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      root,
      project_id: brief.project_id,
      assetPreparation: {
        stage: 'asset-preparation',
        screenshot: screenshotRel || null,
        actions: assetPrepActions,
      },
      assembly: {
        stage: 'project-assembly',
        wouldWrite: [
          'film.html',
          'production/manifest.json',
          'production/script.md',
          'production/storyboard.md',
          'production/route-plan.json',
          'production/launch-plan.json',
          ...assetPrepActions.filter((a) => a.targetPath).map((a) => a.targetPath),
        ],
        zeroPaidApiReady: selection.routePlan.summary.zeroPaidApiReady,
        estimatedCents: selection.routePlan.reservedCents,
      },
      studioAndExport: root ? studioAndExportPlan(root, brief.project_id) : null,
    };
  }

  if (approval) {
    const approvalCheck = verifyPlanApproval(selection.routePlan, approval, null, { requireProviderConfirmation: false });
    if (!approvalCheck.ok) {
      throw new Error(`${approvalCheck.code}: ${approvalCheck.reason}`);
    }
  }

  if (!root) throw new Error('A new project directory is required when dryRun is false');
  for (const route of selection.routePlan.routes) {
    if (route.route !== 'reuse') continue;
    const existing = storyboard.shots.find((s) => s.shot_id === route.shot_id)?.existingAsset;
    if (!isRecord(existing) || typeof existing.path !== 'string' || !existing.path.trim()) {
      throw new Error(`Reused asset for ${route.shot_id} has no source path; the shot stays out of the project until the file is named.`);
    }
  }
  // Refuse overwriting an existing project folder (EEXIST)
  await mkdir(root);
  await mkdir(join(root, 'scenes'));
  await mkdir(join(root, 'assets'));
  await mkdir(join(root, 'production'));

  if (screenshotSource && screenshotRel) {
    await copyFile(screenshotSource, join(root, screenshotRel));
  }

  const manifest = buildInitialManifest(brief, storyboard, selection, { now });
  const sceneByShot = new Map(selection.generatedScenes.map((g) => [g.shot_id, g.scene]));
  const shotInputById = new Map(storyboard.shots.map((s) => [s.shot_id, s]));
  const motionMetaByShot = new Map();

  // Stage 8: Render motion pages and register valid assets in manifest
  for (const route of selection.routePlan.routes) {
    const mShot = manifest.shots.find((s) => s.shot_id === route.shot_id);
    if (!mShot) continue;

    if (route.route === 'motion') {
      const scene = sceneByShot.get(route.shot_id);
      const html = adapter.renderPage(scene);
      const relPath = `scenes/${route.shot_id}.html`;
      await writeFile(join(root, relPath), html, { flag: 'wx' });

      const aid = assetId('video', route.shot_id, 1);
      manifest.assets.push({
        asset_id: aid,
        kind: 'video',
        shot_id: route.shot_id,
        status: 'valid',
        path: relPath,
        origin: 'agent-code',
        media: {
          duration_sec: scene.duration,
          width: brief.video.width,
          height: brief.video.height,
        },
        motion: {
          id: scene.id,
          version: scene.version,
        },
      });
      mShot.takes.push(aid);
      mShot.selected_take = aid;
      mShot.status = 'generated';
      motionMetaByShot.set(route.shot_id, { id: scene.id, version: scene.version });
    } else if (route.route === 'reuse') {
      const rawShot = shotInputById.get(route.shot_id);
      const existing = rawShot?.existingAsset;
      if (isRecord(existing) && typeof existing.path === 'string' && existing.path.trim()) {
        const kind = existing.kind === 'image' ? 'image' : 'video';
        const aid = route.asset_id ?? assetId(kind, route.shot_id, 1);
        const source = isAbsolute(existing.path) ? existing.path : resolve(existing.path);
        const ext = extname(source).toLowerCase();
        const relPath = `assets/${kind}/${route.shot_id}-reused${ext}`;
        // The reused file is copied into the project and probed before it is called
        // valid. A path that escapes the project, or a file that does not decode, never
        // enters the manifest.
        const landed = resolve(root, relPath);
        if (relative(root, landed).startsWith('..') || isAbsolute(relative(root, landed))) {
          throw new Error(`Reused asset for ${route.shot_id} would land outside the project: ${relPath}`);
        }
        await mkdir(dirname(landed), { recursive: true });
        await copyFile(source, landed);
        const checked = await validateAssetFile(relPath, { root, kind, duration: mShot.duration_sec });
        if (checked.status !== 'valid') {
          throw new Error(
            `Reused ${kind} for ${route.shot_id} failed validation: ${checked.invalid_reason ?? 'unknown'}`,
          );
        }
        manifest.assets.push({
          asset_id: aid,
          kind,
          shot_id: route.shot_id,
          take: 1,
          status: 'valid',
          path: checked.path ?? relPath,
          origin: existing.origin ?? 'local',
          media: checked.media,
        });
        mShot.takes.push(aid);
        mShot.selected_take = aid;
        mShot.status = 'generated';
      }
    }
  }

  // Persist manifest, script, storyboard, and route plan before assembling film.html
  await writeManifest(root, manifest, { now });
  await writeFile(join(root, 'production', 'script.md'), script.markdown, { flag: 'wx' });
  await writeFile(join(root, 'production', 'storyboard.md'), selection.storyboardMarkdown, { flag: 'wx' });
  await writeFile(join(root, 'production', 'route-plan.json'), `${JSON.stringify(selection.routePlan, null, 2)}\n`, { flag: 'wx' });
  await writeFile(join(root, 'production', 'launch-plan.json'), `${JSON.stringify({
    schemaVersion: 1,
    aspectRatio: brief.aspect_ratio,
    duration: storyboard.totalDurationSec,
    origin: 'agent-code',
    demo: selection.routePlan.summary.zeroPaidApiReady,
    planHash: selection.routePlan.planHash,
    scenes: selection.generatedScenes.map((g) => g.scene),
  }, null, 2)}\n`, { flag: 'wx' });

  if (approval) {
    await recordPlanApprovalInManifest(root, selection.routePlan, /** @type {any} */ (approval), { now });
  }

  // Stage 9: Assemble film.html via Phase 2 Project Adapter (film-doc.mjs only)
  const currentManifest = await readManifest(root);
  const assembled = await assemble(root, currentManifest, { fade, now });

  // Annotate motion iframe clips with data-framino-motion and data-framino-motion-version via film-doc.mjs
  if (motionMetaByShot.size > 0) {
    const film = await readFilmAt(root);
    if (film.value) {
      let mutated = false;
      for (const track of film.value.tracks ?? []) {
        for (const clip of track.clips ?? []) {
          const sid = clip.attrs?.['data-shot-id'];
          const meta = sid ? motionMetaByShot.get(sid) : null;
          if (meta && /\.html?$/i.test(clip.src ?? '')) {
            clip.attrs = {
              ...(clip.attrs ?? {}),
              'data-framino-motion': meta.id,
              'data-framino-motion-version': meta.version,
            };
            mutated = true;
          }
        }
      }
      if (mutated) {
        const updatedText = filmHtml(film.value, film.text);
        const parsed = readFilmFile(updatedText);
        if (parsed.problems.length || parsed.value == null) {
          throw new Error(`Motion clip annotation produced invalid film.html: ${parsed.problems.join('; ')}`);
        }
        assertStable(parsed.value, updatedText, 'Workflow assembled film');
        await writeAtomic(join(root, FILM_FILE), updatedText, 'utf8');
        const refreshed = await readManifest(root);
        await readAssembly(root, refreshed, { now, write: true });
      }
    }
  }

  // Mark placed shots cleanly in manifest
  const postManifest = await readManifest(root);
  let statusChanged = false;
  for (const shot of postManifest.shots) {
    if (postManifest.assembly?.placed?.[shot.shot_id]?.length && shot.status !== 'placed') {
      shot.status = 'placed';
      statusChanged = true;
    }
  }
  if (statusChanged) await writeManifest(root, postManifest, { now });

  // If mixed-media paid shots exist, compute safe ledger execution plan (never auto-executes)
  let paidExecutionPlan = null;
  const hasPaidOrBlocked = selection.routePlan.routes.some((r) => r.route === 'ai-video' || r.route === 'blocked');
  if (hasPaidOrBlocked) {
    paidExecutionPlan = await preparePaidPlan(root, selection.routePlan, {
      approval,
      dryRun: true,
      now,
    });
  }

  const finalManifest = await readManifest(root);
  return {
    ok: true,
    dryRun: false,
    root,
    project_id: brief.project_id,
    duration: storyboard.totalDurationSec,
    stage: { w: brief.video.width, h: brief.video.height },
    scenes: selection.generatedScenes.length,
    placedShots: Object.keys(finalManifest.assembly?.placed ?? {}).length,
    skippedShots: assembled.skipped,
    estimatedCents: selection.routePlan.reservedCents,
    zeroPaidApiReady: selection.routePlan.summary.zeroPaidApiReady,
    film_rev: finalManifest.assembly?.film_rev ?? assembled.film_rev,
    manifestPath: join(root, MANIFEST_PATH),
    paidExecutionPlan,
    studioAndExport: studioAndExportPlan(root, brief.project_id),
  };
}

/**
 * Run the complete structured Agent workflow pipeline from natural-language Idea
 * through Studio/Export instructions.
 *
 * @param {string | Record<string, any>} ideaInput
 * @param {{
 *   targetDir?: string | null,
 *   dryRun?: boolean,
 *   product?: string,
 *   projectId?: string,
 *   title?: string,
 *   audience?: string,
 *   platform?: string,
 *   aspectRatio?: string,
 *   durationSec?: number,
 *   accentColor?: string,
 *   background?: string,
 *   screenshot?: string,
 *   headline?: string,
 *   tagline?: string,
 *   ctaAction?: string,
 *   verifiedMetric?: { value: number, unit?: string, title?: string, subtitle?: string } | null,
 *   customBeats?: Record<string, any>[] | null,
 *   budgetCents?: number,
 *   approved?: boolean,
 *   approval?: Record<string, any> | null,
 *   overrides?: Record<string, any> | null,
 *   fade?: number,
 *   adapter?: ReturnType<typeof import('./registry.mjs').createRegistryAdapter>,
 *   now?: string,
 * }} [options]
 */
export async function runAgentWorkflow(ideaInput, options = {}) {
  const {
    targetDir = null,
    dryRun = true,
    customBeats = null,
    budgetCents,
    approved = false,
    approval = null,
    overrides = null,
    fade = 0,
    adapter = defaultRegistryAdapter,
    now = new Date().toISOString(),
  } = options;

  const brief = ideaToBrief(ideaInput, {
    ...options,
    ...(budgetCents !== undefined ? { budgetCents } : {}),
  });
  const script = briefToScript(brief, { customBeats });
  const storyboard = scriptToStoryboard(brief, script);
  const classification = classifyStoryboard(storyboard);
  const selection = selectComponentsAndParams(brief, storyboard, classification, {
    budgetCents: brief.budgetCents,
    approved,
    approval,
    overrides,
    adapter,
  });

  // Invalid parameters are the result, not an exception: the agent needs the errors to
  // correct the spec, and nothing should be assembled from a shot the router rejected.
  if (!selection.ok) {
    return {
      ok: false,
      stagesCompleted: WORKFLOW_STAGES.slice(0, 7),
      dryRun,
      brief,
      script,
      storyboard: { ...storyboard, markdown: selection.storyboardMarkdown },
      classification,
      routePlan: selection.routePlan,
      budgetEstimate: selection.budgetEstimate,
      componentSelections: selection.selections,
      parameterErrors: selection.parameterErrors,
      project: null,
      studioAndExport: null,
    };
  }

  const assemblyResult = await assembleWorkflowProject(targetDir, {
    brief,
    script,
    storyboard,
    classification,
    selection,
  }, {
    dryRun,
    fade,
    approval,
    adapter,
    now,
  });

  return {
    ok: selection.ok && assemblyResult.ok,
    stagesCompleted: dryRun ? WORKFLOW_STAGES.slice(0, 8) : WORKFLOW_STAGES.slice(0, 9),
    nextStages: dryRun ? WORKFLOW_STAGES.slice(8) : ['studio', 'export'],
    dryRun,
    brief,
    script,
    storyboard: {
      ...storyboard,
      markdown: selection.storyboardMarkdown,
    },
    classification,
    routePlan: selection.routePlan,
    budgetEstimate: selection.budgetEstimate,
    componentSelections: selection.selections,
    parameterErrors: selection.parameterErrors,
    project: assemblyResult,
    studioAndExport: assemblyResult.studioAndExport ?? (targetDir ? studioAndExportPlan(targetDir, brief.project_id) : null),
  };
}

/* -------------------------------------------------------------------------- */
/* Project Status Inspection & Recovery                                       */
/* -------------------------------------------------------------------------- */

/**
 * Inspect a Framino / OpenFilm project directory and report manifest, routing,
 * approval, film edit status, real vs test asset counts, and ledger recovery state.
 * Read-only — never mutates disk.
 *
 * @param {string} root
 */
export async function inspectProjectStatus(root) {
  const folder = resolve(root);
  if (!existsSync(folder)) {
    throw new Error(`Project directory does not exist: ${folder}`);
  }
  const hasFilm = existsSync(join(folder, FILM_FILE));
  const hasManifest = existsSync(join(folder, MANIFEST_PATH));
  const hasLaunchPlan = existsSync(join(folder, 'production', 'launch-plan.json'));
  const hasRoutePlan = existsSync(join(folder, 'production', 'route-plan.json'));

  let filmInfo = { exists: hasFilm, valid: false, rev: null, edited: false, clipCount: 0, problems: /** @type {string[]} */ ([]) };
  if (hasFilm) {
    const film = await readFilmAt(folder);
    const parsed = readFilmFile(film.text);
    const clipCount = (parsed.value?.tracks ?? []).reduce((sum, t) => sum + (t.clips?.length ?? 0), 0);
    filmInfo = {
      exists: true,
      valid: parsed.problems.length === 0 && parsed.value != null,
      rev: film.rev,
      edited: false,
      clipCount,
      problems: parsed.problems,
    };
  }

  if (!hasManifest) {
    let launchPlan = null;
    if (hasLaunchPlan) {
      try {
        launchPlan = JSON.parse(await readFile(join(folder, 'production', 'launch-plan.json'), 'utf8'));
      } catch {
        launchPlan = null;
      }
    }
    return {
      ok: hasFilm && filmInfo.valid,
      kind: hasLaunchPlan ? 'launch-preview' : 'openfilm-project',
      root: folder,
      film: filmInfo,
      manifest: null,
      launchPlan,
      needsRecovery: false,
      nextSteps: hasFilm
        ? [`openfilm open ${shellQuote(folder)}`, 'openfilm look', 'openfilm render']
        : [`openfilm open ${shellQuote(folder)}`],
    };
  }

  const manifest = await readManifest(folder);
  const problems = problemsIn(manifest);
  if (hasFilm && filmInfo.valid) {
    const assemblyCheck = await readAssembly(folder, { ...manifest }, { write: false });
    filmInfo.edited = assemblyCheck.edited;
  }

  const shotCounts = { planned: 0, generating: 0, generated: 0, failed: 0, placed: 0 };
  for (const s of manifest.shots ?? []) {
    const st = /** @type {keyof typeof shotCounts} */ (s.status ?? 'planned');
    if (Object.hasOwn(shotCounts, st)) shotCounts[st] += 1;
  }

  const taskCounts = { running: 0, succeeded: 0, failed: 0, abandoned: 0 };
  for (const t of manifest.tasks ?? []) {
    const st = /** @type {keyof typeof taskCounts} */ (t.state);
    if (Object.hasOwn(taskCounts, st)) taskCounts[st] += 1;
  }

  // Count real and test assets separately per AGENTS.md Hard Rule 7
  const assets = manifest.assets ?? [];
  const validAssets = assets.filter((a) => a.status === 'valid');
  const invalidAssets = assets.filter((a) => a.status === 'invalid');
  const testAssets = validAssets.filter((a) => a.origin === 'agent-code');
  const realAssets = validAssets.filter((a) => a.origin !== 'agent-code');

  const shotLedger = (manifest.shots ?? []).map((s) => ({
    shot_id: s.shot_id,
    status: s.status,
    selected_take: s.selected_take ?? null,
    ...inspectShotLedger(manifest, s.shot_id),
  }));

  // Check if any succeeded task's file vanished or running task needs settlement
  const dryRecovery = await recoverProject(folder, { dryRun: true, validate: validateAssetFile });
  const needsRecovery = taskCounts.running > 0
    || dryRecovery.resolved.length > 0
    || dryRecovery.abandoned.length > 0;

  /** @type {string[]} */
  const nextSteps = [];
  if (needsRecovery) nextSteps.push(`Recover ledger tasks: launch.mjs recover ${shellQuote(folder)}`);
  if (manifest.approval?.script?.state !== 'approved' && taskCounts.running === 0 && shotCounts.planned > 0) {
    nextSteps.push('Review production/script.md and approve script if paid generation is planned');
  }
  if (manifest.approval?.storyboard?.state !== 'approved' && shotCounts.planned > 0) {
    nextSteps.push('Review production/storyboard.md and approve storyboard if paid generation is planned');
  }
  if (hasFilm && filmInfo.valid) {
    nextSteps.push(`openfilm open ${shellQuote(folder)}`);
    nextSteps.push('openfilm look');
    nextSteps.push('openfilm render');
  }

  return {
    ok: problems.length === 0 && (!hasFilm || filmInfo.valid),
    kind: 'framino-production',
    root: folder,
    project_id: manifest.project_id,
    title: manifest.title,
    manifest_version: manifest.manifest_version,
    brief: manifest.brief,
    video: manifest.video,
    approvals: {
      script: manifest.approval?.script ?? { state: 'draft', at: null },
      storyboard: manifest.approval?.storyboard ?? { state: 'draft', at: null },
      routing: /** @type {any} */ (manifest).routing ?? null,
    },
    film: filmInfo,
    hasRoutePlan,
    shots: {
      total: (manifest.shots ?? []).length,
      counts: shotCounts,
      placedCount: Object.keys(manifest.assembly?.placed ?? {}).length,
      ledger: shotLedger,
    },
    assets: {
      total: assets.length,
      valid: validAssets.length,
      invalid: invalidAssets.length,
      realValidCount: realAssets.length,
      testValidCount: testAssets.length,
    },
    tasks: {
      total: (manifest.tasks ?? []).length,
      counts: taskCounts,
    },
    needsRecovery,
    recoveryPreview: dryRecovery,
    nextSteps,
  };
}
