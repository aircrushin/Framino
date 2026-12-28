import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { filmHtml, readFilmFile } from '../src/film-doc.mjs';
import { motionAdapter } from '../../../skills/framino-launch/motion.mjs';
import { openProject } from './server/projects.mjs';
import { startStudio } from './server/server.mjs';

test('Studio edits native motion without rewriting the shared page, inserts and reopens', { timeout: 110_000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'studio-motion-'));
  const names = ['HOME', 'SHARED_HOME', 'LIBRARY', 'SAVED', 'EXPORTS'].map(n => `OPENFILM_${n}`);
  const previous = names.map(n => process.env[n]);
  for (const n of names) process.env[n] = join(dir, n);
  let studio, browser;
  try {
    const root = join(process.env.OPENFILM_LIBRARY, 'Motion');
    await mkdir(join(root, 'scenes'), { recursive: true });
    const original = motionAdapter.render({ id: 'title-reveal', duration: 2 });
    const clip = { id: 'sh01', src: 'scenes/sh01.html', time: [0, 1], style: 'opacity: 0.9',
      attrs: { 'data-shot-id': 'sh01', 'data-framino-motion': 'title-reveal', 'data-framino-motion-version': '0.1.0', 'data-framino-test': 'true' } };
    const file = join(root, 'film.html');
    await writeFile(join(root, clip.src), original);
    await writeFile(file, filmHtml({ stage: { w: 1920, h: 1080 }, tracks: [{ clips: [clip, { ...clip, id: 'other', at: 1, time: [1, 2] }] }] }));
    const read = async () => readFilmFile(await readFile(file, 'utf8')).value.tracks.flatMap(t => t.clips);
    const before = await read();
    const project = await openProject(root);
    studio = await startStudio({ port: 0, openBrowser: () => {} });
    browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader'] });
    const page = await browser.newPage({ viewport: { width: 1500, height: 950 }, locale: 'en-US' });
    page.setDefaultTimeout(9000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(`${studio.origin}/projects/${project.id}?key=${studio.key}`);
    const block = page.locator('[data-block-id][data-block-kind="mg"]').first();
    const inspector = page.locator('[data-section="framino-motion"]');
    const title = inspector.locator('[name="title"]');
    const save = async action => {
      const written = page.waitForResponse(r => r.url().endsWith('/edit') && r.request().method() === 'POST');
      await page.locator(`[data-motion-action="${action}"]`).click();
      assert.ok((await written).ok());
    };
    await block.click();
    await title.fill('Local studio');
    await inspector.locator('input[name="accentColor"]').fill('#ab3400');
    const duration = inspector.getByRole('spinbutton').first();
    await duration.fill('2');
    await inspector.locator('[data-motion-action="apply"]').click();
    await inspector.getByRole('alert').filter({hasText: /shorten/i}).waitFor();
    await duration.fill('0.75');
    await inspector.locator('select').first().selectOption('brand-reveal');
    await save('replace');
    const [updated, sibling] = await read();
    assert.deepEqual(sibling, before[1]);
    assert.equal(updated.style, before[0].style);
    assert.equal(updated.attrs['data-shot-id'], 'sh01');
    assert.equal(updated.attrs['data-framino-motion'], 'brand-reveal');
    assert.deepEqual(updated.time, [0, 0.75]);
    assert.equal(await readFile(join(root, clip.src), 'utf8'), original);
    await page.reload();
    await block.click();
    assert.equal(await title.inputValue(), 'Local studio');
    assert.equal(await inspector.locator('[name="accentColor"]').inputValue(), '#ab3400');
    await title.fill('Updated');
    await save('apply');
    await page.locator('nav').getByRole('button', { name: 'Motion kit', exact: true }).click();
    const drawer = page.locator('[data-motion-browser]');
    await drawer.getByText('Number counter').click();
    assert.equal(await drawer.locator('iframe').getAttribute('sandbox'), 'allow-scripts');
    await drawer.frameLocator('iframe').locator('#stage > *').first().waitFor({ state: 'attached' });
    await save('insert');
    const clips = await read();
    assert.equal(clips.length, 3);
    assert.equal(clips[0].attrs['data-framino-motion'], 'metric-count');
    assert.equal(clips[0].attrs['data-shot-id'], undefined);
    assert.match(await readFile(join(root, clips[1].src), 'utf8'), /Updated/);
    assert.deepEqual(errors, []);
    if (process.env.FRAMINO_TEST_RENDER === '1') {
      const bin = fileURLToPath(new URL('../bin/openfilm.mjs', import.meta.url));
      execFileSync(process.execPath, [bin, 'render', '--fps', '24', '--workers', '1'], { cwd: root, stdio: 'pipe' });
      const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name,width,height,nb_frames', '-of', 'json', join(root, 'Motion.mp4')], { encoding: 'utf8' }));
      console.log(probe.streams[0]);
      assert.deepEqual([probe.streams[0].width, probe.streams[0].height], [1920, 1080]);
    }
  } finally {
    await browser?.close();
    await studio?.close();
    names.forEach((n, i) => { if (previous[i] === undefined) delete process.env[n]; else process.env[n] = previous[i]; });
    await rm(dir, { recursive: true, force: true, maxRetries: 2, retryDelay: 50 }).catch(() => {});
  }
});

