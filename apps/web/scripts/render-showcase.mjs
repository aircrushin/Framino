// @ts-check
/**
 * Reproducible local 1080p H.264 showcase renderer for Framino 2.0 (Issue #6 / Gate 8).
 *
 * Builds genuine editable OpenFilm projects using only the free MIT Launch Kit motion components
 * (`skills/framino-launch/motion.mjs`) and `packages/framino-production/src/film.mjs`, renders each
 * project locally via `openfilm render --fps 24`, extracts a real poster JPEG via ffmpeg, and verifies
 * every output MP4 with ffprobe + SHA-256.
 *
 * Usage:
 *   node apps/web/scripts/render-showcase.mjs [--slots 3,4,5,7,8,9,10]
 *     [--livedrop-img <path>] [--sera-img <path>] [--promptminder-img <path>]
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { APP_ROOT, REPO_ROOT } from '../src/config.mjs';
import { normalizeScene, renderPage, VIEWPORTS } from '../../../skills/framino-launch/motion.mjs';
import { assertStable, filmHtml, readFilmFile } from '../../../packages/framino-production/src/film.mjs';

const OPENFILM_BIN = resolve(REPO_ROOT, 'packages', 'openfilm', 'bin', 'openfilm.mjs');
const MEDIA_DIR = resolve(APP_ROOT, 'public', 'media');
const FPS = 24;

const { values } = parseArgs({
  options: {
    slots: { type: 'string' },
    'livedrop-img': { type: 'string' },
    'sera-img': { type: 'string' },
    'promptminder-img': { type: 'string' },
    'crop-livedrop-top': { type: 'boolean', default: false },
  },
  strict: true,
});

const STUDIO_HERO = join(MEDIA_DIR, 'studio-hero.webp');
const STUDIO_AGENT = join(MEDIA_DIR, 'studio-agent.webp');
const STUDIO_TIMELINE = join(MEDIA_DIR, 'studio-timeline.webp');

/**
 * @typedef {object} ShowcaseSpec
 * @property {number} slot
 * @property {string} id
 * @property {'16:9' | '9:16'} aspectRatio
 * @property {string | null} screenshotPath
 * @property {boolean} [cropTopViewport]
 * @property {number} posterSec
 * @property {Array<{ id: string, duration: number, props: Record<string, any> }>} scenes
 */

