import type { Clip, Film, Op } from '../api';
import { escapeJSON, isHexColor, validateField, validateScene } from '../../../../../../skills/framino-launch/schema.mjs';

export type Values = { [name: string]: Value };
export type Value = string | number | boolean | (string | Values)[];
export type Field = {
  type: 'string' | 'number' | 'boolean' | 'enum' | 'asset' | 'color' | 'stringList' | 'series' | 'items';
  minLength?: number; maxLength?: number; min?: number; max?: number; integer?: boolean; values?: readonly string[];
  allowTransparent?: boolean; positive?: boolean; minItems?: number; maxItems?: number; itemMaxLength?: number;
  itemSchema?: Record<string, Field>; default?: Value;
};
export type MotionDefinition = {
  id: string; version: string; duration: number; schema: Record<string, Field>; props: Values;
  category: string; access: string; schemaVersion: number; aspectRatios: readonly string[];
  landscape: string; portrait: string;
};
export type MotionKit = { status: 'free' | 'installed' | 'unavailable'; pages: readonly MotionDefinition[] };
export type Scene = { id: string; version: string; duration: number; aspectRatio: '16:9' | '9:16'; props: Values };
export type Source = { clip: Clip; scene: Scene; rev: string };
export type Change = { scene: Scene; page: string; source?: Source; length: number };

export const STRICT_MOTION_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'";

export const BRAND_FONTS = {
  default: '',
  'editorial-sans': '"Inter", "SF Pro Display", "Segoe UI", system-ui, sans-serif',
  'geometric-sans': '"Plus Jakarta Sans", "Avenir Next", "Segoe UI", system-ui, sans-serif',
  'humanist-serif': '"Newsreader", "Iowan Old Style", Georgia, "Times New Roman", serif',
  'technical-mono': '"JetBrains Mono", "SF Mono", "Cascadia Mono", Consolas, monospace',
} as const;
export type BrandFont = keyof typeof BRAND_FONTS;
export const BRAND_FONT_IDS = Object.keys(BRAND_FONTS) as readonly BrandFont[];

export type BrandConfig = {
  name: string;
  initials: string;
  accentColor: string;
  background: string;
  fontStack: BrandFont;
};

export const DEFAULT_BRAND: BrandConfig = {
  name: '',
  initials: '',
  accentColor: '',
  background: '',
  fontStack: 'default',
};

export const BRAND_ATTRS = {
  name: 'data-framino-brand-name',
  initials: 'data-framino-brand-initials',
  accentColor: 'data-framino-brand-accent',
  background: 'data-framino-brand-background',
  fontStack: 'data-framino-brand-font',
} as const;
export const APPLIED_BRAND_NAME_ATTR = 'data-framino-brand-applied-name';
export const MANUAL_ATTR = 'data-framino-manual';

const BRAND_CONTROLLED_PROPS = new Set(['accentColor', 'background', 'initials', 'brandName', 'title', 'label', 'appName']);
const CONTROL_CHAR_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const SAFE_FOLDER_PATH_RE = /^\/[A-Za-z0-9/._-]*\/$/;
const payload = /(<script id="scene-data" type="application\/json">)([^<]+)<\/script>/;

export function hasStrictMotionCsp(page: string): boolean {
  return page.includes(`<meta http-equiv="Content-Security-Policy" content="${STRICT_MOTION_CSP}">`) && !/<base\b/i.test(page);
}

export function isBrandFont(value: unknown): value is BrandFont {
  return typeof value === 'string' && Object.hasOwn(BRAND_FONTS, value);
}

export function brandValid(brand: BrandConfig): boolean {
  if (typeof brand.name !== 'string' || brand.name.length > 36 || CONTROL_CHAR_RE.test(brand.name)) return false;
  if (typeof brand.initials !== 'string' || brand.initials.length > 4 || CONTROL_CHAR_RE.test(brand.initials)) return false;
  if (brand.accentColor !== '' && !isHexColor(brand.accentColor)) return false;
  if (brand.background !== '' && !isHexColor(brand.background)) return false;
  if (!isBrandFont(brand.fontStack)) return false;
  return true;
}

