// @ts-check
/**
 * A project's film.html as Studio changes it: read with its revision, edited by clip id, written atomically over what
 * it was (what an edit leaves alone keeps its text).
 *
 * The agent and the person edit the same file. Studio never addresses a clip by its place (a track index and a clip
 * index move whenever the agent rewrites the file); every operation names the clip by its id. An edit carries the
 * revision it was made against; when the file changed since, the operations are replayed on the newer file, and any
 * that names a clip no longer there fails the whole edit instead of landing on another clip.
 *
 * The agent writes with its own tools, often the whole file from a copy it read earlier: a write that is not Studio's
 * is merged with the person's edits made since (person-edits.mjs) before Studio reads it for anything
 * (settleProjectFilm), so the person's edits stay.
 */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { FILM_FILE, NOT_UTF8, filmHtml, readFilm, readFilmFile, readFilmUtf8 } from '../../src/film-doc.mjs';
import { recordProblem } from '../../src/problems.mjs';
import { folderIn, writeAtomic } from './atomic.mjs';
import { EditError, applyOps } from './ops.mjs';
import { filmMerged, filmReplaced, filmToMerge, filmWritten, keepAside, mergeFilmWrite, replaceIfStill, studioWrote } from './person-edits.mjs';

export { EditError };

/** @typedef {import('./ops.mjs').FilmValue} FilmValue @typedef {import('./ops.mjs').Op} Op */

/** What a folder starts as: one 1920×1080 stage and no clips. */
export const EMPTY_FILM = Object.freeze({ stage: Object.freeze({ w: 1920, h: 1080 }), tracks: Object.freeze([]) });

/** The revision of a film.html text (or its bytes, for non-UTF-8 files): what an edit is made against. */
export const revOf = (/** @type {string | Buffer} */ text) => createHash('sha256').update(text).digest('hex').slice(0, 16);

/** Last version of each film.html that read whole, kept in its folder's .film/cache (never in the project's work). */
const CACHE_MAX = 200;
const lastGoodSeen = new Map();
const lastGoodMeta = new Map();
const lastGoodJobs = new Map();
const lastGoodQueued = new Map();
const brokenReported = new Map();
/** @param {Map<unknown, unknown>} map */
const capMap = (map) => { while (map.size > CACHE_MAX) map.delete(map.keys().next().value); };
/** @param {string} root */
const lastGoodFile = (root) => join(root, '.film', 'cache', 'film-last-good.json');

/** Metadata { rev, savedAt } of the last saved good version of film.html, or null when none (or a self-inconsistent one) is on disk. @param {string} root */
export async function lastGoodInfo(root) {
  if (lastGoodMeta.has(root)) return lastGoodMeta.get(root);
  try {
    const raw = JSON.parse(await readFile(lastGoodFile(root), 'utf8'));
    const ok = raw && typeof raw.rev === 'string' && typeof raw.text === 'string' && raw.rev === revOf(raw.text);
    const info = ok ? { rev: raw.rev, savedAt: Number(raw.savedAt) || 0 } : null;
    lastGoodMeta.set(root, info);
    return info;
  } catch {
    lastGoodMeta.set(root, null);
    return null;
  }
}

/** Put back the last saved version of film.html over an unreadable file's current bytes, atomically, syncing person-edits and telling agents. @param {string} root */
export function restoreLastGoodFilm(root) {
  return serial(root, async () => {
    let raw;
    try { raw = JSON.parse(await readFile(lastGoodFile(root), 'utf8')); }
    catch { return null; }
    if (!raw || typeof raw.text !== 'string' || raw.rev !== revOf(raw.text)) return null;
    const saved = readFilmFile(raw.text);
    if (!raw.text.trim() || !saved.doc || !saved.value) throw new EditError('the saved last version of film.html cannot be read', 'invalid');
    const current = await readProjectFilm(root);
    if (current.doc) throw new EditError('film.html can be read now: restore is only for an unreadable file', 'conflict');
    const nowBytes = await readFile(join(root, FILM_FILE)).catch((e) => /** @type {NodeJS.ErrnoException} */ (e).code === 'ENOENT' ? Buffer.alloc(0) : Promise.reject(e));
    if (!(await replaceIfStill(join(root, FILM_FILE), nowBytes, raw.text))) {
      throw new EditError(`${FILM_FILE} changed while restoring: try again`, 'conflict');
    }
    const rev = raw.rev;
    lastGoodSeen.set(root, rev);
    filmReplaced(root);
    filmWritten(root, null, saved.value, rev);
    studioWrote(root, 'restore-last-good', 'Restored the last readable film.html because the file could not be read; read it again before editing');
    return readProjectFilm(root);
  });
}

