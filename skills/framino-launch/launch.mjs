// @ts-check
/**
 * Framino 2.0 Launch Kit & Agent CLI.
 *
 * Preserves 100% compatibility with the foundation `launch.mjs` exports
 * (`createLaunchProject`, `main`) and commands (`list`, `preview`, `plan`, `create`),
 * while adding the complete Framino 2.0 CLI surface:
 *
 *   - Skills query, search, install, update, and semver/integrity verification
 *   - Component catalog query, search, preview, and strict parameter validation
 *   - Local template project generation (`create`, with `--dry-run` and `--full-manifest`)
 *   - Structured 11-stage Agent workflow (`workflow`), Storyboard (`storyboard`),
 *     Route Plan (`plan`), and Budget estimation (`budget`)
 *   - Project status inspection (`status`), crash recovery (`recover`),
 *     and dry-run paid execution preflight (`prepare-paid`)
 *
 * Never modifies `packages/openfilm/bin/openfilm.mjs` compatibility surfaces,
 * never bypasses user approval, and never fabricates vendor calls.
 */
import { mkdir, writeFile, copyFile, stat, readFile } from 'node:fs/promises';
import { resolve, join, extname } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import {
  listInstalledComponents,
  catalog,
  templateCatalog,
  CATEGORY_COUNTS,
  VIEWPORTS,
  normalizeScene,
  renderPage,
  buildTemplate,
  loadPrivatePack,
  clearPrivatePack,
  hasTemplate,
  hasRenderer,
  getPrivatePackStatus,
  listCatalog,
} from './motion.mjs';
import {
  refreshMotionRegistry,
  installSkill,
  listComponents,
  querySkills,
  searchComponents,
  searchSkills,
  updateSkill,
  validateComponentParams,
  verifyAllInstalledSkills,
  verifySkillVersion,
} from './registry.mjs';
import { installedKit } from '../../packages/openfilm/studio/server/motion-kit.mjs';
import { planRoutes } from './router.mjs';
import { confirmSpend, preparePaidPlan, recoverProject } from './ledger-bridge.mjs';
import { inspectProjectStatus, runAgentWorkflow } from './workflow.mjs';
import { filmHtml, readFilmFile, assertStable } from '../../packages/framino-production/src/film.mjs';
import { readManifest } from '../../packages/framino-production/src/manifest.mjs';

const RASTER_EXTS = ['.png', '.jpg', '.jpeg', '.webp'];

async function validateLocalImage(filePath, label) {
  if (!filePath) return '';
  const extension = extname(filePath).toLowerCase();
  if (!RASTER_EXTS.includes(extension) || !(await stat(filePath)).isFile()) {
    throw new Error(`${label} must be a local PNG, JPEG or WebP file`);
  }
  return extension;
}