export function normalizeBrand(raw?: Partial<BrandConfig> | null): BrandConfig {
  const name = typeof raw?.name === 'string' && raw.name.length <= 36 && !CONTROL_CHAR_RE.test(raw.name) ? raw.name.trim() : '';
  const initials = typeof raw?.initials === 'string' && raw.initials.length <= 4 && !CONTROL_CHAR_RE.test(raw.initials) ? raw.initials.trim() : '';
  const accentColor = typeof raw?.accentColor === 'string' && isHexColor(raw.accentColor) ? raw.accentColor : '';
  const background = typeof raw?.background === 'string' && isHexColor(raw.background) ? raw.background : '';
  const fontStack = isBrandFont(raw?.fontStack) ? raw.fontStack : 'default';
  return { name, initials, accentColor, background, fontStack };
}

export function hasBrandConfig(brand: BrandConfig): boolean {
  return Boolean(brand.name || brand.initials || brand.accentColor || brand.background || brand.fontStack !== 'default');
}

export function brandEqual(a: BrandConfig, b: BrandConfig): boolean {
  return a.name === b.name && a.initials === b.initials && a.accentColor === b.accentColor
    && a.background === b.background && a.fontStack === b.fontStack;
}

export function brandAttrs(brand: BrandConfig): Record<string, string> {
  if (!brandValid(brand)) throw new Error('invalid-brand');
  const out: Record<string, string> = {};
  if (brand.name.trim()) out[BRAND_ATTRS.name] = brand.name.trim();
  if (brand.initials.trim()) out[BRAND_ATTRS.initials] = brand.initials.trim();
  if (brand.accentColor) out[BRAND_ATTRS.accentColor] = brand.accentColor;
  if (brand.background) out[BRAND_ATTRS.background] = brand.background;
  if (brand.fontStack !== 'default') out[BRAND_ATTRS.fontStack] = brand.fontStack;
  return out;
}

export function withBrandAttrs(attrs: Record<string, string> | undefined, brand: BrandConfig): Record<string, string> | undefined {
  const next: Record<string, string> = { ...(attrs ?? {}) };
  for (const attr of Object.values(BRAND_ATTRS)) delete next[attr];
  Object.assign(next, brandAttrs(brand));
  return Object.keys(next).length ? next : undefined;
}

export function withAppliedBrandAttrs(attrs: Record<string, string> | undefined, brand: BrandConfig): Record<string, string> | undefined {
  const next: Record<string, string> = { ...(withBrandAttrs(attrs, brand) ?? {}) };
  const trimmedName = brand.name.trim();
  if (trimmedName) next[APPLIED_BRAND_NAME_ATTR] = trimmedName;
  else delete next[APPLIED_BRAND_NAME_ATTR];
  return Object.keys(next).length ? next : undefined;
}

export function appliedBrandNameOf(clip: Clip, fallback: string): string {
  return clip.attrs?.[APPLIED_BRAND_NAME_ATTR] ?? clip.attrs?.[BRAND_ATTRS.name] ?? fallback;
}

function hasBrandAttr(attrs?: Record<string, string>): boolean {
  return Boolean(attrs && Object.values(BRAND_ATTRS).some(key => key in attrs));
}

export function readProjectBrand(film: Film | null | undefined): BrandConfig {
  if (!film?.tracks?.length) return { ...DEFAULT_BRAND };
  const findCarrier = (clips: readonly Clip[]) =>
    clips.find(c => c.attrs?.['data-framino-motion'] && hasBrandAttr(c.attrs))
    ?? clips.find(c => hasBrandAttr(c.attrs));
  const unlocked = film.tracks.filter(tr => !tr.locked).flatMap(tr => tr.clips);
  const locked = film.tracks.filter(tr => tr.locked).flatMap(tr => tr.clips);
  const carrier = findCarrier(unlocked) ?? (unlocked.length === 0 ? findCarrier(locked) : undefined);
  if (!carrier?.attrs) return { ...DEFAULT_BRAND };
  return normalizeBrand({
    name: carrier.attrs[BRAND_ATTRS.name],
    initials: carrier.attrs[BRAND_ATTRS.initials],
    accentColor: carrier.attrs[BRAND_ATTRS.accentColor],
    background: carrier.attrs[BRAND_ATTRS.background],
    fontStack: carrier.attrs[BRAND_ATTRS.fontStack] as BrandFont | undefined,
  });
}

export function manualKeysOf(attrs?: Record<string, string>): Set<string> {
  const raw = attrs?.[MANUAL_ATTR];
  if (!raw) return new Set();
  return new Set(raw.split(',').map(k => k.trim()).filter(k => BRAND_CONTROLLED_PROPS.has(k)));
}

