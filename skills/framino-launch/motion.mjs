// Framino Launch Kit v0.2: public motion component contract, five free native OpenFilm components,
// and fail-closed loader for controlled private paid-kit distributions.
// The frozen v1 component protocol (protocol.mjs) stays the boundary other agents integrate against.

import { isAbsolute, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  SCHEMA_VERSION,
  VERSION,
  KIT_VERSION,
  ASPECT_RATIOS,
  CATEGORIES,
  VIEWPORTS,
  isRecord,
  validateScene,
  buildStandalonePage,
} from './schema.mjs';
import {
  COMPONENT_CATALOG,
  TEMPLATE_CATALOG,
  CATEGORY_COUNTS,
  getComponentMeta,
  getTemplateMeta,
  listCatalog,
} from './catalog.mjs';
import { FREE_RENDERERS } from './free-components.mjs';
import { COMPONENT_PROTOCOL_VERSION, MOTION_ENGINE } from './protocol.mjs';

export {
  SCHEMA_VERSION,
  VERSION,
  KIT_VERSION,
  ASPECT_RATIOS,
  CATEGORIES,
  VIEWPORTS,
  COMPONENT_CATALOG as catalog,
  TEMPLATE_CATALOG as templateCatalog,
  CATEGORY_COUNTS,
  getComponentMeta,
  getTemplateMeta,
  listCatalog,
};

// Public repository registry ships ONLY the five free components.
export const registry = Object.freeze(
  COMPONENT_CATALOG.filter((item) => item.access === 'free'),
);

const FREE_IDS = new Set(registry.map((item) => item.id));
const PAID_COMPONENT_IDS = new Set(
  COMPONENT_CATALOG.filter((item) => item.access === 'paid').map((item) => item.id),
);
const PAID_TEMPLATE_IDS = new Set(
  TEMPLATE_CATALOG.filter((item) => item.access === 'paid').map((item) => item.id),
);

const privateRenderers = new Map();
const privateTemplates = new Map();
let loadedPackInfo = null;

function paidPackError(kind, id) {
  const err = new Error(
    `Paid ${kind} "${id}" is not installed in the public repository. `
    + 'Load a controlled local Framino Launch Kit private pack via loadPrivatePack(path), --pack <path>, or FRAMINO_LAUNCH_PACK.',
  );
  err.code = 'PAID_PACK_REQUIRED';
  return err;
}

export function registerPrivatePack(pack) {
  if (!isRecord(pack)) throw new TypeError('Private pack must export an object');
  if (pack.schemaVersion !== SCHEMA_VERSION) {
    throw new Error(
      `Incompatible private pack schemaVersion: expected ${SCHEMA_VERSION}, got ${String(pack.schemaVersion)}`,
    );
  }
  if (!isRecord(pack.renderers) || !isRecord(pack.templates)) {
    throw new TypeError('Private pack must provide renderers and templates objects');
  }

  const nextRenderers = new Map();
  for (const [id, fn] of Object.entries(pack.renderers)) {
    if (FREE_IDS.has(id)) throw new Error(`Private pack cannot override free component: ${id}`);
    if (!PAID_COMPONENT_IDS.has(id)) throw new Error(`Private pack contains unknown paid component: ${id}`);
    if (typeof fn !== 'function') throw new TypeError(`Renderer for ${id} must be a function`);
    nextRenderers.set(id, fn);
  }

  const nextTemplates = new Map();
  for (const [id, fn] of Object.entries(pack.templates)) {
    if (id === 'saas-product-launch') throw new Error('Private pack cannot override free template: saas-product-launch');
    if (!PAID_TEMPLATE_IDS.has(id)) throw new Error(`Private pack contains unknown paid template: ${id}`);
    if (typeof fn !== 'function') throw new TypeError(`Template builder for ${id} must be a function`);
    nextTemplates.set(id, fn);
  }

  privateRenderers.clear();
  for (const [k, v] of nextRenderers) privateRenderers.set(k, v);
  privateTemplates.clear();
  for (const [k, v] of nextTemplates) privateTemplates.set(k, v);

  loadedPackInfo = Object.freeze({
    loaded: true,
    packVersion: typeof pack.packVersion === 'string' ? pack.packVersion : KIT_VERSION,
    schemaVersion: pack.schemaVersion,
    componentsLoaded: privateRenderers.size,
    templatesLoaded: privateTemplates.size,
  });
  return loadedPackInfo;
}

