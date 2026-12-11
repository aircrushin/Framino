import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  SCHEMA_VERSION,
  CATEGORIES,
  ASPECT_RATIOS,
  registry,
  catalog,
  templateCatalog,
  CATEGORY_COUNTS,
  listCatalog,
  getComponentMeta,
  getTemplateMeta,
  component,
  normalizeScene,
  renderPage,
  buildTemplate,
  registerPrivatePack,
  loadPrivatePack,
  clearPrivatePack,
  getPrivatePackStatus,
  hasRenderer,
  hasTemplate,
  listInstalledComponents,
  listInstalledTemplates,
} from '../../../skills/framino-launch/motion.mjs';
import { buildStandalonePage } from '../../../skills/framino-launch/schema.mjs';
import { createLaunchProject, main as launchCli } from '../../../skills/framino-launch/launch.mjs';
import { readFilmFile, filmHtml } from '../src/film.mjs';

// Minimal deterministic DOM harness to execute standalone OpenFilm pages in Node.
function executePageRuntime(html) {
  const dataMatch = html.match(/<script id="scene-data" type="application\/json">([\s\S]*?)<\/script>/);
  assert.ok(dataMatch, 'Expected embedded scene-data JSON script');
  const scriptMatch = html.match(/<script>\(function\(\)\{([\s\S]*?)\}\)\(\);<\/script>/);
  assert.ok(scriptMatch, 'Expected embedded motion runtime script');

  const byId = new Map();
  const makeStyle = () => {
    const vars = {};
    const props = {};
    return new Proxy(props, {
      get(target, key) {
        if (key === 'setProperty') return (k, v) => { vars[k] = String(v); };
        if (key === 'getPropertyValue') return (k) => vars[k] ?? '';
        if (key === '__vars') return vars;
        if (key === '__props') return props;
        return target[key] ?? '';
      },
      set(target, key, val) {
        target[key] = String(val);
        return true;
      },
    });
  };

  const makeNode = (tag, ns = 'html') => {
    let _id = '';
    let _text = '';
    const attrs = {};
    const children = [];
    const classes = new Set();
    const style = makeStyle();
    const node = {
      tagName: tag.toUpperCase(),
      ns,
      dataset: {},
      style,
      attrs,
      children,
      classList: {
        add: (...c) => c.forEach((x) => classes.add(x)),
        remove: (...c) => c.forEach((x) => classes.delete(x)),
        toggle: (c, force) => (force ? classes.add(c) : classes.delete(c)),
        contains: (c) => classes.has(c),
        toArray: () => [...classes].sort(),
      },
      get id() { return _id; },
      set id(v) {
        _id = String(v);
        if (_id) byId.set(_id, node);
      },
      get className() { return [...classes].join(' '); },
      set className(v) {
        classes.clear();
        for (const token of String(v).split(/\s+/).filter(Boolean)) classes.add(token);
      },
      get textContent() { return _text; },
      set textContent(v) { _text = String(v); },
      setAttribute(k, v) {
        attrs[k] = String(v);
        if (k === 'class') node.className = String(v);
        if (k === 'id') node.id = String(v);
      },
      getAttribute(k) { return attrs[k]; },
      append(...nodes) {
        for (const n of nodes) {
          if (typeof n === 'string') {
            const txt = makeNode('#text', 'html');
            txt.textContent = n;
            children.push(txt);
          } else if (n) {
            children.push(n);
          }
        }
      },
      appendChild(child) { children.push(child); return child; },
      decode() { return Promise.resolve(); },
    };
    return node;
  };

  const sceneDataNode = makeNode('script');
  sceneDataNode.id = 'scene-data';
  sceneDataNode.textContent = dataMatch[1];

  const stage = makeNode('main');
  stage.id = 'stage';

  const docEl = makeNode('html');
  const body = makeNode('body');
  body.append(stage);

  const win = { filmHost: true, film: null };
  const sandbox = {
    window: win,
    document: {
      documentElement: docEl,
      body,
      getElementById: (id) => byId.get(id) ?? null,
      createElement: (tag) => makeNode(tag, 'html'),
      createElementNS: (ns, tag) => makeNode(tag, ns),
      createTextNode: (text) => {
        const txt = makeNode('#text', 'html');
        txt.textContent = String(text);
        return txt;
      },
    },
    TextEncoder,
    Math, Number, String, Array, Object, Boolean, JSON, Promise, Int8Array, Uint8Array, Set, Map, RegExp,
  };
  vm.runInNewContext('(function(){' + scriptMatch[1] + '})();', sandbox, { timeout: 2000 });
  assert.ok(win.film && typeof win.film.frame === 'function', 'Expected window.film.frame(t)');
  assert.equal(win.film.frameReadsOverrides, true);

  const snapshotNode = (node) => ({
    t: node.tagName,
    id: node.id,
    c: node.classList.toArray(),
    txt: node.textContent,
    a: { ...node.attrs },
    s: { ...node.style.__props },
    v: { ...node.style.__vars },
    ch: node.children.map(snapshotNode),
  });

  const inspectValues = (snap, path = 'stage') => {
    for (const [k, v] of Object.entries(snap.s)) {
      assert.ok(!String(v).includes('NaN') && !String(v).includes('undefined'), `Bad style ${path}.${k}=${v}`);
    }
    for (const [k, v] of Object.entries(snap.a)) {
      assert.ok(!String(v).includes('NaN') && !String(v).includes('undefined'), `Bad attr ${path}[${k}]=${v}`);
    }
    assert.ok(!String(snap.txt).includes('NaN') && !String(snap.txt).includes('undefined'), `Bad text at ${path}: ${snap.txt}`);
    snap.ch.forEach((child, idx) => inspectValues(child, `${path}/${child.t}[${idx}]`));
  };

  return {
    film: win.film,
    stage,
    snapshot: () => JSON.stringify(snapshotNode(stage)),
    assertCleanDom: () => inspectValues(snapshotNode(stage)),
  };
}

