import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const serverDir = fileURLToPath(new URL('.', import.meta.url));
const base = mkdtempSync(join(tmpdir(), 'of-film-guards-'));
process.env.OPENFILM_HOME = join(base, 'home');
mkdirSync(process.env.OPENFILM_HOME, { recursive: true });

test.after(() => { rmSync(base, { recursive: true, force: true }); });

const { filmHtml, readFilmFile } = await import('../../src/film-doc.mjs');
const { readPage, validateTextFile, writePage } = await import('./page-text.mjs');
const { tellWrites } = await import('./atomic.mjs');
const { changeProjectFilm, lastGoodInfo, readProjectFilm, restoreLastGoodFilm, revOf, settleProjectFilm } = await import('./film.mjs');
const { configure, noteFor } = await import('./person-edits.mjs');

const GOOD = filmHtml({ stage: { w: 1920, h: 1080 }, tracks: [{ clips: [{ id: 'c1', src: 'assets/a.mp4', time: [0, 5] }] }] });
const BROKEN = '<!doctype html>\n<html>\n<body>\n<section>\n  <clip src="assets/a.mp4" id="bad"></clip>\n</section>\n</body>\n</html>\n';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const scratchRoot = (name) => {
  const r = join(base, name);
  mkdirSync(join(r, 'assets'), { recursive: true });
  writeFileSync(join(r, 'assets/a.mp4'), 'fake');
  return r;
};
const waitFor = async (fn, ms = 3000) => {
  for (let t = 0; t < ms; t += 20) {
    if (await fn()) return true;
    await sleep(20);
  }
  return Boolean(await fn());
};

test('validateTextFile and writePage guard film.html writes, refuse bypass paths, and leave .film cache alone (#850)', async () => {
  const root = scratchRoot('t1-root');
  writeFileSync(join(root, 'film.html'), GOOD);
  mkdirSync(join(root, 'parts/T'), { recursive: true });
  writeFileSync(join(root, 'parts/T/film.html'), GOOD);

  const { rev } = await readPage(root, 'film.html');
  await assert.rejects(writePage(root, './.film/../film.html', BROKEN, rev), (e) => e.status === 422);
  assert.equal(readFileSync(join(root, 'film.html'), 'utf8'), GOOD, 'root film.html untouched by bypass path');

  const subRev = (await readPage(root, 'parts/T/film.html')).rev;
  await assert.rejects(writePage(root, 'parts\\T\\film.html', BROKEN, subRev), (e) => e.status === 422 || e.status === 409 || e.status === 404);
  assert.equal(readFileSync(join(root, 'parts/T/film.html'), 'utf8'), GOOD);
  await assert.rejects(writePage(root, 'parts/T/sub/../../film.html', BROKEN, null), (e) => e.status === 422);
  assert.equal(existsSync(join(root, 'parts/film.html')), false);

  assert.equal(validateTextFile('film.html', GOOD), null);
  assert.equal(validateTextFile('parts/T/film.html', GOOD), null);
  assert.equal(validateTextFile('title.html', '<div>page</div>'), null, 'ordinary page HTML is not a film');
  assert.equal(validateTextFile('parts\\T\\film.html', BROKEN)?.status, 422);
  assert.equal(validateTextFile('./.film/../film.html', BROKEN)?.status, 422);
  assert.equal(validateTextFile('.film/cache/backup/film.html', 'scratch'), null, 'genuine .film cache file not treated as a film');
  assert.equal(validateTextFile('film.html', '')?.status, 422);
  assert.equal(validateTextFile('film.html', GOOD + '\u0000')?.status, 422);
  assert.equal(validateTextFile('film.html', GOOD, { bytewise: true })?.status, 415);

  const latinPath = join(root, 'parts/L/film.html');
  mkdirSync(join(root, 'parts/L'), { recursive: true });
  writeFileSync(latinPath, Buffer.from('<meta charset="windows-1252">\n<section><video src="caf\xe9.mp4"></video></section>', 'latin1'));
  const latinBefore = readFileSync(latinPath);
  const latin = await readPage(root, 'parts/L/film.html');
  await assert.rejects(writePage(root, 'parts/L/film.html', latin.text, latin.rev), (e) => e.status === 415);
  assert.deepEqual(readFileSync(latinPath), latinBefore);

  const validRev = (await readPage(root, 'film.html')).rev;
  const next = GOOD.replace('id="c1"', 'id="c2"');
  await writePage(root, 'film.html', next, validRev);
  assert.equal(readFileSync(join(root, 'film.html'), 'utf8'), next);
});

