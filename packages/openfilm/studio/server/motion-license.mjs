// @ts-check
// Standalone: Studio and the source installer must verify a kit before importing any of it.
import { createHash, createPublicKey, verify } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const SKU = 'launch-kit';
const RELEASE = '1.0.0'; // Commerce version, not the motion pack's internal version.
const CHECKSUMS = 'CHECKSUMS.sha256';
const SIGNATURE = 'CHECKSUMS.sig';
const LICENSE = 'framino-license.json';
const RIGHTS = 'OFFLINE_RIGHTS.txt';

/** @param {Buffer | string} data */
function sha256(data) {
  return createHash('sha256').update(data).digest('hex');
}

/** @param {Buffer} bytes @param {string} signature @param {import('node:crypto').KeyObject} key */
function checkSignature(bytes, signature, key) {
  if (typeof signature !== 'string' || signature.length !== 88) throw new Error('Invalid Ed25519 signature encoding.');
  const raw = Buffer.from(signature, 'base64');
  if (raw.length !== 64 || raw.toString('base64') !== signature || !verify(null, bytes, key, raw)) {
    throw new Error('Invalid Ed25519 signature.');
  }
}

/** @param {Buffer} bytes @param {import('node:crypto').KeyObject} key @param {boolean} allowTest */
function checkLicense(bytes, key, allowTest) {
  const cert = JSON.parse(bytes.toString('utf8'));
  // Must match canonicalLicenseBytes in web commerce, including field order and signed mode.
  const fields = [
    'schemaVersion', 'licenseId', 'sku', 'purchasedVersion', 'entitledVersions', 'holderEmail',
    'orderId', 'mode', 'issuedAt', 'offlineRights', 'keyFingerprint', 'algorithm',
  ];
  const payload = Object.fromEntries(fields.map((field) => [field, cert[field]]));
  checkSignature(Buffer.from(JSON.stringify(payload)), cert.signature, key);
  if (
    cert.schemaVersion !== 1 || cert.algorithm !== 'Ed25519' ||
    cert.keyFingerprint !== sha256(key.export({ type: 'spki', format: 'pem' })).slice(0, 16) ||
    cert.sku !== SKU || !Array.isArray(cert.entitledVersions) || !cert.entitledVersions.includes(RELEASE) ||
    ![cert.licenseId, cert.orderId, cert.holderEmail, cert.purchasedVersion, cert.issuedAt, cert.offlineRights]
      .every((value) => typeof value === 'string' && value.trim())
  ) throw new Error('Invalid Launch Kit license or release entitlement.');
  if (cert.mode === 'live') return { mode: /** @type {const} */ ('live') };
  if (cert.mode === 'test' && allowTest === true) return { mode: /** @type {const} */ ('test') };
  throw new Error('Test or unknown license mode is not permitted.');
}

/** @param {string} path */
function readRegularFile(path) {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.nlink !== 1) throw new Error('Expected a regular, unlinked kit file.');
  return readFileSync(path);
}

/**
 * Verify a freshly extracted, private directory using a separately trusted public key. Never executes kit code.
 * @param {string} root
 * @param {string | Buffer} publicKeyPem
 * @param {{allowTest?: boolean}} [options]
 * @returns {{mode: 'test' | 'live'}}
 */
export function verifyKit(root, publicKeyPem, { allowTest = false } = {}) {
  root = resolve(root);
  if (!lstatSync(root).isDirectory()) throw new Error('Expected a kit directory, not a symlink.');
  const key = createPublicKey(publicKeyPem);
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('Expected an Ed25519 public key.');
  const sums = readRegularFile(join(root, CHECKSUMS));
  const signature = readRegularFile(join(root, SIGNATURE));
  checkSignature(sums, signature.toString('utf8'), key);

  const lines = sums.toString('utf8').split('\n');
  if (lines.pop() !== '') throw new Error('Missing checksum line terminator.');
  const hashes = new Map();
  const directories = new Set();
  const reserved = new Set([CHECKSUMS.toLowerCase(), SIGNATURE.toLowerCase()]);
  for (const line of lines) {
    const match = /^([0-9a-f]{64})  (.+)$/.exec(line);
    if (!match) throw new Error('Malformed checksum record.');
    const [, hash, path] = match;
    const parts = path.split('/');
    if (parts.some((name) => !/^[A-Za-z0-9_.@+ -]+$/.test(name) || /[. ]$/.test(name) ||
      /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(name)) || reserved.has(parts[0].toLowerCase()) || hashes.has(path)) {
      throw new Error('Unsafe or duplicate checksum path.');
    }
    hashes.set(path, hash);
    for (let i = 1; i < parts.length; i++) directories.add(parts.slice(0, i).join('/'));
  }

  // Walk the actual tree rather than opening paths supplied by checksum records.
  const metadata = new Set([CHECKSUMS, SIGNATURE]);
  /** @type {Map<string, Buffer>} */
  const verified = new Map();
  /** @param {string} dir @param {string} prefix */
  function walk(dir, prefix) {
    const names = new Set();
    for (const name of readdirSync(dir)) {
      if (names.has(name.toLowerCase())) throw new Error('Ambiguous kit filenames.');
      names.add(name.toLowerCase());
      const path = prefix + name;
      if (metadata.delete(path)) continue;
      const absolute = join(dir, name);
      if (directories.has(path)) {
        if (!lstatSync(absolute).isDirectory()) throw new Error('Invalid kit directory or symlink.');
        walk(absolute, path + '/');
        continue;
      }
      if (!hashes.has(path)) throw new Error('Unexpected kit entry.');
      const content = readRegularFile(absolute);
      if (sha256(content) !== hashes.get(path)) throw new Error('Kit file checksum mismatch.');
      hashes.delete(path);
      if (path === LICENSE || path === RIGHTS || path === 'SKILL.md') verified.set(path, content);
    }
  }
  walk(root, '');
  const license = verified.get(LICENSE);
  const rights = verified.get(RIGHTS);
  if (metadata.size || hashes.size || !license || !rights || !verified.has('SKILL.md')) throw new Error('Incomplete Launch Kit.');
  if (!rights.toString('utf8').startsWith(`Framino Private Skill Release: ${SKU} v${RELEASE}\n`)) {
    throw new Error('Unexpected Launch Kit release.');
  }
  return checkLicense(license, key, allowTest);
}