export function withManualKeys(attrs: Record<string, string> | undefined, keys: Iterable<string>): Record<string, string> {
  const next: Record<string, string> = { ...(attrs ?? {}) };
  const sorted = [...new Set([...keys].filter(k => BRAND_CONTROLLED_PROPS.has(k)))].sort();
  if (sorted.length) next[MANUAL_ATTR] = sorted.join(',');
  else delete next[MANUAL_ATTR];
  return next;
}

export function changedBrandKeys(before: Values, after: Values): string[] {
  const changed: string[] = [];
  for (const key of BRAND_CONTROLLED_PROPS) {
    if (key in before && key in after && JSON.stringify(before[key]) !== JSON.stringify(after[key])) changed.push(key);
  }
  return changed;
}

export function brandFontOfClip(clip: Clip | undefined): BrandFont {
  const list = Array.isArray(clip?.overrides) ? clip.overrides : [];
  const body = list.find((o): o is { at: string; style?: Record<string, unknown> } =>
    Boolean(o && typeof o === 'object' && (o as { at?: unknown }).at === 'body' && (o as { n?: unknown }).n === undefined));
  const family = body?.style?.fontFamily;
  if (typeof family !== 'string') return 'default';
  return BRAND_FONT_IDS.find(id => id !== 'default' && BRAND_FONTS[id] === family) ?? 'default';
}

export function withBrandOverrides(
  overrides: readonly unknown[] | undefined,
  fontStack: BrandFont,
  previousFontStack?: BrandFont,
): unknown[] | undefined {
  const list = Array.isArray(overrides) ? overrides.map(o => (o && typeof o === 'object' ? structuredClone(o) : o)) : [];
  const targetCss = BRAND_FONTS[fontStack];
  const knownBrandStacks = new Set<string>(Object.values(BRAND_FONTS).filter(Boolean));
  const prevCss = previousFontStack ? BRAND_FONTS[previousFontStack] : '';
  const idx = list.findIndex(o => Boolean(o && typeof o === 'object' && (o as { at?: unknown }).at === 'body' && (o as { n?: unknown }).n === undefined));
  if (idx >= 0) {
    const entry = list[idx] as { at: string; style?: Record<string, unknown>; [k: string]: unknown };
    const currentFamily = entry.style?.fontFamily;
    // Preserve a person's custom body fontFamily that did not come from Framino Brand Controls.
    if (typeof currentFamily === 'string' && currentFamily && currentFamily !== prevCss && !knownBrandStacks.has(currentFamily)) {
      return list.length ? list : undefined;
    }
    const style = { ...(entry.style ?? {}) };
    if (targetCss) style.fontFamily = targetCss;
    else delete style.fontFamily;
    if (Object.keys(style).length) entry.style = style;
    else delete entry.style;
    const remaining = Object.keys(entry).filter(k => k !== 'at');
    if (!remaining.length) list.splice(idx, 1);
  } else if (targetCss) {
    list.push({ at: 'body', style: { fontFamily: targetCss } });
  }
  return list.length ? list : undefined;
}

export function applyBrandToScene(
  def: MotionDefinition,
  scene: Scene,
  brand: BrandConfig,
  options?: { manual?: ReadonlySet<string>; previousBrand?: BrandConfig },
): Scene {
  if (!brandValid(brand)) throw new Error('invalid-brand');
  const manual = options?.manual ?? new Set<string>();
  const prev = options?.previousBrand;
  const props: Values = structuredClone(scene.props);
  const trySet = (key: string, value: Value) => {
    const spec = def.schema[key];
    if (!spec || manual.has(key)) return;
    try { props[key] = validateField(key, value, spec); } catch { /* keep existing valid value */ }
  };
  if (brand.accentColor) trySet('accentColor', brand.accentColor);
  if (brand.background && props.background !== 'transparent') trySet('background', brand.background);
  if (brand.initials.trim()) trySet('initials', brand.initials.trim());
  if (brand.name.trim()) {
    const name = brand.name.trim();
    trySet('brandName', name);
    const canReplaceCopy = (key: string) => {
      if (manual.has(key) || !(key in def.schema)) return false;
      const cur = props[key];
      return cur === def.props[key] || Boolean(prev?.name && cur === prev.name);
    };
    if (def.id === 'brand-reveal' && canReplaceCopy('title')) trySet('title', name);
    if (def.id === 'product-browser-reveal' && canReplaceCopy('label')) trySet('label', name);
    if (def.id === 'mobile-device-showcase' && canReplaceCopy('appName')) trySet('appName', name);
  }
  return { ...scene, props };
}