test('snapshot write failure once is retried on later reads of the same good rev (#850)', async () => {
  const root = scratchRoot('t2-snap');
  const filmPath = join(root, 'film.html');
  const lgPath = join(root, '.film/cache/film-last-good.json');
  writeFileSync(filmPath, GOOD);
  await readProjectFilm(root);
  assert.ok(await waitFor(() => existsSync(lgPath)), 'first snapshot written');

  try {
    tellWrites({
      wants: (p) => p.endsWith('film-last-good.json'),
      wrote: () => { throw new Error('injected disk write failure'); },
    });
    const G2 = GOOD.replace('</body>', '<!-- good v2 -->\n</body>');
    writeFileSync(filmPath, G2);
    await readProjectFilm(root);
    await sleep(200);
  } finally {
    tellWrites(null);
  }
  const G2 = readFileSync(filmPath, 'utf8');
  await readProjectFilm(root);
  const ok = await waitFor(() => JSON.parse(readFileSync(lgPath, 'utf8')).rev === revOf(G2));
  assert.ok(ok, 'snapshot advances to G2 once disk writes succeed again');
});

test('a project renamed or taken away right after its film was read is not made anew where it was (#850)', async () => {
  for (let i = 0; i < 6; i++) {
    const root = scratchRoot(`gone-${i}`);
    writeFileSync(join(root, 'film.html'), GOOD);
    await readProjectFilm(root);
    renameSync(root, `${root}-renamed`);
    await sleep(30);
    assert.equal(existsSync(root), false);
  }
});

test('restore syncs person-edits and studioWrote; following settle does not merge later edits back (#850)', async () => {
  const root = scratchRoot('t3-merge');
  const filmPath = join(root, 'film.html');
  writeFileSync(filmPath, GOOD);
  await readProjectFilm(root);
  assert.ok(await waitFor(() => existsSync(join(root, '.film/cache/film-last-good.json'))));

  const editDone = await changeProjectFilm(root, (v) => { v.tracks[0].clips[0].volume = 0.25; return { value: v }; });
  assert.ok(editDone && editDone.text !== GOOD, 'Studio edit written');

  writeFileSync(filmPath, BROKEN);
  await settleProjectFilm(root, { stable: true });
  assert.equal(readFileSync(filmPath, 'utf8'), BROKEN, 'settle never writes over broken film.html');
  await assert.rejects(changeProjectFilm(root, (v) => ({ value: v })), /cannot|clip|track|film/i);
  assert.equal(readFileSync(filmPath, 'utf8'), BROKEN, 'changeProjectFilm never writes over broken film.html');

  const restored = await restoreLastGoodFilm(root);
  assert.ok(restored && readFileSync(filmPath, 'utf8') === GOOD, 'restore returned G1 on disk');
  await assert.rejects(restoreLastGoodFilm(root), (e) => e.kind === 'conflict', 'restore refused on healthy film');

  let asideCount = 0;
  configure({ keep: async () => { asideCount++; } });
  try {
    await settleProjectFilm(root);
  } finally {
    configure({ keep: async () => {} });
  }
  assert.equal(readFileSync(filmPath, 'utf8'), GOOD, 'post-restore settle leaves restored bytes untouched');
  assert.equal(asideCount, 0, 'no spurious merge keepAside archive written');
  assert.ok(noteFor(root, 'codex')?.line.includes('Restored the last readable film.html'), 'agent is told via studioWrote to read the file again');
});