export async function loadPrivatePack(packPath) {
  if (typeof packPath !== 'string' || !packPath.trim()) {
    throw new TypeError('Private pack path must be a non-empty local file path');
  }
  if (!isAbsolute(packPath) && /^[a-z][a-z0-9+.-]*:/i.test(packPath)) {
    throw new TypeError('Private pack path must be a local filesystem path, not a URL');
  }
  const absPath = resolve(packPath);
  const mod = await import(pathToFileURL(absPath).href);
  const pack = isRecord(mod.default) ? mod.default : mod;
  return registerPrivatePack(pack);
}

export function clearPrivatePack() {
  privateRenderers.clear();
  privateTemplates.clear();
  loadedPackInfo = null;
}

export function getPrivatePackStatus() {
  if (loadedPackInfo) return loadedPackInfo;
  return Object.freeze({
    loaded: false,
    packVersion: null,
    schemaVersion: SCHEMA_VERSION,
    componentsLoaded: 0,
    templatesLoaded: 0,
  });
}

export function hasRenderer(id) {
  return Object.hasOwn(FREE_RENDERERS, id) || privateRenderers.has(id);
}

export function hasTemplate(id) {
  return id === 'saas-product-launch' || privateTemplates.has(id);
}

export function listInstalledComponents() {
  return COMPONENT_CATALOG.filter((item) => hasRenderer(item.id));
}

export function listInstalledTemplates() {
  return TEMPLATE_CATALOG.filter((item) => hasTemplate(item.id));
}

// Returns an installed, runnable component definition (free, or loaded via controlled private pack).
export function component(id) {
  const meta = getComponentMeta(id);
  if (!hasRenderer(id)) throw paidPackError('motion component', id);
  return meta;
}

// Validates any scene against the shared 30-component public contract.
// A pinned version must match the catalog exactly, which is the frozen protocol rule.
export function normalizeScene(input) {
  if (!isRecord(input)) throw new TypeError('Expected a motion scene');
  const def = getComponentMeta(input.id);
  if (input.version !== undefined && input.version !== def.version) {
    throw new Error(`Component ${def.id} requires version ${def.version}`);
  }
  return validateScene(def, input);
}

// Renders a deterministic, CSP-strict standalone OpenFilm page.
// Paid components fail closed unless a controlled local private pack is loaded.
export function renderPage(input) {
  const scene = normalizeScene(input);
  const renderer = FREE_RENDERERS[scene.id] ?? privateRenderers.get(scene.id);
  if (!renderer) throw paidPackError('motion component', scene.id);
  return renderer(scene, { buildStandalonePage });
}

/** The frozen v1 boundary consumed by component browsers, Studio integrations and agent tooling. */
export const motionAdapter = Object.freeze({
  protocolVersion: COMPONENT_PROTOCOL_VERSION,
  engine: MOTION_ENGINE,
  registry,
  resolve: component,
  normalize: normalizeScene,
  render: renderPage,
});

function safeSlug(product) {
  const cleaned = String(product || 'framino').toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 24);
  return cleaned || 'framino';
}

function safeInitials(product) {
  const cleaned = String(product || 'FR').replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase();
  return cleaned || 'FR';
}

function trimText(value, max) {
  const text = String(value ?? '');
  return text.length > max ? text.slice(0, max) : text;
}

