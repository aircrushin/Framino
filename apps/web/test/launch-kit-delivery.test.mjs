// @ts-check
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { appendFileSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import test from 'node:test';
import { readFilmAt, writeFilmAt, writesCleanly } from '../../../packages/framino-production/src/film.mjs';
import { TEMPLATE_CATALOG } from '../../../skills/framino-launch/catalog.mjs';
import { createWebApp } from '../src/app.mjs';
import { loadConfig } from '../src/config.mjs';

const repo = realpathSync(resolve(import.meta.dirname, '../../..'));
const skill = join(repo, 'skills', 'framino-launch');
const pack = process.env.FRAMINO_LAUNCH_PACK;
const release = { sku: 'launch-kit', version: '1.0.0' };

/** @param {string} path */
function outsideCheckout(path) {
  const rel = relative(repo, realpathSync(path));
  return isAbsolute(rel) || rel === '..' || rel.startsWith(`..${sep}`);
}

/** @param {string} root @param {string} artifacts @param {string} publicKey */
async function download(root, artifacts, publicKey) {
  const config = loadConfig({
    PORT: '0', HOST: '127.0.0.1', FRAMINO_PUBLIC_URL: 'https://sandbox.invalid',
    FRAMINO_PAYMENT_MODE: 'test', FRAMINO_PAYMENT_PROVIDER: 'sandbox',
    FRAMINO_TEST_WEBHOOK_SECRET: randomBytes(32).toString('hex'),
    FRAMINO_SESSION_SECRET: randomBytes(32).toString('hex'),
    FRAMINO_EXPOSE_DEV_AUTH_CODE: 'true',
    FRAMINO_DATA_DIR: join(root, 'data'), FRAMINO_PRIVATE_ARTIFACTS_DIR: artifacts,
  });
  // Trust the issuer, never a key carried inside the download.
  writeFileSync(publicKey, config.licensePublicKeyPem, { flag: 'wx' });
  const app = createWebApp({ config, fetchImpl: async () => { throw new Error('External requests disabled'); } });
  const server = createServer((req, res) => { void app.handler(req, res); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const base = `http://127.0.0.1:${addr.port}`;
    /** @param {string} path @param {object} body @param {number} [status] @param {string} [cookie] */
    async function post(path, body, status = 200, cookie = '') {
      const response = await fetch(base + path, {
        method: 'POST', redirect: 'error', body: JSON.stringify(body),
        headers: { 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }) },
      });
      assert.equal(response.status, status, path);
      return response;
    }

    const email = 'buyer@example.com';
    const checkout = await (await post('/api/checkout/sessions', {
      sku: release.sku, email, idempotencyKey: 'delivery-test-001',
    }, 201)).json();
    const paid = await (await post('/api/checkout/test/simulate', { orderId: checkout.order.id, action: 'paid' })).json();
    assert.equal(paid.order.status, 'paid');
    assert.equal(paid.entitlement.status, 'active');
    const challenge = await (await post('/api/auth/request-code', { email })).json();
    const verified = await post('/api/auth/verify-code', { challengeId: challenge.challengeId, code: challenge.devPreviewCode });
    const cookie = verified.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie);
    const grant = await (await post('/api/distribution/grants', release, 200, cookie)).json();
    assert.equal(grant.sku, release.sku);
    assert.equal(grant.version, release.version);
    const url = new URL(grant.downloadUrl);
    assert.equal(url.pathname, '/api/distribution/download');
    const response = await fetch(base + url.pathname + url.search, { redirect: 'error' });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'application/gzip');
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.equal(createHash('sha256').update(bytes).digest('hex'), response.headers.get('x-content-sha256'));
    return bytes;
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