async function withStudioProject(setup, run) {
  const dir = await mkdtemp(join(tmpdir(), 'studio-motion-'));
  const names = ['HOME', 'SHARED_HOME', 'LIBRARY', 'SAVED', 'EXPORTS'].map(n => `OPENFILM_${n}`);
  const previous = names.map(n => process.env[n]);
  for (const n of names) process.env[n] = join(dir, n);
  let studio, browser;
  try {
    const root = join(process.env.OPENFILM_LIBRARY, 'BrandProject');
    await mkdir(join(root, 'scenes'), { recursive: true });
    await setup(root);
    const project = await openProject(root);
    studio = await startStudio({ port: 0, openBrowser: () => {} });
    browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader'] });
    await run({ root, project, studio, browser });
  } finally {
    await browser?.close();
    await studio?.close();
    names.forEach((n, i) => { if (previous[i] === undefined) delete process.env[n]; else process.env[n] = previous[i]; });
    await rm(dir, { recursive: true, force: true, maxRetries: 2, retryDelay: 50 }).catch(() => {});
  }
}

test('Studio project brand controls persist in film.html, sync native motion without clobbering manual edits, and survive reopen', { timeout: 110_000 }, async () => {
  const titleHtml = motionAdapter.render({ id: 'title-reveal', duration: 2 });
  const brandHtml = motionAdapter.render({ id: 'brand-reveal', duration: 2 });
  const customHtml = titleHtml + '\n<!-- hand edited by user -->';
  await withStudioProject(async root => {
    await writeFile(join(root, 'scenes/sh01.html'), titleHtml);
    await writeFile(join(root, 'scenes/sh02.html'), brandHtml);
    await writeFile(join(root, 'scenes/custom.html'), customHtml);
    await writeFile(join(root, 'scenes/locked.html'), titleHtml);
    await writeFile(join(root, 'film.html'), filmHtml({
      stage: { w: 1920, h: 1080 },
      tracks: [
        {
          clips: [
            {
              id: 'sh01', src: 'scenes/sh01.html', time: [0.25, 1.5], style: 'opacity: 0.95',
              overrides: [{ fade: [0.1, 0.1] }],
              attrs: { 'data-shot-id': 'sh01', 'data-framino-motion': 'title-reveal', 'data-framino-motion-version': '0.1.0', 'data-framino-test': 'true' },
            },
            {
              id: 'sh02', src: 'scenes/sh02.html', at: 1.5, time: [0, 2],
              attrs: { 'data-framino-motion': 'brand-reveal', 'data-framino-motion-version': '0.1.0', 'data-framino-test': 'true' },
            },
            {
              id: 'custom', src: 'scenes/custom.html', at: 3.5, time: [0, 2],
              attrs: { 'data-framino-motion': 'title-reveal', 'data-framino-motion-version': '0.1.0', 'data-framino-test': 'true' },
            },
          ],
        },
        {
          locked: true,
          clips: [
            {
              id: 'locked', src: 'scenes/locked.html', at: 0, time: [0, 2],
              attrs: { 'data-framino-motion': 'title-reveal', 'data-framino-motion-version': '0.1.0', 'data-framino-test': 'true' },
            },
          ],
        },
      ],
    }));
  }, async ({ root, project, studio, browser }) => {
    const readFilm = async () => readFilmFile(await readFile(join(root, 'film.html'), 'utf8')).value;
    const page = await browser.newPage({ viewport: { width: 1500, height: 950 }, locale: 'en-US' });
    page.setDefaultTimeout(10_000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(`${studio.origin}/projects/${project.id}?key=${studio.key}`);

    // 1. Manually override accentColor on sh01 so brand sync must preserve it.
    await page.locator('[data-block-id][data-block-kind="mg"]').first().click();
    const motionInspector = page.locator('[data-section="framino-motion"]');
    await motionInspector.locator('input[name="accentColor"]').fill('#cc2200');
    const manualEdit = page.waitForResponse(r => r.url().endsWith('/edit') && r.request().method() === 'POST');
    await motionInspector.locator('[data-motion-action="apply"]').click();
    assert.ok((await manualEdit).ok());

    // 2. Deselect clip to access FilmPanel -> Project brand controls.
    await page.keyboard.press('Escape');
    const brandSection = page.locator('[data-section="framino-brand"]');
    await brandSection.waitFor({ state: 'visible' });
    await brandSection.locator('input[name="brandName"]').fill('Orbit Labs');
    await brandSection.locator('input[name="brandInitials"]').fill('OL');
    await brandSection.locator('input[name="brandAccent"]').fill('#1d4ed8');
    await brandSection.locator('input[name="brandBackground"]').fill('#0f172a');
    await brandSection.locator('select[name="brandFont"]').selectOption('humanist-serif');

    // 3. Save brand only, reload, and verify film.html data-* persistence & UI restore.
    const saveBrandReq = page.waitForResponse(r => r.url().endsWith('/edit') && r.request().method() === 'POST');
    await brandSection.locator('[data-brand-action="save"]').click();
    assert.ok((await saveBrandReq).ok());
    await page.reload();
    await brandSection.waitFor({ state: 'visible' });
    assert.equal(await brandSection.locator('input[name="brandName"]').inputValue(), 'Orbit Labs');
    assert.equal(await brandSection.locator('input[name="brandInitials"]').inputValue(), 'OL');
    assert.equal(await brandSection.locator('input[name="brandAccent"]').inputValue(), '#1d4ed8');
    assert.equal(await brandSection.locator('input[name="brandBackground"]').inputValue(), '#0f172a');
    assert.equal(await brandSection.locator('select[name="brandFont"]').inputValue(), 'humanist-serif');

    // 4. Sync brand across motion clips and verify manual/custom/locked preservation.
    const applyBrandReq = page.waitForResponse(r => r.url().endsWith('/edit') && r.request().method() === 'POST');
    await brandSection.locator('[data-brand-action="apply"]').click();
    assert.ok((await applyBrandReq).ok());
    await brandSection.locator('[data-brand-status]').filter({ hasText: /2.*2/ }).waitFor();

    const afterSync = await readFilm();
    const clipsById = new Map(afterSync.tracks.flatMap(tr => tr.clips).map(c => [c.id, c]));
    const sh01 = clipsById.get('sh01');
    const sh02 = clipsById.get('sh02');
    const custom = clipsById.get('custom');
    const locked = clipsById.get('locked');

    // sh01 kept manual accentColor, trim, style, shot id and fade override, while gaining background + font stack.
    assert.deepEqual(sh01.time, [0.25, 1.5]);
    assert.equal(sh01.style, 'opacity: 0.95');
    assert.equal(sh01.attrs['data-shot-id'], 'sh01');
    assert.equal(sh01.attrs['data-framino-manual'], 'accentColor');
    assert.equal(sh01.attrs['data-framino-brand-name'], 'Orbit Labs');
    assert.deepEqual(sh01.overrides[0], { fade: [0.1, 0.1] });
    assert.match(sh01.overrides[1].style.fontFamily, /Newsreader/);
    const sh01Html = await readFile(join(root, sh01.src), 'utf8');
    assert.match(sh01Html, /"accentColor":"#cc2200"/);
    assert.match(sh01Html, /"background":"#0f172a"/);

    // sh02 received full brand name, initials, colors and font stack.
    const sh02Html = await readFile(join(root, sh02.src), 'utf8');
    assert.match(sh02Html, /"title":"Orbit Labs"/);
    assert.match(sh02Html, /"initials":"OL"/);
    assert.match(sh02Html, /"accentColor":"#1d4ed8"/);
    assert.match(sh02Html, /"background":"#0f172a"/);
    assert.match(sh02.overrides[0].style.fontFamily, /Newsreader/);

    // Hand-edited custom clip and locked track clip were never modified.
    assert.equal(custom.src, 'scenes/custom.html');
    assert.equal(await readFile(join(root, 'scenes/custom.html'), 'utf8'), customHtml);
    assert.equal(locked.src, 'scenes/locked.html');
    assert.equal(await readFile(join(root, 'scenes/locked.html'), 'utf8'), titleHtml);

    // 5. Newly inserted clip from Motion Browser automatically inherits active project brand.
    await page.locator('nav').getByRole('button', { name: 'Motion kit', exact: true }).click();
    const drawer = page.locator('[data-motion-browser]');
    await drawer.getByText('Brand reveal').click();
    const insertReq = page.waitForResponse(r => r.url().endsWith('/edit') && r.request().method() === 'POST');
    await drawer.locator('[data-motion-action="insert"]').click();
    assert.ok((await insertReq).ok());
    const afterInsert = await readFilm();
    const inserted = afterInsert.tracks[0].clips[0];
    assert.equal(inserted.attrs['data-framino-motion'], 'brand-reveal');
    assert.equal(inserted.attrs['data-framino-brand-name'], 'Orbit Labs');
    assert.match(inserted.overrides[0].style.fontFamily, /Newsreader/);
    const insertedHtml = await readFile(join(root, inserted.src), 'utf8');
    assert.match(insertedHtml, /"title":"Orbit Labs"/);
    assert.match(insertedHtml, /"initials":"OL"/);
    assert.match(insertedHtml, /"accentColor":"#1d4ed8"/);
    assert.deepEqual(errors, []);
  });
});

test('Studio enforces iframe sandbox isolation on viewer and motion previews and keeps untrusted HTML read-only', { timeout: 90_000 }, async () => {
  const untrustedHtml = `<!doctype html><html><body><main id="stage">Untrusted</main><script>
    window.film = { duration: 2, frame() {} };
    let popup = null;
    try { window.top.location = 'about:blank'; } catch {}
    try { popup = window.open('https://example.com'); } catch {}
    try { alert('blocked'); } catch {}
    const stage = document.getElementById('stage');
    stage.dataset.popupOpened = String(Boolean(popup));
    stage.dataset.probeDone = 'true';
  </script></body></html>`;
  await withStudioProject(async root => {
    await writeFile(join(root, 'scenes/untrusted.html'), untrustedHtml);
    await writeFile(join(root, 'film.html'), filmHtml({
      stage: { w: 1920, h: 1080 },
      tracks: [{ clips: [{
        id: 'evil', src: 'scenes/untrusted.html', time: [0, 2],
        attrs: { 'data-framino-motion': 'title-reveal', 'data-framino-motion-version': '0.1.0' },
      }] }],
    }));
  }, async ({ project, studio, browser }) => {
    const page = await browser.newPage({ viewport: { width: 1500, height: 950 }, locale: 'en-US' });
    page.setDefaultTimeout(10_000);
    const dialogs = [];
    page.on('dialog', d => { dialogs.push(d.message()); void d.dismiss(); });
    const targetUrl = `${studio.origin}/projects/${project.id}?key=${studio.key}`;
    await page.goto(targetUrl);
    const viewerFrame = page.locator('[data-viewer-picture] iframe').first();
    await viewerFrame.waitFor({ state: 'visible' });
    // Wait for the untrusted scene <script> to finish attempting navigation, popup, and alert before asserting.
    const sceneProbe = page
      .frameLocator('[data-viewer-picture] iframe')
      .first()
      .frameLocator('iframe')
      .first()
      .locator('#stage[data-probe-done="true"]');
    await sceneProbe.waitFor({ state: 'attached' });
    assert.equal(await sceneProbe.getAttribute('data-popup-opened'), 'false', 'untrusted clip must not open popups');
    assert.equal(await viewerFrame.getAttribute('sandbox'), 'allow-scripts allow-same-origin');
    assert.equal(await viewerFrame.getAttribute('referrerpolicy'), 'no-referrer');
    const viewerSrc = await viewerFrame.getAttribute('src');
    assert.notEqual(new URL(viewerSrc).origin, new URL(studio.origin).origin, 'viewer film must load on separate filmOrigin');
    assert.ok(page.url().startsWith(`${studio.origin}/projects/${project.id}`), 'untrusted clip must not navigate top window');
    assert.deepEqual(dialogs, [], 'untrusted clip must not open modal dialogs');

    // Selecting the untrusted clip keeps Motion Inspector strictly read-only.
    await page.locator('[data-block-id][data-block-kind="mg"]').first().click();
    const motionInspector = page.locator('[data-section="framino-motion"]');
    await motionInspector.getByText(/read-only/i).waitFor();
    assert.equal(await motionInspector.locator('[data-motion-action]').count(), 0);

    // Motion Browser preview iframe runs in an opaque-origin sandbox without allow-same-origin.
    await page.locator('nav').getByRole('button', { name: 'Motion kit', exact: true }).click();
    const previewFrame = page.locator('[data-motion-browser] iframe').first();
    await previewFrame.waitFor({ state: 'visible' });
    assert.equal(await previewFrame.getAttribute('sandbox'), 'allow-scripts');
    assert.equal(await previewFrame.getAttribute('referrerpolicy'), 'no-referrer');
  });
});

test('Studio motion kit and brand controls render cleanly in all 5 locales (en, zh-CN, ja, ko, es)', { timeout: 110_000 }, async () => {
  const expected = [
    { code: 'en', tab: 'Motion kit', brand: 'Project brand', apply: 'Apply changes' },
    { code: 'zh-CN', tab: '动效', brand: '项目品牌', apply: '应用修改' },
    { code: 'ja', tab: 'モーション素材', brand: 'プロジェクトブランド', apply: '変更を適用' },
    { code: 'ko', tab: '모션 키트', brand: '프로젝트 브랜드', apply: '변경 적용' },
    { code: 'es', tab: 'Movimiento', brand: 'Marca del proyecto', apply: 'Aplicar cambios' },
  ];
  await withStudioProject(async root => {
    await writeFile(join(root, 'scenes/sh01.html'), motionAdapter.render({ id: 'title-reveal', duration: 2 }));
    await writeFile(join(root, 'film.html'), filmHtml({
      stage: { w: 1920, h: 1080 },
      tracks: [{ clips: [{
        id: 'sh01', src: 'scenes/sh01.html', time: [0, 2],
        attrs: { 'data-framino-motion': 'title-reveal', 'data-framino-motion-version': '0.1.0', 'data-framino-test': 'true' },
      }] }],
    }));
  }, async ({ project, studio, browser }) => {
    for (const loc of expected) {
      const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
      page.setDefaultTimeout(10_000);
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.addInitScript(code => { if (window === window.top) localStorage.setItem('openfilm.language', code); }, loc.code);
      await page.goto(`${studio.origin}/projects/${project.id}?key=${studio.key}`);
      assert.equal(await page.locator('html').getAttribute('lang'), loc.code);

      const brandSection = page.locator('[data-section="framino-brand"]');
      await brandSection.waitFor({ state: 'visible' });
      const brandText = await brandSection.innerText();
      assert.ok(brandText.includes(loc.brand), `${loc.code} brand section missing localized heading`);
      assert.doesNotMatch(brandText, /motionKit\./, `${loc.code} leaked raw motionKit key in brand section`);
      const brandBox = await brandSection.boundingBox();
      assert.ok(brandBox && brandBox.width > 120 && brandBox.height > 120, `${loc.code} brand section collapsed`);

      await page.locator('[data-block-id][data-block-kind="mg"]').first().click();
      const motionSection = page.locator('[data-section="framino-motion"]');
      await motionSection.locator('[data-motion-action="apply"]').waitFor({ state: 'visible' });
      const motionText = await motionSection.innerText();
      assert.ok(motionText.includes(loc.apply), `${loc.code} motion inspector missing localized apply label`);
      assert.doesNotMatch(motionText, /motionKit\./, `${loc.code} leaked raw motionKit key in motion inspector`);

      await page.locator('nav').getByRole('button', { name: loc.tab, exact: true }).click();
      const drawer = page.locator('[data-motion-browser]');
      await drawer.waitFor({ state: 'visible' });
      const drawerText = await drawer.innerText();
      assert.doesNotMatch(drawerText, /motionKit\./, `${loc.code} leaked raw motionKit key in motion browser`);
      const drawerBox = await drawer.boundingBox();
      assert.ok(drawerBox && drawerBox.width > 120 && drawerBox.height > 120, `${loc.code} motion drawer collapsed`);
      assert.deepEqual(errors, [], `${loc.code} had page errors`);
      await page.close();
    }
  });
});
