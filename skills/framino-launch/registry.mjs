// @ts-check
/**
 * Framino 2.0 Registry and Skills Adapter.
 *
 * Isolates the Agent workflow, Scene Router, and CLI from changes in parallel
 * branches (Agent 2 component library, Agent 5 private distribution) while
 * preserving full compatibility with `skills/framino-launch/motion.mjs` and
 * `packages/openfilm/src/skills.mjs`.
 *
 * Capabilities:
 *   - Semver parsing, comparison, and constraint verification
 *   - Motion component registry lookup, search, and structured parameter validation
 *   - Agent Skills query, search, install, update, and version/integrity verification
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { cp, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import {
  VERSION as MOTION_VERSION,
  registry as builtinMotionRegistry,
  component as builtinMotionComponent,
  normalizeScene as builtinNormalizeScene,
  renderPage as builtinRenderPage,
  launchTemplate as builtinLaunchTemplate,
} from './motion.mjs';
import {
  SKILL_FILE,
  addSkills,
  coreSkills,
  listSkills,
  mySkillsDir,
  officialSkillsDir,
  readSkill,
  skillOrigins,
  skillsIn,
} from '../../packages/openfilm/src/skills.mjs';
import {
  commitSkills,
  discardSkills,
  previewFolder,
  previewSkills,
} from '../../packages/openfilm/src/skills-cli.mjs';
import { writeAtomic } from '../../packages/openfilm/studio/server/atomic.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO_SKILLS_DIR = resolve(HERE, '..');
export const SKILL_LOCK_FILE = '.framino-skills-lock.json';

const SEMVER_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;
const SAFE_RASTER_RE = /^assets\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.(?:png|jpe?g|webp)$/i;

const isRecord = (/** @type {unknown} */ x) => x !== null && typeof x === 'object' && !Array.isArray(x);

/* -------------------------------------------------------------------------- */
/* Semver utilities                                                           */
/* -------------------------------------------------------------------------- */

/**
 * Parse a semantic version string (major.minor.patch[-prerelease][+build]).
 * @param {unknown} input
 * @returns {{ major: number, minor: number, patch: number, prerelease: (string|number)[], build: string|null, raw: string } | null}
 */
/** A semver numeric identifier, or null when it is not a safe integer (so 2^53 and 2^53+1 cannot compare equal). */
function exactSafeInteger(raw) {
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  if (!Number.isSafeInteger(n)) return null;
  return n;
}

export function parseSemver(input) {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  const m = SEMVER_RE.exec(trimmed);
  if (!m) return null;
  const major = exactSafeInteger(m[1]);
  const minor = exactSafeInteger(m[2]);
  const patch = exactSafeInteger(m[3]);
  if (major === null || minor === null || patch === null) return null;
  /** @type {(string|number)[]} */
  const prerelease = [];
  if (m[4]) {
    for (const part of m[4].split('.')) {
      if (/^\d+$/.test(part)) {
        const n = exactSafeInteger(part);
        if (n === null) return null;
        prerelease.push(n);
      } else {
        prerelease.push(part);
      }
    }
  }
  return {
    major,
    minor,
    patch,
    prerelease,
    build: m[5] ?? null,
    raw: `${major}.${minor}.${patch}${m[4] ? `-${m[4]}` : ''}${m[5] ? `+${m[5]}` : ''}`,
  };
}

/**
 * Compare two semantic versions. Returns -1 if a < b, 0 if equal, 1 if a > b.
 * Throws TypeError if either input is not valid semver.
 * @param {string} a
 * @param {string} b
 * @returns {-1 | 0 | 1}
 */
export function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) throw new TypeError(`Invalid semver comparison: ${String(a)} vs ${String(b)}`);
  if (pa.major !== pb.major) return pa.major < pb.major ? -1 : 1;
  if (pa.minor !== pb.minor) return pa.minor < pb.minor ? -1 : 1;
  if (pa.patch !== pb.patch) return pa.patch < pb.patch ? -1 : 1;
  if (pa.prerelease.length === 0 && pb.prerelease.length === 0) return 0;
  if (pa.prerelease.length === 0) return 1;
  if (pb.prerelease.length === 0) return -1;
  const len = Math.max(pa.prerelease.length, pb.prerelease.length);
  for (let i = 0; i < len; i++) {
    if (i >= pa.prerelease.length) return -1;
    if (i >= pb.prerelease.length) return 1;
    const ia = pa.prerelease[i];
    const ib = pb.prerelease[i];
    if (ia === ib) continue;
    if (typeof ia === 'number' && typeof ib === 'number') return ia < ib ? -1 : 1;
    if (typeof ia === 'number') return -1;
    if (typeof ib === 'number') return 1;
    return ia < ib ? -1 : 1;
  }
  return 0;
}

/**
 * Test whether a single semver comparator matches a version.
 * Supports exact, =, ^, ~, >=, >, <=, <, *.
 * @param {string} version
 * @param {string} comparator
 */
function matchComparator(version, comparator) {
  const c = comparator.trim();
  if (!c || c === '*' || c === 'latest') return true;
  if (c.startsWith('^')) {
    const base = parseSemver(c.slice(1));
    if (!base) return false;
    if (compareSemver(version, base.raw) < 0) return false;
    const upper = base.major > 0
      ? `${base.major + 1}.0.0`
      : base.minor > 0
        ? `0.${base.minor + 1}.0`
        : `0.0.${base.patch + 1}`;
    return compareSemver(version, upper) < 0;
  }
  if (c.startsWith('~')) {
    const base = parseSemver(c.slice(1));
    if (!base) return false;
    if (compareSemver(version, base.raw) < 0) return false;
    return compareSemver(version, `${base.major}.${base.minor + 1}.0`) < 0;
  }
  for (const [op, check] of /** @type {const} */ ([
    ['>=', (/** @type {number} */ d) => d >= 0],
    ['<=', (/** @type {number} */ d) => d <= 0],
    ['>', (/** @type {number} */ d) => d > 0],
    ['<', (/** @type {number} */ d) => d < 0],
    ['=', (/** @type {number} */ d) => d === 0],
  ])) {
    if (c.startsWith(op)) {
      const target = parseSemver(c.slice(op.length));
      if (!target) return false;
      return check(compareSemver(version, target.raw));
    }
  }
  const exact = parseSemver(c);
  if (!exact) return false;
  return compareSemver(version, exact.raw) === 0;
}