// Independent ISO/IEC 18004 Version 4-L QR verifier (checks RS syndromes == 0 and decodes Byte-mode UTF-8 URL).
function decodeQrVersion4LFromStage(stage) {
  const findSvg = (node) => {
    if (node.tagName === 'SVG' && node.classList.contains('qr-svg')) return node;
    for (const ch of node.children) {
      const found = findSvg(ch);
      if (found) return found;
    }
    return null;
  };
  const svg = findSvg(stage);
  assert.ok(svg, 'Expected .qr-svg element');
  assert.equal(svg.attrs.viewBox, '0 0 41 41', 'Expected 33x33 Version 4 QR + 4-module quiet zone');

  const N = 33;
  const QUIET = 4;
  const grid = Array.from({ length: N }, () => new Uint8Array(N));
  const group = svg.children.find((ch) => ch.tagName === 'G');
  assert.ok(group && group.children.length > 100, 'Expected dark QR module rects');
  for (const rect of group.children) {
    const x = Number(rect.attrs.x) - QUIET;
    const y = Number(rect.attrs.y) - QUIET;
    assert.ok(x >= 0 && x < N && y >= 0 && y < N, `QR rect out of bounds: (${x},${y})`);
    grid[y][x] = 1;
  }

  // Check finder cores, alignment center (26,26), dark module (25,8), and format info 0x77C4.
  assert.equal(grid[3][3], 1, 'Top-left finder center');
  assert.equal(grid[3][N - 4], 1, 'Top-right finder center');
  assert.equal(grid[N - 4][3], 1, 'Bottom-left finder center');
  assert.equal(grid[26][26], 1, 'Version 4 alignment center');
  assert.equal(grid[25][8], 1, 'Dark module at (25,8)');

  const coordsA = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]];
  let fmtBits = 0;
  for (const [r, c] of coordsA) fmtBits = (fmtBits << 1) | grid[r][c];
  assert.equal(fmtBits, 0x77c4, 'Expected EC=L Mask=0 format bits 0x77C4');

  // Reconstruct function-module mask for Version 4.
  const isFunc = Array.from({ length: N }, () => new Uint8Array(N));
  const mark = (r, c) => { if (r >= 0 && r < N && c >= 0 && c < N) isFunc[r][c] = 1; };
  for (const [r0, c0] of [[0, 0], [0, N - 7], [N - 7, 0]]) {
    for (let dr = -1; dr <= 7; dr++) for (let dc = -1; dc <= 7; dc++) mark(r0 + dr, c0 + dc);
  }
  for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) mark(26 + dr, 26 + dc);
  for (let i = 8; i < N - 8; i++) { mark(6, i); mark(i, 6); }
  for (let i = 0; i < 9; i++) { mark(8, i); mark(i, 8); }
  for (let i = N - 8; i < N; i++) { mark(8, i); mark(i, 8); }
  mark(25, 8);

  // Read zigzag bitstream and unmask pattern 0 ((r + c) % 2 === 0).
  const bits = [];
  let upward = true;
  for (let col = N - 1; col >= 1; col -= 2) {
    if (col === 6) col = 5;
    for (let step = 0; step < N; step++) {
      const r = upward ? N - 1 - step : step;
      for (const dc of [0, -1]) {
        const c = col + dc;
        if (!isFunc[r][c]) {
          bits.push(grid[r][c] ^ (((r + c) & 1) === 0 ? 1 : 0));
        }
      }
    }
    upward = !upward;
  }

  const codewords = [];
  for (let i = 0; i < 100 * 8; i += 8) {
    let v = 0;
    for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
    codewords.push(v);
  }

  // Verify all 20 Reed-Solomon syndromes over GF(256) (poly 0x11D) equal 0.
  const exp = new Uint8Array(512);
  const log = new Uint8Array(256);
  let x = 1;
  for (let i = 0; i < 255; i++) {
    exp[i] = x;
    log[x] = i;
    x = (x << 1) ^ (x & 0x80 ? 0x11d : 0);
  }
  for (let i = 255; i < 512; i++) exp[i] = exp[i - 255];
  const gfMul = (a, b) => (a === 0 || b === 0 ? 0 : exp[log[a] + log[b]]);
  for (let s = 0; s < 20; s++) {
    let acc = 0;
    const root = exp[s];
    for (const cw of codewords) acc = gfMul(acc, root) ^ cw;
    assert.equal(acc, 0, `Non-zero Reed-Solomon syndrome at S_${s}`);
  }

  // Decode Byte mode payload (4-bit mode 0100, 8-bit length, payload bytes).
  const readBits = (pos, len) => {
    let v = 0;
    for (let i = 0; i < len; i++) v = (v << 1) | bits[pos + i];
    return v;
  };
  assert.equal(readBits(0, 4), 0b0100, 'Expected Byte mode (0100)');
  const byteLen = readBits(4, 8);
  const payload = new Uint8Array(byteLen);
  for (let i = 0; i < byteLen; i++) payload[i] = readBits(12 + i * 8, 8);
  return new TextDecoder().decode(payload);
}

