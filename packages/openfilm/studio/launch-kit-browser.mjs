// Invoked by the sandbox delivery test after installation and project creation.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { chromium } from 'playwright-core';
import { readFilmFile } from '../src/film-doc.mjs';
import { openProject } from './server/projects.mjs';
import { startStudio } from './server/server.mjs';

const root = process.argv[2];
assert.ok(root && process.env.FRAMINO_KIT_DIR && !process.env.FRAMINO_LAUNCH_PACK);
const read = async () => readFilmFile(await readFile(join(root, 'film.html'), 'utf8')).value.tracks.flatMap(t => t.clips);
const chart = clips => clips.find(c => c.attrs['data-framino-motion'] === 'bar-chart-race');
const before = await read();
const clip = chart(before);
assert.ok(clip && !clip.disabled);
const project = await openProject(root);
const studio = await startStudio({ port: 0, openBrowser: () => {} });
let browser;
try {
  browser = await chromium.launch({ headless: true, args: ['--use-angle=swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 980 }, locale: 'en-US' });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.name));
  await page.goto(`${studio.origin}/projects/${project.id}?key=${studio.key}`);
  const response = page.waitForResponse(r => r.url().endsWith('/api/motion-kit'));
  await page.locator('nav').getByRole('button', { name: 'Motion kit', exact: true }).click();
  const kit = await (await response).json();
  assert.deepEqual(Object.keys(kit).sort(), ['pages', 'status']);
  assert.equal(kit.status, 'installed');
  assert.equal(kit.pages.length, 25);
  const drawer = page.locator('[data-motion-browser]');
  const choices = drawer.locator('button[aria-pressed]');
  await choices.nth(29).waitFor({ state: 'attached' });
  assert.equal(await choices.count(), 30);
  await drawer.getByRole('searchbox').fill('bar-chart-race');
  assert.equal(await choices.count(), 1);
  await drawer.frameLocator('iframe').locator('#stage > *').first().waitFor({ state: 'attached' });
  const select = c => page.locator(`[data-block-kind="mg"][data-block-id^="${basename(c.src, '.html')}#"]`).click();
  await select(clip);
  const inspector = page.locator('[data-section="framino-motion"]');
  const field = inspector.locator('[name="bars[0].value"]');
  const next = (await field.inputValue()) === '83' ? '71' : '83';
  await field.fill(next);
  await inspector.locator('[name="bars[0].display"]').fill(next + ' pts');
  const saved = page.waitForResponse(r => r.url().endsWith('/edit') && r.request().method() === 'POST');
  await inspector.locator('[data-motion-action="apply"]').click();
  assert.ok((await saved).ok());
  const after = await read();
  const updated = chart(after);
  assert.notEqual(updated.src, clip.src);
  assert.deepEqual(after, before.map(c => c === clip ? { ...c, src: updated.src } : c));
  await page.reload();
  await select(updated);
  assert.equal(await field.inputValue(), next);
  assert.equal(await inspector.locator('[name="bars[0].display"]').inputValue(), next + ' pts');
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await studio.close();
}
if (process.env.FRAMINO_TEST_RENDER === '1') {
  const bin = join(import.meta.dirname, '../bin/openfilm.mjs');
  execFileSync(process.execPath, [bin, 'render', '--fps', '24', '--workers', '2'], { cwd: root, stdio: 'pipe' });
  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries',
    'stream=codec_name,width,height,nb_frames', '-of', 'json', join(root, basename(root) + '.mp4')], { encoding: 'utf8' }));
  const stream = probe.streams[0];
  assert.deepEqual([stream.codec_name, stream.width, stream.height, Number(stream.nb_frames)], ['h264', 1920, 1080, 28 * 24]);
  console.log('H.264 1920x1080, 672 frames');
}