/**
 * Test whether a semver string satisfies a version range.
 * Supports `||` OR groups and space/comma-separated AND comparators.
 * @param {unknown} version
 * @param {unknown} range
 * @returns {boolean}
 */
export function satisfiesVersion(version, range) {
  if (typeof version !== 'string' || !parseSemver(version)) return false;
  if (range == null || range === '' || range === '*' || range === 'latest') return true;
  if (typeof range !== 'string') return false;
  const groups = range.split('||').map((g) => g.trim()).filter(Boolean);
  if (!groups.length) return false;
  return groups.some((group) => {
    const parts = group.split(/[\s,]+/).filter(Boolean);
    return parts.length > 0 && parts.every((part) => matchComparator(version, part));
  });
}

/* -------------------------------------------------------------------------- */
/* Component Registry Adapter                                                 */
/* -------------------------------------------------------------------------- */

/** Default scene-type affinities by component category for auto-selection. */
const CATEGORY_SCENE_TYPES = Object.freeze({
  typography: ['typography', 'title', 'headline', 'hook', 'statement'],
  data: ['data', 'metric', 'kpi', 'stats', 'benchmark'],
  product: ['product-ui', 'product', 'demo', 'browser', 'workflow', 'screenshot'],
  branding: ['branding', 'brand', 'logo', 'intro', 'identity'],
  cta: ['cta', 'closing', 'outro', 'action'],
  transitions: ['transition'],
});

/**
 * Turn a catalog field spec into the rule `validateComponentParams` checks against.
 * @param {string} key
 * @param {Record<string, any>} spec
 * @param {unknown} defaultValue
 */
function ruleFromCatalogSpec(key, spec, defaultValue) {
  if (spec.type === 'color') return { type: 'color', format: 'hex6', default: defaultValue };
  if (spec.type === 'number') {
    return { type: 'number', min: spec.min ?? -1e9, max: spec.max ?? 1e9, integer: spec.integer === true, default: defaultValue };
  }
  if (spec.type === 'asset') {
    return { type: 'asset-path', allowedExtensions: ['png', 'jpg', 'jpeg', 'webp'], optional: true, default: defaultValue };
  }
  if (spec.type === 'boolean') return { type: 'boolean', default: defaultValue };
  if (spec.type === 'enum') return { type: 'enum', values: Array.isArray(spec.values) ? [...spec.values] : [], default: defaultValue };
  if (spec.type === 'string') return { type: 'string', maxLength: spec.maxLength ?? (key === 'initials' ? 4 : 160), default: defaultValue };
  return null;
}

/**
 * Infer machine-readable prop constraints from a component's default props.
 * Works cleanly with both the current 5 components and future Agent 2 components.
 * A component that declares its own `schema` wins over inference from the default value.
 * @param {Record<string, any>} def
 */
function inferPropSchema(def) {
  /** @type {Record<string, Record<string, any>>} */
  const schema = {};
  const declared = isRecord(def.schema) ? def.schema : {};
  for (const [key, defaultValue] of Object.entries(def.props ?? {})) {
    if (isRecord(declared[key])) {
      const ruled = ruleFromCatalogSpec(key, declared[key], defaultValue);
      if (ruled) {
        schema[key] = ruled;
        continue;
      }
    }
    if (key === 'background' || key === 'accentColor') {
      schema[key] = { type: 'color', format: 'hex6', default: defaultValue };
    } else if (key === 'value' || typeof defaultValue === 'number') {
      schema[key] = { type: 'number', min: -1e9, max: 1e9, default: defaultValue };
    } else if (key === 'screenshot') {
      schema[key] = { type: 'asset-path', allowedExtensions: ['png', 'jpg', 'jpeg', 'webp'], optional: true, default: defaultValue };
    } else if (key === 'initials') {
      schema[key] = { type: 'string', maxLength: 4, default: defaultValue };
    } else {
      schema[key] = { type: 'string', maxLength: 160, default: defaultValue };
    }
  }
  return schema;
}

/**
 * Create a motion component registry adapter.
 * Allows swapping or extending components from Agent 2 / Agent 5 without
 * changing workflow, router, or CLI callers.
 * @param {{
 *   version?: string,
 *   components?: readonly Record<string, any>[],
 *   normalizeScene?: (input: any) => any,
 *   renderPage?: (input: any) => string,
 *   launchTemplate?: (opts?: any) => any[],
 * }} [config]
 */
export function createRegistryAdapter(config = {}) {
  const version = config.version ?? MOTION_VERSION;
  const rawList = config.components ?? builtinMotionRegistry;
  const normalizeFn = config.normalizeScene ?? builtinNormalizeScene;
  const renderFn = config.renderPage ?? builtinRenderPage;
  const templateFn = config.launchTemplate ?? builtinLaunchTemplate;

  const items = Object.freeze(rawList.map((item) => {
    const category = String(item.category ?? 'typography');
    const sceneTypes = Array.isArray(item.sceneTypes)
      ? [...item.sceneTypes]
      : [...(CATEGORY_SCENE_TYPES[/** @type {keyof typeof CATEGORY_SCENE_TYPES} */ (category)] ?? [category])];
    return Object.freeze({
      ...item,
      version: item.version ?? version,
      sceneTypes: Object.freeze(sceneTypes),
      propSchema: Object.freeze(item.propSchema ?? inferPropSchema(item)),
    });
  }));

  const byId = new Map(items.map((item) => [item.id, item]));

  return Object.freeze({
    version,
    registry: items,
    /** @param {string} id */
    has(id) {
      return byId.has(id);
    },
    /** @param {string} id */
    component(id) {
      const found = byId.get(id);
      if (!found) throw new Error(`Unknown motion component: ${id}`);
      return found;
    },
    /** @param {any} input */
    normalizeScene(input) {
      if (config.normalizeScene) return normalizeFn(input);
      if (!byId.has(input?.id)) throw new Error(`Unknown motion component: ${input?.id}`);
      if (builtinMotionRegistry.some((b) => b.id === input.id)) {
        return builtinNormalizeScene(input);
      }
      // Custom adapter-registered component fallback validation
      const def = byId.get(input.id);
      return normalizeWithSchema(def, input);
    },
    /** @param {any} input */
    renderPage(input) {
      return renderFn(input);
    },
    /** @param {any} [opts] */
    launchTemplate(opts) {
      return templateFn(opts);
    },
  });
}