const USAGE = [
  'Framino 2.0 Agent & Launch Kit CLI (compatible with `openfilm`)',
  '',
  'Motion Components & Validation:',
  '  launch.mjs list                                                List registered motion components (JSON array)',
  '  launch.mjs components list [--category C] [--ratio 16:9|9:16]  Filter motion components',
  '  launch.mjs components search <query> [--category C] [--ratio]  Search motion components',
  '  launch.mjs preview <component>                                 Render standalone HTML motion page',
  '  launch.mjs validate <spec.json> [--version <semver-range>]     Validate motion scene parameter payload(s)',
  '',
  'Skills Registry:',
  '  launch.mjs skills list [--source project|mine|official|bundled|core] [--project DIR] [--mine DIR] [--no-core] [--no-bundled]',
  '  launch.mjs skills search <query> [--source S] [--project DIR] [--mine DIR] [--include-components] [--category C] [--ratio R]',
  '  launch.mjs skills install <folder|url> [--version RANGE] [--dry-run] [--mine DIR]',
  '  launch.mjs skills update <uid|name> [--from SRC] [--version RANGE] [--allow-downgrade] [--dry-run] [--mine DIR]',
  '  launch.mjs skills verify [uid|name] [--no-integrity] [--mine DIR]   --version RANGE requires a uid or name',
  '',
  'Motion Catalog & Video Templates:',
  '  launch.mjs catalog [--category CAT] [--access free|paid] [--pack PATH]   Full 30-component and 5-template contract',
  '  launch.mjs templates [--pack PATH]                                      List the 5 video templates',
  '',
  'Workflow, Routing, Budget & Local Project Generation:',
  '  launch.mjs create <new-folder> [--template ID] [--product NAME] [--ratio 16:9|9:16] [--screenshot FILE] [--accent HEX] [--background HEX] [--pack PATH] [--dry-run] [--full-manifest]',
  '  launch.mjs workflow [idea] [--idea TEXT] [--spec FILE] [--out <new-folder>] [--product NAME] [--ratio 16:9|9:16] [--duration N] [--budget-cents N] [--overrides FILE] [--dry-run] [--format json|markdown]',
  '  launch.mjs storyboard [idea] [--idea TEXT] [--spec FILE] [--product NAME] [--ratio 16:9|9:16] [--duration N] [--budget-cents N] [--overrides FILE] [--format json|markdown]',
  '  launch.mjs plan <shots.json> [--budget-cents N] [--overrides FILE] [--approval FILE] [--manifest FILE] [--auto-motion] [--strict-params]',
  '  launch.mjs budget <shots.json> [--budget-cents N] [--overrides FILE] [--auto-motion] [--strict-params]',
  '',
  'Project Status, Recovery & Paid Preflight:',
  '  launch.mjs status <project-dir>                                Inspect manifest, edits, assets, and ledger state',
  '  launch.mjs recover <project-dir> [--dry-run]                   Recover crashed running tasks and abandoned clips',
  '  launch.mjs prepare-paid <project-dir> <route-plan.json> [--approval FILE] [--confirm-spend] [--provider ID] [--model ID] [--resolution 1080p]',
  '',
  'Compatibility:',
  '  Run `openfilm open <folder>`, `openfilm look`, `openfilm render`, and `openfilm get` as before.',
].join('\n');

/** Read and parse a JSON file from disk (tolerating a leading UTF-8 BOM from Windows PowerShell). @param {string} filePath */
async function readJsonFile(filePath) {
  const text = await readFile(resolve(filePath), 'utf8');
  return JSON.parse(text.replace(/^\uFEFF/, ''));
}

/** Parse an optional non-negative integer flag. @param {string | undefined} raw @param {string} flag */
function parseNonNegativeInt(raw, flag) {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string' || raw.trim() === '' || !/^\d+$/.test(raw.trim())) {
    throw new TypeError(`${flag} must be a non-negative integer, got: ${JSON.stringify(raw)}`);
  }
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < 0) {
    throw new TypeError(`${flag} must be a non-negative integer, got: ${JSON.stringify(raw)}`);
  }
  return n;
}

/** Parse an optional positive number flag. @param {string | undefined} raw @param {string} flag */
function parsePositiveNumber(raw, flag) {
  if (raw === undefined) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) {
    throw new TypeError(`${flag} must be a positive number, got: ${raw}`);
  }
  return n;
}

const VALID_SKILL_SOURCES = new Set(['project', 'mine', 'official', 'bundled', 'core']);

/** Parse an optional skill source filter. @param {string | undefined} raw @returns {'project' | 'mine' | 'official' | 'bundled' | 'core' | undefined} */
function parseSkillSource(raw) {
  if (raw === undefined) return undefined;
  if (!VALID_SKILL_SOURCES.has(raw)) {
    throw new TypeError(`--source must be one of ${[...VALID_SKILL_SOURCES].join(', ')}, got: ${raw}`);
  }
  return /** @type {'project' | 'mine' | 'official' | 'bundled' | 'core'} */ (raw);
}

/**
 * Create a local editable Launch Kit project in a brand-new folder.
 * Refuses an existing directory (`EEXIST`) and writes `film.html` only through `film-doc.mjs`.
 * `--full-manifest` runs the 11-stage Agent workflow instead of a fixed template.
 *
 * @param {string} target
 * @param {{
 *   template?: string,
 *   product?: string,
 *   aspectRatio?: string,
 *   screenshot?: string,
 *   accentColor?: string,
 *   background?: string,
 *   packPath?: string,
 *   dryRun?: boolean,
 *   fullManifest?: boolean,
 * }} [options]
 */
