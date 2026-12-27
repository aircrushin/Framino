// @ts-check
import { createHash, createHmac, createPrivateKey, createPublicKey, sign, timingSafeEqual, verify } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { findActiveEntitlement, verifyOfflineLicense } from './entitlements.mjs';

/**
 * @typedef {import('../config.mjs').WebConfig} WebConfig
 * @typedef {import('../config.mjs').PrivateArtifactsS3Config} PrivateArtifactsS3Config
 * @typedef {import('./store.mjs').CommerceStore} CommerceStore
 * @typedef {import('./store.mjs').OfflineLicenseCertificate} OfflineLicenseCertificate
 *
 * @typedef {{ relPath: string, bytes: number, sha256: string, content: Buffer }} ReleaseArtifactFile
 */

const SAFE_SKU = /^[a-z0-9][a-z0-9-]{1,40}$/;
const SAFE_VERSION = /^\d+\.\d+\.\d+$/;
const GENERATED_NAMES = new Set(['checksums.sha256', 'checksums.sig', 'framino-license.json', 'offline_rights.txt']);
const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const MAX_REMOTE_TAR_BYTES = 50 * 1024 * 1024;

export class DistributionError extends Error {
  /** @param {string} message @param {number} statusCode @param {string} code */
  constructor(message, statusCode, code) {
    super(message);
    this.name = 'DistributionError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

/** @param {string} segment */
function validatePathSegment(segment) {
  const lower = segment.toLowerCase();
  if (
    !segment ||
    !/^[A-Za-z0-9_.@+ -]+$/.test(segment) ||
    /[. ]$/.test(segment) ||
    /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/.test(lower)
  ) {
    throw new DistributionError('Unsafe or ambiguous archive path.', 400, 'invalid_release_path');
  }
}

/**
 * Inspect a private release artifact folder outside the public repo.
 * Rejects path traversal and requires the release's SKILL.md entry point.
 * @param {string} artifactsRoot
 * @param {string} sku
 * @param {string} version
 */
export function inspectPrivateArtifact(artifactsRoot, sku, version) {
  if (!SAFE_SKU.test(sku) || !SAFE_VERSION.test(version)) {
    throw new DistributionError('Invalid SKU or release version format.', 400, 'invalid_release_id');
  }
  if (!artifactsRoot || !existsSync(artifactsRoot)) {
    return { available: false, reason: 'FRAMINO_PRIVATE_ARTIFACTS_DIR is not configured or missing on disk.', files: /** @type {ReleaseArtifactFile[]} */ ([]), rootDir: '' };
  }
  const baseReal = realpathSync(artifactsRoot);
  const candidate = resolve(baseReal, sku, version);
  if (!candidate.startsWith(baseReal + sep)) {
    throw new DistributionError('Artifact path escapes configured artifacts directory.', 403, 'path_traversal');
  }
  for (const path of [join(baseReal, sku), candidate]) {
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (stat?.isSymbolicLink()) {
      throw new DistributionError('Symlinked release directories are not permitted.', 400, 'symlink_disallowed');
    }
    if (!stat?.isDirectory()) {
      return { available: false, reason: `Private release ${sku}@${version} is not mounted in private storage.`, files: /** @type {ReleaseArtifactFile[]} */ ([]), rootDir: '' };
    }
  }
  const releaseReal = realpathSync(candidate);
  if (!releaseReal.startsWith(baseReal + sep)) {
    throw new DistributionError('Symlinked artifact escapes private directory.', 403, 'path_traversal');
  }

  /** @type {ReleaseArtifactFile[]} */
  const files = [];
  /** @param {string} dir */
  const walk = (dir) => {
    const names = new Set();
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name.startsWith('.') && entry.name !== '.well-known') continue;
      const name = entry.name.toLowerCase();
      if (dir === releaseReal && GENERATED_NAMES.has(name)) {
        throw new DistributionError('Release contains a reserved generated filename.', 400, 'reserved_release_filename');
      }
      validatePathSegment(entry.name);
      if (names.has(name)) {
        throw new DistributionError('Unsafe or ambiguous archive path.', 400, 'invalid_release_path');
      }
      names.add(name);
      const full = join(dir, entry.name);
      if (entry.isSymbolicLink()) {
        throw new DistributionError('Symlinks are not permitted inside private skill releases.', 400, 'symlink_disallowed');
      }
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        const relPath = relative(releaseReal, full).split(sep).join('/');
        const archiveName = `framino-${sku}-${version}/${relPath}`;
        if (Buffer.byteLength(archiveName, 'utf8') > 99) {
          throw new DistributionError(`Archive path exceeds POSIX ustar limit: ${archiveName}`, 400, 'archive_path_too_long');
        }
        const content = readFileSync(full);
        const sha256 = createHash('sha256').update(content).digest('hex');
        files.push({ relPath, bytes: content.length, sha256, content });
      }
    }
  };
  walk(releaseReal);

  if (!files.some((f) => f.relPath === 'SKILL.md')) {
    return { available: false, reason: `Private release ${sku}@${version} is missing SKILL.md.`, files: /** @type {ReleaseArtifactFile[]} */ ([]), rootDir: '' };
  }
  return { available: true, reason: '', files, rootDir: releaseReal };
}