test('public catalog declares exactly 30 unique components across 6 categories and 5 templates', () => {
  assert.equal(catalog.length, 30);
  assert.equal(new Set(catalog.map((c) => c.id)).size, 30);
  assert.deepEqual(CATEGORY_COUNTS, {
    typography: 6,
    product: 8,
    data: 5,
    transitions: 4,
    branding: 4,
    cta: 3,
  });
  assert.equal(registry.length, 5);
  assert.equal(listCatalog({ access: 'free' }).length, 5);
  assert.equal(listCatalog({ access: 'paid' }).length, 25);
  for (const cat of CATEGORIES) {
    assert.equal(listCatalog({ category: cat }).length, CATEGORY_COUNTS[cat]);
  }

  for (const def of catalog) {
    assert.equal(def.schemaVersion, SCHEMA_VERSION);
    assert.equal(def.engine, 'motion');
    assert.equal(def.editable, true);
    assert.deepEqual(def.aspectRatios, ASPECT_RATIOS);
    assert.ok(def.description.length >= 20, `Short description on ${def.id}`);
    assert.ok(def.examples.length >= 2, `Expected >=2 examples on ${def.id}`);
    const ratios = new Set(def.examples.map((ex) => ex.aspectRatio));
    assert.ok(ratios.has('16:9') && ratios.has('9:16'), `Examples on ${def.id} must cover 16:9 and 9:16`);
    for (const ex of def.examples) {
      const normalized = normalizeScene({ id: def.id, ...ex });
      assert.equal(normalized.id, def.id);
      assert.equal(normalized.version, def.version);
    }
    if (def.category === 'transitions') {
      assert.equal(def.composable.overlay, true);
      assert.equal(def.composable.transition, true);
      assert.equal(def.composable.transparentCapable, true);
      assert.equal(def.composable.trackRole, 'overlay');
    }
  }

  assert.equal(templateCatalog.length, 5);
  assert.deepEqual(
    templateCatalog.map((t) => [t.id, t.access]),
    [
      ['saas-product-launch', 'free'],
      ['website-showcase', 'paid'],
      ['feature-announcement', 'paid'],
      ['app-introduction', 'paid'],
      ['brand-launch-film', 'paid'],
    ],
  );

  const covered = new Set(templateCatalog.flatMap((t) => t.componentIds));
  assert.equal(covered.size, 30, 'All 30 components must be exercised across the 5 templates');
});

