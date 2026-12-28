// @ts-check
// Release engineering tool: package and Ed25519-sign a staged private Launch Kit release
// for controlled remote hosting (S3, Cloudflare R2, or an external mounted private volume).
// Never commits or writes paid source inside the public checkout.
import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { gunzipSync, gzipSync } from 'node:zlib';
import { COMPONENT_CATALOG, TEMPLATE_CATALOG } from './catalog.mjs';
import { KIT_VERSION, SCHEMA_VERSION } from './schema.mjs';
import { privateDestination } from './kit-paths.mjs';

const SAFE_SKU = /^[a-z0-9][a-z0-9-]{1,40}$/;
const SAFE_VERSION = /^\d+\.\d+\.\d+$/;
export const MAX_RELEASE_TAR_BYTES = 50 * 1024 * 1024;
const RESERVED_GENERATED_NAMES = new Set([
  'checksums.sha256',
  'checksums.sig',
  'framino-license.json',
  'offline_rights.txt',
]);

export const REQUIRED_LAUNCH_KIT_FILES = Object.freeze([
  'SKILL.md',
  'index.mjs',
  'templates.mjs',
  'studio-pages.json',
  'components/typography.mjs',
  'components/product.mjs',
  'components/data.mjs',
  'components/transitions.mjs',
  'components/branding.mjs',
  'components/cta.mjs',
]);