/**
 * The film as it is on disk: its text, revision, the raw value (clips named, see readFilm) and the checked edit, or the
 * problems that keep it from being one. A folder without film.html reads as an empty film. One in other letters than
 * UTF-8 (`utf8` false) whose tags read all the same is shown as it can be, and never written over or kept as the last
 * good one: the names in it are not what they say.
 * @param {string} root
 */
export async function readProjectFilm(root) {
  let bytes;
  try { bytes = await readFile(join(root, FILM_FILE)); }
  catch (e) {
    if (/** @type {NodeJS.ErrnoException} */ (e).code !== 'ENOENT') throw e;
    bytes = Buffer.alloc(0);
  }
  const rev = revOf(bytes);
  const { text, value, doc, problems, utf8 } = readFilmUtf8(bytes);
  if (!utf8) {
    const shown = readFilmFile(text);
    if (shown.doc) return { text, rev, value: shown.value, doc: shown.doc, problems: shown.problems, utf8 };
  }
  if (doc) {
    if (lastGoodSeen.get(root) !== rev && lastGoodQueued.get(root) !== rev) {
      lastGoodQueued.set(root, rev);
      lastGoodMeta.delete(root);
      const run = (lastGoodJobs.get(root) ?? Promise.resolve()).then(async () => {
        if (lastGoodSeen.get(root) === rev) return;
        /* the folder may have been renamed or taken away since: never made anew where it was */
        await folderIn(root, join(root, '.film', 'cache'));
        const meta = { rev, savedAt: Date.now(), text };
        await writeAtomic(lastGoodFile(root), JSON.stringify(meta));
        lastGoodSeen.set(root, rev);
        lastGoodMeta.set(root, { rev, savedAt: meta.savedAt });
      }).catch(() => {});
      lastGoodJobs.set(root, run);
      void run.finally(() => {
        if (lastGoodJobs.get(root) === run) { lastGoodJobs.delete(root); lastGoodQueued.delete(root); }
      });
    }
  } else if (text.trim() && !brokenReported.has(`${root}\0${rev}`)) {
    /* console goes to studio.log (piped by client.mjs / desktop), recordProblem goes to problems.jsonl; each once per broken rev */
    brokenReported.set(`${root}\0${rev}`, true);
    capMap(brokenReported);
    const said = problems.slice(0, 3).map((p) => p.slice(0, 300)).join(' | ');
    console.warn(`film unreadable: ${root} (${bytes.length} bytes, rev ${rev}): ${said}`);
    recordProblem({ area: 'studio', step: FILM_FILE, what: `film.html cannot be read: ${said}`, project: root });
  }
  return { text, rev, value, doc, problems, utf8 };
}

/**
 * How a page clip is drawn, by its id, as film.html has it now: its overrides (SPEC §1, null when none) and the size
 * its page is laid out at (its `size`, null when it has none). What its thumbnails are drawn with; null when no clip
 * has that id.
 * @param {string} root @param {string} id
 * @returns {Promise<{ overrides: object[] | null, size: { w: number, h: number } | null } | null>}
 */
export async function pageClipLook(root, id) {
  const { value } = await readProjectFilm(root);
  for (const track of value?.tracks ?? []) {
    for (const clip of track.clips ?? []) {
      if (clip.id === id) return { overrides: clip.overrides?.length ? clip.overrides : null, size: clip.size?.w && clip.size?.h ? clip.size : null };
    }
  }
  return null;
}

/** @type {Map<string, Promise<unknown>>} each project's reads and writes of film.html, one at a time */
const queues = new Map();
/** @template T @param {string} root @param {() => Promise<T>} job @returns {Promise<T>} */
function serial(root, job) {
  const next = (queues.get(root) ?? Promise.resolve()).then(job);
  const settled = next.catch(() => {});
  queues.set(root, settled);
  void settled.then(() => { if (queues.get(root) === settled) queues.delete(root); });
  return next;
}

/** How long an outside write of film.html must stay the same bytes to be taken as finished. */
const STABLE_MS = 150;
/** A text cut off inside a tag: a write still on its way. */
const insideTag = (/** @type {string} */ text) => text.lastIndexOf('<') > text.lastIndexOf('>');

/**
 * The film as the folder has it, once a write of someone else's (the agent's) is merged with the person's edits made
 * since (person-edits.mjs): what Studio reads the film as. A file that does not read, or is cut off inside a tag (the
 * agent is writing it), is left alone and merged once it is whole. `stable` (the folder watcher's): a write to merge is
 * first left to settle, the same bytes read twice STABLE_MS apart, since a file cut off between two clips still reads
 * as a film; reads and edits never wait. Before the merge is written, the agent's text and the merge are kept aside in
 * the project's history, so a merge can always be undone by hand; it is written only over the text it was made from.
 * @param {string} root @param {{ stable?: boolean }} [o] @returns {ReturnType<typeof readProjectFilm>}
 */
