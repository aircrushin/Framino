import { realpathSync, lstatSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// Resolve the existing prefix before creating anything, including through directory aliases.
export function privateDestination(path) {
  const repo = realpathSync(fileURLToPath(new URL('../../', import.meta.url)));
  const target = resolve(path);
  let ancestor = target;
  while (!lstatSync(ancestor, { throwIfNoEntry: false })) {
    if (dirname(ancestor) === ancestor) throw new Error('Destination drive not found.');
    ancestor = dirname(ancestor);
  }
  const resolved = resolve(realpathSync(ancestor), relative(ancestor, target));
  for (const name of [target, resolved]) {
    const rel = relative(repo, name);
    if (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep)) throw new Error('Choose a private destination outside the repository.');
  }
  return resolved;
}