test('schema strictly validates every field type and rejects malicious or out-of-range inputs', () => {
  const invalidCases = [
    { id: 'nonexistent-component' },
    { id: 'title-reveal', duration: 0.49 },
    { id: 'title-reveal', duration: 120.5 },
    { id: 'title-reveal', duration: 1.1234 },
    { id: 'title-reveal', aspectRatio: '4:3' },
    { id: 'title-reveal', props: { align: 'right' } },
    { id: 'title-reveal', props: { showGrid: 'yes' } },
    { id: 'title-reveal', props: { background: 'transparent' } },
    { id: 'title-reveal', props: { accentColor: '#FFF' } },
    { id: 'title-reveal', props: { title: 'bad\u0007control' } },
    { id: 'title-reveal', props: { unknownProp: 1 } },
    { id: 'ui-spotlight-zoom', props: { focusX: 5 } },
    { id: 'ui-spotlight-zoom', props: { zoomScale: 3.0 } },
    { id: 'shutter-blinds', props: { slats: 5.5 } },
    { id: 'shutter-blinds', props: { slats: 12 } },
    { id: 'feature-headline-stack', props: { lines: ['Only one'] } },
    { id: 'bar-chart-race', props: { bars: [{ label: 'Only one', value: 10 }] } },
    { id: 'bar-chart-race', props: { bars: [{ label: 'A', value: 1, extra: true }, { label: 'B', value: 2 }] } },
    { id: 'pricing-tier-reveal', props: { tiers: [{ name: 'Single' }] } },
    { id: 'before-after-split', props: { beforeImage: '../escape.png' } },
    { id: 'mobile-device-showcase', props: { screenshot: 'assets/bad.svg' } },
  ];
  for (const input of invalidCases) {
    assert.throws(() => normalizeScene(input), `Expected validation error for ${JSON.stringify(input)}`);
  }

  // Transitions explicitly allow transparent backgrounds for overlay compositing.
  const wipe = normalizeScene({ id: 'curtain-wipe', props: { background: 'transparent' } });
  assert.equal(wipe.props.background, 'transparent');
});

