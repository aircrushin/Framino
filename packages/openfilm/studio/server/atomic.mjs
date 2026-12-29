// @ts-check
/**
 * Writing a file whole or not at all: the bytes go to a sibling with a name of its own (random, so two writes at once
 * never share one), which is then renamed over the file. On Windows a rename onto a file someone else has open
 * (Defender, the search indexer, OneDrive, an editor) fails for a moment with EPERM, EBUSY or EACCES: it is tried
 * again a few times, as graceful-fs does.
 */
import { randomBytes } from 'node:crypto';
import { basename, dirname } from 'node:path';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';

const BUSY = new Set(['EPERM', 'EBUSY', 'EACCES']);

/** A name beside `path` for the bytes on their way to it; of a very long one its beginning, as a disk takes names of 255 bytes. */
export function tempPath(/** @type {string} */ path) {
  const name = basename(path), end = `.${randomBytes(6).toString('hex')}.tmp`;
  return Buffer.byteLength(name) + end.length <= 255 ? path + end : path.slice(0, path.length - name.length) + [...name].slice(0, 50).join('') + end;
}

/**
 * The folder `path` made, and those over it, down from `within`, which has to be there: work still going on in a project
 * whose folder was moved away does not make it anew where it was.
 * @param {string} within @param {string} path
 */
export async function folderIn(within, path) {
  if (path.length <= within.length) return;
  try { await mkdir(path); return; }
  catch (e) {
    const missing = /** @type {NodeJS.ErrnoException} */ (e).code === 'ENOENT';
    if (!missing && (await stat(path).catch(() => null))?.isDirectory()) return;
    if (!missing || dirname(path).length <= within.length) throw e;
  }
  await folderIn(within, dirname(path));
  await mkdir(path).catch(async (e) => { if (!(await stat(path).catch(() => null))?.isDirectory()) throw e; });
}

/**
 * @typedef {{ wants: (path: string) => boolean, wrote: (path: string, bytes: Buffer | null, o: { follows: boolean }) => void | Promise<void>, placed?: (path: string) => void | Promise<void> }} WritesTold
 */
/** @type {WritesTold | null} */
let writes = null;
/** @param {WritesTold | null} next */
export function tellWrites(next) { writes = next; }

const TOLD_MAX = 32 << 20;
const bytesOf = async (/** @type {string} */ path) => ((await stat(path).catch(() => null))?.size ?? 0) > TOLD_MAX ? null : readFile(path).catch(() => null);

/** Rename `from` over `to`, trying again while Windows says the file is busy. */
export async function replaceFile(/** @type {string} */ from, /** @type {string} */ to) {
  const told = writes?.wants(to) ? writes : null;
  if (told) await told.wrote(to, await bytesOf(from), { follows: false });
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(from, to);
      await told?.placed?.(to);
      return;
    } catch (e) {
      const code = /** @type {NodeJS.ErrnoException} */ (e).code ?? '';
      if (process.platform !== 'win32' || !BUSY.has(code) || attempt >= 8) throw e;
      await new Promise((done) => setTimeout(done, 20 * 2 ** attempt));
    }
  }
}

/**
 * Write `data` to `path` atomically.
 * @param {string} path @param {string | Uint8Array} data @param {import('node:fs').WriteFileOptions} [options]
 */
export async function writeAtomic(path, data, options) {
  const tmp = tempPath(path);
  try {
    await writeFile(tmp, data, options);
    await replaceFile(tmp, path);
  } catch (e) {
    await rm(tmp, { force: true });
    throw e;
  }
}