/**
 * Generic schema normalizer for adapter-registered components outside motion.mjs.
 * @param {any} def
 * @param {any} input
 */
function normalizeWithSchema(def, input) {
  if (!isRecord(input)) throw new TypeError('Expected a motion scene');
  const duration = input.duration ?? def.duration;
  const aspectRatio = input.aspectRatio ?? '16:9';
  if (!Number.isFinite(duration) || duration < 0.5 || duration > 120 || Math.round(duration * 1000) / 1000 !== duration) {
    throw new RangeError('Duration must be 0.5-120 seconds, to the millisecond');
  }
  if (!Array.isArray(def.aspectRatios) || !def.aspectRatios.includes(aspectRatio)) {
    throw new RangeError('Unsupported aspect ratio');
  }
  const overrides = input.props ?? {};
  if (!isRecord(overrides)) throw new TypeError('Expected props object');
  for (const key of Object.keys(overrides)) {
    if (!Object.hasOwn(def.props ?? {}, key)) throw new Error(`Unknown prop: ${key}`);
  }
  const props = { ...(def.props ?? {}), ...overrides };
  for (const [key, value] of Object.entries(props)) {
    const spec = def.propSchema?.[key];
    if (spec?.type === 'color' || key === 'background' || key === 'accentColor') {
      if (typeof value !== 'string' || !HEX_COLOR_RE.test(value)) throw new TypeError(`Expected six-digit hex color: ${key}`);
    } else if (spec?.type === 'number') {
      if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > 1e9) throw new TypeError(`Invalid metric: ${key}`);
    } else if (spec?.type === 'asset-path') {
      if (value !== '' && (typeof value !== 'string' || !SAFE_RASTER_RE.test(value))) {
        throw new TypeError(`Expected a project-relative raster asset: ${key}`);
      }
    } else if (typeof value !== 'string' || value.length > (spec?.maxLength ?? 160)) {
      throw new TypeError(`Invalid text prop: ${key}`);
    }
  }
  return { id: def.id, version: def.version, duration, aspectRatio, props };
}

/** Default adapter backed by skills/framino-launch/motion.mjs. */
export const defaultRegistryAdapter = createRegistryAdapter({
  version: MOTION_VERSION,
  components: builtinMotionRegistry,
  normalizeScene: builtinNormalizeScene,
  renderPage: builtinRenderPage,
  launchTemplate: builtinLaunchTemplate,
});

/**
 * List registered motion components with optional filters.
 * @param {{ category?: string, aspectRatio?: string, access?: string, engine?: string, adapter?: ReturnType<typeof createRegistryAdapter> }} [filters]
 */
export function listComponents({ category, aspectRatio, access, engine, adapter = defaultRegistryAdapter } = {}) {
  return adapter.registry.filter((item) => {
    if (category && item.category !== category) return false;
    if (aspectRatio && !item.aspectRatios.includes(aspectRatio)) return false;
    if (access && item.access !== access) return false;
    if (engine && item.engine !== engine) return false;
    return true;
  });
}

/**
 * Search registered motion components by text query, category, sceneType, or aspect ratio.
 * @param {string} [query]
 * @param {{ category?: string, aspectRatio?: string, access?: string, engine?: string, sceneType?: string, adapter?: ReturnType<typeof createRegistryAdapter> }} [options]
 */
export function searchComponents(query = '', options = {}) {
  const { sceneType, ...filters } = options;
  const candidates = listComponents(filters);
  const tokens = String(query ?? '').trim().toLowerCase().split(/[\s/_,-]+/).filter(Boolean);
  const sceneNeedle = sceneType ? String(sceneType).trim().toLowerCase() : null;

  const scored = candidates.map((item) => {
    let score = 0;
    const idLower = item.id.toLowerCase();
    const descLower = String(item.description ?? '').toLowerCase();
    const catLower = String(item.category ?? '').toLowerCase();
    const propNames = Object.keys(item.props ?? {}).join(' ').toLowerCase();
    const types = (item.sceneTypes ?? []).map((/** @type {string} */ s) => s.toLowerCase());

    if (sceneNeedle) {
      if (types.includes(sceneNeedle) || catLower === sceneNeedle) score += 20;
      else if (types.some((/** @type {string} */ t) => t.includes(sceneNeedle) || sceneNeedle.includes(t))) score += 10;
      else return { item, score: -1 };
    }
    if (!tokens.length) return { item, score: score + 1 };
    for (const tok of tokens) {
      if (idLower === tok) score += 25;
      else if (idLower.includes(tok)) score += 12;
      if (catLower === tok) score += 10;
      else if (catLower.includes(tok)) score += 6;
      if (types.includes(tok)) score += 10;
      if (descLower.includes(tok)) score += 5;
      if (propNames.includes(tok)) score += 3;
    }
    return { item, score };
  });

  return scored
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.item.id.localeCompare(b.item.id))
    .map((entry) => entry.item);
}