/** Deterministic ASCII code-point ordering (independent of host locale). @param {string} a @param {string} b */
function compareAscii(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** @param {Buffer | string} data */
function sha256Hex(data) {
  return createHash('sha256').update(data).digest('hex');
}

/** @param {string} publicKeyPem */
export function computeKeyFingerprint(publicKeyPem) {
  return sha256Hex(publicKeyPem).slice(0, 16);
}

/**
 * Compute the exact uncompressed POSIX ustar archive size (headers + 512-byte padded file payloads + 1024-byte EOF).
 * @param {Array<{ name: string, content: Buffer }>} entries
 * @returns {number}
 */
export function calculateDeterministicTarBytes(entries) {
  let total = 1024;
  for (const entry of entries) {
    total += 512 + Math.ceil(entry.content.length / 512) * 512;
  }
  return total;
}

/**
 * Build a deterministic POSIX ustar .tar.gz buffer (sorted entries, fixed mtime=0, mode 0644).
 * Rejects archives whose uncompressed tar payload exceeds MAX_RELEASE_TAR_BYTES before allocating.
 * @param {Array<{ name: string, content: Buffer }>} entries
 * @returns {Buffer}
 */
export function createDeterministicTarGz(entries) {
  const totalTarBytes = calculateDeterministicTarBytes(entries);
  if (totalTarBytes > MAX_RELEASE_TAR_BYTES) {
    throw new Error(
      `Uncompressed release tar archive (${totalTarBytes} bytes) exceeds maximum allowed size (${MAX_RELEASE_TAR_BYTES} bytes).`,
    );
  }
  const sorted = [...entries].sort((a, b) => compareAscii(a.name, b.name));
  /** @type {Buffer[]} */
  const chunks = [];
  for (const entry of sorted) {
    const nameBytes = Buffer.from(entry.name, 'utf8');
    if (nameBytes.length === 0 || nameBytes.length > 99) {
      throw new Error(`Archive path must be 1-99 UTF-8 bytes for POSIX ustar: ${entry.name}`);
    }
    const header = Buffer.alloc(512, 0);
    nameBytes.copy(header, 0);
    header.write('0000644\0', 100, 'ascii');
    header.write('0000000\0', 108, 'ascii');
    header.write('0000000\0', 116, 'ascii');
    header.write(`${entry.content.length.toString(8).padStart(11, '0')}\0`, 124, 'ascii');
    header.write('00000000000\0', 136, 'ascii');
    header.fill(0x20, 148, 156);
    header.write('0', 156, 'ascii');
    header.write('ustar\0', 257, 'ascii');
    header.write('00', 263, 'ascii');
    let checksum = 0;
    for (let i = 0; i < 512; i++) checksum += header[i];
    header.write(`${checksum.toString(8).padStart(6, '0')}\0 `, 148, 'ascii');
    chunks.push(header);
    chunks.push(entry.content);
    const remainder = entry.content.length % 512;
    if (remainder !== 0) chunks.push(Buffer.alloc(512 - remainder, 0));
  }
  chunks.push(Buffer.alloc(1024, 0));
  return gzipSync(Buffer.concat(chunks), { level: 9 });
}

/**
 * Inspect a staged release directory outside the public repository and verify its structure.
 * @param {string} stagedDir
 * @param {{ sku?: string, version?: string, strictLaunchKit?: boolean }} [options]
 */
export function validateStagedRelease(stagedDir, { sku = 'launch-kit', version = '1.0.0', strictLaunchKit = sku === 'launch-kit' } = {}) {
  if (!SAFE_SKU.test(sku) || !SAFE_VERSION.test(version)) {
    throw new Error(`Invalid SKU or release version: ${sku}@${version}`);
  }
  const safeRoot = privateDestination(stagedDir);
  const rootStat = lstatSync(safeRoot, { throwIfNoEntry: false });
  if (!rootStat || rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    throw new Error('Staged release directory must be a real directory outside the checkout.');
  }
  const releaseReal = realpathSync(safeRoot);
  const archiveRootPrefix = `framino-${sku}-${version}/`;

  /** @type {Array<{ relPath: string, bytes: number, sha256: string, content: Buffer }>} */
  const files = [];
  /** @param {string} dir */
  const walk = (dir) => {
    const seen = new Set();
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => compareAscii(a.name, b.name))) {
      if (entry.name.startsWith('.') && entry.name !== '.well-known') continue;
      const lower = entry.name.toLowerCase();
      if (dir === releaseReal && RESERVED_GENERATED_NAMES.has(lower)) {
        throw new Error(`Staged release must not contain reserved generated filename: ${entry.name}`);
      }
      if (
        !/^[A-Za-z0-9_.@+ -]+$/.test(entry.name) ||
        /[. ]$/.test(entry.name) ||
        /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(entry.name) ||
        seen.has(lower)
      ) {
        throw new Error(`Unsafe or ambiguous filename in staged release: ${entry.name}`);
      }
      seen.add(lower);
      const full = join(dir, entry.name);
      if (entry.isSymbolicLink()) {
        throw new Error(`Symlinks are not permitted inside staged release: ${entry.name}`);
      }
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        const relPath = relative(releaseReal, full).split(sep).join('/');
        if (Buffer.byteLength(`${archiveRootPrefix}${relPath}`, 'utf8') > 99) {
          throw new Error(`Archive path exceeds POSIX ustar 99-byte limit: ${archiveRootPrefix}${relPath}`);
        }
        const content = readFileSync(full);
        files.push({ relPath, bytes: content.length, sha256: sha256Hex(content), content });
      }
    }
  };
  walk(releaseReal);

  const byPath = new Map(files.map((f) => [f.relPath, f]));
  if (!byPath.has('SKILL.md')) {
    throw new Error('Staged release is missing required SKILL.md.');
  }

  if (strictLaunchKit) {
    for (const required of REQUIRED_LAUNCH_KIT_FILES) {
      if (!byPath.has(required)) {
        throw new Error(`Incomplete Launch Kit staged release: missing ${required}`);
      }
    }
    const studioPagesRaw = byPath.get('studio-pages.json')?.content.toString('utf8') ?? '';
    const studioPages = JSON.parse(studioPagesRaw);
    const expectedPaidIds = new Set(COMPONENT_CATALOG.filter((c) => c.access === 'paid').map((c) => c.id));
    const expectedPaidTemplates = new Set(TEMPLATE_CATALOG.filter((t) => t.access === 'paid').map((t) => t.id));
    if (studioPages.schemaVersion !== SCHEMA_VERSION || studioPages.packVersion !== KIT_VERSION) {
      throw new Error(`studio-pages.json schema/pack version mismatch (expected schema=${SCHEMA_VERSION}, pack=${KIT_VERSION}).`);
    }
    if (!Array.isArray(studioPages.pages) || studioPages.pages.length !== expectedPaidIds.size) {
      throw new Error(`studio-pages.json must contain exactly ${expectedPaidIds.size} paid components.`);
    }
    const actualPaidIds = new Set(studioPages.pages.map((/** @type {any} */ p) => p.id));
    for (const id of expectedPaidIds) {
      if (!actualPaidIds.has(id)) throw new Error(`studio-pages.json is missing paid component: ${id}`);
    }
    if (!Array.isArray(studioPages.templates) || studioPages.templates.length !== expectedPaidTemplates.size) {
      throw new Error(`studio-pages.json must declare exactly ${expectedPaidTemplates.size} paid templates.`);
    }
    for (const tplId of expectedPaidTemplates) {
      if (!studioPages.templates.includes(tplId)) throw new Error(`studio-pages.json is missing paid template: ${tplId}`);
    }
  }

  return { sku, version, rootDir: releaseReal, files };
}