export function settleProjectFilm(root, { stable = false } = {}) {
  return serial(root, () => settle(root, stable));
}

/** @returns {ReturnType<typeof readProjectFilm>} */
async function settle(/** @type {string} */ root, stable = false, tries = 0) {
  const current = await readProjectFilm(root);
  if (!current.value || !current.utf8 || insideTag(current.text)) return current;
  if (stable && tries < 20 && filmToMerge(root, current.rev)) {
    await new Promise((done) => setTimeout(done, STABLE_MS));
    const again = await readFile(join(root, FILM_FILE), 'utf8').catch(() => null);
    if (again !== current.text) return settle(root, stable, tries + 1);
  }
  const merge = await mergeFilmWrite(root, { rev: current.rev, value: current.value });
  if (!merge || !readFilm(merge.value).doc) return current;
  const text = filmHtml(merge.value, current.text);
  await keepAside(root, { 'agent.html': current.text, 'merged.html': text }, `Kept the person's edits over a write of film.html: ${merge.kept.map((k) => k.words).join('; ')}`);
  /* written again meanwhile: that write is the one to merge */
  if (!(await replaceIfStill(join(root, FILM_FILE), current.text, text))) return settle(root, stable, tries + 1);
  const rev = revOf(text);
  filmMerged(root, merge.value, rev, merge.kept);
  const { doc, problems } = readFilm(merge.value);
  /* the merged value is what the file reads as (it is written from it): not read again, which takes long in a long film */
  return { text, rev, value: /** @type {typeof current.value} */ (/** @type {unknown} */ (merge.value)), doc, problems, utf8: true };
}

/**
 * Change the film on disk as Studio does for the person, once any write of someone else's is merged: `change` gets
 * its value to change (a copy) and returns whether it changed it. Written only over the text it was read as (else it
 * is done again on the newer file), and recorded as the person's edit (person-edits.mjs) with the edit's `ops` when
 * there are some; an `undo` is done with the edits it puts back. Null when nothing changed.
 * @template {{ value: FilmValue }} R
 * @param {string} root @param {(value: FilmValue, current: Awaited<ReturnType<typeof readProjectFilm>>) => R | null} change
 * @param {{ ops?: Op[], undo?: boolean, replaceBroken?: boolean }} [edit]
 * @returns {Promise<(R & { text: string, rev: string, current: Awaited<ReturnType<typeof readProjectFilm>> }) | null>}
 */
export function changeProjectFilm(root, change, edit = {}) {
  return serial(root, async () => {
    for (let tries = 0; ; tries++) {
      const current = await settle(root);
      const made = change(/** @type {FilmValue} */ (structuredClone(current.value ?? EMPTY_FILM)), current);
      if (!made) return null;
      /* a non-empty film.html that does not read is never written over by Studio (unless an internal replaceBroken caller) */
      if (!edit.replaceBroken && !current.value && current.text.trim()) throw new EditError(current.problems.join('\n'), 'invalid');
      if (current.value && !current.utf8) throw new EditError(NOT_UTF8, 'invalid');
      const text = filmHtml(made.value, current.text);
      if (await replaceIfStill(join(root, FILM_FILE), current.text, text)) {
        const rev = revOf(text);
        filmWritten(root, current.value, made.value, rev, edit);
        return { ...made, text, rev, current };
      }
      if (tries >= 10) throw new EditError(`${FILM_FILE} keeps changing: try again`, 'conflict');
    }
  });
}

/**
 * Apply an edit to the film on disk. `base` is the revision the edit was made against; a newer file gets the same
 * operations by clip id. Returns the new text, revision, the value written and the checked edit. Throws EditError:
 * `conflict` when an operation names a clip that is gone, `invalid` when the result is not a film. `undo`: the edit
 * puts back an earlier one of the person's.
 * @param {string} root @param {string | null} base @param {Op[]} ops @param {{ undo?: boolean }} [o]
 */
export async function editProjectFilm(root, base, ops, { undo = false } = {}) {
  const done = await changeProjectFilm(root, (start, current) => {
    /* a film.html that does not read is the agent's to fix: Studio never writes over it */
    if (!current.value && current.text.trim()) throw new EditError(current.problems.join('\n'), 'invalid');
    if (base != null && base !== current.rev && Array.isArray(ops) && ops.some((op) => op.op === 'track-layout')) {
      throw new EditError('the film changed while editing its tracks: try again', 'conflict');
    }
    const value = applyOps(start, ops);
    const { doc, problems } = readFilm(value);
    if (!doc) throw new EditError(problems.join('\n'), 'invalid');
    return { value, doc };
  }, { ops, undo });
  if (!done) throw new EditError('nothing to edit', 'invalid');
  return { text: done.text, rev: done.rev, value: done.value, doc: done.doc, rebased: base != null && base !== done.current.rev };
}
