/**
 * Verify the license and third-party notice files packed into the `openfilm` npm tarball.
 * Used by `scripts/check-pack.mjs` and tested in `scripts/third-party.test.mjs`.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { noticesFile, verifyStudioNotices } from './third-party.mjs';

const REQUIRED_FILES = [
  'LICENSE',
  'THIRD_PARTY_NOTICES.md',
  'library/LICENSE.md',
  'licenses/SOURCES.md',
  'licenses/Feather-MIT.txt',
  'licenses/Simple-Icons-CC0.txt',
  'licenses/Tailwind-MIT.txt',
  'studio/ui/dist/' + noticesFile,
];

/**
 * Verify license and notice delivery for a packed `openfilm` npm tarball.
 * @param {{ name: string, files: Set<string>, manifest: Record<string, any>, read: (file: string) => string, root?: string }}
 */
export function verifyPackageNotices({ name, files, manifest, read, root = join(import.meta.dirname, '../packages/openfilm') }) {
  if (name !== 'openfilm') throw Error('Unexpected package for notice verification: ' + name);
  if (manifest.license !== 'MIT') throw Error('Unexpected package license for ' + name + ': ' + manifest.license);
  for (const file of REQUIRED_FILES) {
    if (!files.has(file)) throw Error('Missing required license/notice file in ' + name + ' tarball: ' + file);
  }
  for (const rel of ['LICENSE', 'THIRD_PARTY_NOTICES.md', 'library/LICENSE.md', 'licenses/SOURCES.md',
    'licenses/Feather-MIT.txt', 'licenses/Simple-Icons-CC0.txt', 'licenses/Tailwind-MIT.txt']) {
    const packed = read(rel).replaceAll('\r\n', '\n').trim();
    const source = readFileSync(join(root, rel), 'utf8').replaceAll('\r\n', '\n').trim();
    if (packed !== source) throw Error('Packed ' + rel + ' differs from workspace file');
  }
  verifyStudioNotices(read('studio/ui/dist/' + noticesFile), root, 'studio');
}
