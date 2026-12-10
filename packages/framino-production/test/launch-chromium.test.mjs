import test from 'node:test';
import assert from 'node:assert/strict';
import { launch } from '../../openfilm/src/host.mjs';
import { renderPage } from '../../../skills/framino-launch/motion.mjs';

const COMPONENTS = [
  ['title-reveal', 1.25],
  ['metric-count', 2.5],
  ['brand-reveal', 3.1],
];

test('three native components render in Chromium and accept out-of-order frames', { timeout: 120_000 }, async () => {
  const browser = await launch();
  try {
    for (const [id, stableTime] of COMPONENTS) {
      const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
      try {
        await page.addInitScript(() => { window.filmHost = { version: '0.1', name: 'framino-test' }; });
        await page.setContent(renderPage({ id, aspectRatio: '16:9' }), { waitUntil: 'load' });
        await page.waitForFunction(() => typeof window.film?.frame === 'function');
        await page.evaluate((time) => window.film.frame(time), stableTime);
        const expected = await page.evaluate(() => document.getElementById('stage').outerHTML);
        for (const time of [4.2, 0.15, 2.75, stableTime]) {
          await page.evaluate((t) => window.film.frame(t), time);
        }
        const repeated = await page.evaluate(() => document.getElementById('stage').outerHTML);
        assert.equal(repeated, expected, `${id} changed after out-of-order frame requests`);
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
});