test('all 5 free components execute deterministically across 16:9 and 9:16 with clean DOM state', () => {
  clearPrivatePack();
  for (const def of registry) {
    for (const aspectRatio of ASPECT_RATIOS) {
      const scene = normalizeScene({ id: def.id, aspectRatio });
      const html = renderPage(scene);
      assert.equal(html, renderPage(scene), `${def.id} HTML serialization must be deterministic`);
      assert.match(html, /default-src 'none'/);
      assert.match(html, /connect-src 'none'/);

      const run = executePageRuntime(html);
      const mid = scene.duration * 0.5;
      run.film.frame(0);
      run.assertCleanDom();
      run.film.frame(mid);
      run.assertCleanDom();
      const snapMidA = run.snapshot();

      // Scrub forward, back, and re-seek to midpoint: output must match byte-for-byte.
      run.film.frame(scene.duration);
      run.assertCleanDom();
      run.film.frame(scene.duration * 0.2);
      run.film.frame(scene.duration * 0.85);
      run.film.frame(mid);
      const snapMidB = run.snapshot();
      assert.equal(snapMidB, snapMidA, `${def.id} (${aspectRatio}) frame(t) must be strictly history-independent`);
    }
  }
});

test('paid components and paid templates fail closed in public repo and accept valid local packs', async () => {
  clearPrivatePack();
  assert.equal(getPrivatePackStatus().loaded, false);
  assert.equal(listInstalledComponents().length, 5);
  assert.equal(listInstalledTemplates().length, 1);

  for (const def of listCatalog({ access: 'paid' })) {
    assert.equal(hasRenderer(def.id), false);
    assert.throws(() => component(def.id), { code: 'PAID_PACK_REQUIRED' });
    assert.throws(() => renderPage({ id: def.id }), { code: 'PAID_PACK_REQUIRED' });
  }
  for (const tpl of templateCatalog.filter((t) => t.access === 'paid')) {
    assert.equal(hasTemplate(tpl.id), false);
    assert.throws(() => buildTemplate(tpl.id), { code: 'PAID_PACK_REQUIRED' });
  }

  // Invalid pack payloads and remote URLs are rejected.
  assert.throws(() => registerPrivatePack({ schemaVersion: 999, renderers: {}, templates: {} }));
  assert.throws(() => registerPrivatePack({ schemaVersion: SCHEMA_VERSION, renderers: { 'title-reveal': () => '' }, templates: {} }));
  assert.throws(() => registerPrivatePack({ schemaVersion: SCHEMA_VERSION, renderers: { unknown: () => '' }, templates: {} }));
  await assert.rejects(() => loadPrivatePack('https://example.com/pack.mjs'));

  // Valid in-memory pack exercises overlay track compositing cleanly and cleans up afterwards.
  const stubRenderer = (scene, { buildStandalonePage: build }) =>
    build({
      scene,
      runtime(s, M) {
        const stage = document.getElementById('stage');
        M.applyTheme(stage, s.props.background, s.props.accentColor);
        M.mountFilm({ duration: s.duration, frame() {} });
      },
    });

  const prevEnvPack = process.env.FRAMINO_LAUNCH_PACK;
  delete process.env.FRAMINO_LAUNCH_PACK;
  const temp = await mkdtemp(join(tmpdir(), 'framino-pack-stub-'));
  try {
    assert.throws(() => registerPrivatePack({ schemaVersion: SCHEMA_VERSION, renderers: {}, templates: { 'saas-product-launch': () => ({}) } }));
    assert.throws(() => registerPrivatePack({ schemaVersion: SCHEMA_VERSION, renderers: {}, templates: { unknown: () => ({}) } }));

    const status = registerPrivatePack({
      schemaVersion: SCHEMA_VERSION,
      packVersion: '0.2.0-test',
      renderers: {
        'curtain-wipe': stubRenderer,
      },
      templates: {
        'website-showcase': ({ accentColor = '#64836D' }) => ({
          scenes: [
            { id: 'title-reveal', duration: 4, props: { accentColor } },
            { id: 'cta-card', duration: 4, props: { accentColor } },
          ],
          overlays: [
            { at: 3.5, scene: { id: 'curtain-wipe', duration: 1, props: { background: 'transparent', accentColor } } },
          ],
        }),
        'brand-launch-film': () => ({
          scenes: [{ id: 'title-reveal', duration: 4 }],
          overlays: [{ at: 1, scene: { id: 'title-reveal', duration: 1 } }],
        }),
      },
    });
    assert.equal(status.loaded, true);
    assert.equal(status.componentsLoaded, 1);
    assert.equal(status.templatesLoaded, 2);
    assert.throws(() => buildTemplate('brand-launch-film'), /overlay-capable/);

    const projectDir = join(temp, 'showcase-overlay');
    const res = await createLaunchProject(projectDir, { template: 'website-showcase', aspectRatio: '16:9' });
    assert.equal(res.scenes, 2);
    assert.equal(res.overlays, 1);
    assert.equal(res.duration, 8);

    const text = await readFile(join(projectDir, 'film.html'), 'utf8');
    const { value } = readFilmFile(text);
    assert.equal(filmHtml(value, text), text);
    assert.equal(value.tracks.length, 2);
    assert.equal(value.tracks[0].attrs['data-framino-track'], 'overlay');
    assert.equal(value.tracks[0].clips[0].attrs['data-framino-motion'], 'curtain-wipe');
    assert.equal(value.tracks[1].attrs['data-framino-track'], 'video');
  } finally {
    clearPrivatePack();
    if (prevEnvPack !== undefined) process.env.FRAMINO_LAUNCH_PACK = prevEnvPack;
    await rm(temp, { recursive: true, force: true });
  }
  assert.equal(getPrivatePackStatus().loaded, false);
});