/**
 * Package a staged private release into release.tar.gz + release.sha256 + Ed25519 release.tar.gz.sig
 * + release-meta.json, ready to upload to a private S3/R2 bucket or controlled release host.
 * @param {{
 *   stagedDir: string,
 *   outputDir: string,
 *   privateKeyPem: string,
 *   sku?: string,
 *   version?: string,
 *   strictLaunchKit?: boolean,
 * }} params
 */
export function packageStagedRelease({
  stagedDir,
  outputDir,
  privateKeyPem,
  sku = 'launch-kit',
  version = '1.0.0',
  strictLaunchKit = sku === 'launch-kit',
}) {
  const privateKey = createPrivateKey(privateKeyPem);
  if (privateKey.asymmetricKeyType !== 'ed25519') {
    throw new Error('Release signing key must be an Ed25519 private key.');
  }
  const publicKeyPem = createPublicKey(privateKey).export({ type: 'spki', format: 'pem' }).toString();
  const keyFingerprint = computeKeyFingerprint(publicKeyPem);

  const validated = validateStagedRelease(stagedDir, { sku, version, strictLaunchKit });
  const outTarget = privateDestination(outputDir);
  if (existsSync(join(outTarget, 'release.tar.gz')) || existsSync(join(outTarget, 'release.tar.gz.sig'))) {
    throw new Error('Output bundle directory already contains a packaged release; choose a fresh directory.');
  }

  const tarGz = createDeterministicTarGz(
    validated.files.map((f) => ({ name: f.relPath, content: f.content })),
  );
  const archiveSha256 = sha256Hex(tarGz);
  const signature = sign(null, tarGz, privateKey).toString('base64');

  // Self-verify immediately before creating output directory or writing files.
  const verified = verify(null, tarGz, createPublicKey(publicKeyPem), Buffer.from(signature, 'base64'));
  if (!verified || signature.length !== 88) {
    throw new Error('Internal error: generated Ed25519 release signature failed self-verification.');
  }
  mkdirSync(outTarget, { recursive: true, mode: 0o700 });

  const meta = {
    schemaVersion: SCHEMA_VERSION,
    packVersion: KIT_VERSION,
    sku,
    version,
    algorithm: 'Ed25519',
    keyFingerprint,
    archiveFile: 'release.tar.gz',
    signatureFile: 'release.tar.gz.sig',
    checksumFile: 'release.sha256',
    bytes: tarGz.length,
    sha256: archiveSha256,
    fileCount: validated.files.length,
    files: validated.files.map((f) => ({ path: f.relPath, bytes: f.bytes, sha256: f.sha256 })),
  };

  writeFileSync(join(outTarget, 'release.tar.gz'), tarGz, { flag: 'wx', mode: 0o600 });
  writeFileSync(join(outTarget, 'release.tar.gz.sig'), signature, { flag: 'wx', mode: 0o600 });
  writeFileSync(join(outTarget, 'release.sha256'), `${archiveSha256}  release.tar.gz\n`, { flag: 'wx', mode: 0o600 });
  writeFileSync(join(outTarget, 'release-meta.json'), `${JSON.stringify(meta, null, 2)}\n`, { flag: 'wx', mode: 0o600 });

  return { outputDir: outTarget, meta };
}

/**
 * Verify a packaged release bundle (release.tar.gz, release.tar.gz.sig, release.sha256, release-meta.json)
 * offline using a trusted Ed25519 public key PEM.
 * @param {{ bundleDir: string, publicKeyPem: string, sku?: string, version?: string }} params
 */