/**
 * Validate a motion component invocation and return structured errors without throwing.
 * Checks component registration, optional semver range, aspect ratio, duration, and props.
 * @param {any} input
 * @param {{ adapter?: ReturnType<typeof createRegistryAdapter>, expectedVersion?: string }} [options]
 * @returns {{
 *   ok: boolean,
 *   valid: boolean,
 *   component: any | null,
 *   scene: any | null,
 *   errors: { path: string, code: string, message: string }[],
 * }}
 */
export function validateComponentParams(input, { adapter = defaultRegistryAdapter, expectedVersion } = {}) {
  /** @type {{ path: string, code: string, message: string }[]} */
  const errors = [];
  if (!isRecord(input)) {
    return {
      ok: false,
      valid: false,
      component: null,
      scene: null,
      errors: [{ path: '', code: 'invalid_type', message: 'Scene input must be a JSON object' }],
    };
  }
  const id = input.id ?? input.componentId;
  if (typeof id !== 'string' || !id.trim()) {
    return {
      ok: false,
      valid: false,
      component: null,
      scene: null,
      errors: [{ path: 'id', code: 'missing_component_id', message: 'Component id is required' }],
    };
  }
  if (!adapter.has(id)) {
    return {
      ok: false,
      valid: false,
      component: null,
      scene: null,
      errors: [{ path: 'id', code: 'unknown_component', message: `Unknown motion component: ${id}` }],
    };
  }

  const def = adapter.component(id);
  const versionConstraint = expectedVersion ?? input.expectedVersion ?? input.version;
  if (versionConstraint != null && typeof versionConstraint !== 'string') {
    errors.push({
      path: 'version',
      code: 'invalid_version_constraint',
      message: 'Version constraint must be a semver range string',
    });
  } else if (typeof versionConstraint === 'string' && !satisfiesVersion(def.version, versionConstraint)) {
    errors.push({
      path: 'version',
      code: 'version_mismatch',
      message: `Component ${def.id} is at version ${def.version}, which does not satisfy ${versionConstraint}`,
    });
  }

  const duration = input.duration ?? def.duration;
  if (typeof duration !== 'number' || !Number.isFinite(duration) || duration < 0.5 || duration > 120 || Math.round(duration * 1000) / 1000 !== duration) {
    errors.push({
      path: 'duration',
      code: 'invalid_duration',
      message: 'Duration must be 0.5-120 seconds, rounded to milliseconds',
    });
  }

  const aspectRatio = input.aspectRatio ?? '16:9';
  if (!def.aspectRatios.includes(aspectRatio)) {
    errors.push({
      path: 'aspectRatio',
      code: 'unsupported_aspect_ratio',
      message: `Aspect ratio ${String(aspectRatio)} is not supported by ${def.id} (supported: ${def.aspectRatios.join(', ')})`,
    });
  }

  if (input.props !== undefined && !isRecord(input.props)) {
    errors.push({
      path: 'props',
      code: 'invalid_props_type',
      message: 'props must be an object',
    });
  } else {
    const overrides = input.props ?? {};
    for (const key of Object.keys(overrides)) {
      if (!Object.hasOwn(def.props, key)) {
        errors.push({
          path: `props.${key}`,
          code: 'unknown_prop',
          message: `Unknown prop "${key}" for component ${def.id}`,
        });
      }
    }
    const merged = { ...def.props, ...overrides };
    const schema = def.propSchema ?? {};
    for (const [key, value] of Object.entries(merged)) {
      if (!Object.hasOwn(def.props, key)) continue;
      const rule = schema[key] ?? (
        key === 'background' || key === 'accentColor' ? { type: 'color' }
          : key === 'value' || typeof def.props[key] === 'number' ? { type: 'number', min: -1e9, max: 1e9 }
            : key === 'screenshot' ? { type: 'asset-path' }
              : { type: 'string', maxLength: key === 'initials' ? 4 : 160 }
      );
      if (rule.type === 'color') {
        if (typeof value !== 'string' || !HEX_COLOR_RE.test(value)) {
          errors.push({ path: `props.${key}`, code: 'invalid_color', message: `${key} must be a 6-digit hex color (e.g. #64836D)` });
        }
      } else if (rule.type === 'number') {
        const min = rule.min ?? -1e9;
        const max = rule.max ?? 1e9;
        if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
          errors.push({
            path: `props.${key}`,
            code: key === 'value' ? 'invalid_metric' : 'invalid_number',
            message: key === 'value' ? 'value must be a finite number with |value| <= 1e9' : `${key} must be a finite number`,
          });
        }
      } else if (rule.type === 'asset-path') {
        if (value !== '' && (typeof value !== 'string' || !SAFE_RASTER_RE.test(value))) {
          errors.push({
            path: `props.${key}`,
            code: 'invalid_asset_path',
            message: `${key} must be empty or a safe project-relative raster path under assets/ (.png, .jpg, .jpeg, .webp)`,
          });
        }
      } else if (rule.type === 'boolean') {
        if (typeof value !== 'boolean') {
          errors.push({ path: `props.${key}`, code: 'invalid_boolean', message: `${key} must be a boolean` });
        }
      } else if (rule.type === 'enum') {
        const values = Array.isArray(rule.values) ? rule.values : [];
        if (!values.includes(value)) {
          errors.push({ path: `props.${key}`, code: 'invalid_enum', message: `${key} must be one of ${values.join(', ')}` });
        }
      } else {
        const maxLen = rule.maxLength ?? (key === 'initials' ? 4 : 160);
        if (typeof value !== 'string' || value.length > maxLen) {
          errors.push({ path: `props.${key}`, code: 'invalid_text', message: `${key} must be a string of at most ${maxLen} characters` });
        }
      }
    }
  }

  if (errors.length > 0) {
    return { ok: false, valid: false, component: def, scene: null, errors };
  }

  try {
    const scene = adapter.normalizeScene({
      id: def.id,
      duration,
      aspectRatio,
      props: input.props ?? {},
    });
    return { ok: true, valid: true, component: def, scene, errors: [] };
  } catch (err) {
    return {
      ok: false,
      valid: false,
      component: def,
      scene: null,
      errors: [{ path: '', code: 'normalize_failed', message: err instanceof Error ? err.message : String(err) }],
    };
  }
}