export async function createLaunchProject(
  target,
  {
    template = 'saas-product-launch',
    product = 'Framino',
    aspectRatio = '16:9',
    screenshot,
    accentColor = '#64836D',
    background,
    packPath,
    dryRun = false,
    fullManifest = false,
  } = {},
) {
  if (fullManifest) {
    if (typeof target !== 'string' || !target.trim()) throw new Error('A new project directory is required');
    const result = await runAgentWorkflow(`Create a 30s ${aspectRatio} product launch film for ${product}.`, {
      targetDir: target,
      dryRun,
      product,
      aspectRatio,
      durationSec: 30,
      screenshot,
      accentColor,
    });
    return {
      ...result.project,
      planHash: result.routePlan.planHash,
      budgetEstimate: result.budgetEstimate,
      demo: result.routePlan.summary.zeroPaidApiReady,
    };
  }
  if (typeof target !== 'string' || !target.trim()) {
    throw new Error('A new project directory is required');
  }
  const resolvedPack = packPath ?? process.env.FRAMINO_LAUNCH_PACK;
  if (resolvedPack) {
    await loadPrivatePack(resolvedPack);
  }

  const root = resolve(target);
  const extension = await validateLocalImage(screenshot, 'Screenshot');
  const image = screenshot ? 'assets/product' + extension : '';

  const built = buildTemplate(template, {
    product,
    aspectRatio,
    screenshot: image,
    accentColor,
    background,
  });

  const { scenes, overlays } = built;
  let cursor = 0;
  const videoClips = scenes.map((scene, index) => {
    const id = 'sh' + String(index + 1).padStart(2, '0');
    const clip = {
      src: 'scenes/' + id + '.html',
      id,
      at: cursor,
      time: [0, scene.duration],
      attrs: {
        'data-shot-id': id,
        'data-framino-motion': scene.id,
        'data-framino-motion-version': scene.version,
        'data-framino-test': 'true',
      },
    };
    cursor = Math.round((cursor + scene.duration) * 1000) / 1000;
    return clip;
  });

  const overlayClips = overlays.map((entry, index) => {
    const id = 'ov' + String(index + 1).padStart(2, '0');
    return {
      src: 'scenes/' + id + '.html',
      id,
      at: entry.at,
      time: [0, entry.scene.duration],
      attrs: {
        'data-shot-id': id,
        'data-framino-motion': entry.scene.id,
        'data-framino-motion-version': entry.scene.version,
        'data-framino-test': 'true',
      },
    };
  });

  // Pre-render every page before touching disk so missing private packs or schema errors fail cleanly.
  const renderedVideoPages = scenes.map((scene) => renderPage(scene));
  const renderedOverlayPages = overlays.map((entry) => renderPage(entry.scene));

  const stage = VIEWPORTS[aspectRatio] ?? VIEWPORTS['16:9'];
  // OpenFilm stacks track 0 on top. Omit overlay track when empty to keep single-track templates minimal.
  const tracks = overlayClips.length > 0
    ? [
        { attrs: { 'data-framino-track': 'overlay' }, clips: overlayClips },
        { attrs: { 'data-framino-track': 'video' }, clips: videoClips },
      ]
    : [
        { attrs: { 'data-framino-track': 'video' }, clips: videoClips },
      ];
  const value = { stage, tracks };

  // Use the existing production bridge, not a new film.html serializer.
  const film = filmHtml(value);
  assertStable(readFilmFile(film).value, film, 'Launch template');

  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      root,
      template: built.template.id,
      duration: cursor,
      stage,
      scenes: scenes.length,
      overlays: overlays.length,
      estimatedCents: 0,
      demo: true,
      wouldWrite: [
        'film.html',
        'production/launch-plan.json',
        ...videoClips.map((clip) => clip.src),
        ...overlayClips.map((clip) => clip.src),
        ...(image ? [image] : []),
      ],
    };
  }

  // Never overwrite, merge into, or delete an existing project.
  await mkdir(root);
  await mkdir(join(root, 'scenes'));
  await mkdir(join(root, 'assets'));
  await mkdir(join(root, 'production'));
  if (screenshot) await copyFile(screenshot, join(root, image));

  for (let i = 0; i < scenes.length; i++) {
    await writeFile(join(root, videoClips[i].src), renderedVideoPages[i], { flag: 'wx' });
  }
  for (let i = 0; i < overlays.length; i++) {
    await writeFile(join(root, overlayClips[i].src), renderedOverlayPages[i], { flag: 'wx' });
  }

  await writeFile(
    join(root, 'production', 'launch-plan.json'),
    JSON.stringify(
      {
        schemaVersion: 1,
        template: built.template.id,
        templateVersion: built.template.version,
        aspectRatio,
        duration: cursor,
        origin: 'agent-code',
        demo: true,
        scenes,
        overlays,
      },
      null,
      2,
    ) + '\n',
    { flag: 'wx' },
  );
  await writeFile(join(root, 'film.html'), film, { flag: 'wx' });

  return {
    root,
    template: built.template.id,
    duration: cursor,
    stage,
    scenes: scenes.length,
    overlays: overlays.length,
    estimatedCents: 0,
    demo: true,
  };
}