/** @typedef {(typeof TEMPLATE_CATALOG)[number]} Template */
/** @param {string} project @param {Template} template */
async function checkProject(project, template) {
  const plan = JSON.parse(readFileSync(join(project, 'production', 'launch-plan.json'), 'utf8'));
  assert.equal(plan.template, template.id);
  assert.equal(plan.origin, 'agent-code');
  assert.equal(plan.scenes.length, template.sceneCount);
  assert.equal(plan.overlays.length, template.overlayCount);
  const { value, text } = await readFilmAt(project);
  assert.ok(writesCleanly(value, text).stable);
  const ids = new Set();
  const motions = new Set();
  for (const track of value.tracks) {
    assert.ok(!track.locked);
    for (const clip of track.clips) {
      assert.ok(clip.id && !ids.has(clip.id));
      ids.add(clip.id);
      assert.ok(clip.attrs['data-shot-id'] && clip.attrs['data-framino-motion-version']);
      assert.equal(clip.attrs['data-framino-test'], 'true');
      motions.add(clip.attrs['data-framino-motion']);
      assert.match(clip.src, /^scenes\/[\w-]+\.html$/);
      assert.ok(statSync(join(project, clip.src)).size > 0);
    }
  }
  assert.equal(ids.size, template.sceneCount + template.overlayCount);
  assert.deepEqual(motions, new Set(template.componentIds));
  const first = value.tracks[0].clips[0];
  first.disabled = true;
  await writeFilmAt(project, value, text);
  const reopened = (await readFilmAt(project)).value.tracks[0].clips[0];
  assert.equal(reopened.id, first.id);
  assert.equal(reopened.disabled, true);
  assert.equal(reopened.attrs['data-framino-motion'], first.attrs['data-framino-motion']);
}