export function brandPersistOps(film: Film, brand: BrandConfig): Op[] {
  if (!brandValid(brand)) throw new Error('invalid-brand');
  const unlocked = film.tracks.filter(tr => !tr.locked).flatMap(tr => tr.clips);
  if (!unlocked.length) return [];
  const motionClips = unlocked.filter(c => Boolean(c.attrs?.['data-framino-motion']));
  const targets = motionClips.length ? motionClips : [unlocked[0]!];
  const ops: Op[] = [];
  for (const clip of targets) {
    const prevAttrs = clip.attrs;
    let attrs = withBrandAttrs(prevAttrs, brand);
    // When saving brand metadata without syncing scene HTML yet, remember the prior synced brand name
    // so a subsequent Apply still recognizes and replaces brand-managed copy in the scene HTML.
    const prevName = prevAttrs?.[BRAND_ATTRS.name];
    if (prevAttrs?.['data-framino-motion'] && prevName && !prevAttrs[APPLIED_BRAND_NAME_ATTR] && prevName !== brand.name.trim()) {
      attrs = { ...(attrs ?? {}), [APPLIED_BRAND_NAME_ATTR]: prevName };
    }
    if (JSON.stringify(attrs ?? null) === JSON.stringify(prevAttrs ?? null)) continue;
    ops.push({ op: 'fields', clip: clip.id, fields: { attrs: attrs ?? null } });
  }
  return ops;
}

// The authenticated endpoint supplies trusted templates, never project HTML. Reject partial
// packs as a unit so neither inspector nor library can shadow a bundled component.
export function mergeMotionKit(free: readonly MotionDefinition[], kit?: MotionKit): MotionKit {
  const fallback: MotionKit = { status: kit?.status === 'free' ? 'free' : 'unavailable', pages: free };
  if (kit?.status !== 'installed' || !Array.isArray(kit.pages) || kit.pages.length !== 25) return fallback;
  const ids = new Set(free.map(def => def.id));
  try {
    for (const def of kit.pages) {
      if (def.access !== 'paid' || def.schemaVersion !== 1 || !/^[a-z][a-z0-9-]+$/.test(def.id) || ids.has(def.id)) return fallback;
      ids.add(def.id);
      for (const aspectRatio of ['16:9', '9:16'] as const) {
        const page = aspectRatio === '16:9' ? def.landscape : def.portrait;
        if (!hasStrictMotionCsp(page)) return fallback;
        const data = payload.exec(page)?.[2];
        if (!data || data !== escapeJSON(validateScene(def, { aspectRatio }))) return fallback;
      }
    }
    return { status: 'installed', pages: [...free, ...kit.pages] };
  } catch { return fallback; }
}

export function replaceScene(previous: Scene, next: MotionDefinition): Scene {
  const props = { ...next.props };
  for (const name of ['title', 'subtitle', 'accentColor', 'background'] as const) {
    const spec = next.schema[name];
    if (!spec || (name === 'background' && next.props.background === 'transparent')) continue;
    try { props[name] = validateField(name, previous.props[name], spec); }
    catch { /* Keep the target default for incompatible text or transparent colors. */ }
  }
  return { id: next.id, version: next.version, aspectRatio: previous.aspectRatio, duration: next.duration, props };
}

export const seriesFields: Record<string, Field> = {
  label: { type: 'string', minLength: 1, maxLength: 48 }, value: { type: 'number', min: -1e9, max: 1e9 },
  display: { type: 'string', maxLength: 24 }, accent: { type: 'boolean' },
};

export function listSettings(spec: Field) {
  const min = spec.minItems ?? (spec.type === 'series' ? 2 : 1);
  const max = spec.maxItems ?? (spec.type === 'stringList' ? 12 : 8);
  const fields = spec.type === 'series' ? seriesFields : spec.itemSchema;
  function create(): string | Values {
    if (!fields) return '';
    if (spec.type === 'series') return { label: '', value: spec.positive ? 1 : 0 };
    return Object.fromEntries(Object.entries(fields).map(([key, field]) => [key,
      structuredClone(field.default ?? (field.type === 'boolean' ? false : field.type === 'number' ? 0 : '')),
    ]));
  }
  return { min, max, fields, create };
}

export function fieldValid(name: string, value: Value, spec: Field) {
  try { validateField(name, value, spec); return true; } catch { return false; }
}

