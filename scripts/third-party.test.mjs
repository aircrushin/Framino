import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bundlePackages, noticesFile, packageLicenses, runtimePackages, verifyStudioNotices } from './third-party.mjs';
import { verifyPackageNotices } from './package-notices.mjs';
import { startStudio } from '../packages/openfilm/studio/server/server.mjs';

const ROOT = join(import.meta.dirname, '..');
const OPENFILM = join(ROOT, 'packages/openfilm');
const MIT = 'MIT License\n\nCopyright (c) Example Author\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software.';

function makePkg(base, name, pkg, files = { LICENSE: MIT }) {
  const dir = join(base, 'node_modules', ...name.split('/'));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version: '1.0.0', license: 'MIT', ...pkg }));
  for (const [rel, body] of Object.entries(files)) {
    const full = join(dir, rel);
    mkdirSync(join(full, '..'), { recursive: true });
    writeFileSync(full, body);
  }
  return dir;
}

test('bundlePackages collects scoped and unscoped npm modules from chunks, assets, and Rollup included IDs', () => {
  const scratch = mkdtempSync(join(tmpdir(), 'framino-tp-bundle-'));
  try {
    const a = makePkg(scratch, 'alpha', {});
    const b = makePkg(scratch, '@scope/beta', {});
    const c = makePkg(scratch, 'gamma', {});
    const bundle = {
      'index.js': {
        type: 'chunk',
        modules: {
          [join(scratch, 'src/app.ts')]: {},
          ['\0' + join(a, 'index.js') + '?commonjs-proxy']: {},
        },
      },
      'font.woff2': {
        type: 'asset',
        originalFileNames: [join(b, 'files/font.woff2')],
      },
    };
    const found = bundlePackages(scratch, bundle, [join(c, 'dist/index.mjs') + '?url']);
    const normalized = new Set([...found].map((p) => p.replaceAll('\\', '/')));
    assert.deepEqual(normalized, new Set([a, b, c].map((p) => p.replaceAll('\\', '/'))));
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test('runtimePackages resolves production dependencies of packages/openfilm', () => {
  const dirs = runtimePackages(OPENFILM);
  const names = [...dirs].map((d) => JSON.parse(readFileSync(join(d, 'package.json'), 'utf8')).name);
  assert.ok(names.includes('playwright-core'), 'playwright-core must be discovered as a runtime dependency');
});

test('packageLicenses rejects unreviewed licenses, missing files, and empty license texts', () => {
  const scratch = mkdtempSync(join(tmpdir(), 'framino-tp-lic-'));
  try {
    const badLic = makePkg(scratch, 'weird-pkg', { license: 'GPL-3.0-only' });
    assert.throws(() => packageLicenses(OPENFILM, [badLic]), /Review license for weird-pkg@1\.0\.0/);

    const noFile = makePkg(scratch, 'no-lic', {}, {});
    assert.throws(() => packageLicenses(OPENFILM, [noFile]), /Missing license for no-lic@1\.0\.0/);

    const tiny = makePkg(scratch, 'tiny-lic', {}, { LICENSE: 'MIT' });
    assert.throws(() => packageLicenses(OPENFILM, [tiny]), /Empty license or notice/);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test('verifyPackageNotices validates packed openfilm files and rejects missing or altered notices', () => {
  const studioNotices = readFileSync(join(OPENFILM, 'studio/ui/dist', noticesFile), 'utf8');
  const filesMap = new Map([
    ['LICENSE', readFileSync(join(OPENFILM, 'LICENSE'), 'utf8')],
    ['THIRD_PARTY_NOTICES.md', readFileSync(join(OPENFILM, 'THIRD_PARTY_NOTICES.md'), 'utf8')],
    ['library/LICENSE.md', readFileSync(join(OPENFILM, 'library/LICENSE.md'), 'utf8')],
    ['licenses/SOURCES.md', readFileSync(join(OPENFILM, 'licenses/SOURCES.md'), 'utf8')],
    ['licenses/Feather-MIT.txt', readFileSync(join(OPENFILM, 'licenses/Feather-MIT.txt'), 'utf8')],
    ['licenses/Simple-Icons-CC0.txt', readFileSync(join(OPENFILM, 'licenses/Simple-Icons-CC0.txt'), 'utf8')],
    ['licenses/Tailwind-MIT.txt', readFileSync(join(OPENFILM, 'licenses/Tailwind-MIT.txt'), 'utf8')],
    ['studio/ui/dist/' + noticesFile, studioNotices],
  ]);
  const manifest = JSON.parse(readFileSync(join(OPENFILM, 'package.json'), 'utf8'));

  verifyPackageNotices({
    name: 'openfilm',
    files: new Set(filesMap.keys()),
    manifest,
    read: (f) => filesMap.get(f),
    root: OPENFILM,
  });

  const missingFeather = new Set(filesMap.keys());
  missingFeather.delete('licenses/Feather-MIT.txt');
  assert.throws(() => verifyPackageNotices({
    name: 'openfilm',
    files: missingFeather,
    manifest,
    read: (f) => filesMap.get(f),
    root: OPENFILM,
  }), /Missing required license\/notice file.*Feather-MIT\.txt/);

  assert.throws(() => verifyPackageNotices({
    name: 'openfilm',
    files: new Set(filesMap.keys()),
    manifest,
    read: (f) => (f === 'LICENSE' ? 'Tampered license' : filesMap.get(f)),
    root: OPENFILM,
  }), /Packed LICENSE differs from workspace file/);
});

test('Studio server serves /THIRD_PARTY_LICENSES.txt directly on GET and HEAD without SPA fallback (#916)', async () => {
  const scratch = mkdtempSync(join(tmpdir(), 'framino-tp-http-'));
  const editorDir = join(scratch, 'editor');
  mkdirSync(editorDir, { recursive: true });
  writeFileSync(join(editorDir, 'index.html'), '<!doctype html><html><body>Studio</body></html>');
  const body = readFileSync(join(OPENFILM, 'studio/ui/dist', noticesFile), 'utf8');
  writeFileSync(join(editorDir, noticesFile), body);
  const prevHome = process.env.OPENFILM_HOME;
  process.env.OPENFILM_HOME = join(scratch, 'home');
  const studio = await startStudio({ port: 0, editorDir, openBrowser: () => {} });
  try {
    const get = await fetch(`${studio.origin}/${noticesFile}`);
    assert.equal(get.status, 200);
    assert.match(get.headers.get('content-type') ?? '', /^text\/plain/i);
    assert.equal(await get.text(), body);
    verifyStudioNotices(body, OPENFILM, 'studio');

    const head = await fetch(`${studio.origin}/${noticesFile}`, { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal(await head.text(), '');

    const post = await fetch(`${studio.origin}/${noticesFile}`, { method: 'POST' });
    assert.notEqual(post.status, 200);

    // Removing the file must return 404, never silently fall back to index.html.
    rmSync(join(editorDir, noticesFile));
    const missing = await fetch(`${studio.origin}/${noticesFile}`);
    assert.equal(missing.status, 404);
    assert.ok(!(await missing.text()).includes('<body>Studio</body>'));
  } finally {
    await studio.close();
    if (prevHome == null) delete process.env.OPENFILM_HOME;
    else process.env.OPENFILM_HOME = prevHome;
    rmSync(scratch, { recursive: true, force: true });
  }
});
