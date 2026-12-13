import { test } from 'node:test';
import assert from 'node:assert/strict';
import { catalog, clearPrivatePack, loadPrivatePack, motionAdapter } from '../../../../../../skills/framino-launch/motion.mjs';
import { applyOps } from '../../../server/ops.mjs';
import { inverse } from '../editor/undo.ts';
import {
  fieldValid, lengthOf, listSettings, mergeMotionKit, motionChange, motionOp, previewPage, readMotion, renderMotion,
  replaceScene, type MotionDefinition, type Scene,
} from './framino-motion.ts';
import type { Film } from '../api';

const definitions: MotionDefinition[] = motionAdapter.registry.map(def => ({
  ...def,
  landscape: motionAdapter.render({ id: def.id }),
  portrait: motionAdapter.render({ id: def.id, aspectRatio: '9:16' }),
}));

test('offline, unavailable and incomplete responses retain only bundled definitions', () => {
  assert.equal(mergeMotionKit(definitions).pages, definitions);
  for (const status of ['free', 'unavailable', 'installed'] as const) {
    const result = mergeMotionKit(definitions, { status, pages: definitions });
    assert.equal(result.status, status === 'free' ? 'free' : 'unavailable');
    assert.equal(result.pages, definitions);
  }
});

test('list constraints, editable defaults and optional series properties use the shared schema', () => {
  const list = { type: 'stringList', minItems: 2, maxItems: 3, itemMaxLength: 5 } as const;
  assert.equal(fieldValid('lines', ['one', 'two'], list), true);
  assert.equal(fieldValid('lines', ['one', ''], list), false);
  assert.equal(fieldValid('lines', ['one', 'too long'], list), false);
  const series = { type: 'series' } as const;
  const points = [{ label: 'A', value: 2 }, { label: 'B', value: -1.5, display: 'B', accent: false }];
  assert.equal(fieldValid('points', points, series), true);
  const segments = catalog.find(def => def.id === 'donut-breakdown')!.schema.segments;
  assert.equal(fieldValid('segments', points, segments), false);
  assert.equal(fieldValid('segments', [points[0], { label: 'B', value: 0 }], segments), false);
  assert.deepEqual(listSettings(segments).create(), { label: '', value: 1 });
  assert.equal(fieldValid('segments', [points[0], { label: 'B', value: 1 }], segments), true);
  assert.equal(fieldValid('points', [...points, listSettings(series).create()], series), false);
  for (const def of catalog) {
    for (const [name, spec] of Object.entries(def.schema)) {
      if (spec.type !== 'items') continue;
      const { min, max, create } = listSettings(spec);
      assert.equal(fieldValid(name, Array.from({ length: min }, create), spec), true);
      assert.equal(fieldValid(name, Array.from({ length: max + 1 }, create), spec), false);
    }
  }
});

test('preview resolves project-relative images without modifying the stored page', () => {
  const page = motionAdapter.render({ id: 'product-browser-reveal', props: { screenshot: 'assets/test.png' } });
  const preview = previewPage(page, 'http://localhost:4849/p/project/');
  assert.ok(previewPage(definitions[0].portrait, 'http://localhost:4849/p/project/') === definitions[0].portrait);
  assert.match(preview, /<base href="http:\/\/localhost:4849\/p\/project\/scenes\/">/);
  assert.ok(preview.includes("img-src http://localhost:4849/p/project/assets/; connect-src 'none'"));
  assert.ok(page.includes("base-uri 'none'"));
  assert.equal(previewPage(page, 'file:///project/'), page);
});

test('installed catalog edits, replacement and reopening match the adapter in both orientations', {
  skip: !process.env.FRAMINO_LAUNCH_PACK,
}, async t => {
  t.after(clearPrivatePack);
  await loadPrivatePack(process.env.FRAMINO_LAUNCH_PACK!);
  const paid: MotionDefinition[] = catalog.filter(def => def.access === 'paid').map(def => ({
    ...def, landscape: motionAdapter.render({ id: def.id }), portrait: motionAdapter.render({ id: def.id, aspectRatio: '9:16' }),
  }));
  const { status, pages } = mergeMotionKit(definitions, { status: 'installed', pages: paid });
  assert.equal(status, 'installed');
  assert.equal(pages.length, 30);
  for (const bad of [paid[1], definitions[0], { ...paid[0], portrait: paid[0].landscape }]) {
    assert.equal(mergeMotionKit(definitions, { status: 'installed', pages: [bad, ...paid.slice(1)] }).status, 'unavailable');
  }
  const source = fixture(definitions[0]);
  for (const def of pages) {
    const target = replaceScene(source.scene, def);
    assert.deepEqual(Object.keys(target.props), Object.keys(def.schema));
    if (def.props.background === 'transparent') {
      assert.equal(target.props.background, 'transparent');
      assert.equal(replaceScene(target, definitions[0]).props.background, definitions[0].props.background);
    }
    for (const aspectRatio of ['16:9', '9:16'] as const) {
      const props = structuredClone(target.props);
      for (const [name, spec] of Object.entries(def.schema)) {
        const value = props[name];
        if (spec.type === 'asset') props[name] = 'assets/check.png';
        if (Array.isArray(value)) {
          value.reverse();
          const first = value[0];
          if (typeof first === 'string') value[0] = 'Edit';
          else if (spec.type === 'series') Object.assign(first, { label: 'Edit', display: '42', value: 42, accent: true });
          else first[Object.keys(first)[0]] = 'Edit';
        }
      }
      const change = motionChange(def, { ...target, aspectRatio, props }, 1.25, source);
      // Compare booleans: assertion failures must not print installed HTML.
      assert.ok(change.page === motionAdapter.render(change.scene), def.id);
      const film = { tracks: [{ clips: [source.clip] }] };
      const op = motionOp(film, 'scenes/edited.html', 0, change);
      const clip = (applyOps(structuredClone(film), [op]) as Film).tracks[0].clips[0];
      assert.deepEqual(clip.time, [0, 2.5]);
      assert.equal(clip.attrs?.['data-shot-id'], 'sh01');
      const reopened = readMotion(def, clip, change.page);
      assert.deepEqual(reopened.props, props);
      assert.equal(reopened.aspectRatio, aspectRatio);
    }
  }
});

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
