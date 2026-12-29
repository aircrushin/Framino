import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { noticesFile, verifyStudioNotices } from './third-party.mjs';

const ROOT = join(import.meta.dirname, '..');
const OPENFILM = join(ROOT, 'packages/openfilm');
const STUDIO_FILE = join(OPENFILM, 'studio/ui/dist', noticesFile);
const SHELL_FILE = join(ROOT, 'apps/desktop/shell/dist', noticesFile);

test('built Studio and desktop shell THIRD_PARTY_LICENSES.txt verify strictly against scripts/ui-notices.tsv', () => {
  const studioText = readFileSync(STUDIO_FILE, 'utf8');
  const shellText = readFileSync(SHELL_FILE, 'utf8');
  verifyStudioNotices(studioText, OPENFILM, 'studio');
  verifyStudioNotices(shellText, OPENFILM, 'shell');
  // Target mismatch must fail: shell bundles extra packages (lexical, zod, zustand@5.0.15).
  assert.throws(() => verifyStudioNotices(studioText, OPENFILM, 'shell'), /Review shell dependencies/);
  assert.throws(() => verifyStudioNotices(shellText, OPENFILM, 'studio'), /Review studio dependencies/);
});

test('tampering, silent omission, and hash substitution in THIRD_PARTY_LICENSES.txt are rejected (#916)', () => {
  const original = readFileSync(STUDIO_FILE, 'utf8');

  // 1. Corrupting a license text body breaks its SHA-256 verification.
  const corrupted = original.replace('Tailwind Labs, Inc.', 'Tampered Labs, Inc.');
  assert.throws(() => verifyStudioNotices(corrupted, OPENFILM, 'studio'), /Missing or stale source guide|Corrupt license text/);

  const textCorrupted = original.replace('Permission is hereby granted, free of charge', 'Permission is hereby tampered, free of charge');
  assert.throws(() => verifyStudioNotices(textCorrupted, OPENFILM, 'studio'), /Corrupt license text|Missing or stale/);

  // 2. Deleting a UI record and decrementing Package index (N) still fails via scripts/ui-notices.tsv.
  const countMatch = /^Package index \((\d+)\)/m.exec(original);
  assert.ok(countMatch);
  const count = Number(countMatch[1]);
  const omitted = original
    .replace(`Package index (${count})`, `Package index (${count - 1})`)
    .replace(/\nreact@19\.3\.0 \| MIT[\s\S]*?\n\n/, '\n');
  assert.throws(() => verifyStudioNotices(omitted, OPENFILM, 'studio'), /Missing UI notice for react@19\.3\.0/);

  // 3. Substituting one package's hash with another valid hash in the same file fails via scripts/ui-notices.tsv.
  const zustandHash = /zustand@4\.5\.7[\s\S]*?sha256:([a-f0-9]{64})/.exec(original)?.[1];
  const reactHash = /react@19\.3\.0[\s\S]*?sha256:([a-f0-9]{64})/.exec(original)?.[1];
  assert.ok(zustandHash && reactHash && zustandHash !== reactHash);
  const swapped = original.replace(
    new RegExp(`(react@19\\.3\\.0[\\s\\S]*?sha256:)${reactHash}`),
    `$1${zustandHash}`,
  );
  assert.throws(() => verifyStudioNotices(swapped, OPENFILM, 'studio'), /Changed: react@19\.3\.0/);

  // 4. Deleting the runtime dependency (playwright-core) fails even if count is adjusted.
  const noRuntime = original
    .replace(`Package index (${count})`, `Package index (${count - 1})`)
    .replace(/\nplaywright-core@[^\n]+\n(?:  [^\n]+\n)+\n/, '\n');
  assert.throws(() => verifyStudioNotices(noRuntime, OPENFILM, 'studio'), /Missing runtime notice for playwright-core|Corrupt license text/);
});