/* -------------------------------------------------------------------------- */
/* Agent Skills Query, Search, Install, Update, and Version Verification      */
/* -------------------------------------------------------------------------- */

/**
 * Compute a deterministic SHA-256 digest of all files in a skill directory.
 * Excludes .git, node_modules, .DS_Store, and Framino lock files.
 * @param {string} folder
 * @returns {string}
 */
export function computeSkillDigest(folder) {
  const root = resolve(folder);
  const hash = createHash('sha256');
  /** @type {string[]} */
  const files = [];
  const walk = (/** @type {string} */ dir) => {
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === '.DS_Store' || entry.name === SKILL_LOCK_FILE) {
        continue;
      }
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) files.push(full);
    }
  };
  walk(root);
  files.sort((a, b) => relative(root, a).localeCompare(relative(root, b)));
  for (const file of files) {
    const rel = relative(root, file).split(sep).join('/');
    const data = readFileSync(file);
    hash.update(`file:${rel}\0${data.length}\0`);
    hash.update(data);
    hash.update('\0');
  }
  return hash.digest('hex');
}

/**
 * Read the skill lockfile from `mine` directory, or return an empty structure.
 * @param {string} mine
 * @returns {{ schemaVersion: number, skills: Record<string, any> }}
 */
/**
 * Read the skill lock. A missing lock is an empty one; a lock that exists but cannot be
 * parsed is reported as `corrupt` and never silently replaced, because rewriting it
 * would drop the integrity record of everything already installed.
 * @param {string} mine
 * @returns {{ schemaVersion: number, skills: Record<string, any>, corrupt?: { code: string, message: string } }}
 */
export function readSkillLock(mine = mySkillsDir()) {
  const file = join(mine, SKILL_LOCK_FILE);
  // Read the lock directly. existsSync is false for a symlink whose target is unreadable,
  // and treating that as "no lock" lets an install replace the link. Only a missing file
  // (ENOENT, including a dangling symlink) is an empty lock.
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch (err) {
    if (isRecord(err) && err.code === 'ENOENT') return { schemaVersion: 1, skills: {} };
    const message = err instanceof Error ? err.message : String(err);
    return {
      schemaVersion: 1,
      skills: {},
      corrupt: { code: 'corrupt_lock', message: `Skill lock ${file} cannot be read (${message})` },
    };
  }
  /** @type {unknown} */
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    return {
      schemaVersion: 1,
      skills: {},
      corrupt: { code: 'corrupt_lock', message: `Skill lock ${file} is not valid JSON (${err instanceof Error ? err.message : String(err)})` },
    };
  }
  if (!isRecord(parsed) || !isRecord(parsed.skills)) {
    return {
      schemaVersion: 1,
      skills: {},
      corrupt: { code: 'corrupt_lock', message: `Skill lock ${file} has no skills record` },
    };
  }
  return { schemaVersion: 1, skills: { ...parsed.skills } };
}

/** Refuse to install or update against a lock that cannot be trusted. @param {ReturnType<typeof readSkillLock>} lock */
function assertLockWritable(lock) {
  if (lock.corrupt) {
    throw Object.assign(new Error(`${lock.corrupt.message}; refusing to overwrite it`), { code: 'corrupt_lock' });
  }
}

/**
 * Write the skill lockfile atomically.
 * @param {string} mine
 * @param {{ schemaVersion: number, skills: Record<string, any> }} lock
 */
async function writeSkillLock(mine, lock) {
  await mkdir(mine, { recursive: true });
  await writeAtomic(join(mine, SKILL_LOCK_FILE), `${JSON.stringify(lock, null, 2)}\n`, 'utf8');
}

/**
 * Read bundled workspace skills (e.g. `skills/framino*` in this checkout).
 * @param {string} bundledDir
 */
function bundledSkillsIn(bundledDir) {
  if (!bundledDir || !existsSync(bundledDir)) return [];
  return skillsIn(bundledDir, 'official').map((skill) => ({
    ...skill,
    uid: `framino/${skill.name}`,
    source: /** @type {const} */ ('bundled'),
  }));
}

/**
 * Query installed, project, core, and bundled Agent Skills.
 * @param {{
 *   project?: string | null,
 *   mine?: string,
 *   official?: string,
 *   bundledDir?: string | null,
 *   source?: 'project' | 'mine' | 'official' | 'bundled' | 'core',
 *   includeCore?: boolean,
 *   includeBundled?: boolean,
 * }} [options]
 */
export function querySkills({
  project = null,
  mine = mySkillsDir(),
  official = officialSkillsDir(),
  bundledDir = REPO_SKILLS_DIR,
  source,
  includeCore = true,
  includeBundled = true,
} = {}) {
  const lock = readSkillLock(mine);
  /** @type {Map<string, any>} */
  const byUid = new Map();
  const lockCorrupt = lock.corrupt ?? null;
  const add = (/** @type {any} */ skill, /** @type {string} */ src) => {
    const normalized = {
      uid: skill.uid,
      name: skill.name,
      version: skill.version ?? null,
      description: skill.description ?? '',
      source: src,
      kind: skill.kind ?? null,
      folder: skill.folder,
      file: skill.file,
      scripts: skill.scripts ?? [],
      shown: skill.shown ?? null,
      lock: lock.skills[skill.uid] ?? null,
      lockCorrupt,
    };
    if (!byUid.has(normalized.uid)) byUid.set(normalized.uid, normalized);
  };

  for (const s of listSkills({ project, mine, official })) add(s, s.source);
  if (includeBundled && bundledDir) {
    for (const s of bundledSkillsIn(bundledDir)) add(s, 'bundled');
  }
  if (includeCore) {
    for (const s of coreSkills()) add(s, 'core');
  }

  let results = [...byUid.values()];
  if (source) results = results.filter((s) => s.source === source);
  return results.sort((a, b) => a.name.localeCompare(b.name) || a.uid.localeCompare(b.uid));
}

