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
    await rm(dir, { recursive: true, force: true, maxRetries: 4 });
  }
});
