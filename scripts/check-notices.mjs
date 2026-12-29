#!/usr/bin/env node
/**
 * `pnpm check:notices`: verifies third-party license notices across Framino's built UIs
 * (Studio editor and desktop shell), self-hosted website/landing fonts, and top-level
 * license documentation.
 *
 *   node scripts/check-notices.mjs
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { noticesFile, verifyStudioNotices } from './third-party.mjs';

const ROOT = join(import.meta.dirname, '..');
const OPENFILM = join(ROOT, 'packages/openfilm');
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8').replaceAll('\r\n', '\n');

function checkFile(rel, required = []) {
  const full = join(ROOT, rel);
  if (!existsSync(full)) throw Error('Missing required notice file: ' + rel);
  const body = read(rel);
  if (body.trim().length < 50) throw Error('Empty notice file: ' + rel);
  for (const needle of required) {
    if (!body.includes(needle)) throw Error(rel + ' is missing expected text: ' + needle);
  }
  return body;
}

function checkFontDir(relDir, expectedWoff2, expectedMarkers) {
  const full = join(ROOT, relDir);
  if (!existsSync(full)) throw Error('Missing font directory: ' + relDir);
  const entries = readdirSync(full);
  const woff2 = entries.filter((f) => f.endsWith('.woff2')).sort();
  for (const file of expectedWoff2) {
    if (!woff2.includes(file)) throw Error('Missing font file in ' + relDir + ': ' + file);
  }
  checkFile(relDir + '/OFL.txt', ['SIL OPEN FONT LICENSE Version 1.1', ...expectedMarkers]);
}

// 1. Built Studio UI and desktop shell THIRD_PARTY_LICENSES.txt
const studioNotices = join(OPENFILM, 'studio/ui/dist', noticesFile);
if (!existsSync(studioNotices)) throw Error('Missing built Studio notices: packages/openfilm/studio/ui/dist/' + noticesFile + ' (run pnpm build)');
verifyStudioNotices(readFileSync(studioNotices, 'utf8'), OPENFILM, 'studio');

const shellNotices = join(ROOT, 'apps/desktop/shell/dist', noticesFile);
if (!existsSync(shellNotices)) throw Error('Missing built desktop shell notices: apps/desktop/shell/dist/' + noticesFile + ' (run pnpm build)');
verifyStudioNotices(readFileSync(shellNotices, 'utf8'), OPENFILM, 'shell');

// 2. Self-hosted fonts for Framino website and landing page
checkFontDir('apps/web/public/fonts', [
  'geist-extra-wght-normal.woff2',
  'geist-latin-ext-wght-normal.woff2',
  'geist-latin-wght-normal.woff2',
  'geist-mono-latin-ext-wght-normal.woff2',
  'geist-mono-latin-wght-normal.woff2',
  'newsreader-latin-ext-opsz-normal.woff2',
  'newsreader-latin-opsz-italic.woff2',
  'newsreader-latin-opsz-normal.woff2',
], ['Newsreader', 'Geist']);

if (existsSync(join(ROOT, 'apps/web/dist/public/fonts'))) {
  checkFontDir('apps/web/dist/public/fonts', [
    'geist-latin-wght-normal.woff2',
    'geist-mono-latin-wght-normal.woff2',
    'newsreader-latin-opsz-normal.woff2',
  ], ['Newsreader', 'Geist']);
}

checkFontDir('landing/assets/fonts', [
  'ibm-plex-mono-latin-400.woff2',
  'ibm-plex-mono-latin-500.woff2',
  'ibm-plex-sans-latin-ext-var.woff2',
  'ibm-plex-sans-latin-var.woff2',
], ['IBM Corp.', 'Plex']);

// 3. Top-level and package notice documents (no openfilm.dev link pollution)
const docs = [
  ['LICENSE', ['MIT License']],
  ['THIRD_PARTY_NOTICES.md', ['THIRD_PARTY_LICENSES.txt', 'Newsreader', 'Geist', 'IBM Plex']],
  ['packages/openfilm/LICENSE', ['MIT License']],
  ['packages/openfilm/THIRD_PARTY_NOTICES.md', ['THIRD_PARTY_LICENSES.txt', 'playwright-core', 'lucide-react']],
  ['packages/openfilm/library/LICENSE.md', ['CC0 1.0', 'Fluent Emoji']],
  ['packages/openfilm/licenses/SOURCES.md', ['Feather Icons', 'Simple Icons', 'Tailwind CSS']],
  ['packages/openfilm/licenses/Feather-MIT.txt', ['Cole Bemis']],
  ['packages/openfilm/licenses/Simple-Icons-CC0.txt', ['CC0 1.0 Universal']],
  ['packages/openfilm/licenses/Tailwind-MIT.txt', ['Tailwind Labs, Inc.']],
];
for (const [rel, required] of docs) {
  const body = checkFile(rel, required);
  if (/openfilm\.dev/i.test(body)) throw Error(rel + ' must not reference openfilm.dev');
}

console.log('Third-party notices verified (studio, shell, web fonts, landing fonts, package docs).');
