import type { Clip, Film, Op } from '../api';
import { escapeJSON, validateScene } from '../../../../../../skills/framino-launch/schema.mjs';

export type Field = { type: 'string' | 'number' | 'boolean' | 'enum' | 'asset' | 'color'; minLength?: number; maxLength?: number; min?: number; max?: number; integer?: boolean; values?: string[] };
type Values = Record<string, string | number | boolean>;
export type MotionDefinition = {
  id: string; version: string; duration: number; schema: Record<string, Field>; props: Values;
  landscape: string; portrait: string;
};
export type Scene = { id: string; version: string; duration: number; aspectRatio: '16:9' | '9:16'; props: Values };
export type Source = { clip: Clip; scene: Scene; rev: string };
export type Change = { scene: Scene; page: string; source?: Source; length: number };
const payload = /(<script id="scene-data" type="application\/json">)([^<]+)<\/script>/;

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