/** @returns {ShowcaseSpec[]} */
function buildSpecs() {
  return [
    {
      slot: 3,
      id: 'livedrop-product-launch',
      aspectRatio: '16:9',
      screenshotPath: values['livedrop-img'] ? resolve(values['livedrop-img']) : null,
      cropTopViewport: Boolean(values['crop-livedrop-top']),
      posterSec: 11,
      scenes: [
        {
          id: 'brand-reveal',
          duration: 4,
          props: {
            eyebrow: 'EVENT PHOTO WALL',
            title: 'LiveDrop',
            subtitle: 'Real-time event photo sharing on every big screen.',
            initials: 'LD',
            background: '#111315',
            accentColor: '#D97706',
          },
        },
        {
          id: 'title-reveal',
          duration: 4,
          props: {
            eyebrow: 'ZERO-FRICTION ENTRY',
            title: 'Scan once. Snap live.',
            subtitle: 'Guests join from their mobile browser with no app download or sign-up wall.',
            align: 'left',
            background: '#F8F7F4',
            accentColor: '#B45309',
          },
        },
        {
          id: 'product-browser-reveal',
          duration: 7,
          props: {
            eyebrow: 'LIVE WALL & HOST CONTROLS',
            title: 'Instant projector photo wall.',
            subtitle: 'Photos stream live with host moderation, custom branding, and ZIP export.',
            label: 'LiveDrop',
            url: 'livedrop.app/live',
            background: '#111315',
            accentColor: '#D97706',
          },
        },
        {
          id: 'metric-count',
          duration: 5,
          props: {
            eyebrow: 'GUEST ONBOARDING',
            title: 'Zero app installs required.',
            subtitle: 'Attendees scan a QR code or enter an event code and upload straight from the browser.',
            value: 0,
            unit: 'apps',
            delta: '4 live display modes · PWA ready',
            background: '#F8F7F4',
            accentColor: '#B45309',
          },
        },
        {
          id: 'cta-card',
          duration: 4,
          props: {
            eyebrow: 'LAUNCH YOUR EVENT WALL',
            title: 'Built for conferences and meetups.',
            subtitle: 'Host dashboard, QR join flow, live moderation, and smart album exports in one place.',
            action: 'Open LiveDrop',
            url: 'livedrop.app',
            background: '#111315',
            accentColor: '#D97706',
          },
        },
      ],
    },
    {
      slot: 4,
      id: 'sera-product-walkthrough',
      aspectRatio: '16:9',
      screenshotPath: values['sera-img'] ? resolve(values['sera-img']) : null,
      posterSec: 11,
      scenes: [
        {
          id: 'brand-reveal',
          duration: 4,
          props: {
            eyebrow: 'ANONYMOUS HEALTH SUPPORT',
            title: 'Sera',
            subtitle: 'Calm, private sexual health guidance without sign-up pressure.',
            initials: 'SR',
            background: '#F6F7F5',
            accentColor: '#4F7B6C',
          },
        },
        {
          id: 'title-reveal',
          duration: 4,
          props: {
            eyebrow: 'SAFETY FIRST',
            title: 'Ask clearly. Practice safely.',
            subtitle: 'Non-judgmental STI education, anonymous AI Q&A, and clear clinical boundaries.',
            align: 'left',
            background: '#141918',
            accentColor: '#7CA899',
          },
        },
        {
          id: 'product-browser-reveal',
          duration: 7,
          props: {
            eyebrow: 'INTERACTIVE WALKTHROUGH',
            title: 'Rehearse hard conversations first.',
            subtitle: 'AI NPC scenarios help users practice boundaries and clinic visits with calm feedback.',
            label: 'Sera',
            url: 'sera.health/simulator',
            background: '#F6F7F5',
            accentColor: '#4F7B6C',
          },
        },
        {
          id: 'metric-count',
          duration: 5,
          props: {
            eyebrow: 'ONE PRIVATE JOURNEY',
            title: 'Three steps from question to care.',
            subtitle: 'Anonymous Q&A, conversation practice, and local STI testing, PrEP, and PEP finder.',
            value: 3,
            unit: 'steps',
            delta: 'No account required · Private by default',
            background: '#141918',
            accentColor: '#7CA899',
          },
        },
        {
          id: 'cta-card',
          duration: 4,
          props: {
            eyebrow: 'PRIVATE SUPPORT',
            title: 'From information to real care.',
            subtitle: 'Built so sensitive health questions can be asked calmly and safely.',
            action: 'Explore Sera',
            url: 'sera.health',
            background: '#F6F7F5',
            accentColor: '#4F7B6C',
          },
        },
      ],
    },
    {
      slot: 5,
      id: 'promptminder-changelog-reel',
      aspectRatio: '16:9',
      screenshotPath: values['promptminder-img'] ? resolve(values['promptminder-img']) : null,
      posterSec: 11,
      scenes: [
        {
          id: 'brand-reveal',
          duration: 4,
          props: {
            eyebrow: 'PROMPT WORKSPACE',
            title: 'PromptMinder',
            subtitle: 'Versioned AI prompt management built for disciplined daily workflows.',
            initials: 'PM',
            background: '#FAFAFA',
            accentColor: '#18181B',
          },
        },
        {
          id: 'title-reveal',
          duration: 4,
          props: {
            eyebrow: 'VERSION CONTROL',
            title: 'Diff, review, and ship prompts.',
            subtitle: 'Full revision history, side-by-side diffs, @mention review threads, and rollback.',
            align: 'left',
            background: '#0F1115',
            accentColor: '#94A3B8',
          },
        },
        {
          id: 'product-browser-reveal',
          duration: 7,
          props: {
            eyebrow: 'WORKSPACE & SKILLS',
            title: 'Prompts and Agent Skills together.',
            subtitle: 'Organize private libraries, run team approvals, and export local Skill ZIP packages.',
            label: 'PromptMinder',
            url: 'promptminder.app/prompts',
            background: '#FAFAFA',
            accentColor: '#18181B',
          },
        },
        {
          id: 'metric-count',
          duration: 5,
          props: {
            eyebrow: 'APPROVAL WORKFLOW',
            title: 'Four explicit review states.',
            subtitle: 'Team workspaces track submit, approve, reject, and withdraw with notification history.',
            value: 4,
            unit: 'states',
            delta: 'Side-by-side diff · Skill ZIP export',
            background: '#0F1115',
            accentColor: '#94A3B8',
          },
        },
        {
          id: 'cta-card',
          duration: 4,
          props: {
            eyebrow: 'OPEN SOURCE · NEXT.JS + NEON',
            title: 'Control your prompt library.',
            subtitle: 'Monochrome clarity, role-based team workspaces, and instant local export.',
            action: 'Open PromptMinder',
            url: 'github.com/aircrushin/promptMinder',
            background: '#FAFAFA',
            accentColor: '#18181B',
          },
        },
      ],
    },
    {
      slot: 7,
      id: 'developer-cli-launch-spot',
      aspectRatio: '16:9',
      screenshotPath: STUDIO_AGENT,
      posterSec: 11,
      scenes: [
        {
          id: 'brand-reveal',
          duration: 4,
          props: {
            eyebrow: 'DEVELOPER CLI',
            title: 'Framino CLI',
            subtitle: 'Let Codex and Claude Code assemble editable film folders directly in your repo.',
            initials: 'FC',
            background: '#181A19',
            accentColor: '#8BA58E',
          },
        },
        {
          id: 'title-reveal',
          duration: 4,
          props: {
            eyebrow: 'LOCAL-FIRST COMMANDS',
            title: 'One folder. Zero cloud lock-in.',
            subtitle: 'Scaffold film.html with launch.mjs, inspect frames with openfilm look, render locally.',
            align: 'left',
            background: '#F5F7F1',
            accentColor: '#34483A',
          },
        },
        {
          id: 'product-browser-reveal',
          duration: 7,
          props: {
            eyebrow: 'AGENT + STUDIO SYNC',
            title: 'Generated by agent. Refined by you.',
            subtitle: 'Every CLI project writes deterministic motion pages and editable OpenFilm tracks.',
            label: 'Framino CLI + Studio',
            url: 'launch.mjs create ./demo --ratio 16:9',
            background: '#181A19',
            accentColor: '#8BA58E',
          },
        },
        {
          id: 'metric-count',
          duration: 5,
          props: {
            eyebrow: 'LOCAL RENDER COST',
            title: 'Zero model API spend required.',
            subtitle: 'Pure motion and product captures render locally via Chromium and ffmpeg at 1080p.',
            value: 0,
            prefix: '$',
            unit: 'API',
            delta: 'Dry-run router · Fail-closed budget',
            background: '#F5F7F1',
            accentColor: '#34483A',
          },
        },
        {
          id: 'cta-card',
          duration: 4,
          props: {
            eyebrow: 'MIT OPEN SOURCE',
            title: 'Run the CLI locally today.',
            subtitle: 'Install the open-source Launch skill and export your first 1080p MP4.',
            action: 'Read CLI Docs',
            url: 'framino.dev/docs',
            background: '#181A19',
            accentColor: '#8BA58E',
          },
        },
      ],
    },
    {
      slot: 8,
      id: 'mobile-vertical-onboarding',
      aspectRatio: '9:16',
      screenshotPath: STUDIO_TIMELINE,
      posterSec: 11,
      scenes: [
        {
          id: 'brand-reveal',
          duration: 4,
          props: {
            eyebrow: '9:16 VERTICAL CUT',
            title: 'Framino',
            subtitle: 'Built for Reels, Shorts, and X from one local brief.',
            initials: 'FR',
            background: '#181A19',
            accentColor: '#8BA58E',
          },
        },
        {
          id: 'title-reveal',
          duration: 4,
          props: {
            eyebrow: 'BRIEF TO VERTICAL FILM',
            title: 'Write once. Frame vertically.',
            subtitle: 'Responsive portrait layouts keep typography crisp on every phone screen.',
            align: 'center',
            background: '#F5F7F1',
            accentColor: '#34483A',
          },
        },
        {
          id: 'product-browser-reveal',
          duration: 7,
          props: {
            eyebrow: 'EDITABLE TIMELINE',
            title: 'Tweak every beat in Studio.',
            subtitle: 'Adjust timing, captions, and screenshots directly in film.html without re-prompting.',
            label: 'Framino Studio',
            url: 'openfilm render --fps 24',
            background: '#181A19',
            accentColor: '#8BA58E',
          },
        },
        {
          id: 'metric-count',
          duration: 5,
          props: {
            eyebrow: 'DUAL ORIENTATION',
            title: 'Two native aspect ratios.',
            subtitle: 'Export verified 1920x1080 widescreen and 1080x1920 vertical cuts locally.',
            value: 2,
            unit: 'ratios',
            delta: '16:9 & 9:16 · 1080p H.264',
            background: '#F5F7F1',
            accentColor: '#34483A',
          },
        },
        {
          id: 'cta-card',
          duration: 4,
          props: {
            eyebrow: 'START FREE LOCALLY',
            title: 'Ship vertical launches faster.',
            subtitle: 'Five MIT components live now. Thirty components in Launch Kit.',
            action: 'Explore Launch Kit',
            url: 'framino.dev/pricing',
            background: '#181A19',
            accentColor: '#8BA58E',
          },
        },
      ],
    },
    {
      slot: 9,
      id: 'metrics-milestone-update',
      aspectRatio: '16:9',
      screenshotPath: STUDIO_TIMELINE,
      posterSec: 16,
      scenes: [
        {
          id: 'brand-reveal',
          duration: 4,
          props: {
            eyebrow: 'ENGINEERING UPDATE',
            title: 'Framino 2.0',
            subtitle: 'Verified local architecture milestones across CLI, Studio, and Launch Kit.',
            initials: 'FR',
            background: '#F5F7F1',
            accentColor: '#34483A',
          },
        },
        {
          id: 'title-reveal',
          duration: 4,
          props: {
            eyebrow: 'VERIFIED ARCHITECTURE',
            title: 'Deterministic from brief to MP4.',
            subtitle: 'Every scene satisfies window.film.frame(t) and validates through film-doc.mjs.',
            align: 'left',
            background: '#181A19',
            accentColor: '#8BA58E',
          },
        },
        {
          id: 'product-browser-reveal',
          duration: 7,
          props: {
            eyebrow: 'STUDIO TIMELINE',
            title: 'Inspectable multi-track editing.',
            subtitle: 'Human edits merge safely over agent assembly with full history and local export.',
            label: 'OpenFilm Native Format',
            url: 'framino.dev/skills',
            background: '#F5F7F1',
            accentColor: '#34483A',
          },
        },
        {
          id: 'metric-count',
          duration: 5,
          props: {
            eyebrow: 'CATALOG CONTRACT',
            title: 'Thirty specified motion modules.',
            subtitle: 'Five MIT open-source components live today across six production categories.',
            value: 30,
            unit: 'modules',
            delta: '6 categories · 5 templates · 1080p',
            background: '#181A19',
            accentColor: '#8BA58E',
          },
        },
        {
          id: 'cta-card',
          duration: 4,
          props: {
            eyebrow: 'VERIFY LOCALLY',
            title: 'Inspect every line in Git.',
            subtitle: 'Run typecheck, unit tests, and local 1080p renders directly on your machine.',
            action: 'Browse Skills Catalog',
            url: 'framino.dev/skills',
            background: '#F5F7F1',
            accentColor: '#34483A',
          },
        },
      ],
    },
    {
      slot: 10,
      id: 'mixed-media-byok-commercial',
      aspectRatio: '16:9',
      screenshotPath: STUDIO_HERO,
      posterSec: 11,
      scenes: [
        {
          id: 'brand-reveal',
          duration: 4,
          props: {
            eyebrow: 'MIXED-MEDIA WORKFLOW DEMO',
            title: 'Studio + BYOK',
            subtitle: 'Combine $0 native motion scenes with optional approval-gated BYOK video shots.',
            initials: 'BK',
            background: '#181A19',
            accentColor: '#8BA58E',
          },
        },
        {
          id: 'title-reveal',
          duration: 4,
          props: {
            eyebrow: 'APPROVAL BEFORE SPEND',
            title: 'Never pay twice for a shot.',
            subtitle: 'Task ledger tracks every take, recovers crashes safely, and routes free motion first.',
            align: 'left',
            background: '#F5F7F1',
            accentColor: '#34483A',
          },
        },
        {
          id: 'product-browser-reveal',
          duration: 7,
          props: {
            eyebrow: 'HYBRID TIMELINE',
            title: 'Edit generated and native clips together.',
            subtitle: 'Arrange local footage, native motion pages, audio, and captions inside Framino Studio.',
            label: 'Framino Studio + BYOK',
            url: 'openfilm get video · approval-gated',
            background: '#181A19',
            accentColor: '#8BA58E',
          },
        },
        {
          id: 'metric-count',
          duration: 5,
          props: {
            eyebrow: 'FAIL-CLOSED BUDGET GUARD',
            title: 'Full plan-bound spend control.',
            subtitle: 'Zero external video API calls run until budget and storyboard plan hashes are approved.',
            value: 100,
            unit: '%',
            delta: 'Native workflow demo · $0 API spend',
            background: '#F5F7F1',
            accentColor: '#34483A',
          },
        },
        {
          id: 'cta-card',
          duration: 4,
          props: {
            eyebrow: 'YOUR KEYS · YOUR TIMELINE',
            title: 'Create freely with BYOK.',
            subtitle: 'Use your own provider credentials only when a scene truly needs generated footage.',
            action: 'Read BYOK Guide',
            url: 'framino.dev/docs#byok-budget',
            background: '#181A19',
            accentColor: '#8BA58E',
          },
        },
      ],
    },
  ];
}

