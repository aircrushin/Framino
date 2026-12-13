import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { appendFileSync, mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { keyFingerprint } from '../src/config.mjs';
import { inspectPrivateArtifact } from '../src/commerce/distribution.mjs';
import { signOfflineLicense } from '../src/commerce/entitlements.mjs';
import { verifyKit } from '../../../packages/openfilm/studio/server/motion-license.mjs';

// Only synthetic files and an ephemeral signer. No payment or private pack is involved.
const { privateKey, publicKey } = generateKeyPairSync('ed25519', {
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'motion-license-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function certificate(fields = {}) {
  return signOfflineLicense({
    schemaVersion: 1, licenseId: 'fixture', sku: 'launch-kit', purchasedVersion: '1.0.0',
    entitledVersions: ['1.0.0'], holderEmail: 'test@example.invalid', orderId: 'fixture',
    mode: 'live', issuedAt: new Date().toISOString(), offlineRights: 'Fixture only',
    keyFingerprint: keyFingerprint(publicKey), ...fields,
  }, privateKey);
}

function fixture(t, license = certificate()) {
  const root = temp(t);
  mkdirSync(join(root, 'nested'));
  const files = {
    'SKILL.md': 'Fixture', 'nested/item.txt': 'sample',
    'OFFLINE_RIGHTS.txt': 'Framino Private Skill Release: launch-kit v1.0.0\n',
    'framino-license.json': JSON.stringify(license),
  };
  const records = Object.entries(files).map(([name, content]) => {
    writeFileSync(join(root, name), content);
    return `${createHash('sha256').update(content).digest('hex')}  ${name}\n`;
  }).join('');
  function seal(text) {
    writeFileSync(join(root, 'CHECKSUMS.sha256'), text);
    writeFileSync(join(root, 'CHECKSUMS.sig'), sign(null, Buffer.from(text), privateKey).toString('base64'));
  }
  seal(records);
  return { root, records, seal };
}

test('only a signed live certificate with Launch Kit release rights passes by default', (t) => {
  const { root } = fixture(t);
  assert.deepEqual(verifyKit(root, publicKey), { mode: 'live' });
  const other = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' });
  assert.throws(() => verifyKit(root, other), /signature/);
  for (const fields of [{ sku: 'other' }, { entitledVersions: ['0.2.0'] }, { mode: 'unknown' }, { mode: undefined }]) {
    const invalid = fixture(t, certificate(fields));
    assert.throws(() => verifyKit(invalid.root, publicKey, { allowTest: true }), /license/);
  }
  const altered = fixture(t, { ...certificate({ mode: 'test' }), mode: 'live' });
  assert.throws(() => verifyKit(altered.root, publicKey), /signature/);
});

test('rejects modified signature, checksum bytes, payload or metadata and missing or extra entries', (t) => {
  for (const name of ['CHECKSUMS.sig', 'CHECKSUMS.sha256', 'nested/item.txt', 'framino-license.json', 'OFFLINE_RIGHTS.txt', '.hidden']) {
    const { root } = fixture(t);
    appendFileSync(join(root, name), '\n');
    assert.throws(() => verifyKit(root, publicKey), /signature|checksum|Unexpected/, name);
  }
  const { root } = fixture(t);
  rmSync(join(root, 'nested/item.txt'));
  assert.throws(() => verifyKit(root, publicKey), /Incomplete/);
  const extra = fixture(t);
  mkdirSync(join(extra.root, 'empty'));
  assert.throws(() => verifyKit(extra.root, publicKey), /Unexpected/);
});

test('even signed records cannot name unsafe, duplicate or reserved paths', (t) => {
  const { root, records, seal } = fixture(t);
  for (const path of ['../item', 'nested/./item', '/item', 'C:/item', 'a\\b', 'nested//item', 'CHECKSUMS.sig', 'SKILL.md']) {
    seal(records + `${'0'.repeat(64)}  ${path}\n`);
    assert.throws(() => verifyKit(root, publicKey), /Unsafe or duplicate/);
  }
});

test('rejects symlinks even when target contents are identical', { skip: process.platform === 'win32' }, (t) => {
  for (const name of ['CHECKSUMS.sha256', 'CHECKSUMS.sig', 'nested', 'nested/item.txt', '']) {
    const { root } = fixture(t);
    const original = join(root, name);
    const target = join(temp(t), 'target');
    renameSync(original, target);
    symlinkSync(target, original);
    assert.throws(() => verifyKit(root, publicKey), /symlink|regular/);
  }
});

test('artifact inspection reserves generated names for both files and directories', (t) => {
  for (const name of ['CHECKSUMS.sig', 'checksums.SIG', 'CHECKSUMS.sha256', 'framino-license.json', 'OFFLINE_RIGHTS.txt']) {
    const base = temp(t);
    const root = join(base, 'launch-kit', '1.0.0');
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, 'SKILL.md'), 'Fixture');
    const inspect = () => inspectPrivateArtifact(base, 'launch-kit', '1.0.0');
    writeFileSync(join(root, name), 'Fixture');
    assert.throws(inspect, { code: 'reserved_release_filename' });
    rmSync(join(root, name));
    mkdirSync(join(root, name));
    assert.throws(inspect, { code: 'reserved_release_filename' });
  }
});