/**
 * Build a standard POSIX ustar tar header + content blocks with zero external dependencies.
 * Extracts natively via `tar -xzf` on macOS, Linux, and Windows.
 * @param {Array<{ name: string, content: Buffer }>} entries
 */
export function createTarGzBuffer(entries) {
  /** @type {Buffer[]} */
  const chunks = [];
  for (const entry of entries) {
    const nameBytes = Buffer.from(entry.name, 'utf8');
    if (nameBytes.length > 99) {
      throw new DistributionError(`Archive path exceeds POSIX ustar limit: ${entry.name}`, 500, 'archive_path_too_long');
    }
    const header = Buffer.alloc(512, 0);
    nameBytes.copy(header, 0);
    header.write('0000644\0', 100, 'ascii');
    header.write('0000000\0', 108, 'ascii');
    header.write('0000000\0', 116, 'ascii');
    header.write(`${entry.content.length.toString(8).padStart(11, '0')}\0`, 124, 'ascii');
    header.write(`${Math.floor(Date.now() / 1000).toString(8).padStart(11, '0')}\0`, 136, 'ascii');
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
    if (remainder !== 0) {
      chunks.push(Buffer.alloc(512 - remainder, 0));
    }
  }
  chunks.push(Buffer.alloc(1024, 0));
  return gzipSync(Buffer.concat(chunks), { level: 9 });
}

