// @ts-check
// Resolve only a user installation, never a project-provided path. Studio consumes signed data, not plug-in code.
import { existsSync, readFileSync } from 'node:fs';
import { sharedHome } from '../../src/locations.mjs';
import { isAbsolute, join, resolve } from 'node:path';
import { verifyKit } from './motion-license.mjs';

export function kitDirectory() {
  const root = process.env.FRAMINO_KIT_DIR || join(sharedHome(), 'kits', 'launch-kit', '1.0.0');
  if (!isAbsolute(root)) throw new Error('Launch Kit installation directory must be absolute.');
  return resolve(root);
}

/** @param {string} root @param {string} publicKey @param {boolean} allowTest */
export function checkedKit(root, publicKey, allowTest) {
  const { mode } = verifyKit(root, publicKey, { allowTest });
  const data = JSON.parse(readFileSync(join(root, 'studio-pages.json'), 'utf8'));
  if (data.schemaVersion !== 1 || data.packVersion !== '0.2.0' || !Array.isArray(data.pages) || data.pages.length !== 25 ||
      !Array.isArray(data.templates) || new Set(data.templates).size !== 4 || data.templates.length !== 4 ||
      new Set(data.pages.map((/** @type {any} */ page) => page.id)).size !== 25 ||
      !data.pages.every((/** @type {any} */ page) => page.access === 'paid' && page.schemaVersion === 1 && typeof page.landscape === 'string' && typeof page.portrait === 'string')) {
    throw new Error('Incompatible or incomplete Launch Kit release.');
  }
  return { mode, pages: data.pages };
}

export function installedKit() {
  const root = kitDirectory();
  if (!existsSync(root)) return null;
  const pinned = process.env.FRAMINO_KIT_PUBLIC_KEY || `${root}.issuer.pem`;
  if (!isAbsolute(pinned)) throw new Error('Launch Kit issuer file must be absolute.');
  return { root, ...checkedKit(root, readFileSync(pinned, 'utf8'), process.env.FRAMINO_KIT_ALLOW_TEST === '1') };
}

export function studioMotionKit() {
  try {
    const kit = installedKit();
    return kit ? { status: 'installed', pages: kit.pages } : { status: 'free', pages: [] };
  } catch {
    return { status: 'unavailable', pages: [] };
  }
}
