// @ts-check
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const appRoot = resolve(import.meta.dirname, '..');
const repoRoot = resolve(appRoot, '..', '..');

const jsCandidates = [
  resolve(appRoot, 'node_modules', 'typescript', 'bin', 'tsc'),
  resolve(repoRoot, 'node_modules', 'typescript', 'bin', 'tsc'),
  resolve(repoRoot, 'packages', 'framino-production', 'node_modules', 'typescript', 'bin', 'tsc'),
  resolve(repoRoot, 'packages', 'openfilm', 'node_modules', 'typescript', 'bin', 'tsc'),
  resolve(repoRoot, 'packages', 'shared', 'node_modules', 'typescript', 'bin', 'tsc'),
];

const tscJs = jsCandidates.find((p) => existsSync(p));
const result = tscJs
  ? spawnSync(process.execPath, [tscJs, '--noEmit', '-p', resolve(appRoot, 'tsconfig.json')], {
      cwd: appRoot,
      stdio: 'inherit',
    })
  : spawnSync('tsc', ['--noEmit', '-p', resolve(appRoot, 'tsconfig.json')], {
      cwd: appRoot,
      stdio: 'inherit',
      shell: process.platform === 'win32',
    });
const tscBin = tscJs ?? 'tsc';

if (result.error) {
  console.error(`Failed to run TypeScript compiler (${tscBin}): ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