test('an unreadable film.html is written to studio.log and problems.jsonl once per broken rev (#850)', () => {
  const home = join(base, 't4-home');
  const logFile = join(home, 'logs', 'studio.log');
  mkdirSync(join(home, 'logs'), { recursive: true });
  const root = join(base, 't4-proj');
  mkdirSync(root, { recursive: true });
  const filmModuleUrl = pathToFileURL(join(serverDir, 'film.mjs')).href;
  const childCode = [
    "const fs = await import('node:fs');",
    `const m = await import(${JSON.stringify(filmModuleUrl)});`,
    `const p = ${JSON.stringify(join(root, 'film.html'))};`,
    `fs.writeFileSync(p, ${JSON.stringify(BROKEN)});`,
    `await m.readProjectFilm(${JSON.stringify(root)});`,
    `await m.readProjectFilm(${JSON.stringify(root)});`,
    `fs.writeFileSync(p, ${JSON.stringify(BROKEN.replace('id="bad"', 'id="bad2"'))});`,
    `await m.readProjectFilm(${JSON.stringify(root)});`,
  ].join('\n');
  const childFile = join(base, 't4-child.mjs');
  writeFileSync(childFile, childCode);
  const fd = openSync(logFile, 'a');
  try {
    const r = spawnSync(process.execPath, [childFile], {
      env: { ...process.env, OPENFILM_HOME: home },
      stdio: ['ignore', fd, fd],
    });
    assert.equal(r.status, 0);
  } finally { closeSync(fd); }
  const lines = readFileSync(logFile, 'utf8').split('\n').filter((l) => l.includes('film unreadable:'));
  assert.equal(lines.length, 2, 'each broken rev logged once in studio.log');
  const problems = readFileSync(join(home, 'logs', 'problems.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const filmProblems = problems.filter((p) => p.area === 'studio' && p.step === 'film.html');
  assert.equal(filmProblems.length, 2, 'problems.jsonl gets one entry per broken rev');
});

test('a film.html in other letters than UTF-8 still opens, and is never written over or snapshotted (#850)', async () => {
  const root = scratchRoot('t5-latin');
  writeFileSync(join(root, 'assets', 'café.mp4'), 'fake');
  const tmpl = filmHtml({ stage: { w: 1920, h: 1080 }, tracks: [{ clips: [{ id: 'c1', src: 'assets/café.mp4', time: [0, 5] }] }] });
  writeFileSync(join(root, 'film.html'), Buffer.from(tmpl, 'latin1'));

  const res = await readProjectFilm(root);
  assert.ok(res.doc, 'its tags read, so the film is shown');
  assert.equal(res.utf8, false);
  const bytes = readFileSync(join(root, 'film.html'));
  await assert.rejects(changeProjectFilm(root, (v) => { v.tracks[0].clips[0].volume = 0.5; return { value: v }; }), /save it as UTF-8/);
  assert.deepEqual(readFileSync(join(root, 'film.html')), bytes, 'not written over');
  await sleep(150);
  assert.equal(existsSync(join(root, '.film/cache/film-last-good.json')), false, 'no snapshot saved from non-UTF-8 file');
  assert.equal(await lastGoodInfo(root), null);
  assert.equal(await restoreLastGoodFilm(root), null);
});

test('UTF-8 BOM film.html round-trips exact bytes and restore refuses corrupt snapshots (#850)', async () => {
  const root = scratchRoot('bom-film');
  const filmPath = join(root, 'film.html');
  const snapFile = join(root, '.film/cache/film-last-good.json');
  const bom = Buffer.from([0xef, 0xbb, 0xbf]);
  const goodBomBuf = Buffer.concat([bom, Buffer.from(GOOD, 'utf8')]);
  writeFileSync(filmPath, goodBomBuf);

  const first = await readProjectFilm(root);
  assert.ok(first.doc);
  assert.equal(first.text, '\uFEFF' + GOOD);
  assert.equal(first.rev, revOf(goodBomBuf));
  assert.equal(first.rev, revOf(first.text));
  assert.ok(await waitFor(() => existsSync(snapFile)));

  const edited = await changeProjectFilm(root, (v) => { v.tracks[0].clips[0].volume = 0.5; return { value: v }; });
  assert.ok(edited);
  const afterEditBuf = readFileSync(filmPath);
  assert.ok(afterEditBuf[0] === 0xef && afterEditBuf[1] === 0xbb && afterEditBuf[2] === 0xbf);
  assert.ok(readFilmFile(afterEditBuf.toString('utf8')).doc);

  writeFileSync(filmPath, BROKEN);
  const restored = await restoreLastGoodFilm(root);
  assert.ok(restored?.doc);
  assert.deepEqual(readFileSync(filmPath), goodBomBuf);

  /* corrupt/tampered/unparseable snapshots never touch film.html */
  writeFileSync(filmPath, BROKEN);
  writeFileSync(snapFile, '{ not valid json');
  assert.equal(await restoreLastGoodFilm(root), null);
  writeFileSync(snapFile, JSON.stringify({ rev: 'wrong-hash', savedAt: 1, text: GOOD }));
  assert.equal(await restoreLastGoodFilm(root), null);
  writeFileSync(snapFile, JSON.stringify({ rev: revOf(BROKEN), savedAt: 1, text: BROKEN }));
  await assert.rejects(restoreLastGoodFilm(root), /cannot be read/);
  assert.equal(readFileSync(filmPath, 'utf8'), BROKEN);
  assert.deepEqual(readdirSync(root).filter((n) => n.endsWith('.tmp')), []);
});