test('launch CLI supports list, catalog, templates, preview, and create commands', async () => {
  clearPrivatePack();
  const prevEnvPack = process.env.FRAMINO_LAUNCH_PACK;
  delete process.env.FRAMINO_LAUNCH_PACK;
  const temp = await mkdtemp(join(tmpdir(), 'framino-cli-'));
  try {
    const listOut = await launchCli(['list']);
    assert.equal(listOut.length, 5);

    const catOut = await launchCli(['catalog', '--category', 'data']);
    assert.equal(catOut.totalComponents, 30);
    assert.equal(catOut.components.length, 5);
    assert.equal(catOut.components.filter((c) => c.installed).length, 1);

    const tplOut = await launchCli(['templates']);
    assert.equal(tplOut.length, 5);
    assert.equal(tplOut.find((t) => t.id === 'saas-product-launch').installed, true);
    assert.equal(tplOut.find((t) => t.id === 'brand-launch-film').installed, false);

    const previewHtml = await launchCli(['preview', 'title-reveal', '--ratio', '9:16']);
    assert.match(previewHtml, /width=1080, height=1920/);
    assert.match(previewHtml, /window\.film/);

    const out = await launchCli(['create', join(temp, 'demo'), '--product', 'Acme', '--ratio', '9:16', '--accent', '#34483A']);
    assert.equal(out.template, 'saas-product-launch');
    assert.equal(out.duration, 30);
    assert.deepEqual(out.stage, { w: 1080, h: 1920 });
  } finally {
    clearPrivatePack();
    if (prevEnvPack !== undefined) process.env.FRAMINO_LAUNCH_PACK = prevEnvPack;
    await rm(temp, { recursive: true, force: true });
  }
});

// Optional full 30-component & 5-template integration suite when a local private pack is supplied via FRAMINO_LAUNCH_PACK.
const PRIVATE_PACK_PATH = process.env.FRAMINO_LAUNCH_PACK;