/** @param {string} mp4Path */
function probeVideo(mp4Path) {
  const raw = execFileSync(
    'ffprobe',
    [
      '-v', 'error',
      '-select_streams', 'v:0',
      '-show_entries', 'stream=width,height,codec_name,r_frame_rate,pix_fmt',
      '-show_entries', 'format=duration,size',
      '-of', 'json',
      mp4Path,
    ],
    { encoding: 'utf8' },
  );
  const parsed = JSON.parse(raw);
  const stream = parsed.streams?.[0] ?? {};
  const format = parsed.format ?? {};
  const [num, den] = String(stream.r_frame_rate ?? '24/1').split('/').map(Number);
  const fps = den ? Math.round((num / den) * 100) / 100 : Number(num || 0);
  const st = statSync(mp4Path);
  const sha256 = createHash('sha256').update(readFileSync(mp4Path)).digest('hex');
  return {
    width: Number(stream.width),
    height: Number(stream.height),
    fps,
    durationSec: Math.round(Number(format.duration) * 1000) / 1000,
    codec: String(stream.codec_name ?? ''),
    pixFmt: String(stream.pix_fmt ?? ''),
    bytes: st.size,
    sha256,
  };
}

/** @param {ShowcaseSpec} spec @param {string} workRoot */
function renderSpec(spec, workRoot) {
  const projectDir = join(workRoot, spec.id);
  const scenesDir = join(projectDir, 'scenes');
  const assetsDir = join(projectDir, 'assets');
  mkdirSync(scenesDir, { recursive: true });
  mkdirSync(assetsDir, { recursive: true });

  let relScreenshot = '';
  if (spec.screenshotPath) {
    if (!existsSync(spec.screenshotPath)) {
      throw new Error(`Missing screenshot for slot ${spec.slot} (${spec.id}): ${spec.screenshotPath}`);
    }
    const ext = extname(spec.screenshotPath).toLowerCase() || '.png';
    if (spec.cropTopViewport) {
      relScreenshot = 'assets/product.png';
      const cropRes = spawnSync(
        'ffmpeg',
        ['-y', '-i', spec.screenshotPath, '-vf', "crop=iw:'min(ih,900)':0:0", join(projectDir, relScreenshot)],
        { encoding: 'utf8' },
      );
      if (cropRes.status !== 0) {
        throw new Error(`ffmpeg crop failed for ${spec.id}: ${cropRes.stderr}`);
      }
    } else {
      relScreenshot = `assets/product${ext}`;
      copyFileSync(spec.screenshotPath, join(projectDir, relScreenshot));
    }
  }

  let cursor = 0;
  const clips = spec.scenes.map((rawScene, idx) => {
    const clipId = 'sh' + String(idx + 1).padStart(2, '0');
    const props = rawScene.id === 'product-browser-reveal' && relScreenshot
      ? { ...rawScene.props, screenshot: relScreenshot }
      : rawScene.props;
    const scene = normalizeScene({
      id: rawScene.id,
      aspectRatio: spec.aspectRatio,
      duration: rawScene.duration,
      props,
    });
    const html = renderPage(scene);
    writeFileSync(join(scenesDir, `${clipId}.html`), html, 'utf8');
    const clip = {
      src: `scenes/${clipId}.html`,
      id: clipId,
      at: cursor,
      time: [0, scene.duration],
      attrs: {
        'data-shot-id': clipId,
        'data-framino-motion': scene.id,
        'data-framino-motion-version': scene.version,
      },
    };
    cursor = Math.round((cursor + scene.duration) * 1000) / 1000;
    return clip;
  });

  const stage = VIEWPORTS[spec.aspectRatio];
  const film = filmHtml({
    stage,
    tracks: [{ attrs: { 'data-framino-track': 'video' }, clips }],
  });
  assertStable(readFilmFile(film).value, film, `Showcase ${spec.id}`);
  writeFileSync(join(projectDir, 'film.html'), film, 'utf8');

  const rawMp4 = join(projectDir, `${spec.id}-raw.mp4`);
  const outMp4 = join(MEDIA_DIR, `${spec.id}.mp4`);
  const outPoster = join(MEDIA_DIR, `${spec.id}-poster.jpg`);
  const tmpMp4 = join(MEDIA_DIR, `.${spec.id}.${process.pid}.tmp.mp4`);
  const tmpPoster = join(MEDIA_DIR, `.${spec.id}.${process.pid}.tmp-poster.jpg`);

  const renderRes = spawnSync(
    process.execPath,
    [OPENFILM_BIN, 'render', '--fps', String(FPS), '--out', rawMp4],
    { cwd: projectDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 300_000 },
  );
  if (renderRes.status !== 0) {
    throw new Error(`openfilm render failed for ${spec.id}:\n${renderRes.stdout}\n${renderRes.stderr}`);
  }

  try {
    // Web-stream optimization (+faststart, H.264 yuv420p CRF 24) into a staging file on the same filesystem.
    const optRes = spawnSync(
      'ffmpeg',
      ['-y', '-i', rawMp4, '-c:v', 'libx264', '-preset', 'medium', '-crf', '24', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', tmpMp4],
      { encoding: 'utf8' },
    );
    if (optRes.status !== 0) {
      throw new Error(`ffmpeg web optimization failed for ${spec.id}: ${optRes.stderr}`);
    }

    const posterRes = spawnSync(
      'ffmpeg',
      ['-y', '-ss', String(spec.posterSec), '-i', tmpMp4, '-vframes', '1', '-q:v', '3', tmpPoster],
      { encoding: 'utf8' },
    );
    if (posterRes.status !== 0) {
      throw new Error(`ffmpeg poster extraction failed for ${spec.id}: ${posterRes.stderr}`);
    }

    const verified = probeVideo(tmpMp4);
    const expectedW = spec.aspectRatio === '9:16' ? 1080 : 1920;
    const expectedH = spec.aspectRatio === '9:16' ? 1920 : 1080;
    if (verified.width !== expectedW || verified.height !== expectedH || verified.codec !== 'h264') {
      throw new Error(`ffprobe verification failed for ${spec.id}: ${JSON.stringify(verified)}`);
    }

    // Atomically publish verified MP4 and poster into MEDIA_DIR with backup & rollback on failure.
    publishMediaPairAtomically({ tmpMp4, tmpPoster, outMp4, outPoster });
    return { slot: spec.slot, id: spec.id, aspectRatio: spec.aspectRatio, mediaFile: `${spec.id}.mp4`, posterFile: `${spec.id}-poster.jpg`, verified };
  } catch (err) {
    rmSync(tmpMp4, { force: true });
    rmSync(tmpPoster, { force: true });
    throw err;
  }
}

/**
 * Publish a staged MP4 and poster pair together, backing up any existing files first and restoring
 * both backups if either rename fails so MEDIA_DIR never ends up with a mismatched MP4/poster pair.
 * @param {{
 *   tmpMp4: string,
 *   tmpPoster: string,
 *   outMp4: string,
 *   outPoster: string,
 *   fsOps?: { existsSync: typeof existsSync, renameSync: typeof renameSync, rmSync: typeof rmSync },
 * }} params
 */
export function publishMediaPairAtomically({ tmpMp4, tmpPoster, outMp4, outPoster, fsOps = { existsSync, renameSync, rmSync } }) {
  const backupMp4 = `${outMp4}.${process.pid}.bak`;
  const backupPoster = `${outPoster}.${process.pid}.bak`;
  let backedUpMp4 = false;
  let backedUpPoster = false;
  let movedMp4 = false;
  let movedPoster = false;
  try {
    if (fsOps.existsSync(outMp4)) {
      fsOps.renameSync(outMp4, backupMp4);
      backedUpMp4 = true;
    }
    if (fsOps.existsSync(outPoster)) {
      fsOps.renameSync(outPoster, backupPoster);
      backedUpPoster = true;
    }
    fsOps.renameSync(tmpMp4, outMp4);
    movedMp4 = true;
    fsOps.renameSync(tmpPoster, outPoster);
    movedPoster = true;
  } catch (err) {
    if (movedPoster) {
      try { fsOps.rmSync(outPoster, { force: true }); } catch { /* best-effort rollback */ }
    }
    if (movedMp4) {
      try { fsOps.rmSync(outMp4, { force: true }); } catch { /* best-effort rollback */ }
    }
    if (backedUpMp4 && fsOps.existsSync(backupMp4)) {
      try { fsOps.renameSync(backupMp4, outMp4); } catch { /* best-effort rollback */ }
    }
    if (backedUpPoster && fsOps.existsSync(backupPoster)) {
      try { fsOps.renameSync(backupPoster, outPoster); } catch { /* best-effort rollback */ }
    }
    try { fsOps.rmSync(tmpMp4, { force: true }); } catch { /* best-effort cleanup */ }
    try { fsOps.rmSync(tmpPoster, { force: true }); } catch { /* best-effort cleanup */ }
    throw err;
  }
  // Both published files are committed; clean up backups best-effort so cleanup failures never roll back or delete new outputs.
  if (backedUpMp4) {
    try { fsOps.rmSync(backupMp4, { force: true }); } catch { /* best-effort backup cleanup */ }
  }
  if (backedUpPoster) {
    try { fsOps.rmSync(backupPoster, { force: true }); } catch { /* best-effort backup cleanup */ }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const selectedSlots = values.slots
    ? new Set(values.slots.split(',').map((s) => Number(s.trim())).filter(Number.isInteger))
    : null;

  const specs = buildSpecs().filter((s) => !selectedSlots || selectedSlots.has(s.slot));
  const workRoot = mkdtempSync(join(tmpdir(), 'framino-showcase-render-'));

  try {
    const report = [];
    for (const spec of specs) {
      console.error(`[render-showcase] Rendering slot ${String(spec.slot).padStart(2, '0')} (${spec.id}, ${spec.aspectRatio})...`);
      const res = renderSpec(spec, workRoot);
      console.error(`[render-showcase] Verified ${res.mediaFile}: ${res.verified.width}x${res.verified.height} ${res.verified.codec} ${res.verified.fps}fps ${res.verified.durationSec}s ${res.verified.bytes}B sha256=${res.verified.sha256.slice(0, 12)}`);
      report.push(res);
    }
    console.log(JSON.stringify(report, null, 2));
  } finally {
    try {
      rmSync(workRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 });
    } catch {
      // Ignore transient Windows handle lock on temp render directory.
    }
  }
}