/**
 * Search Agent Skills (and optionally motion components) by keyword.
 * @param {string} query
 * @param {Parameters<typeof querySkills>[0] & { includeComponents?: boolean, category?: string, aspectRatio?: string, adapter?: ReturnType<typeof createRegistryAdapter> }} [options]
 */
export function searchSkills(query = '', options = {}) {
  const { includeComponents = false, category, aspectRatio, adapter = defaultRegistryAdapter, ...skillOpts } = options;
  const allSkills = querySkills(skillOpts);
  const tokens = String(query ?? '').trim().toLowerCase().split(/[\s/_,-]+/).filter(Boolean);

  const skills = allSkills
    .map((skill) => {
      if (!tokens.length) return { skill, score: 1 };
      let score = 0;
      const uid = skill.uid.toLowerCase();
      const name = skill.name.toLowerCase();
      const desc = skill.description.toLowerCase();
      const scripts = (skill.scripts ?? []).join(' ').toLowerCase();
      for (const tok of tokens) {
        if (uid === tok || name === tok) score += 25;
        else if (uid.includes(tok) || name.includes(tok)) score += 12;
        if (desc.includes(tok)) score += 6;
        if (scripts.includes(tok)) score += 3;
        if (skill.source === tok) score += 4;
      }
      return { skill, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.skill.uid.localeCompare(b.skill.uid))
    .map((entry) => entry.skill);

  const components = includeComponents
    ? searchComponents(query, { category, aspectRatio, adapter })
    : [];

  return { query, skills, components };
}

/**
 * Find a single skill in a list by exact uid or unique name.
 * @param {any[]} skills
 * @param {string} target
 */
function matchSkillByTarget(skills, target) {
  const key = String(target ?? '').trim().toLowerCase();
  const exactUid = skills.filter((s) => s.uid.toLowerCase() === key);
  if (exactUid.length) return exactUid;
  const colonUid = key.includes(':') ? key.replace(':', '/') : null;
  if (colonUid) {
    const byColon = skills.filter((s) => s.uid.toLowerCase() === colonUid);
    if (byColon.length) return byColon;
  }
  return skills.filter((s) => s.name.toLowerCase() === key);
}

/**
 * Preview skills from a local folder or remote URL (with injectable `fetch` for tests).
 * @param {string} from
 * @param {{ cwd?: string, mine?: string, fetch?: (url: string, into: string) => Promise<string> }} [opts]
 */
async function stageSkillSource(from, { cwd = process.cwd(), mine = mySkillsDir(), fetch } = {}) {
  if (/^https?:\/\//i.test(from)) {
    const preview = await previewSkills(from, { mine, ...(fetch ? { fetch } : {}) });
    return { isRemote: true, staging: preview.staging, folder: null, skills: preview.skills, origin: { from: /** @type {const} */ ('link'), address: from } };
  }
  const resolved = resolve(cwd, from);
  if (!existsSync(resolved)) {
    throw Object.assign(new Error(`Skill source does not exist: ${from}`), { code: 'source_not_found' });
  }
  const preview = previewFolder(resolved, { mine });
  return { isRemote: false, staging: null, folder: preview.folder, skills: preview.skills, origin: { from: /** @type {const} */ ('folder'), address: preview.folder } };
}

/**
 * Install one or more skills from a local folder or remote GitHub/GitLab URL,
 * verifying semver constraints before writing and recording SHA-256 lock state.
 * @param {string} from
 * @param {{
 *   cwd?: string,
 *   mine?: string,
 *   expectedVersion?: string,
 *   dryRun?: boolean,
 *   fetch?: (url: string, into: string) => Promise<string>,
 *   now?: string,
 * }} [options]
 */
export async function installSkill(from, {
  cwd = process.cwd(),
  mine = mySkillsDir(),
  expectedVersion,
  dryRun = false,
  fetch,
  now = new Date().toISOString(),
} = {}) {
  if (typeof from !== 'string' || !from.trim()) {
    throw Object.assign(new Error('Skill source path or URL is required'), { code: 'invalid_source' });
  }
  const staged = await stageSkillSource(from, { cwd, mine, fetch });
  try {
    const inspected = staged.skills.map((skill) => ({
      uid: skill.uid,
      name: skill.name,
      version: skill.version ?? null,
      description: skill.description ?? '',
      folder: skill.folder,
      replaces: Boolean(skill.replaces),
      sha256: computeSkillDigest(skill.folder),
      scripts: skill.scripts ?? [],
    }));

    if (expectedVersion) {
      for (const item of inspected) {
        if (!item.version || !satisfiesVersion(item.version, expectedVersion)) {
          throw Object.assign(
            new Error(`Version mismatch for ${item.uid}: found ${item.version ?? 'unversioned'}, expected ${expectedVersion}`),
            { code: 'version_mismatch', uid: item.uid, actual: item.version, expected: expectedVersion },
          );
        }
      }
    }

    if (dryRun) {
      return { ok: true, dryRun: true, action: 'install', source: staged.origin, skills: inspected };
    }

    const lock = readSkillLock(mine);
    assertLockWritable(lock);

    const installed = staged.isRemote && staged.staging
      ? await commitSkills(staged.staging, { mine })
      : await addSkills(/** @type {string} */ (staged.folder), { mine, origin: staged.origin });
    const records = installed.map((skill) => {
      const sha256 = computeSkillDigest(skill.folder);
      const prev = lock.skills[skill.uid];
      const record = {
        uid: skill.uid,
        name: skill.name,
        folderName: basename(skill.folder),
        version: skill.version ?? null,
        sha256,
        origin: staged.origin,
        installedAt: prev?.installedAt ?? now,
        updatedAt: now,
      };
      lock.skills[skill.uid] = record;
      return { ...record, folder: skill.folder, description: skill.description, scripts: skill.scripts };
    });
    await writeSkillLock(mine, lock);
    return { ok: true, dryRun: false, action: 'install', source: staged.origin, skills: records };
  } finally {
    if (staged.isRemote && staged.staging && dryRun) {
      await discardSkills(staged.staging, { mine }).catch(() => {});
    } else if (staged.isRemote && staged.staging && existsSync(staged.staging)) {
      await discardSkills(staged.staging, { mine }).catch(() => {});
    }
  }
}

/**
 * Update an installed personal skill from its original source or a new `--from` source.
 * Verifies semver constraints, blocks accidental downgrades unless allowed, and
 * detects up-to-date installs via version + SHA-256 digest.
 * @param {string} target uid or skill name
 * @param {{
 *   from?: string,
 *   cwd?: string,
 *   mine?: string,
 *   expectedVersion?: string,
 *   allowDowngrade?: boolean,
 *   dryRun?: boolean,
 *   fetch?: (url: string, into: string) => Promise<string>,
 *   now?: string,
 * }} [options]
 */
export async function updateSkill(target, {
  from,
  cwd = process.cwd(),
  mine = mySkillsDir(),
  expectedVersion,
  allowDowngrade = false,
  dryRun = false,
  fetch,
  now = new Date().toISOString(),
} = {}) {
  const mineSkills = skillsIn(mine, 'mine');
  const matches = matchSkillByTarget(mineSkills, target);
  if (!matches.length) {
    throw Object.assign(new Error(`Skill is not installed in ${mine}: ${target}`), { code: 'not_installed' });
  }
  if (matches.length > 1) {
    throw Object.assign(
      new Error(`Multiple installed skills match "${target}": ${matches.map((s) => s.uid).join(', ')}`),
      { code: 'ambiguous_skill' },
    );
  }
  const current = matches[0];
  const lock = readSkillLock(mine);
  assertLockWritable(lock);
  const currentLock = lock.skills[current.uid] ?? null;
  const origins = skillOrigins(mine);
  const origin = origins[basename(current.folder)] ?? currentLock?.origin ?? null;
  const sourceAddress = from ?? origin?.address;
  if (!sourceAddress) {
    throw Object.assign(
      new Error(`No recorded update source for ${current.uid}; pass --from <folder-or-url>`),
      { code: 'no_update_source' },
    );
  }

  const staged = await stageSkillSource(sourceAddress, { cwd, mine, fetch });
  try {
    const candidate = staged.skills.find((s) => s.uid === current.uid);
    if (!candidate) {
      throw Object.assign(
        new Error(`Source ${sourceAddress} does not contain skill ${current.name}`),
        { code: 'skill_missing_in_source' },
      );
    }
    const fromVersion = current.version ?? currentLock?.version ?? null;
    const toVersion = candidate.version ?? null;
    if (expectedVersion && (!toVersion || !satisfiesVersion(toVersion, expectedVersion))) {
      throw Object.assign(
        new Error(`Version mismatch updating ${current.uid}: candidate is ${toVersion ?? 'unversioned'}, expected ${expectedVersion}`),
        { code: 'version_mismatch', uid: current.uid, actual: toVersion, expected: expectedVersion },
      );
    }
    if (!allowDowngrade && fromVersion && toVersion && parseSemver(fromVersion) && parseSemver(toVersion)) {
      if (compareSemver(toVersion, fromVersion) < 0) {
        throw Object.assign(
          new Error(`Refusing to downgrade ${current.uid} from ${fromVersion} to ${toVersion} without --allow-downgrade`),
          { code: 'version_downgrade', uid: current.uid, fromVersion, toVersion },
        );
      }
    }

    const previousSha256 = computeSkillDigest(current.folder);
    const nextSha256 = computeSkillDigest(candidate.folder);
    if (fromVersion === toVersion && previousSha256 === nextSha256) {
      return {
        ok: true,
        dryRun,
        status: 'up-to-date',
        uid: current.uid,
        name: current.name,
        fromVersion,
        toVersion,
        sha256: previousSha256,
      };
    }
    if (dryRun) {
      return {
        ok: true,
        dryRun: true,
        status: 'update-available',
        uid: current.uid,
        name: current.name,
        fromVersion,
        toVersion,
        previousSha256,
        nextSha256,
      };
    }

    // Commit only the skill that passed the version and digest checks above. A source
    // folder can hold several skills, and installing all of them would add skills that
    // were never preflighted.
    // The uid is a sanitized form of the name, so a front-matter name like `../launch-extra`
    // still matches the installed skill and would escape this temp directory.
    if (typeof candidate.name !== 'string' || !/^[A-Za-z0-9._-]+$/.test(candidate.name) || candidate.name === '.' || candidate.name === '..') {
      throw Object.assign(
        new Error(`Skill name ${JSON.stringify(candidate.name)} is not a single path segment`),
        { code: 'invalid_skill_name' },
      );
    }
    const stagedSkill = await mkdtemp(join(tmpdir(), 'framino-skill-update-'));
    let updated;
    try {
      await cp(candidate.folder, join(stagedSkill, candidate.name), { recursive: true });
      updated = await addSkills(join(stagedSkill, candidate.name), { mine, origin: staged.origin });
    } finally {
      await rm(stagedSkill, { recursive: true, force: true }).catch(() => {});
    }
    const kept = updated.find((s) => s.name === current.name);
    if (!kept) {
      throw Object.assign(
        new Error(`Update of ${current.uid} installed ${updated.map((s) => s.name).join(', ') || 'nothing'}, not ${current.name}`),
        { code: 'update_mismatch' },
      );
    }
    const finalSha256 = computeSkillDigest(kept.folder);
    lock.skills[kept.uid] = {
      uid: kept.uid,
      name: kept.name,
      folderName: basename(kept.folder),
      version: kept.version ?? null,
      sha256: finalSha256,
      origin: staged.origin,
      installedAt: currentLock?.installedAt ?? now,
      updatedAt: now,
    };
    await writeSkillLock(mine, lock);
    return {
      ok: true,
      dryRun: false,
      status: 'updated',
      uid: kept.uid,
      name: kept.name,
      fromVersion,
      toVersion: kept.version ?? null,
      previousSha256,
      sha256: finalSha256,
      folder: kept.folder,
    };
  } finally {
    if (staged.isRemote && staged.staging && existsSync(staged.staging)) {
      await discardSkills(staged.staging, { mine }).catch(() => {});
    }
  }
}

/**
 * Verify one skill's version, SKILL.md structure, and lockfile SHA-256 integrity.
 * @param {string} target
 * @param {{
 *   project?: string | null,
 *   mine?: string,
 *   official?: string,
 *   bundledDir?: string | null,
 *   expectedVersion?: string,
 *   checkIntegrity?: boolean,
 * }} [options]
 */
export function verifySkillVersion(target, {
  project = null,
  mine = mySkillsDir(),
  official = officialSkillsDir(),
  bundledDir = REPO_SKILLS_DIR,
  expectedVersion,
  checkIntegrity = true,
} = {}) {
  const all = querySkills({ project, mine, official, bundledDir });
  const matches = matchSkillByTarget(all, target);
  if (!matches.length) {
    return {
      ok: false,
      status: 'not_found',
      target,
      uid: null,
      name: null,
      version: null,
      expectedVersion: expectedVersion ?? null,
      sha256: null,
      lockedSha256: null,
      issues: [{ code: 'not_found', message: `Skill not found: ${target}` }],
    };
  }
  if (matches.length > 1) {
    return {
      ok: false,
      status: 'ambiguous',
      target,
      uid: null,
      name: null,
      version: null,
      expectedVersion: expectedVersion ?? null,
      sha256: null,
      lockedSha256: null,
      issues: [{ code: 'ambiguous', message: `Multiple skills match "${target}": ${matches.map((s) => s.uid).join(', ')}` }],
    };
  }

  const skill = matches[0];
  /** @type {{ code: string, message: string }[]} */
  const issues = [];
  if (skill.lockCorrupt) issues.push(skill.lockCorrupt);
  if (!existsSync(join(skill.folder, SKILL_FILE))) {
    issues.push({ code: 'missing_skill_file', message: `Missing ${SKILL_FILE} in ${skill.folder}` });
  }
  if (skill.version && !parseSemver(skill.version)) {
    issues.push({ code: 'invalid_semver', message: `Skill version "${skill.version}" is not valid semver` });
  }
  if (expectedVersion) {
    if (!skill.version) {
      issues.push({ code: 'missing_version', message: `Skill ${skill.uid} has no version, expected ${expectedVersion}` });
    } else if (!satisfiesVersion(skill.version, expectedVersion)) {
      issues.push({
        code: 'version_mismatch',
        message: `Skill ${skill.uid} is version ${skill.version}, expected ${expectedVersion}`,
      });
    }
  }

  const sha256 = existsSync(skill.folder) && statSync(skill.folder).isDirectory()
    ? computeSkillDigest(skill.folder)
    : null;
  const locked = skill.lock;
  if (locked) {
    if (locked.version && skill.version !== locked.version) {
      issues.push({
        code: 'lock_version_mismatch',
        message: `Skill ${skill.uid} version on disk (${skill.version ?? 'none'}) differs from lockfile (${locked.version})`,
      });
    }
    if (checkIntegrity && locked.sha256 && sha256 !== locked.sha256) {
      issues.push({
        code: 'integrity_mismatch',
        message: `Skill ${skill.uid} content digest changed since installation (expected ${locked.sha256.slice(0, 12)}, got ${String(sha256).slice(0, 12)})`,
      });
    }
  }

  const status = issues.length === 0 ? 'verified' : issues[0].code;
  return {
    ok: issues.length === 0,
    status,
    target,
    uid: skill.uid,
    name: skill.name,
    source: skill.source,
    version: skill.version,
    expectedVersion: expectedVersion ?? null,
    sha256,
    lockedSha256: locked?.sha256 ?? null,
    issues,
  };
}

/**
 * Verify all installed personal skills against lockfile integrity and optional expected version map.
 * @param {{
 *   mine?: string,
 *   expectedVersions?: Record<string, string>,
 *   checkIntegrity?: boolean,
 * }} [options]
 */
export function verifyAllInstalledSkills({ mine = mySkillsDir(), expectedVersions = {}, checkIntegrity = true } = {}) {
  const lock = readSkillLock(mine);
  if (lock.corrupt) {
    return {
      ok: false,
      checked: 1,
      results: [{
        ok: false,
        status: 'corrupt_lock',
        target: null,
        uid: null,
        name: null,
        source: 'mine',
        version: null,
        expectedVersion: null,
        sha256: null,
        lockedSha256: null,
        issues: [lock.corrupt],
      }],
    };
  }
  const installed = querySkills({ mine, source: 'mine', includeCore: false, includeBundled: false });
  const results = installed.map((skill) => verifySkillVersion(skill.uid, {
    mine,
    bundledDir: null,
    expectedVersion: expectedVersions[skill.uid] ?? expectedVersions[skill.name],
    checkIntegrity,
  }));
  for (const [key, expected] of Object.entries(expectedVersions)) {
    if (!results.some((r) => r.uid === key || r.name === key)) {
      results.push({
        ok: false,
        status: 'not_found',
        target: key,
        uid: null,
        name: null,
        source: 'mine',
        version: null,
        expectedVersion: expected,
        sha256: null,
        lockedSha256: null,
        issues: [{ code: 'not_found', message: `Expected skill is not installed: ${key}` }],
      });
    }
  }
  return {
    ok: results.every((r) => r.ok),
    checked: results.length,
    results,
  };
}