test(
  'private pack integration: all 30 components and 5 templates render deterministically in 16:9 and 9:16',
  { skip: !PRIVATE_PACK_PATH },
  async () => {
    const temp = await mkdtemp(join(tmpdir(), 'framino-full-pack-'));
    try {
      const status = await loadPrivatePack(PRIVATE_PACK_PATH);
      assert.equal(status.loaded, true);
      assert.equal(status.componentsLoaded, 25);
      assert.equal(status.templatesLoaded, 4);
      assert.equal(listInstalledComponents().length, 30);
      assert.equal(listInstalledTemplates().length, 5);

      const xssPayload = '</script><script>alert(1)</script>';
      for (const def of catalog) {
        for (const aspectRatio of ASPECT_RATIOS) {
          const scene = normalizeScene({
            id: def.id,
            aspectRatio,
            props: def.schema.title ? { title: xssPayload } : {},
          });
          const html = renderPage(scene);
          assert.equal(html, renderPage(scene), `${def.id} must be reproducible`);
          assert.ok(!html.includes(xssPayload), `${def.id} must escape script injection`);
          assert.match(html, /connect-src 'none'/);

          const run = executePageRuntime(html);
          const mid = scene.duration * 0.5;
          run.film.frame(0);
          run.assertCleanDom();
          run.film.frame(mid);
          run.assertCleanDom();
          const snapMidA = run.snapshot();
          run.film.frame(scene.duration);
          run.assertCleanDom();
          run.film.frame(mid);
          assert.equal(run.snapshot(), snapMidA, `${def.id} (${aspectRatio}) failed determinism check`);
        }

        for (const ex of def.examples) {
          const exHtml = renderPage({ id: def.id, ...ex });
          const exRun = executePageRuntime(exHtml);
          exRun.film.frame(ex.duration ? ex.duration * 0.5 : def.duration * 0.5);
          exRun.assertCleanDom();
        }
      }

      // Verify qr-download-outro produces a valid, Reed-Solomon-verified ISO/IEC 18004 QR Version 4-L code.
      const testUrl = 'https://framino.dev/launch?kit=2.0';
      const qrHtml = renderPage({ id: 'qr-download-outro', aspectRatio: '16:9', props: { url: testUrl } });
      const qrRun = executePageRuntime(qrHtml);
      qrRun.film.frame(2.0);
      assert.equal(decodeQrVersion4LFromStage(qrRun.stage), testUrl);

      // Verify all 5 templates assemble valid OpenFilm projects in both 16:9 and 9:16.
      for (const meta of templateCatalog) {
        for (const aspectRatio of ASPECT_RATIOS) {
          const built = buildTemplate(meta.id, { aspectRatio, product: 'Framino' });
          assert.equal(built.duration, meta.duration, `${meta.id} duration mismatch`);
          assert.equal(built.scenes.length, meta.sceneCount, `${meta.id} sceneCount mismatch`);
          assert.equal(built.overlays.length, meta.overlayCount, `${meta.id} overlayCount mismatch`);

          const actualIds = [...new Set([...built.scenes.map((s) => s.id), ...built.overlays.map((o) => o.scene.id)])].sort();
          assert.deepEqual(actualIds, [...meta.componentIds].sort(), `${meta.id} componentIds mismatch`);

          const dir = join(temp, `${meta.id}-${aspectRatio.replace(':', '-')}`);
          const created = await createLaunchProject(dir, {
            template: meta.id,
            aspectRatio,
            product: 'Framino',
          });
          assert.equal(created.duration, meta.duration);
          assert.equal(created.estimatedCents, 0);
          const text = await readFile(join(dir, 'film.html'), 'utf8');
          const { value } = readFilmFile(text);
          assert.equal(filmHtml(value, text), text);
          assert.deepEqual(value.stage, aspectRatio === '16:9' ? { w: 1920, h: 1080 } : { w: 1080, h: 1920 });
          assert.equal(getTemplateMeta(meta.id).id, meta.id);
          assert.equal(getComponentMeta(built.scenes[0].id).id, built.scenes[0].id);
        }
      }
    } finally {
      clearPrivatePack();
      await rm(temp, { recursive: true, force: true });
    }
  },
);
