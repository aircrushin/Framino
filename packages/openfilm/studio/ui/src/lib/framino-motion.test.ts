import { test } from 'node:test';
import assert from 'node:assert/strict';
import { motionAdapter } from '../../../../../../skills/framino-launch/motion.mjs';
import { applyOps } from '../../../server/ops.mjs';
import { inverse } from '../editor/undo.ts';
import { lengthOf, motionChange, motionOp, readMotion, renderMotion, type MotionDefinition, type Scene } from './framino-motion.ts';
import type { Film } from '../api';

const definitions: MotionDefinition[] = motionAdapter.registry.map(def => ({
  ...def,
  landscape: motionAdapter.render({ id: def.id }),
  portrait: motionAdapter.render({ id: def.id, aspectRatio: '9:16' }),
}));

function fixture(def: MotionDefinition) {
  const clip = { id: 'first', src: 'scenes/first.html', time: [1, 3] as [number, number], speed: 2,
    attrs: { 'data-shot-id': 'sh01', 'data-framino-motion': def.id, 'data-framino-motion-version': def.version },
    style: 'opacity: .8', overrides: [{ fade: [0.1, 0.1] }] };
  return { clip, scene: readMotion(def, clip, def.landscape), rev: 'test' };
}

test('the free native pages match CLI bytes and preserve special text in both ratios', () => {
  assert.equal(definitions.length, 5);
  for (const def of definitions) {
    const { clip, scene } = fixture(def);
    for (const aspectRatio of ['16:9', '9:16'] as const) {
      const title = 'A & B < C, $& and $1, "quotes" and </script> line';
      const next: Scene = { ...scene, aspectRatio, props: { ...scene.props, title } };
      const page = renderMotion(def, next);
      assert.equal(page, motionAdapter.render(next));
      assert.deepEqual(readMotion(def, clip, page), next);
    }
  }
});

test('custom pages, other versions and invalid fields are not editable', () => {
  const def = definitions[0];
  const { clip, scene } = fixture(def);
  assert.throws(() => readMotion(def, clip, def.landscape + '<!-- hand edit -->'), /modified/);
  assert.throws(() => readMotion(def, clip, '<main>Custom page</main>'), /unsupported/);
  assert.throws(() => renderMotion(def, { ...scene, version: '99' }), /version/);
  assert.throws(() => renderMotion(def, { ...scene, props: { ...scene.props, background: 'not a color' } }));
});

test('a parameter edit preserves trims, speed and overrides; undo restores the source', () => {
  const def = definitions[0];
  const source = fixture(def);
  const film: Film = { tracks: [{ clips: [source.clip] }] };
  const change = motionChange(def, { ...source.scene, props: { ...source.scene.props, title: 'Changed' } }, lengthOf(source), source);
  const ops = [motionOp(film, 'scenes/new.html', 0, change)];
  const after = applyOps(structuredClone(film), ops) as Film;
  assert.deepEqual(after.tracks[0].clips[0], { ...source.clip, src: 'scenes/new.html', attrs: { ...source.clip.attrs, 'data-framino-test': 'true' } });
  assert.deepEqual(applyOps(structuredClone(after), inverse(film, after, ops)), film);
  const retimed = motionChange(def, source.scene, 1.5, source);
  assert.equal(retimed.scene.duration, 3);
  assert.throws(() => motionOp({ tracks: [{ ...film.tracks[0], locked: true }] }, 'new.html', 0, retimed), /changed/);
  assert.throws(() => motionOp({ tracks: [{ clips: [{ ...source.clip, src: 'other.html' }] }] }, 'new.html', 0, retimed), /changed/);
});