/**
 * Dispatch CLI subcommands. Returns JSON-serializable object or string (for `preview`, `help`, `--format markdown`).
 * @param {string[]} args
 */
export async function main(args) {
  if (!Array.isArray(args) || args.length === 0) return USAGE;
  const [command, ...rest] = args;
  if (command === 'help' || command === '--help' || command === '-h') return USAGE;

  const { values, positionals } = parseArgs({
    args: rest,
    allowPositionals: true,
    strict: true,
    options: {
      help: { type: 'boolean', short: 'h' },
      template: { type: 'string' },
      pack: { type: 'string' },
      product: { type: 'string' },
      'project-id': { type: 'string' },
      title: { type: 'string' },
      ratio: { type: 'string' },
      duration: { type: 'string' },
      audience: { type: 'string' },
      platform: { type: 'string' },
      screenshot: { type: 'string' },
      accent: { type: 'string' },
      background: { type: 'string' },
      headline: { type: 'string' },
      tagline: { type: 'string' },
      cta: { type: 'string' },
      idea: { type: 'string' },
      spec: { type: 'string' },
      out: { type: 'string', short: 'o' },
      'budget-cents': { type: 'string' },
      overrides: { type: 'string' },
      approval: { type: 'string' },
      manifest: { type: 'string' },
      'auto-motion': { type: 'boolean' },
      'strict-params': { type: 'boolean' },
      'dry-run': { type: 'boolean' },
      'full-manifest': { type: 'boolean' },
      format: { type: 'string' },
      category: { type: 'string' },
      access: { type: 'string' },
      source: { type: 'string' },
      project: { type: 'string' },
      mine: { type: 'string' },
      'no-core': { type: 'boolean' },
      'no-bundled': { type: 'boolean' },
      'include-components': { type: 'boolean' },
      version: { type: 'string' },
      from: { type: 'string' },
      'allow-downgrade': { type: 'boolean' },
      'no-integrity': { type: 'boolean' },
      provider: { type: 'string' },
      model: { type: 'string' },
      resolution: { type: 'string' },
      'confirm-spend': { type: 'boolean' },
    },
  });

  if (values.help) return USAGE;
  if (values.mine !== undefined && (typeof values.mine !== 'string' || values.mine.trim() === '')) {
    throw new TypeError('--mine needs a directory; omit the option to use the default personal library');
  }

  // main() is also callable repeatedly from one agent process. Never reuse a previous installation.
  clearPrivatePack();
  let packPath = values.pack ?? process.env.FRAMINO_LAUNCH_PACK;
  if (packPath) {
    await loadPrivatePack(packPath);
  } else {
    try {
      const kit = installedKit();
      if (kit) {
        const entry = join(kit.root, 'index.mjs');
        await loadPrivatePack(entry);
        packPath = entry;
      }
    } catch {
      clearPrivatePack();
      console.warn('Installed Launch Kit unavailable. Using free components only.');
    }
  }
  refreshMotionRegistry();

  /* ── Preserved foundation commands ─────────────────────────────────────── */
  if (command === 'list' && !rest.length) return listInstalledComponents();

  if (command === 'catalog' && positionals.length === 0) {
    const components = listCatalog({ category: values.category, access: values.access }).map((item) => ({
      ...item,
      installed: hasRenderer(item.id),
    }));
    return {
      totalComponents: catalog.length,
      categoryCounts: CATEGORY_COUNTS,
      privatePack: getPrivatePackStatus(),
      components,
      templates: templateCatalog.map((tpl) => ({ ...tpl, installed: hasTemplate(tpl.id) })),
    };
  }

  if (command === 'templates' && positionals.length === 0) {
    return templateCatalog.map((tpl) => ({ ...tpl, installed: hasTemplate(tpl.id) }));
  }

  if (command === 'preview' && positionals.length === 1) {
    return renderPage(normalizeScene({
      id: positionals[0],
      aspectRatio: values.ratio ?? '16:9',
    }));
  }

  if (command === 'create' && positionals.length === 1 && values['budget-cents'] === undefined) {
    return createLaunchProject(positionals[0], {
      template: values.template,
      product: values.product,
      aspectRatio: values.ratio,
      screenshot: values.screenshot,
      accentColor: values.accent,
      background: values.background,
      packPath,
      dryRun: Boolean(values['dry-run']),
      fullManifest: Boolean(values['full-manifest']),
    });
  }

  if (command === 'plan' && positionals.length === 1) {
    const raw = await readJsonFile(positionals[0]);
    const shots = Array.isArray(raw) ? raw : (Array.isArray(raw?.shots) ? raw.shots : null);
    if (!shots) throw new Error('Expected a JSON array of shots or an object with a shots[] array');
    const overrides = values.overrides ? await readJsonFile(values.overrides) : (raw?.overrides ?? null);
    const approval = values.approval ? await readJsonFile(values.approval) : null;
    const manifest = values.manifest ? await readJsonFile(values.manifest) : null;
    const budgetCents = parseNonNegativeInt(values['budget-cents'], '--budget-cents') ?? (Number.isInteger(raw?.budgetCents) ? raw.budgetCents : 0);
    // A CLI dry-run never grants spending approval unless a valid plan-bound approval file is explicitly verified.
    return planRoutes(shots, {
      budgetCents,
      approval,
      manifest,
      overrides,
      autoSelectMotion: Boolean(values['auto-motion']),
      strictMotionParams: Boolean(values['strict-params']),
    });
  }

  /* ── Components & Parameter Validation ─────────────────────────────────── */
  if (command === 'components') {
    const [sub, ...subArgs] = positionals;
    if (!sub || sub === 'list') {
      return {
        ok: true,
        components: listComponents({
          category: values.category,
          aspectRatio: values.ratio,
          access: values.access,
        }),
      };
    }
    if (sub === 'search') {
      const query = subArgs.join(' ');
      return {
        ok: true,
        query,
        results: searchComponents(query, {
          category: values.category,
          aspectRatio: values.ratio,
          access: values.access,
        }),
      };
    }
    throw new Error('Usage: launch.mjs components <list | search <query>> [--category C] [--ratio 16:9|9:16] [--access free|paid]');
  }

  if (command === 'validate' && positionals.length === 1) {
    const raw = await readJsonFile(positionals[0]);
    const items = Array.isArray(raw) ? raw : [raw];
    const results = items.map((item, index) => ({
      index,
      id: item?.id ?? null,
      ...validateComponentParams(item, {
        ...(values.version ? { expectedVersion: values.version } : {}),
      }),
    }));
    const validCount = results.filter((r) => r.ok).length;
    const invalidCount = results.length - validCount;
    return {
      ok: invalidCount === 0,
      total: results.length,
      validCount,
      invalidCount,
      results,
    };
  }

  /* ── Skills Registry (query, search, install, update, verify) ──────────── */
  if (command === 'skills') {
    const [sub, ...subArgs] = positionals;
    const sourceFilter = parseSkillSource(values.source);
    if (!sub || sub === 'list') {
      const skills = querySkills({
        project: values.project ?? null,
        ...(values.mine ? { mine: values.mine } : {}),
        source: sourceFilter,
        includeCore: !values['no-core'],
        includeBundled: !values['no-bundled'],
      });
      return { ok: true, count: skills.length, skills };
    }
    if (sub === 'search') {
      const query = subArgs.join(' ');
      const found = searchSkills(query, {
        project: values.project ?? null,
        ...(values.mine ? { mine: values.mine } : {}),
        source: sourceFilter,
        includeCore: !values['no-core'],
        includeBundled: !values['no-bundled'],
        includeComponents: Boolean(values['include-components']),
        category: values.category,
        aspectRatio: values.ratio,
      });
      return {
        ok: true,
        query,
        count: found.skills.length,
        skills: found.skills,
        ...(values['include-components'] ? { components: found.components } : {}),
      };
    }
    if (sub === 'install') {
      if (subArgs.length !== 1) {
        throw new Error('Usage: launch.mjs skills install <folder|url> [--version RANGE] [--dry-run] [--mine DIR]');
      }
      return installSkill(subArgs[0], {
        ...(values.mine ? { mine: values.mine } : {}),
        expectedVersion: values.version,
        dryRun: Boolean(values['dry-run']),
      });
    }
    if (sub === 'update') {
      if (subArgs.length !== 1) {
        throw new Error('Usage: launch.mjs skills update <uid|name> [--from SRC] [--version RANGE] [--allow-downgrade] [--dry-run] [--mine DIR]');
      }
      return updateSkill(subArgs[0], {
        from: values.from,
        ...(values.mine ? { mine: values.mine } : {}),
        expectedVersion: values.version,
        allowDowngrade: Boolean(values['allow-downgrade']),
        dryRun: Boolean(values['dry-run']),
      });
    }
    if (sub === 'verify') {
      if (subArgs.length === 0) {
        if (values.version !== undefined) {
          throw new Error('--version applies to one skill; pass its uid or name. Usage: launch.mjs skills verify <uid|name> --version RANGE');
        }
        return verifyAllInstalledSkills({
          ...(values.mine ? { mine: values.mine } : {}),
          checkIntegrity: !values['no-integrity'],
        });
      }
      if (subArgs.length === 1) {
        return verifySkillVersion(subArgs[0], {
          project: values.project ?? null,
          ...(values.mine ? { mine: values.mine } : {}),
          expectedVersion: values.version,
          checkIntegrity: !values['no-integrity'],
        });
      }
      throw new Error('Usage: launch.mjs skills verify [uid|name] [--version RANGE] [--no-integrity] [--mine DIR]');
    }
    throw new Error('Usage: launch.mjs skills <list | search | install | update | verify> ...');
  }

  /* ── Structured Agent Workflow & Storyboard ────────────────────────────── */
  if (command === 'workflow' || command === 'storyboard') {
    let specInput = null;
    if (values.spec) {
      specInput = await readJsonFile(values.spec);
    }
    const ideaArg = values.idea ?? (positionals.length ? positionals.join(' ') : undefined);
    const ideaInput = specInput ?? ideaArg;
    if (!ideaInput) {
      throw new Error(`Usage: launch.mjs ${command} <idea> [--spec FILE] [--out DIR] [--dry-run] [--budget-cents N]`);
    }
    const overrides = values.overrides ? await readJsonFile(values.overrides) : (specInput?.overrides ?? null);
    const approval = values.approval ? await readJsonFile(values.approval) : null;
    const budgetCents = parseNonNegativeInt(values['budget-cents'], '--budget-cents');
    const durationSec = parsePositiveNumber(values.duration, '--duration');
    const isStoryboardOnly = command === 'storyboard';
    const dryRun = isStoryboardOnly || Boolean(values['dry-run']) || !values.out;

    const result = await runAgentWorkflow(ideaInput, {
      targetDir: isStoryboardOnly ? null : (values.out ?? null),
      dryRun,
      product: values.product,
      projectId: values['project-id'],
      title: values.title,
      aspectRatio: values.ratio,
      durationSec,
      audience: values.audience,
      platform: values.platform,
      screenshot: values.screenshot,
      accentColor: values.accent,
      background: values.background,
      headline: values.headline,
      tagline: values.tagline,
      ctaAction: values.cta,
      customBeats: Array.isArray(specInput?.beats) ? specInput.beats : (Array.isArray(specInput?.customBeats) ? specInput.customBeats : null),
      ...(budgetCents !== undefined ? { budgetCents } : {}),
      overrides,
      approval,
    });

    if (values.format === 'markdown') {
      const markdown = `${result.script.markdown}\n---\n\n${result.storyboard.markdown}`;
      // A string return hides result.ok from main(), so a failed storyboard would exit 0.
      if (result.ok === false) throw new Error(markdown);
      return markdown;
    }
    if (isStoryboardOnly) {
      return {
        ok: result.ok,
        dryRun: true,
        brief: result.brief,
        script: { title: result.script.title, totalDurationSec: result.script.totalDurationSec, scenes: result.script.scenes },
        storyboard: result.storyboard,
        classification: result.classification,
        routePlan: result.routePlan,
        budgetEstimate: result.budgetEstimate,
      };
    }
    return result;
  }

  /* ── Budget Estimation (always dry-run) ────────────────────────────────── */
  if (command === 'budget' && positionals.length === 1) {
    const raw = await readJsonFile(positionals[0]);
    const shots = Array.isArray(raw) ? raw : (Array.isArray(raw?.shots) ? raw.shots : null);
    if (!shots) throw new Error('Expected a JSON array of shots or an object with a shots[] array');
    const overrides = values.overrides ? await readJsonFile(values.overrides) : (raw?.overrides ?? null);
    const budgetCents = parseNonNegativeInt(values['budget-cents'], '--budget-cents') ?? (Number.isInteger(raw?.budgetCents) ? raw.budgetCents : 0);
    const routePlan = planRoutes(shots, {
      budgetCents,
      overrides,
      autoSelectMotion: values['auto-motion'] !== false,
      strictMotionParams: Boolean(values['strict-params']),
    });
    return {
      ok: routePlan.overBudgetCents === 0,
      dryRun: true,
      currency: 'USD',
      planHash: routePlan.planHash,
      budgetCents: routePlan.budgetCents,
      totalEstimatedCents: routePlan.totalEstimatedCents,
      reservedCents: routePlan.reservedCents,
      remainingBudgetCents: routePlan.remainingBudgetCents,
      overBudgetCents: routePlan.overBudgetCents,
      zeroPaidApiReady: routePlan.summary.zeroPaidApiReady,
      summary: routePlan.summary,
      perShot: routePlan.routes.map((r) => ({
        shot_id: r.shot_id,
        route: r.route,
        reason: r.reason,
        explanation: r.explanation,
        estimatedCents: r.estimatedCents,
        budgetUsedCents: r.budgetUsedCents,
        budgetRemainingCents: r.budgetRemainingCents,
        budgetSharePct: r.budgetSharePct,
        requiresApproval: r.requiresApproval,
      })),
    };
  }

  /* ── Project Status, Failure Recovery & Paid Preflight ─────────────────── */
  if (command === 'status' && positionals.length === 1) {
    return inspectProjectStatus(positionals[0]);
  }

  if (command === 'recover' && positionals.length === 1) {
    return recoverProject(positionals[0], {
      dryRun: Boolean(values['dry-run']),
    });
  }

  if (command === 'prepare-paid' && positionals.length === 2) {
    const projectDir = resolve(positionals[0]);
    const routePlan = await readJsonFile(positionals[1]);
    const savedApproval = values.approval ? await readJsonFile(values.approval) : null;
    // A saved approval never confirms a spend. --confirm-spend binds the confirmation to
    // this process, so the same approval file is inert in the next session.
    let approval = savedApproval;
    if (savedApproval && values['confirm-spend']) {
      if (typeof routePlan?.planHash === 'string' && routePlan.planHash) confirmSpend(routePlan.planHash);
      approval = { ...savedApproval, providerConfirmation: true };
    }
    // Ensure manifest exists and validates before preparing paid actions
    await readManifest(projectDir);
    return preparePaidPlan(projectDir, routePlan, {
      approval,
      provider: values.provider ?? 'unconfigured',
      model: values.model ?? 'unconfigured',
      resolution: values.resolution ?? '1080p',
      dryRun: true,
    });
  }

  throw new Error(USAGE);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).then((result) => {
    process.stdout.write(typeof result === 'string' ? result : JSON.stringify(result, null, 2) + '\n');
    if (result && typeof result === 'object' && 'ok' in result && result.ok === false) {
      process.exitCode = 1;
    }
  }).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