test('sandbox Launch Kit download installs offline and creates four editable paid projects', {
  skip: !pack && 'Set FRAMINO_LAUNCH_PACK to an absolute private pack entry to run delivery',
}, async (t) => {
  assert.ok(pack && isAbsolute(pack), 'FRAMINO_LAUNCH_PACK must be absolute');
  assert.ok(outsideCheckout(pack) && statSync(pack).isFile(), 'Use a private pack entry outside the checkout');
  assert.ok(outsideCheckout(tmpdir()), 'Use a temporary directory outside the checkout');
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'framino-delivery-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const artifacts = join(root, 'artifacts');
  const publicKey = join(root, 'issuer.pem');
  const installed = join(root, 'installed');
  // No ambient pack override, user configuration, provider credentials or child output in test logs.
  const env = { PATH: process.env.PATH, HOME: root, USERPROFILE: root, TMPDIR: root, TEMP: root, TMP: root };
  /** @param {string} script @param {string[]} args @param {NodeJS.ProcessEnv} [extra] @param {boolean} [reject] */
  function run(script, args, extra = {}, reject = false) {
    const result = spawnSync(process.execPath, [join(skill, script), ...args], {
      cwd: root, env: { ...env, ...extra }, encoding: 'utf8', timeout: 30000,
    });
    assert.ok(!result.error && result.status !== null, `${script} failed to run`);
    if (reject) assert.notEqual(result.status, 0, `${script} accepted an invalid release`);
    else assert.equal(result.status, 0, `${script} failed`);
    return result.stdout;
  }

  run('stage-kit.mjs', [pack, artifacts]);
  const archive = await download(root, artifacts, publicKey);
  rmSync(artifacts, { recursive: true });
  for (const variant of ['tampered', 'unsigned archive', 'unsigned license', 'valid']) {
    const extraction = mkdtempSync(join(root, `${variant}-`));
    const tar = spawnSync('tar', ['-xzf', '-', '-C', extraction], { input: archive, cwd: root, env, timeout: 30000 });
    assert.equal(tar.status, 0, 'Could not extract the sandbox release');
    const folder = join(extraction, 'framino-launch-kit-1.0.0');
    if (variant === 'tampered') {
      const entry = join(folder, 'index.mjs');
      assert.ok(statSync(entry).isFile());
      appendFileSync(entry, '\n// modified after download\n');
    } else if (variant === 'unsigned archive') {
      rmSync(join(folder, 'CHECKSUMS.sig'));
    } else if (variant === 'unsigned license') {
      const file = join(folder, 'framino-license.json');
      const license = JSON.parse(readFileSync(file, 'utf8'));
      assert.ok(license.signature);
      delete license.signature;
      writeFileSync(file, JSON.stringify(license));
    }
    await t.test(`${variant} release`, () => {
      const target = variant === 'valid' ? installed : join(root, `rejected-${variant}`);
      run('install-kit.mjs', [folder, '--public-key', publicKey, '--allow-test'], { FRAMINO_KIT_DIR: target }, variant !== 'valid');
    });
    rmSync(extraction, { recursive: true });
  }

  const consumer = { FRAMINO_KIT_DIR: installed, FRAMINO_KIT_ALLOW_TEST: '1' };
  assert.equal(JSON.parse(run('launch.mjs', ['list'], { FRAMINO_KIT_DIR: installed })).length, 5);
  assert.equal(JSON.parse(run('launch.mjs', ['components', 'list', '--access', 'paid'], consumer)).components.length, 25);
  assert.equal(JSON.parse(run('launch.mjs', ['components', 'search', 'bar-chart-race'], consumer)).results[0].id, 'bar-chart-race');
  assert.equal(JSON.parse(run('launch.mjs', ['templates'], consumer)).filter((/** @type {any} */ t) => t.installed).length, 5);
  const catalog = JSON.parse(run('launch.mjs', ['catalog'], consumer));
  assert.equal(catalog.privatePack.loaded, true);
  assert.equal(catalog.privatePack.packVersion, '0.2.0');
  assert.equal(catalog.privatePack.schemaVersion, 1);
  assert.equal(catalog.privatePack.componentsLoaded, 25);
  assert.equal(catalog.privatePack.templatesLoaded, 4);
  assert.equal(catalog.components.length, 30);
  const installedIds = new Set();
  for (const component of catalog.components) {
    assert.equal(component.installed, true);
    installedIds.add(component.id);
  }
  assert.equal(installedIds.size, 30);
  const spec = join(root, 'scene-params.json');
  writeFileSync(spec, JSON.stringify([...installedIds].map(id => ({ id }))));
  assert.equal(JSON.parse(run('launch.mjs', ['validate', spec], consumer)).validCount, 30);
  if (process.env.FRAMINO_TEST_STUDIO === '1') {
    await t.test('Studio edits and reopens the installed chart in a paid template', () => {
      const project = join(root, 'Motion');
      run('launch.mjs', ['create', project, '--template', 'feature-announcement', '--product', 'Demo'], consumer);
      const runner = join(repo, 'packages/openfilm/studio/launch-kit-browser.mjs');
      const result = spawnSync(process.execPath, [runner, project], {
        cwd: repo, timeout: 240000, encoding: 'utf8',
        env: { ...env, ...consumer, HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE,
          PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH, FRAMINO_TEST_RENDER: process.env.FRAMINO_TEST_RENDER,
          OPENFILM_HOME: join(root, 'home'), OPENFILM_SHARED_HOME: join(root, 'shared'),
          OPENFILM_LIBRARY: root, OPENFILM_SAVED: join(root, 'saved'), OPENFILM_EXPORTS: join(root, 'exports') },
      });
      const line = result.stderr?.match(/launch-kit-browser\.mjs:\d+/)?.[0] ?? 'runner';
      assert.equal(result.status, 0, `Studio integration failed at ${line}`);
      if (process.env.FRAMINO_TEST_RENDER === '1') assert.ok(result.stdout.includes('H.264 1920x1080, 672 frames'));
    });
  }
  const paid = TEMPLATE_CATALOG.filter((template) => template.access === 'paid');
  assert.equal(paid.length, 4);
  for (const template of paid) {
    await t.test(template.id, async () => {
      const project = join(root, template.id);
      const created = JSON.parse(run('launch.mjs', ['create', project, '--template', template.id, '--product', 'Demo'], consumer));
      assert.equal(created.template, template.id);
      assert.equal(created.estimatedCents, 0);
      await checkProject(project, template);
    });
  }
  await t.test('a damaged installation retains free CLI access and disables paid rendering', () => {
    appendFileSync(join(installed, 'studio-pages.json'), ' ');
    assert.equal(JSON.parse(run('launch.mjs', ['list'], consumer)).length, 5);
    run('launch.mjs', ['preview', 'bar-chart-race'], consumer, true);
  });
});