/** @param {string} value */
function encodeRfc3986(value) {
  return encodeURIComponent(value).replace(/[!'()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
}

/**
 * Build a zero-dependency AWS Signature Version 4 header set for S3 / Cloudflare R2 GET or HEAD.
 * @param {{
 *   method: 'GET' | 'HEAD',
 *   url: URL,
 *   region: string,
 *   accessKeyId: string,
 *   secretAccessKey: string,
 *   service?: string,
 *   date?: Date,
 * }} params
 */
export function signAwsV4Request({
  method,
  url,
  region,
  accessKeyId,
  secretAccessKey,
  service = 's3',
  date = new Date(),
}) {
  const iso = date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const dateStamp = iso.slice(0, 8);
  const canonicalUri = url.pathname
    .split('/')
    .map((seg) => encodeRfc3986(decodeURIComponent(seg)))
    .join('/') || '/';
  const canonicalQuery = [...url.searchParams.entries()]
    .sort(([aKey, aVal], [bKey, bVal]) => aKey.localeCompare(bKey) || aVal.localeCompare(bVal))
    .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
    .join('&');
  const hostHeader = url.host;
  const canonicalHeaders = `host:${hostHeader}\nx-amz-content-sha256:${EMPTY_SHA256}\nx-amz-date:${iso}\n`;
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
  const canonicalRequest = [method, canonicalUri, canonicalQuery, canonicalHeaders, signedHeaders, EMPTY_SHA256].join('\n');
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    iso,
    credentialScope,
    createHash('sha256').update(canonicalRequest, 'utf8').digest('hex'),
  ].join('\n');

  const kDate = createHmac('sha256', `AWS4${secretAccessKey}`).update(dateStamp, 'utf8').digest();
  const kRegion = createHmac('sha256', kDate).update(region, 'utf8').digest();
  const kService = createHmac('sha256', kRegion).update(service, 'utf8').digest();
  const kSigning = createHmac('sha256', kService).update('aws4_request', 'utf8').digest();
  const signature = createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');

  return {
    'x-amz-content-sha256': EMPTY_SHA256,
    'x-amz-date': iso,
    Authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

/** @param {PrivateArtifactsS3Config} s3 @param {string} objectKey */
function buildS3ObjectUrl(s3, objectKey) {
  const base = new URL(s3.endpoint);
  const keyPath = objectKey.split('/').filter(Boolean).map(encodeRfc3986).join('/');
  if (s3.forcePathStyle) {
    const prefixPath = base.pathname.replace(/\/+$/, '');
    return new URL(`${base.origin}${prefixPath}/${encodeRfc3986(s3.bucket)}/${keyPath}`);
  }
  return new URL(`${base.protocol}//${s3.bucket}.${base.host}/${keyPath}`);
}

/** @param {PrivateArtifactsS3Config} s3 @param {string} sku @param {string} version @param {string} leaf */
function s3ReleaseKey(s3, sku, version, leaf) {
  return s3.prefix ? `${s3.prefix}/${sku}/${version}/${leaf}` : `${sku}/${version}/${leaf}`;
}

/**
 * Extract and validate a base release .tar.gz archive fetched from controlled remote storage.
 * Rejects non-regular files, path traversal, reserved generated names, and oversized payloads.
 * @param {Buffer} tarGzBuffer
 * @param {string} sku
 * @param {string} version
 * @returns {ReleaseArtifactFile[]}
 */
export function extractValidatedTarGz(tarGzBuffer, sku, version) {
  /** @type {Buffer} */
  let tarBuffer;
  try {
    tarBuffer = gunzipSync(tarGzBuffer, { maxOutputLength: MAX_REMOTE_TAR_BYTES });
  } catch {
    throw new DistributionError('Remote private release archive is corrupt or exceeds size limit.', 503, 'artifact_corrupt');
  }

  const rootPrefix = `framino-${sku}-${version}/`;
  /** @type {ReleaseArtifactFile[]} */
  const files = [];
  const seenPaths = new Set();
  let offset = 0;

  while (offset + 512 <= tarBuffer.length) {
    const header = tarBuffer.subarray(offset, offset + 512);
    if (header.every((b) => b === 0)) break;

    const storedChecksum = parseInt(header.subarray(148, 156).toString('ascii').replace(/\0.*$/, '').trim(), 8);
    let computedChecksum = 0;
    for (let i = 0; i < 512; i++) {
      computedChecksum += (i >= 148 && i < 156) ? 0x20 : header[i];
    }
    if (!Number.isFinite(storedChecksum) || storedChecksum !== computedChecksum) {
      throw new DistributionError('Remote release tar header checksum mismatch.', 503, 'artifact_corrupt');
    }

    const name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const prefix = header.subarray(345, 500).toString('utf8').replace(/\0.*$/, '');
    const rawName = prefix ? `${prefix}/${name}` : name;
    const typeFlag = String.fromCharCode(header[156]);
    const sizeOctal = header.subarray(124, 136).toString('ascii').replace(/\0.*$/, '').trim();
    const size = parseInt(sizeOctal || '0', 8);
    offset += 512;

    if (!Number.isInteger(size) || size < 0 || offset + size > tarBuffer.length) {
      throw new DistributionError('Remote release tar entry size is invalid.', 503, 'artifact_corrupt');
    }
    const content = Buffer.from(tarBuffer.subarray(offset, offset + size));
    offset += Math.ceil(size / 512) * 512;

    if (typeFlag === '5') continue; // directory header
    if (typeFlag !== '0' && typeFlag !== '\0') {
      throw new DistributionError('Non-regular file entries are not permitted inside private releases.', 400, 'symlink_disallowed');
    }

    let relPath = rawName.startsWith('./') ? rawName.slice(2) : rawName;
    if (relPath.startsWith(rootPrefix)) relPath = relPath.slice(rootPrefix.length);
    if (!relPath || relPath.startsWith('/') || relPath.includes('\\')) {
      throw new DistributionError('Unsafe archive path in remote release.', 400, 'invalid_release_path');
    }
    const parts = relPath.split('/');
    for (const part of parts) validatePathSegment(part);
    if (parts.length === 1 && GENERATED_NAMES.has(parts[0].toLowerCase())) {
      throw new DistributionError('Remote release contains a reserved generated filename.', 400, 'reserved_release_filename');
    }
    const lowerRel = relPath.toLowerCase();
    if (seenPaths.has(lowerRel)) {
      throw new DistributionError('Duplicate path in remote release archive.', 400, 'invalid_release_path');
    }
    seenPaths.add(lowerRel);
    const archiveName = `${rootPrefix}${relPath}`;
    if (Buffer.byteLength(archiveName, 'utf8') > 99) {
      throw new DistributionError(`Archive path exceeds POSIX ustar limit: ${archiveName}`, 400, 'archive_path_too_long');
    }
    const sha256 = createHash('sha256').update(content).digest('hex');
    files.push({ relPath, bytes: content.length, sha256, content });
  }

  files.sort((a, b) => a.relPath.localeCompare(b.relPath));
  if (!files.some((f) => f.relPath === 'SKILL.md')) {
    throw new DistributionError(`Remote release ${sku}@${version} is missing SKILL.md.`, 503, 'artifact_unavailable');
  }
  return files;
}

/**
 * Check whether a private release is available in configured storage (local mounted volume or remote S3/R2).
 * @param {{ config: WebConfig, sku: string, version: string, fetchImpl?: typeof fetch }} params
 */
export async function checkPrivateArtifactAvailability({ config, sku, version, fetchImpl = fetch }) {
  if (!SAFE_SKU.test(sku) || !SAFE_VERSION.test(version)) {
    throw new DistributionError('Invalid SKU or release version format.', 400, 'invalid_release_id');
  }
  if (config.privateArtifactsStorage === 'local') {
    const inspected = inspectPrivateArtifact(config.privateArtifactsDir, sku, version);
    return {
      available: inspected.available,
      reason: inspected.reason,
      fileCount: inspected.files.length,
      storage: /** @type {const} */ ('local'),
    };
  }
  const s3 = config.privateArtifactsS3;
  if (!s3) {
    return {
      available: false,
      reason: 'Remote S3/R2 private artifact storage is not configured.',
      fileCount: 0,
      storage: /** @type {const} */ ('s3'),
    };
  }
  const archiveUrl = buildS3ObjectUrl(s3, s3ReleaseKey(s3, sku, version, 'release.tar.gz'));
  const sigUrl = buildS3ObjectUrl(s3, s3ReleaseKey(s3, sku, version, 'release.tar.gz.sig'));
  try {
    const [archiveHead, sigHead] = await Promise.all([
      fetchImpl(archiveUrl.toString(), {
        method: 'HEAD',
        redirect: 'error',
        headers: signAwsV4Request({ method: 'HEAD', url: archiveUrl, region: s3.region, accessKeyId: s3.accessKeyId, secretAccessKey: s3.secretAccessKey }),
      }),
      fetchImpl(sigUrl.toString(), {
        method: 'HEAD',
        redirect: 'error',
        headers: signAwsV4Request({ method: 'HEAD', url: sigUrl, region: s3.region, accessKeyId: s3.accessKeyId, secretAccessKey: s3.secretAccessKey }),
      }),
    ]);
    if (!archiveHead.ok || !sigHead.ok) {
      return {
        available: false,
        reason: `Remote private release ${sku}@${version} is missing signed archive objects in object storage.`,
        fileCount: 0,
        storage: /** @type {const} */ ('s3'),
      };
    }
    const metaCount = Number(archiveHead.headers.get('x-amz-meta-file-count') ?? 0);
    return {
      available: true,
      reason: '',
      fileCount: Number.isInteger(metaCount) && metaCount > 0 ? metaCount : 0,
      storage: /** @type {const} */ ('s3'),
    };
  } catch {
    return {
      available: false,
      reason: `Could not reach remote private storage for ${sku}@${version}.`,
      fileCount: 0,
      storage: /** @type {const} */ ('s3'),
    };
  }
}

/**
 * Resolve and cryptographically verify private release files from local disk or remote S3/R2 storage.
 * @param {{ config: WebConfig, sku: string, version: string, fetchImpl?: typeof fetch }} params
 */
export async function resolvePrivateArtifact({ config, sku, version, fetchImpl = fetch }) {
  if (!SAFE_SKU.test(sku) || !SAFE_VERSION.test(version)) {
    throw new DistributionError('Invalid SKU or release version format.', 400, 'invalid_release_id');
  }
  if (config.privateArtifactsStorage === 'local') {
    return inspectPrivateArtifact(config.privateArtifactsDir, sku, version);
  }
  const s3 = config.privateArtifactsS3;
  if (!s3) {
    return { available: false, reason: 'Remote S3/R2 private artifact storage is not configured.', files: /** @type {ReleaseArtifactFile[]} */ ([]), rootDir: '' };
  }
  const archiveUrl = buildS3ObjectUrl(s3, s3ReleaseKey(s3, sku, version, 'release.tar.gz'));
  const sigUrl = buildS3ObjectUrl(s3, s3ReleaseKey(s3, sku, version, 'release.tar.gz.sig'));
  let archiveRes;
  let sigRes;
  try {
    [archiveRes, sigRes] = await Promise.all([
      fetchImpl(archiveUrl.toString(), {
        method: 'GET',
        redirect: 'error',
        headers: signAwsV4Request({ method: 'GET', url: archiveUrl, region: s3.region, accessKeyId: s3.accessKeyId, secretAccessKey: s3.secretAccessKey }),
      }),
      fetchImpl(sigUrl.toString(), {
        method: 'GET',
        redirect: 'error',
        headers: signAwsV4Request({ method: 'GET', url: sigUrl, region: s3.region, accessKeyId: s3.accessKeyId, secretAccessKey: s3.secretAccessKey }),
      }),
    ]);
  } catch {
    throw new DistributionError(`Could not fetch remote private release ${sku}@${version}.`, 503, 'artifact_unavailable');
  }
  if (!archiveRes.ok || !sigRes.ok) {
    return {
      available: false,
      reason: `Remote private release ${sku}@${version} is not present in object storage.`,
      files: /** @type {ReleaseArtifactFile[]} */ ([]),
      rootDir: '',
    };
  }
  const tarGzBytes = Buffer.from(await archiveRes.arrayBuffer());
  const sigText = (await sigRes.text()).trim();
  const publicKey = createPublicKey(config.licensePublicKeyPem);
  const sigBytes = Buffer.from(sigText, 'base64');
  if (
    publicKey.asymmetricKeyType !== 'ed25519' ||
    sigText.length !== 88 ||
    sigBytes.length !== 64 ||
    sigBytes.toString('base64') !== sigText ||
    !verify(null, tarGzBytes, publicKey, sigBytes)
  ) {
    throw new DistributionError('Remote private release failed Ed25519 signature verification.', 503, 'artifact_signature_invalid');
  }
  const files = extractValidatedTarGz(tarGzBytes, sku, version);
  return {
    available: true,
    reason: '',
    files,
    rootDir: `s3://${s3.bucket}/${s3ReleaseKey(s3, sku, version, '')}`,
  };
}

/**
 * Issue a short-lived HMAC-signed download grant after confirming active server-side entitlement.
 * @param {{ store: CommerceStore, config: WebConfig, email: string, sku: string, version: string, nowSec?: number, fetchImpl?: typeof fetch }} params
 */
export async function createSignedDownloadGrant({
  store,
  config,
  email,
  sku,
  version,
  nowSec = Math.floor(Date.now() / 1000),
  fetchImpl = fetch,
}) {
  if (!SAFE_SKU.test(sku) || !SAFE_VERSION.test(version)) {
    throw new DistributionError('Invalid package or version.', 400, 'invalid_release_id');
  }
  const entitlement = findActiveEntitlement(store, email, sku, version, config.paymentMode);
  if (!entitlement) {
    throw new DistributionError('No active entitlement found for this version.', 403, 'entitlement_required');
  }
  const inspected = await checkPrivateArtifactAvailability({ config, sku, version, fetchImpl });
  if (!inspected.available) {
    throw new DistributionError(inspected.reason, 503, 'artifact_unavailable');
  }

  const exp = nowSec + config.downloadTtlSeconds;
  const payloadObj = {
    email: entitlement.buyerEmail,
    sku: entitlement.sku,
    version,
    licenseId: entitlement.licenseId,
    exp,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sig = createHmac('sha256', config.sessionSecret).update(payloadB64, 'utf8').digest('base64url');
  const token = `${payloadB64}.${sig}`;
  const url = `${config.publicUrl}/api/distribution/download?token=${encodeURIComponent(token)}`;

  store.recordAudit('distribution.grant_issued', {
    email: entitlement.buyerEmail,
    sku,
    version,
    licenseId: entitlement.licenseId,
    ttlSeconds: config.downloadTtlSeconds,
    storage: inspected.storage,
  });

  return {
    downloadUrl: url,
    token,
    expiresAt: new Date(exp * 1000).toISOString(),
    sku,
    version,
    fileCount: inspected.fileCount,
  };
}

/**
 * Verify a signed download grant, re-check server-side entitlement (catching revocations),
 * and build the versioned tar.gz package with checksums and the buyer's offline license certificate.
 * @param {{ store: CommerceStore, config: WebConfig, token: string, nowSec?: number, fetchImpl?: typeof fetch }} params
 */
export async function fulfillSignedDownload({
  store,
  config,
  token,
  nowSec = Math.floor(Date.now() / 1000),
  fetchImpl = fetch,
}) {
  if (!token || typeof token !== 'string') {
    throw new DistributionError('Missing download token.', 401, 'missing_token');
  }
  const dot = token.indexOf('.');
  if (dot <= 0) {
    throw new DistributionError('Malformed download token.', 403, 'invalid_token');
  }
  const payloadB64 = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = createHmac('sha256', config.sessionSecret).update(payloadB64, 'utf8').digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new DistributionError('Invalid download signature.', 403, 'invalid_signature');
  }

  /** @type {{ email: string, sku: string, version: string, licenseId: string, exp: number }} */
  let payload;
  try {
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    throw new DistributionError('Corrupt download token payload.', 403, 'invalid_token');
  }
  if (!Number.isInteger(payload.exp) || payload.exp < nowSec) {
    throw new DistributionError('Download link has expired. Request a fresh link from /account.', 403, 'token_expired');
  }

  // Re-verify live server-side entitlement so refunded/revoked orders cannot download.
  const entitlement = store.listEntitlementsByEmail(payload.email).find((ent) => ent.licenseId === payload.licenseId) ?? null;
  const entitlementOrder = entitlement ? store.getOrder(entitlement.orderId) : null;
  if (
    !entitlement ||
    entitlement.status !== 'active' ||
    entitlement.sku !== payload.sku ||
    !entitlement.entitledVersions.includes(payload.version) ||
    entitlementOrder?.mode !== config.paymentMode
  ) {
    throw new DistributionError('Entitlement is no longer active for this package version.', 403, 'entitlement_revoked');
  }
  const license = store.getLicense(entitlement.licenseId);
  if (!license) {
    throw new DistributionError('Offline license certificate not found.', 500, 'license_missing');
  }

  const inspected = await resolvePrivateArtifact({ config, sku: payload.sku, version: payload.version, fetchImpl });
  if (!inspected.available) {
    throw new DistributionError(inspected.reason, 503, 'artifact_unavailable');
  }

  const signingKey = createPrivateKey(config.licensePrivateKeyPem);
  if (
    signingKey.asymmetricKeyType !== 'ed25519' ||
    !verifyOfflineLicense(license, config.licensePublicKeyPem).valid ||
    license.mode !== entitlementOrder.mode || license.licenseId !== entitlement.licenseId ||
    license.orderId !== entitlement.orderId || license.holderEmail !== entitlement.buyerEmail ||
    license.sku !== payload.sku || !Array.isArray(license.entitledVersions) || !license.entitledVersions.includes(payload.version)
  ) {
    throw new DistributionError('Invalid offline license for this release.', 403, 'invalid_license');
  }

  const rootName = `framino-${payload.sku}-${payload.version}`;
  const licenseJson = JSON.stringify(license, null, 2) + '\n';
  const offlineRightsTxt = [
    `Framino Private Skill Release: ${payload.sku} v${payload.version}`,
    `License ID: ${license.licenseId}`,
    `Holder: ${license.holderEmail}`,
    `Order ID: ${license.orderId}`,
    `Issued At: ${license.issuedAt}`,
    '',
    license.mode === 'test' ? 'Test license only. No commercial rights granted.' : `Perpetual Offline Rights: ${license.offlineRights}`,
    '',
    'Extract into an empty directory. From the Framino source repository, run:',
    '  node skills/framino-launch/install-kit.mjs <extracted-folder> --public-key <trusted-public-key.pem>',
    `Use the path to ${rootName} and a public key obtained separately from a trusted source.`,
    ...(license.mode === 'test' ? [
      'For this sandbox release, set FRAMINO_KIT_DIR to an isolated absolute destination and append --allow-test.',
      'Start the CLI and Studio with the same FRAMINO_KIT_DIR and FRAMINO_KIT_ALLOW_TEST=1 for sandbox use only.',
    ] : []),
    '',
  ].join('\n');

  // Bind the exact certificate and installation instructions to the payload, not just the artifact files.
  const files = [
    ...inspected.files,
    { relPath: 'framino-license.json', content: Buffer.from(licenseJson) },
    { relPath: 'OFFLINE_RIGHTS.txt', content: Buffer.from(offlineRightsTxt) },
  ];
  const checksums = Buffer.from(files.map((file) => {
    const hash = 'sha256' in file ? file.sha256 : createHash('sha256').update(file.content).digest('hex');
    return `${hash}  ${file.relPath}\n`;
  }).join(''));
  const signature = sign(null, checksums, signingKey).toString('base64');
  const archiveEntries = [
    ...files.map((f) => ({ name: `${rootName}/${f.relPath}`, content: f.content })),
    { name: `${rootName}/CHECKSUMS.sha256`, content: checksums },
    { name: `${rootName}/CHECKSUMS.sig`, content: Buffer.from(signature) },
  ];
  const tarGz = createTarGzBuffer(archiveEntries);
  const archiveSha256 = createHash('sha256').update(tarGz).digest('hex');

  store.recordAudit('distribution.downloaded', {
    email: payload.email,
    sku: payload.sku,
    version: payload.version,
    licenseId: license.licenseId,
    bytes: tarGz.length,
    sha256: archiveSha256,
    storage: config.privateArtifactsStorage,
  });

  return {
    filename: `${rootName}.tar.gz`,
    tarGz,
    sha256: archiveSha256,
    manifest: {
      sku: payload.sku,
      version: payload.version,
      licenseId: license.licenseId,
      files: inspected.files.map((f) => ({ path: f.relPath, bytes: f.bytes, sha256: f.sha256 })),
    },
  };
}