// Free template: 6 scenes, 30 seconds total, 16:9 and 9:16, zero paid dependencies.
export function launchTemplate({
  aspectRatio = '16:9',
  product = 'Framino',
  screenshot = '',
  accentColor = '#64836D',
  background,
} = {}) {
  const name = trimText(product || 'Framino', 48);
  const slug = safeSlug(name);
  const lightBg = background ?? '#F5F7F1';
  const darkBg = background ?? '#0E1110';
  const scenes = [
    {
      id: 'brand-reveal',
      duration: 4,
      props: {
        eyebrow: 'LAUNCH FILM',
        title: name,
        subtitle: 'Meet a better way to create.',
        initials: safeInitials(name),
        background: darkBg,
      },
    },
    {
      id: 'title-reveal',
      duration: 5,
      props: {
        eyebrow: 'THE SHIFT',
        title: 'From idea to film.',
        subtitle: 'Make your next launch sharper, faster, and fully editable.',
        align: 'left',
        background: lightBg,
      },
    },
    {
      id: 'product-browser-reveal',
      duration: 8,
      props: {
        eyebrow: 'PRODUCT TOUR',
        title: 'Your workflow, in one place.',
        subtitle: 'Arrange scenes, tune timing, and keep every frame deterministic.',
        label: name,
        url: 'app.' + slug + '.dev/studio',
        screenshot,
        background: darkBg,
      },
    },
    {
      id: 'metric-count',
      duration: 4,
      props: {
        eyebrow: 'CREATIVE CONTROL',
        title: 'Made for creative control.',
        subtitle: 'Demo metric: replace with your verified data.',
        value: 100,
        unit: '%',
        delta: 'Local render · Editable timeline',
        background: lightBg,
      },
    },
    {
      id: 'title-reveal',
      duration: 5,
      props: {
        eyebrow: 'NO LOCK-IN',
        title: 'Create freely.',
        subtitle: 'Keep every scene, override, and export in your own folder.',
        align: 'center',
        background: darkBg,
      },
    },
    {
      id: 'cta-card',
      duration: 4,
      props: {
        eyebrow: 'START TODAY',
        title: trimText('Get started with ' + name, 120),
        subtitle: 'Make something worth sharing.',
        action: 'Explore the toolkit',
        url: slug + '.dev',
        background: lightBg,
      },
    },
  ];
  return scenes.map((scene) =>
    normalizeScene({
      ...scene,
      aspectRatio,
      props: { ...scene.props, accentColor },
    }),
  );
}

// Builds any template (free saas-product-launch, or one of the 4 paid templates when a private pack is loaded).
export function buildTemplate(templateId = 'saas-product-launch', options = {}) {
  const meta = getTemplateMeta(templateId);
  const aspectRatio = options.aspectRatio ?? '16:9';
  if (!ASPECT_RATIOS.includes(aspectRatio)) {
    throw new RangeError('Unsupported aspect ratio: ' + aspectRatio);
  }
  if (templateId === 'saas-product-launch') {
    const scenes = launchTemplate({ ...options, aspectRatio });
    const duration = Math.round(scenes.reduce((sum, s) => sum + s.duration, 0) * 1000) / 1000;
    return { template: meta, aspectRatio, duration, scenes, overlays: [] };
  }
  const builder = privateTemplates.get(templateId);
  if (!builder) throw paidPackError('video template', templateId);
  const raw = builder({ ...options, aspectRatio, normalizeScene });
  if (!isRecord(raw) || !Array.isArray(raw.scenes) || raw.scenes.length === 0) {
    throw new Error(`Private template "${templateId}" returned an invalid scene list`);
  }
  const scenes = raw.scenes.map((scene) => normalizeScene({ ...scene, aspectRatio }));
  const overlays = (raw.overlays ?? []).map((entry) => {
    if (!isRecord(entry) || !Number.isFinite(entry.at) || entry.at < 0) {
      throw new TypeError(`Invalid overlay entry in template "${templateId}"`);
    }
    const scene = normalizeScene({ ...entry.scene, aspectRatio });
    const def = getComponentMeta(scene.id);
    if (!def.composable.overlay) {
      throw new TypeError(`Overlay clip "${scene.id}" must be an overlay-capable component`);
    }
    return { at: Math.round(entry.at * 1000) / 1000, scene };
  });
  const duration = Math.round(scenes.reduce((sum, s) => sum + s.duration, 0) * 1000) / 1000;
  return { template: meta, aspectRatio, duration, scenes, overlays };
}
