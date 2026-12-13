// Install from a fresh extraction directory. Never import code from the download during installation.
import { createPublicKey } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { checkedKit, kitDirectory } from '../../packages/openfilm/studio/server/motion-kit.mjs';
import { privateDestination } from './kit-paths.mjs';

async function install() {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: {
    'public-key': { type: 'string' }, 'allow-test': { type: 'boolean', default: false },
  } });
  if (positionals.length !== 1 || !values['public-key']) throw new Error('Usage: install-kit.mjs <extracted-release> --public-key <trusted-issuer.pem> [--allow-test]');
  const source = resolve(positionals[0]);
  const pem = (await readFile(values['public-key'], 'utf8')).trim();
  if (!pem.startsWith('-----BEGIN PUBLIC KEY-----')) throw new Error('Expected the issuer public key from the account page.');
  const issuer = createPublicKey(pem).export({ type: 'spki', format: 'pem' }).toString();
  const target = privateDestination(kitDirectory());
  const pin = `${target}.issuer.pem`;
  if (existsSync(target) || existsSync(pin)) throw new Error('Launch Kit destination already exists; choose a fresh FRAMINO_KIT_DIR.');
  const { mode } = checkedKit(source, issuer, values['allow-test']);
  if (mode === 'test' && !process.env.FRAMINO_KIT_DIR) throw new Error('Sandbox installation requires an isolated FRAMINO_KIT_DIR.');
  await mkdir(dirname(target), { recursive: true, mode: 0o700 });
  const temp = await mkdtemp(join(dirname(target), '.install-'));
  try {
    const copy = join(temp, 'release');
    await cp(source, copy, { recursive: true, force: false, errorOnExist: true });
    checkedKit(copy, issuer, values['allow-test']);
    await writeFile(pin, issuer, { flag: 'wx', mode: 0o600 });
    try { await rename(copy, target); } catch (error) { await rm(pin); throw error; }
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
  console.log(`Installed Launch Kit 1.0.0 (${mode}): 25 paid components and four paid templates. Reload Studio.`);
}

install().catch(error => {
  console.error(error.code ? 'Could not install Launch Kit. Check the release, trusted issuer and local destination.' : error.message);
  process.exitCode = 1;
});