export function verifyPackagedRelease({ bundleDir, publicKeyPem, sku = 'launch-kit', version = '1.0.0' }) {
  const root = resolve(bundleDir);
  const publicKey = createPublicKey(publicKeyPem);
  if (publicKey.asymmetricKeyType !== 'ed25519') {
    throw new Error('Verification key must be an Ed25519 public key.');
  }
  const canonicalPub = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const expectedFingerprint = computeKeyFingerprint(canonicalPub);

  const tarGz = readFileSync(join(root, 'release.tar.gz'));
  const sigText = readFileSync(join(root, 'release.tar.gz.sig'), 'utf8').trim();
  const shaText = readFileSync(join(root, 'release.sha256'), 'utf8').trim();
  const meta = JSON.parse(readFileSync(join(root, 'release-meta.json'), 'utf8'));

  if (sigText.length !== 88) throw new Error('Invalid Ed25519 signature encoding.');
  const sigBytes = Buffer.from(sigText, 'base64');
  if (sigBytes.length !== 64 || sigBytes.toString('base64') !== sigText || !verify(null, tarGz, publicKey, sigBytes)) {
    throw new Error('Invalid Ed25519 signature for release.tar.gz.');
  }

  const actualSha = sha256Hex(tarGz);
  if (shaText !== `${actualSha}  release.tar.gz`) {
    throw new Error('release.sha256 does not match release.tar.gz.');
  }
  if (meta.sku !== sku || meta.version !== version || meta.sha256 !== actualSha || meta.bytes !== tarGz.length) {
    throw new Error('release-meta.json does not match packaged release.tar.gz.');
  }
  if (meta.keyFingerprint !== expectedFingerprint) {
    throw new Error('release-meta.json keyFingerprint does not match the provided public key.');
  }
  // Confirm gzip stream is well-formed.
  const rawTar = gunzipSync(tarGz, { maxOutputLength: MAX_RELEASE_TAR_BYTES });
  if (rawTar.length < 1024) throw new Error('Decompressed tar archive is unexpectedly small.');

  return { ok: true, sku, version, sha256: actualSha, bytes: tarGz.length, fileCount: meta.fileCount, keyFingerprint: expectedFingerprint };
}

function runCli() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      'private-key': { type: 'string' },
      'private-key-env': { type: 'string' },
      'public-key': { type: 'string' },
      verify: { type: 'boolean', default: false },
      sku: { type: 'string', default: 'launch-kit' },
      version: { type: 'string', default: '1.0.0' },
      'allow-minimal': { type: 'boolean', default: false },
    },
  });

  if (values.verify) {
    if (positionals.length !== 1 || !values['public-key']) {
      throw new Error('Usage: package-release.mjs --verify <bundle-dir> --public-key <issuer.pem> [--sku launch-kit] [--version 1.0.0]');
    }
    const publicKeyPem = readFileSync(resolve(values['public-key']), 'utf8');
    const res = verifyPackagedRelease({
      bundleDir: positionals[0],
      publicKeyPem,
      sku: values.sku,
      version: values.version,
    });
    process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
    return;
  }

  if (positionals.length !== 2 || (!values['private-key'] && !values['private-key-env'])) {
    throw new Error(
      'Usage: package-release.mjs <staged-release-dir> <output-dir> (--private-key <key.pem> | --private-key-env <ENV_VAR>) [--sku launch-kit] [--version 1.0.0] [--allow-minimal]'
    );
  }

  let privateKeyPem = '';
  if (values['private-key']) {
    privateKeyPem = readFileSync(resolve(values['private-key']), 'utf8');
  } else if (values['private-key-env']) {
    const raw = (process.env[values['private-key-env']] ?? '').trim();
    if (!raw) throw new Error(`Environment variable ${values['private-key-env']} is empty or unset.`);
    privateKeyPem = raw.includes('-----BEGIN ') ? raw : Buffer.from(raw, 'base64').toString('utf8');
  }

  const result = packageStagedRelease({
    stagedDir: positionals[0],
    outputDir: positionals[1],
    privateKeyPem,
    sku: values.sku,
    version: values.version,
    strictLaunchKit: !values['allow-minimal'] && values.sku === 'launch-kit',
  });
  process.stdout.write(`${JSON.stringify(result.meta, null, 2)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    runCli();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
