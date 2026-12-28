import { test } from 'node:test';
import assert from 'node:assert/strict';
import { catalog, clearPrivatePack, loadPrivatePack, motionAdapter } from '../../../../../../skills/framino-launch/motion.mjs';
import { filmHtml, readFilmFile } from '../../../../src/film-doc.mjs';
import { applyOps } from '../../../server/ops.mjs';
import { inverse } from '../editor/undo.ts';
import {
  APPLIED_BRAND_NAME_ATTR, appliedBrandNameOf, applyBrandToScene, BRAND_ATTRS, BRAND_FONTS, brandFontOfClip,
  brandPersistOps, brandValid, DEFAULT_BRAND, fieldValid, hasStrictMotionCsp, lengthOf, listSettings,
  manualKeysOf, mergeMotionKit, motionChange, motionOp, previewPage, readMotion, readProjectBrand,
  renderMotion, replaceScene, withAppliedBrandAttrs, withBrandOverrides,
  type BrandConfig, type MotionDefinition, type Scene,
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

test('project brand persists via film.html data-* attrs, survives round-trip and preserves manual edits', () => {
  const titleDef = definitions.find(d => d.id === 'title-reveal')!;
  const brandDef = definitions.find(d => d.id === 'brand-reveal')!;
  const brand: BrandConfig = {
    name: 'Acme Studio',
    initials: 'AS',
    accentColor: '#1d4ed8',
    background: '#0f172a',
    fontStack: 'humanist-serif',
  };
  assert.equal(brandValid(brand), true);
  assert.equal(brandValid({ ...brand, accentColor: 'red' }), false);
  assert.equal(brandValid({ ...brand, initials: 'TOOLONG' }), false);
  assert.equal(brandValid({ ...brand, name: 'Bad Name' }), false);

  const baseClip = { id: 'first', src: 'scenes/first.html', time: [0.5, 2.5] as [number, number],
    attrs: { 'data-shot-id': 'sh01', 'data-framino-motion': titleDef.id, 'data-framino-motion-version': titleDef.version },
    style: 'opacity: .8', overrides: [{ fade: [0.1, 0.1] }] };
  const source = { clip: baseClip, scene: readMotion(titleDef, baseClip, titleDef.landscape), rev: 'test' };
  const film: Film = { tracks: [{ clips: [source.clip] }] };
  const persist = brandPersistOps(film, brand);
  const persisted = applyOps(structuredClone(film), persist) as Film;
  // Round-trip through real OpenFilm film.html serializer and parser.
  const serialized = filmHtml({ stage: { w: 1920, h: 1080 }, tracks: persisted.tracks as never });
  const parsedResult = readFilmFile(serialized);
  assert.deepEqual(parsedResult.problems, []);
  const parsed = parsedResult.value as Film;
  assert.deepEqual(readProjectBrand(parsed), brand);
  assert.equal(parsed.tracks[0].clips[0].attrs?.[BRAND_ATTRS.name], 'Acme Studio');
  assert.equal(parsed.tracks[0].clips[0].attrs?.[BRAND_ATTRS.fontStack], 'humanist-serif');
  assert.deepEqual(applyOps(structuredClone(persisted), inverse(film, persisted, persist)), film);

  // Manual edit to accentColor marks it in data-framino-manual so brand sync does not clobber it.
  const manualEdit = motionChange(titleDef, { ...source.scene, props: { ...source.scene.props, accentColor: '#ff0055' } }, lengthOf(source), source);
  const editOp = motionOp(film, 'scenes/manual.html', 0, manualEdit, { brand, trackManual: true });
  const afterManual = (applyOps(structuredClone(film), [editOp]) as Film).tracks[0].clips[0];
  assert.deepEqual([...manualKeysOf(afterManual.attrs)], ['accentColor']);
  const syncedManual = applyBrandToScene(titleDef, manualEdit.scene, brand, { manual: manualKeysOf(afterManual.attrs) });
  assert.equal(syncedManual.props.accentColor, '#ff0055', 'manual accentColor is preserved');
  assert.equal(syncedManual.props.background, '#0f172a', 'non-manual background receives project brand');

  // Brand reveal updates default/previous brand title, but never overwrites custom user copy.
  const brandClip = fixture(brandDef);
  const syncedBrand = applyBrandToScene(brandDef, brandClip.scene, brand);
  assert.equal(syncedBrand.props.title, 'Acme Studio');
  assert.equal(syncedBrand.props.initials, 'AS');
  assert.equal(syncedBrand.props.accentColor, '#1d4ed8');
  const nextBrand: BrandConfig = { ...brand, name: 'Nova Labs' };
  assert.equal(applyBrandToScene(brandDef, syncedBrand, nextBrand, { previousBrand: brand }).props.title, 'Nova Labs');
  const customCopy: Scene = { ...syncedBrand, props: { ...syncedBrand.props, title: 'Handcrafted Title' } };
  assert.equal(applyBrandToScene(brandDef, customCopy, nextBrand, { previousBrand: brand }).props.title, 'Handcrafted Title');

  // Newly inserted clip inherits brand attrs and allowlisted font stack override.
  const insertChange = motionChange(brandDef, syncedBrand, brandDef.duration);
  const insertOp = motionOp(film, 'scenes/new-brand.html', 2, insertChange, { brand });
  const inserted = (applyOps(structuredClone(film), [insertOp]) as Film).tracks[0].clips[0];
  assert.equal(inserted.attrs?.[BRAND_ATTRS.accentColor], '#1d4ed8');
  assert.equal(brandFontOfClip(inserted), 'humanist-serif');
});

test('brand font overrides preserve fades, element overrides and custom body fontFamily', () => {
  const base = [{ fade: [0.2, 0.3] }, { at: '.headline', style: { letterSpacing: '0.04em' } }];
  const withSerif = withBrandOverrides(base, 'humanist-serif');
  assert.equal(withSerif?.length, 3);
  assert.deepEqual(withSerif?.[0], { fade: [0.2, 0.3] });
  assert.deepEqual(withSerif?.[1], { at: '.headline', style: { letterSpacing: '0.04em' } });
  assert.deepEqual(withSerif?.[2], { at: 'body', style: { fontFamily: BRAND_FONTS['humanist-serif'] } });

  const withMono = withBrandOverrides(withSerif, 'technical-mono', 'humanist-serif');
  assert.deepEqual(withMono?.[2], { at: 'body', style: { fontFamily: BRAND_FONTS['technical-mono'] } });

  const cleared = withBrandOverrides(withMono, 'default', 'technical-mono');
  assert.deepEqual(cleared, base);

  // Hand-authored custom fontFamily on body is never overwritten or deleted by brand sync.
  const custom = [{ at: 'body', style: { fontFamily: '"Custom Hand Font", sans-serif', color: '#111' } }];
  assert.deepEqual(withBrandOverrides(custom, 'editorial-sans', 'default'), custom);
  assert.deepEqual(withBrandOverrides(custom, 'default', 'editorial-sans'), custom);

  // Empty film returns default brand safely.
  assert.deepEqual(readProjectBrand({ tracks: [] }), DEFAULT_BRAND);
});

test('sandbox preview CSP hardening blocks directive injection and unverified templates', () => {
  const page = motionAdapter.render({ id: 'product-browser-reveal', props: { screenshot: 'assets/test.png' } });
  assert.equal(hasStrictMotionCsp(page), true);
  assert.equal(hasStrictMotionCsp(page.replace("connect-src 'none'", "connect-src *")), false);
  assert.equal(hasStrictMotionCsp(page.replace('</head>', '<base href="https://evil.example/"></head>')), false);

  // Block CSP directive injection via semicolon, query, fragment, traversal or credentials in folder URL.
  for (const unsafe of [
    'http://localhost:4849/p/proj;script-src%20https://evil.example/',
    'http://localhost:4849/p/proj/?x=1',
    'http://localhost:4849/p/proj/#frag',
    'http://localhost:4849/p/../secret/',
    'http://user:pass@localhost:4849/p/proj/',
    'javascript:alert(1)',
  ]) {
    assert.equal(previewPage(page, unsafe), page, `must reject unsafe folder URL: ${unsafe}`);
  }
  const weakened = page.replace("connect-src 'none'", "connect-src https://evil.example");
  assert.equal(previewPage(weakened, 'http://localhost:4849/p/project/'), weakened);
});

test('CR-21 & CR-23: Save-then-Apply preserves prior synced brand name and readProjectBrand ignores locked tracks when unlocked clips exist', () => {
  const brandDef = definitions.find(d => d.id === 'brand-reveal')!;
  const brandA: BrandConfig = { name: 'Acme', initials: 'AC', accentColor: '#1d4ed8', background: '#0f172a', fontStack: 'default' };
  const brandB: BrandConfig = { ...brandA, name: 'Nova' };
  const brandC: BrandConfig = { ...brandA, name: 'Orbit' };

  // CR-21: Clip synced with Acme, then user clicks Save with Nova (without Apply), then Save with Orbit, then Apply.
  const baseClip = fixture(brandDef).clip;
  const syncedSceneA = applyBrandToScene(brandDef, fixture(brandDef).scene, brandA);
  assert.equal(syncedSceneA.props.title, 'Acme');
  const clipAfterA = { ...baseClip, attrs: withAppliedBrandAttrs(baseClip.attrs, brandA) };
  assert.equal(clipAfterA.attrs?.[APPLIED_BRAND_NAME_ATTR], 'Acme');

  const filmAfterSaveB = applyOps(structuredClone({ tracks: [{ clips: [clipAfterA] }] }), brandPersistOps({ tracks: [{ clips: [clipAfterA] }] }, brandB)) as Film;
  const clipAfterSaveB = filmAfterSaveB.tracks[0].clips[0];
  assert.equal(clipAfterSaveB.attrs?.[BRAND_ATTRS.name], 'Nova');
  assert.equal(clipAfterSaveB.attrs?.[APPLIED_BRAND_NAME_ATTR], 'Acme', 'Save preserves previously synced HTML brand name');

  const filmAfterSaveC = applyOps(structuredClone(filmAfterSaveB), brandPersistOps(filmAfterSaveB, brandC)) as Film;
  const clipAfterSaveC = filmAfterSaveC.tracks[0].clips[0];
  assert.equal(clipAfterSaveC.attrs?.[BRAND_ATTRS.name], 'Orbit');
  assert.equal(clipAfterSaveC.attrs?.[APPLIED_BRAND_NAME_ATTR], 'Acme');

  // Subsequent Apply passes appliedBrandNameOf(clip) so Acme in scene HTML is replaced with Orbit.
  const appliedSceneC = applyBrandToScene(brandDef, syncedSceneA, brandC, {
    previousBrand: { ...brandC, name: appliedBrandNameOf(clipAfterSaveC, brandC.name) },
  });
  assert.equal(appliedSceneC.props.title, 'Orbit');

  // CR-23: Locked track carrying stale Brand A does not shadow unlocked clips.
  const unlockedNoBrand = { ...baseClip, id: 'unlocked-1', attrs: { 'data-framino-motion': brandDef.id, 'data-framino-motion-version': brandDef.version } };
  const unlockedWithB = { ...baseClip, id: 'unlocked-2', attrs: withAppliedBrandAttrs(baseClip.attrs, brandB) };
  assert.deepEqual(readProjectBrand({ tracks: [{ locked: true, clips: [clipAfterA] }, { clips: [unlockedNoBrand] }] }), DEFAULT_BRAND);
  assert.deepEqual(readProjectBrand({ tracks: [{ locked: true, clips: [clipAfterA] }, { clips: [unlockedWithB] }] }), brandB);
  // All-locked film still falls back to locked clip brand.
  assert.deepEqual(readProjectBrand({ tracks: [{ locked: true, clips: [clipAfterA] }] }), brandA);
});
