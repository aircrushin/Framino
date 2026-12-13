import type { Clip, Film, Op } from '../api';
import { escapeJSON, validateField, validateScene } from '../../../../../../skills/framino-launch/schema.mjs';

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
const payload = /(<script id="scene-data" type="application\/json">)([^<]+)<\/script>/;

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
  if (!folder || !payload.exec(page)?.[2].includes('"assets/') || !URL.canParse(folder)) return page;
  const root = new URL(folder);
  if (!['http:', 'https:'].includes(root.protocol) || root.username || root.password) return page;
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
export function motionOp(film: Film, src: string, at: number, { scene, source, length }: Change): Op {
  const attrs = {
    ...source?.clip.attrs,
    'data-framino-motion': scene.id, 'data-framino-motion-version': scene.version, 'data-framino-test': 'true',
  };
  if (!source) return { op: 'insert', clip: { src, time: [0, scene.duration], attrs }, at, track: { insert: 0 } };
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