// Resolve all ../assets/ references in this opaque-origin srcdoc as if it lived in scenes/.
// The saved page and its CSP stay untouched. Never interpolate project text into executable JS.
export function previewPage(page: string, folder: string) {
  if (!folder || !hasStrictMotionCsp(page) || !payload.exec(page)?.[2].includes('"assets/') || !URL.canParse(folder)) return page;
  if (/[?#;\\]|(?:^|\/)\.\.(?:\/|$)|%2e|%2f|%5c/i.test(folder)) return page;
  const root = new URL(folder);
  if (!['http:', 'https:'].includes(root.protocol) || root.username || root.password || root.search || root.hash) return page;
  if (!SAFE_FOLDER_PATH_RE.test(root.pathname) || root.pathname.split('/').includes('..')) return page;
  const base = new URL('scenes/', root);
  return page.replace("img-src 'self'", () => `img-src ${new URL('assets/', root).href}`)
    .replace("base-uri 'none'", () => `base-uri ${root.origin}`)
    .replace('</head>', () => `<base href="${base.href}"></head>`);
}

// Only the official page is executable. Project HTML is compared as text, never used as a preview template.
export function renderMotion(def: MotionDefinition, input: Scene) {
  if (input.id !== def.id || input.version !== def.version) throw new Error('version');
  const scene = validateScene(def, input);
  const page = scene.aspectRatio === '16:9' ? def.landscape : def.portrait;
  return page.replace(payload, (_, start) => start + escapeJSON(scene) + '</script>');
}

export function readMotion(def: MotionDefinition, clip: Clip, page: string): Scene {
  const data = payload.exec(page)?.[2];
  if (!data || def.id !== clip.attrs?.['data-framino-motion'] || def.version !== clip.attrs['data-framino-motion-version']) throw new Error('unsupported');
  const scene = JSON.parse(data) as Scene;
  if (renderMotion(def, scene) !== page) throw new Error('modified');
  return scene;
}

export function lengthOf({ clip, scene }: Source) {
  return Math.round(((clip.time?.[1] ?? scene.duration) - (clip.time?.[0] ?? 0)) * 1000 / (clip.speed ?? 1)) / 1000;
}

export function motionChange(def: MotionDefinition, input: Scene, length: number, source?: Source): Change {
  const keepTrim = source && length === lengthOf(source) && input.id === source.scene.id;
  const duration = keepTrim ? source.scene.duration : Math.round(length * (source?.clip.speed ?? 1) * 1000) / 1000;
  const scene = { ...input, duration };
  return { scene, page: renderMotion(def, scene), source, length };
}

// A new file per edit keeps split siblings, undo and saved versions independent.
export function motionOp(
  film: Film,
  src: string,
  at: number,
  { scene, source, length }: Change,
  options?: { brand?: BrandConfig; trackManual?: boolean },
): Op {
  let attrs: Record<string, string> = {
    ...source?.clip.attrs,
    'data-framino-motion': scene.id, 'data-framino-motion-version': scene.version, 'data-framino-test': 'true',
  };
  if (!source) {
    if (options?.brand && hasBrandConfig(options.brand)) attrs = withAppliedBrandAttrs(attrs, options.brand) ?? attrs;
    const overrides = options?.brand ? withBrandOverrides(undefined, options.brand.fontStack) : undefined;
    return { op: 'insert', clip: { src, time: [0, scene.duration], attrs, ...(overrides ? { overrides } : {}) }, at, track: { insert: 0 } };
  }
  if (options?.trackManual) {
    const manual = manualKeysOf(source.clip.attrs);
    for (const key of changedBrandKeys(source.scene.props, scene.props)) manual.add(key);
    attrs = withManualKeys(attrs, manual);
  }
  const { clip } = source;
  const track = film.tracks.find(tr => tr.clips.some(c => c.id === clip.id));
  const current = track?.clips.find(c => c.id === clip.id);
  if (!track || track.locked || !current || JSON.stringify(current) !== JSON.stringify(clip)) throw new Error('changed');
  if (length > lengthOf(source)) {
    const start = clip.at ?? 0;
    if (track.clips.some(c => c.id !== clip.id && (c.at ?? 0) >= start && (c.at ?? 0) < start + length - 0.00001)) throw new Error('overlap');
  }
  const fields: Record<string, unknown> = { src, attrs };
  if (length !== lengthOf(source) || scene.id !== source.scene.id) fields.time = [0, scene.duration];
  return { op: 'fields', clip: clip.id, fields };
}
