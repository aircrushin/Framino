// @ts-check
/**
 * Unified private artifact storage adapter for Launch Kit release delivery.
 *
 * Supports:
 *  - `local`: controlled directory outside the repo (`FRAMINO_PRIVATE_ARTIFACTS_DIR`), with symlink/traversal guards.
 *  - `s3`: S3 / Cloudflare R2 / MinIO compatible private object storage signed with zero-dependency AWS SigV4,
 *          supporting both:
 *            1) Ed25519-signed release bundles (`<prefix>/<sku>/<version>/{release.tar.gz,release.tar.gz.sig}`
 *               produced by `skills/framino-launch/package-release.mjs`, verified fail-closed before gunzip), and
 *            2) Prefixed object trees (`<prefix>/<sku>/<version>/<relPath>` with `x-amz-meta-sha256` and optional
 *               Ed25519 `RELEASE_MANIFEST.json` + `RELEASE_MANIFEST.sig` verification).
 *
 * Never logs credentials, access keys, or signed URLs.
 */
import { createHash, createHmac, createPublicKey, verify as cryptoVerify } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { gunzipSync } from 'node:zlib';

export const SAFE_SKU = /^[a-z0-9][a-z0-9-]{1,40}$/;
export const SAFE_VERSION = /^\d+\.\d+\.\d+$/;
export const GENERATED_NAMES = new Set([
  'checksums.sha256',
  'checksums.sig',
  'framino-license.json',
  'offline_rights.txt',
]);
const RESERVED_REMOTE_META = new Set(['release_manifest.json', 'release_manifest.sig']);
const MAX_REMOTE_TAR_BYTES = 50 * 1024 * 1024;
const MAX_REMOTE_LIST_BYTES = 5 * 1024 * 1024;
const MAX_REMOTE_SIG_BYTES = 4096;
const MAX_REMOTE_OBJECT_COUNT = 256;
const REMOTE_FETCH_TIMEOUT_MS = 30_000;

/** Deterministic ASCII code-point ordering (independent of host locale). @param {string} a @param {string} b */
function compareAscii(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** @type {WeakMap<Set<string>, Map<string, string>>} */
const dirCasesByPathSet = new WeakMap();

/**
 * Read a Fetch Response body while enforcing a hard byte cap before buffering into memory.
 * @param {Response} res
 * @param {number} maxBytes
 * @param {number} statusCode
 * @param {string} code
 * @param {string} message
 * @returns {Promise<Buffer>}
 */
async function readResponseBytesWithLimit(res, maxBytes, statusCode, code, message) {
  const contentLengthHeader = res.headers.get('content-length');
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      await res.body?.cancel().catch(() => {});
      throw new ArtifactStorageError(message, statusCode, code);
    }
  }
  if (!res.body) {
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > maxBytes) {
      throw new ArtifactStorageError(message, statusCode, code);
    }
    return buf;
  }
  const reader = res.body.getReader();
  /** @type {Buffer[]} */
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new ArtifactStorageError(message, statusCode, code);
      }
      chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

/**
 * Fail-closed Ed25519 signature verification matching strict 88-char / 64-byte canonical base64.
 * @param {Buffer} payloadBytes
 * @param {string} sigText
 * @param {string} publicKeyPem
 * @param {number} statusCode
 * @param {string} code
 * @param {string} message
 */
function assertValidEd25519Signature(payloadBytes, sigText, publicKeyPem, statusCode, code, message) {
  let publicKey;
  try {
    publicKey = createPublicKey(publicKeyPem);
  } catch {
    throw new ArtifactStorageError(message, statusCode, code);
  }
  const sigBytes = Buffer.from(sigText, 'base64');
  if (
    publicKey.asymmetricKeyType !== 'ed25519'
    || sigText.length !== 88
    || sigBytes.length !== 64
    || sigBytes.toString('base64') !== sigText
    || !cryptoVerify(null, payloadBytes, publicKey, sigBytes)
  ) {
    throw new ArtifactStorageError(message, statusCode, code);
  }
}

/**
 * @typedef {object} InspectedReleaseFile
 * @property {string} relPath
 * @property {number} bytes
 * @property {string} sha256
 * @property {Buffer} content
 *
 * @typedef {object} InspectedRelease
 * @property {boolean} available
 * @property {string} reason
 * @property {InspectedReleaseFile[]} files
 * @property {string} rootDir
 *
 * @typedef {object} ReleaseAvailability
 * @property {boolean} available
 * @property {string} reason
 * @property {number} fileCount
 * @property {'local' | 's3'} storage
 *
 * @typedef {object} ArtifactStorageAdapter
 * @property {'local' | 's3'} mode
 * @property {boolean} configured
 * @property {(sku: string, version: string) => Promise<ReleaseAvailability>} checkAvailability
 * @property {(sku: string, version: string) => Promise<InspectedRelease>} inspectRelease
 */

export class ArtifactStorageError extends Error {
  /** @param {string} message @param {number} statusCode @param {string} code */
  constructor(message, statusCode, code) {
    super(message);
    this.name = 'ArtifactStorageError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

/** @param {string} sku @param {string} version */
export function assertValidReleaseId(sku, version) {
  if (!SAFE_SKU.test(sku) || !SAFE_VERSION.test(version)) {
    throw new ArtifactStorageError('Invalid SKU or release version format.', 400, 'invalid_release_id');
  }
}

/**
 * Validate a relative file path inside a release against traversal, reserved generated names,
 * unsafe characters, Windows device names, case-insensitive collisions, and POSIX ustar 99-byte limits.
 * @param {string} sku
 * @param {string} version
 * @param {string} relPath
 * @param {Set<string>} seenLowerPaths
 */
export function assertSafeReleaseRelPath(sku, version, relPath, seenLowerPaths) {
  if (!relPath || relPath.startsWith('/') || relPath.endsWith('/') || relPath.includes('\\') || relPath.includes('\0')) {
    throw new ArtifactStorageError('Unsafe or ambiguous archive path.', 400, 'invalid_release_path');
  }
  const segments = relPath.split('/');
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    const lower = seg.toLowerCase();
    if (!seg || seg === '.' || seg === '..') {
      throw new ArtifactStorageError('Archive path contains traversal segment.', 403, 'path_traversal');
    }
    if (i === 0 && GENERATED_NAMES.has(lower)) {
      throw new ArtifactStorageError('Release contains a reserved generated filename.', 400, 'reserved_release_filename');
    }
    if (
      !/^[A-Za-z0-9_.@+ -]+$/.test(seg)
      || /[. ]$/.test(seg)
      || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/.test(lower)
    ) {
      throw new ArtifactStorageError('Unsafe or ambiguous archive path.', 400, 'invalid_release_path');
    }
  }
  let seenDirs = dirCasesByPathSet.get(seenLowerPaths);
  if (!seenDirs) {
    seenDirs = new Map();
    dirCasesByPathSet.set(seenLowerPaths, seenDirs);
  }
  const lowerPath = relPath.toLowerCase();
  if (seenLowerPaths.has(lowerPath) || seenDirs.has(lowerPath)) {
    throw new ArtifactStorageError('Duplicate or case-colliding archive path.', 400, 'invalid_release_path');
  }
  for (let i = 0; i < segments.length - 1; i += 1) {
    const prefix = segments.slice(0, i + 1).join('/');
    const lowerPrefix = prefix.toLowerCase();
    if (seenLowerPaths.has(lowerPrefix)) {
      throw new ArtifactStorageError('Duplicate or case-colliding archive path.', 400, 'invalid_release_path');
    }
    const existingPrefix = seenDirs.get(lowerPrefix);
    if (existingPrefix !== undefined && existingPrefix !== prefix) {
      throw new ArtifactStorageError('Duplicate or case-colliding archive path.', 400, 'invalid_release_path');
    }
    seenDirs.set(lowerPrefix, prefix);
  }
  seenLowerPaths.add(lowerPath);
  const archiveName = `framino-${sku}-${version}/${relPath}`;
  if (Buffer.byteLength(archiveName, 'utf8') > 99) {
    throw new ArtifactStorageError(`Archive path exceeds POSIX ustar limit: ${archiveName}`, 400, 'archive_path_too_long');
  }
}

/**
 * Inspect a private release artifact folder on local disk (sync, preserved for compatibility).
 * @param {string} artifactsRoot
 * @param {string} sku
 * @param {string} version
 * @returns {InspectedRelease}
 */
export function inspectLocalPrivateArtifact(artifactsRoot, sku, version) {
  assertValidReleaseId(sku, version);
  if (!artifactsRoot || !existsSync(artifactsRoot)) {
    return { available: false, reason: 'FRAMINO_PRIVATE_ARTIFACTS_DIR is not configured or missing on disk.', files: [], rootDir: '' };
  }
  const baseReal = realpathSync(artifactsRoot);
  const candidate = resolve(baseReal, sku, version);
  if (!candidate.startsWith(baseReal + sep)) {
    throw new ArtifactStorageError('Artifact path escapes configured artifacts directory.', 403, 'path_traversal');
  }
  for (const path of [join(baseReal, sku), candidate]) {
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (stat?.isSymbolicLink()) {
      throw new ArtifactStorageError('Symlinked release directories are not permitted.', 400, 'symlink_disallowed');
    }
    if (!stat?.isDirectory()) {
      return { available: false, reason: `Private release ${sku}@${version} is not mounted in private storage.`, files: [], rootDir: '' };
    }
  }
  const releaseReal = realpathSync(candidate);
  if (!releaseReal.startsWith(baseReal + sep)) {
    throw new ArtifactStorageError('Symlinked artifact escapes private directory.', 403, 'path_traversal');
  }

  /** @type {InspectedReleaseFile[]} */
  const files = [];
  /** @type {Set<string>} */
  const seenPaths = new Set();
  /** @param {string} dir */
  const walk = (dir) => {
    const names = new Set();
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => compareAscii(a.name, b.name))) {
      if (entry.name.startsWith('.') && entry.name !== '.well-known') continue;
      const name = entry.name.toLowerCase();
      if (dir === releaseReal && GENERATED_NAMES.has(name)) {
        throw new ArtifactStorageError('Release contains a reserved generated filename.', 400, 'reserved_release_filename');
      }
      if (!/^[A-Za-z0-9_.@+ -]+$/.test(entry.name) || /[. ]$/.test(entry.name) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/.test(name) || names.has(name)) {
        throw new ArtifactStorageError('Unsafe or ambiguous archive path.', 400, 'invalid_release_path');
      }
      names.add(name);
      const full = join(dir, entry.name);
      if (entry.isSymbolicLink()) {
        throw new ArtifactStorageError('Symlinks are not permitted inside private skill releases.', 400, 'symlink_disallowed');
      }
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        const relPath = relative(releaseReal, full).split(sep).join('/');
        assertSafeReleaseRelPath(sku, version, relPath, seenPaths);
        const content = readFileSync(full);
        const sha256 = createHash('sha256').update(content).digest('hex');
        files.push({ relPath, bytes: content.length, sha256, content });
      }
    }
  };
  walk(releaseReal);

  if (!files.some((f) => f.relPath === 'SKILL.md')) {
    return { available: false, reason: `Private release ${sku}@${version} is missing SKILL.md.`, files: [], rootDir: '' };
  }
  return { available: true, reason: '', files, rootDir: releaseReal };
}

/**
 * Extract and validate a base release .tar.gz archive fetched from controlled remote storage.
 * Rejects non-regular files (symlinks, devices), path traversal, reserved generated names, and oversized payloads.
 * @param {Buffer} tarGzBuffer
 * @param {string} sku
 * @param {string} version
 * @returns {InspectedReleaseFile[]}
 */
export function extractValidatedTarGz(tarGzBuffer, sku, version) {
  assertValidReleaseId(sku, version);
  /** @type {Buffer} */
  let tarBuffer;
  try {
    tarBuffer = gunzipSync(tarGzBuffer, { maxOutputLength: MAX_REMOTE_TAR_BYTES });
  } catch {
    throw new ArtifactStorageError('Remote private release archive is corrupt or exceeds size limit.', 503, 'artifact_corrupt');
  }

  const rootPrefix = `framino-${sku}-${version}/`;
  /** @type {InspectedReleaseFile[]} */
  const files = [];
  /** @type {Set<string>} */
  const seenPaths = new Set();
  let offset = 0;

  while (offset + 512 <= tarBuffer.length) {
    const header = tarBuffer.subarray(offset, offset + 512);
    if (header.every((b) => b === 0)) break;

    const storedChecksum = parseInt(header.subarray(148, 156).toString('ascii').replace(/\0.*$/, '').trim(), 8);
    let computedChecksum = 0;
    for (let i = 0; i < 512; i += 1) {
      computedChecksum += (i >= 148 && i < 156) ? 0x20 : header[i];
    }
    if (!Number.isFinite(storedChecksum) || storedChecksum !== computedChecksum) {
      throw new ArtifactStorageError('Remote release tar header checksum mismatch.', 503, 'artifact_corrupt');
    }

    const name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const prefix = header.subarray(345, 500).toString('utf8').replace(/\0.*$/, '');
    const rawName = prefix ? `${prefix}/${name}` : name;
    const typeFlag = String.fromCharCode(header[156]);
    const sizeOctal = header.subarray(124, 136).toString('ascii').replace(/\0.*$/, '').trim();
    const size = parseInt(sizeOctal || '0', 8);
    offset += 512;

    if (!Number.isInteger(size) || size < 0 || offset + size > tarBuffer.length) {
      throw new ArtifactStorageError('Remote release tar entry size is invalid.', 503, 'artifact_corrupt');
    }
    const content = Buffer.from(tarBuffer.subarray(offset, offset + size));
    offset += Math.ceil(size / 512) * 512;

    if (typeFlag === '5') continue; // directory header
    if (typeFlag !== '0' && typeFlag !== '\0') {
      throw new ArtifactStorageError('Non-regular file entries are not permitted inside private releases.', 400, 'symlink_disallowed');
    }

    let relPath = rawName.startsWith('./') ? rawName.slice(2) : rawName;
    if (relPath.startsWith(rootPrefix)) relPath = relPath.slice(rootPrefix.length);
    assertSafeReleaseRelPath(sku, version, relPath, seenPaths);
    const sha256 = createHash('sha256').update(content).digest('hex');
    files.push({ relPath, bytes: content.length, sha256, content });
  }

  files.sort((a, b) => compareAscii(a.relPath, b.relPath));
  if (!files.some((f) => f.relPath === 'SKILL.md')) {
    throw new ArtifactStorageError(`Remote release ${sku}@${version} is missing SKILL.md.`, 503, 'artifact_unavailable');
  }
  return files;
}

/** @param {string} str */
function encodeRfc3986(str) {
  return encodeURIComponent(str).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

/** @param {string} pathname */
function encodeS3Path(pathname) {
  return (pathname || '/').split('/').map((seg) => {
    try {
      return encodeRfc3986(decodeURIComponent(seg));
    } catch {
      return encodeRfc3986(seg);
    }
  }).join('/') || '/';
}

/** @param {string | Buffer} key @param {string} data */
function hmacSha256(key, data) {
  return createHmac('sha256', key).update(data, 'utf8').digest();
}

/** @param {string | Buffer} data */
function sha256Hex(data) {
  return createHash('sha256').update(data).digest('hex');
}

/**
 * Compute AWS Signature Version 4 headers for S3 / Cloudflare R2 / MinIO requests.
 * @param {{
 *   method: string,
 *   url: URL,
 *   region: string,
 *   accessKeyId: string,
 *   secretAccessKey: string,
 *   service?: string,
 *   payloadHash?: string,
 *   now?: Date,
 *   date?: Date,
 * }} params
 */
export function signAwsV4Headers({
  method,
  url,
  region,
  accessKeyId,
  secretAccessKey,
  service = 's3',
  payloadHash = sha256Hex(''),
  now,
  date,
}) {
  const timestamp = now ?? date ?? new Date();
  const amzDate = timestamp.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const host = url.host;
  const canonicalUri = encodeS3Path(url.pathname || '/');
  const canonicalQuery = [...url.searchParams.entries()]
    .map(([k, v]) => [encodeRfc3986(k), encodeRfc3986(v)])
    .sort(([aKey, aVal], [bKey, bVal]) => compareAscii(aKey, bKey) || compareAscii(aVal, bVal))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
  const canonicalHeaders = `host:${host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
  const canonicalRequest = [
    method.toUpperCase(),
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n');
  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');

  return {
    Host: host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    Authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

/**
 * Generate a short-lived AWS SigV4 presigned GET URL for S3 / R2.
 * @param {{
 *   url: URL,
 *   region: string,
 *   accessKeyId: string,
 *   secretAccessKey: string,
 *   expiresSeconds?: number,
 *   now?: Date,
 * }} params
 */
export function presignAwsV4GetUrl({ url, region, accessKeyId, secretAccessKey, expiresSeconds = 300, now = new Date() }) {
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
  const signedUrl = new URL(url.toString());
  signedUrl.searchParams.set('X-Amz-Algorithm', 'AWS4-HMAC-SHA256');
  signedUrl.searchParams.set('X-Amz-Credential', `${accessKeyId}/${credentialScope}`);
  signedUrl.searchParams.set('X-Amz-Date', amzDate);
  signedUrl.searchParams.set('X-Amz-Expires', String(expiresSeconds));
  signedUrl.searchParams.set('X-Amz-SignedHeaders', 'host');
  const canonicalQuery = [...signedUrl.searchParams.entries()]
    .map(([k, v]) => [encodeRfc3986(k), encodeRfc3986(v)])
    .sort(([aKey, aVal], [bKey, bVal]) => compareAscii(aKey, bKey) || compareAscii(aVal, bVal))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
  const canonicalRequest = [
    'GET',
    encodeS3Path(signedUrl.pathname || '/'),
    canonicalQuery,
    `host:${signedUrl.host}\n`,
    'host',
    'UNSIGNED-PAYLOAD',
  ].join('\n');
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n');
  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, 's3');
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');
  signedUrl.searchParams.set('X-Amz-Signature', signature);
  return signedUrl.toString();
}

/** @param {string} xml */
function decodeXmlEntities(xml) {
  return xml
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

/**
 * Minimal XML parser for S3 ListObjectsV2 responses.
 * @param {string} xml
 */
export function parseListObjectsV2Xml(xml) {
  /** @type {string[]} */
  const keys = [];
  for (const match of xml.matchAll(/<Key>([^<]+)<\/Key>/g)) {
    keys.push(decodeXmlEntities(match[1]));
  }
  const truncatedMatch = /<IsTruncated>(true|false)<\/IsTruncated>/i.exec(xml);
  const tokenMatch = /<NextContinuationToken>([^<]+)<\/NextContinuationToken>/.exec(xml);
  return {
    keys,
    isTruncated: truncatedMatch?.[1]?.toLowerCase() === 'true',
    nextContinuationToken: tokenMatch ? decodeXmlEntities(tokenMatch[1]) : '',
  };
}

/**
 * Local filesystem artifact storage adapter.
 */
export class LocalArtifactStorage {
  /** @param {string} rootDir */
  constructor(rootDir) {
    /** @type {'local'} */
    this.mode = 'local';
    this.rootDir = rootDir;
    this.configured = Boolean(rootDir);
  }

  /** @param {string} sku @param {string} version @returns {Promise<ReleaseAvailability>} */
  async checkAvailability(sku, version) {
    const inspected = inspectLocalPrivateArtifact(this.rootDir, sku, version);
    return {
      available: inspected.available,
      reason: inspected.reason,
      fileCount: inspected.files.length,
      storage: 'local',
    };
  }

  /** @param {string} sku @param {string} version @returns {Promise<InspectedRelease>} */
  async inspectRelease(sku, version) {
    return inspectLocalPrivateArtifact(this.rootDir, sku, version);
  }
}

/**
 * Remote S3 / Cloudflare R2 / MinIO compatible private artifact storage adapter.
 *
 * Supports both signed release bundles (`release.tar.gz` + `release.tar.gz.sig`, verified with Ed25519
 * before gunzip) and prefixed object trees (`<prefix>/<sku>/<version>/<relPath>` with optional Ed25519
 * `RELEASE_MANIFEST.json` + `RELEASE_MANIFEST.sig`).
 */
export class S3ArtifactStorage {
  /**
   * @param {{
   *   bucket: string,
   *   region: string,
   *   endpoint: string,
   *   prefix: string,
   *   accessKeyId: string,
   *   secretAccessKey: string,
   *   forcePathStyle: boolean,
   *   releasePublicKeyPem?: string,
   *   manifestPublicKeyPem?: string,
   *   layout?: 'auto' | 'bundle' | 'objects',
   *   fetchImpl?: typeof fetch,
   * }} options
   */
  constructor(options) {
    /** @type {'s3'} */
    this.mode = 's3';
    this.bucket = options.bucket;
    this.region = options.region || 'auto';
    this.endpoint = (options.endpoint ?? '').replace(/\/+$/, '');
    this.prefix = (options.prefix ?? '').replace(/^\/+|\/+$/g, '');
    this.accessKeyId = options.accessKeyId;
    this.secretAccessKey = options.secretAccessKey;
    this.forcePathStyle = options.forcePathStyle;
    this.releasePublicKeyPem = options.releasePublicKeyPem ?? options.manifestPublicKeyPem ?? '';
    this.manifestPublicKeyPem = options.manifestPublicKeyPem ?? '';
    this.layout = options.layout ?? 'bundle';
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.configured = Boolean(this.bucket && this.accessKeyId && this.secretAccessKey);
  }

  /** @param {string} [objectKey] @param {Record<string, string>} [query] */
  #buildUrl(objectKey = '', query = {}) {
    const cleanKey = objectKey.replace(/^\/+/, '');
    const base = this.endpoint
      ? new URL(this.endpoint)
      : new URL(this.forcePathStyle
        ? `https://s3.${this.region}.amazonaws.com`
        : `https://${this.bucket}.s3.${this.region}.amazonaws.com`);
    if (this.forcePathStyle) {
      const basePath = this.endpoint ? base.pathname.replace(/\/+$/, '') : '';
      base.pathname = cleanKey ? `${basePath}/${this.bucket}/${cleanKey}` : `${basePath}/${this.bucket}`;
    } else if (this.endpoint) {
      base.hostname = `${this.bucket}.${base.hostname}`;
      base.pathname = cleanKey ? `/${cleanKey}` : '/';
    } else {
      base.pathname = cleanKey ? `/${cleanKey}` : '/';
    }
    for (const [k, v] of Object.entries(query)) {
      base.searchParams.set(k, v);
    }
    return base;
  }

  /** @param {string} sku @param {string} version @param {string} [leaf] */
  #releaseKey(sku, version, leaf = '') {
    const base = this.prefix ? `${this.prefix}/${sku}/${version}` : `${sku}/${version}`;
    return leaf ? `${base}/${leaf}` : `${base}/`;
  }

  /** @param {string} key @param {number} [expiresSeconds] */
  presignObjectUrl(key, expiresSeconds = 300) {
    return presignAwsV4GetUrl({
      url: this.#buildUrl(key),
      region: this.region,
      accessKeyId: this.accessKeyId,
      secretAccessKey: this.secretAccessKey,
      expiresSeconds,
    });
  }

  /** @param {'GET' | 'HEAD'} method @param {URL} url */
  #signedFetch(method, url) {
    const headers = signAwsV4Headers({
      method,
      url,
      region: this.region,
      accessKeyId: this.accessKeyId,
      secretAccessKey: this.secretAccessKey,
    });
    return this.fetchImpl(url.toString(), {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(REMOTE_FETCH_TIMEOUT_MS),
      headers,
    });
  }

  /** @param {string} prefix @param {boolean} allowMissingList */
  async #listKeys(prefix, allowMissingList) {
    /** @type {string[]} */
    const allKeys = [];
    let continuationToken = '';
    while (true) {
      /** @type {Record<string, string>} */
      const query = { 'list-type': '2', prefix };
      if (continuationToken) query['continuation-token'] = continuationToken;
      const url = this.#buildUrl('', query);
      const res = await this.#signedFetch('GET', url);
      if (!res.ok) {
        if (allowMissingList && (res.status === 403 || res.status === 404)) {
          return null;
        }
        throw new ArtifactStorageError(`Remote private storage listing failed (HTTP ${res.status}).`, 503, 'remote_storage_error');
      }
      const xmlBytes = await readResponseBytesWithLimit(
        res,
        MAX_REMOTE_LIST_BYTES,
        502,
        'remote_storage_error',
        'Remote private storage listing exceeds maximum allowed response size.',
      );
      const page = parseListObjectsV2Xml(xmlBytes.toString('utf8'));
      allKeys.push(...page.keys);
      if (allKeys.length > MAX_REMOTE_OBJECT_COUNT + RESERVED_REMOTE_META.size) {
        throw new ArtifactStorageError('Remote private release exceeds maximum allowed file count.', 502, 'remote_artifact_too_large');
      }
      if (!page.isTruncated || !page.nextContinuationToken) break;
      continuationToken = page.nextContinuationToken;
    }
    return allKeys.sort(compareAscii);
  }

  /** @param {string} key @param {number} [maxBytes] */
  async #getObject(key, maxBytes = MAX_REMOTE_TAR_BYTES) {
    const url = this.#buildUrl(key);
    const res = await this.#signedFetch('GET', url);
    if (!res.ok) {
      throw new ArtifactStorageError(`Remote private storage object fetch failed (HTTP ${res.status}).`, 503, 'remote_storage_error');
    }
    const content = await readResponseBytesWithLimit(
      res,
      maxBytes,
      502,
      'remote_artifact_too_large',
      'Remote private artifact exceeds maximum allowed size.',
    );
    const sha256 = sha256Hex(content);
    const expectedMetaSha = (res.headers.get('x-amz-meta-sha256') ?? '').trim().toLowerCase();
    if (expectedMetaSha && expectedMetaSha !== sha256) {
      throw new ArtifactStorageError('Remote private artifact failed SHA-256 integrity check.', 502, 'remote_checksum_mismatch');
    }
    return { content, sha256 };
  }

  /** @param {string} sku @param {string} version @param {boolean} allowMissingList @returns {Promise<InspectedRelease>} */
  async #inspectObjectTree(sku, version, allowMissingList) {
    const releasePrefix = this.#releaseKey(sku, version);
    const keys = await this.#listKeys(releasePrefix, allowMissingList);
    if (!keys || keys.length === 0) {
      return { available: false, reason: `Private release ${sku}@${version} is not present in remote private storage.`, files: [], rootDir: '' };
    }

    /** @type {InspectedReleaseFile[]} */
    const files = [];
    /** @type {Set<string>} */
    const seenPaths = new Set();
    /** @type {Buffer | null} */
    let remoteManifestBytes = null;
    /** @type {Buffer | null} */
    let remoteManifestSig = null;
    let totalBytes = 0;

    for (const key of keys) {
      if (!key.startsWith(releasePrefix)) continue;
      const relPath = key.slice(releasePrefix.length);
      if (!relPath || relPath.endsWith('/')) continue;
      const lower = relPath.toLowerCase();
      if (RESERVED_REMOTE_META.has(lower)) {
        const cap = lower === 'release_manifest.sig' ? MAX_REMOTE_SIG_BYTES : MAX_REMOTE_LIST_BYTES;
        const obj = await this.#getObject(key, cap);
        if (lower === 'release_manifest.json') remoteManifestBytes = obj.content;
        if (lower === 'release_manifest.sig') remoteManifestSig = obj.content;
        continue;
      }
      if (files.length >= MAX_REMOTE_OBJECT_COUNT) {
        throw new ArtifactStorageError('Remote private release exceeds maximum allowed file count.', 502, 'remote_artifact_too_large');
      }
      assertSafeReleaseRelPath(sku, version, relPath, seenPaths);
      const remainingBytes = MAX_REMOTE_TAR_BYTES - totalBytes;
      if (remainingBytes < 0) {
        throw new ArtifactStorageError('Remote private release exceeds maximum total byte limit.', 502, 'remote_artifact_too_large');
      }
      const obj = await this.#getObject(key, remainingBytes);
      totalBytes += obj.content.length;
      files.push({ relPath, bytes: obj.content.length, sha256: obj.sha256, content: obj.content });
    }

    const verifyKeyPem = this.manifestPublicKeyPem || this.releasePublicKeyPem;
    if (verifyKeyPem) {
      if (!remoteManifestBytes || !remoteManifestSig) {
        throw new ArtifactStorageError('Remote release is missing required Ed25519 RELEASE_MANIFEST.json/sig.', 502, 'remote_manifest_missing');
      }
      const sigText = remoteManifestSig.toString('utf8').trim();
      assertValidEd25519Signature(
        remoteManifestBytes,
        sigText,
        verifyKeyPem,
        502,
        'remote_manifest_invalid',
        'Remote release manifest failed Ed25519 signature verification.',
      );
      let manifest;
      try {
        manifest = JSON.parse(remoteManifestBytes.toString('utf8'));
      } catch {
        throw new ArtifactStorageError('Remote release manifest is malformed JSON.', 502, 'remote_manifest_invalid');
      }
      if (!manifest || typeof manifest !== 'object' || manifest.sku !== sku || manifest.version !== version || !manifest.files || typeof manifest.files !== 'object' || Array.isArray(manifest.files)) {
        throw new ArtifactStorageError('Remote release manifest metadata mismatch.', 502, 'remote_manifest_invalid');
      }
      const manifestKeys = Object.keys(manifest.files).sort(compareAscii);
      const fetchedKeys = files.map((f) => f.relPath).sort(compareAscii);
      if (manifestKeys.length !== fetchedKeys.length || manifestKeys.some((k, i) => k !== fetchedKeys[i])) {
        throw new ArtifactStorageError('Remote release file list does not match signed manifest.', 502, 'remote_manifest_invalid');
      }
      for (const file of files) {
        if (manifest.files[file.relPath] !== file.sha256) {
          throw new ArtifactStorageError(`Remote artifact checksum mismatch for ${file.relPath}.`, 502, 'remote_checksum_mismatch');
        }
      }
    }

    if (!files.some((f) => f.relPath === 'SKILL.md')) {
      return { available: false, reason: `Private release ${sku}@${version} is missing SKILL.md in remote storage.`, files: [], rootDir: '' };
    }
    return { available: true, reason: '', files, rootDir: `s3://${this.bucket}/${releasePrefix}` };
  }

  /** @param {string} sku @param {string} version @returns {Promise<ReleaseAvailability>} */
  async checkAvailability(sku, version) {
    assertValidReleaseId(sku, version);
    if (!this.configured) {
      return { available: false, reason: 'Remote S3/R2 private artifact storage credentials are incomplete.', fileCount: 0, storage: 's3' };
    }
    if (this.layout !== 'objects') {
      const archiveUrl = this.#buildUrl(this.#releaseKey(sku, version, 'release.tar.gz'));
      const sigUrl = this.#buildUrl(this.#releaseKey(sku, version, 'release.tar.gz.sig'));
      try {
        const [archiveHead, sigHead] = await Promise.all([
          this.#signedFetch('HEAD', archiveUrl),
          this.#signedFetch('HEAD', sigUrl),
        ]);
        if (archiveHead.ok && sigHead.ok) {
          const metaCount = Number(archiveHead.headers.get('x-amz-meta-file-count') ?? 0);
          return {
            available: true,
            reason: '',
            fileCount: Number.isInteger(metaCount) && metaCount > 0 ? metaCount : 0,
            storage: 's3',
          };
        }
        if (archiveHead.ok && !sigHead.ok) {
          return {
            available: false,
            reason: `Remote private release ${sku}@${version} is missing signed archive signature in object storage.`,
            fileCount: 0,
            storage: 's3',
          };
        }
        if (this.layout === 'bundle') {
          return {
            available: false,
            reason: `Remote private release ${sku}@${version} is missing signed archive objects in object storage.`,
            fileCount: 0,
            storage: 's3',
          };
        }
      } catch {
        if (this.layout === 'bundle') {
          return {
            available: false,
            reason: `Could not reach remote private storage for ${sku}@${version}.`,
            fileCount: 0,
            storage: 's3',
          };
        }
      }
    }
    const inspected = await this.#inspectObjectTree(sku, version, this.layout === 'auto');
    return {
      available: inspected.available,
      reason: inspected.reason,
      fileCount: inspected.files.length,
      storage: 's3',
    };
  }

  /** @param {string} sku @param {string} version @returns {Promise<InspectedRelease>} */
  async inspectRelease(sku, version) {
    assertValidReleaseId(sku, version);
    if (!this.configured) {
      return { available: false, reason: 'Remote S3/R2 private artifact storage credentials are incomplete.', files: [], rootDir: '' };
    }
    if (this.layout !== 'objects') {
      const archiveUrl = this.#buildUrl(this.#releaseKey(sku, version, 'release.tar.gz'));
      const sigUrl = this.#buildUrl(this.#releaseKey(sku, version, 'release.tar.gz.sig'));
      let archiveRes;
      let sigRes;
      try {
        [archiveRes, sigRes] = await Promise.all([
          this.#signedFetch('GET', archiveUrl),
          this.#signedFetch('GET', sigUrl),
        ]);
      } catch {
        throw new ArtifactStorageError(`Could not fetch remote private release ${sku}@${version}.`, 503, 'artifact_unavailable');
      }
      if (archiveRes.ok) {
        if (!sigRes.ok || !this.releasePublicKeyPem) {
          throw new ArtifactStorageError('Remote private release is missing required Ed25519 signature or verification key.', 503, 'artifact_signature_invalid');
        }
        const tarGzBytes = await readResponseBytesWithLimit(
          archiveRes,
          MAX_REMOTE_TAR_BYTES,
          503,
          'artifact_corrupt',
          'Remote private release archive exceeds maximum allowed size.',
        );
        const sigBytesBuf = await readResponseBytesWithLimit(
          sigRes,
          MAX_REMOTE_SIG_BYTES,
          503,
          'artifact_signature_invalid',
          'Remote private release signature exceeds maximum allowed size.',
        );
        const sigText = sigBytesBuf.toString('utf8').trim();
        assertValidEd25519Signature(
          tarGzBytes,
          sigText,
          this.releasePublicKeyPem,
          503,
          'artifact_signature_invalid',
          'Remote private release failed Ed25519 signature verification.',
        );
        const files = extractValidatedTarGz(tarGzBytes, sku, version);
        return {
          available: true,
          reason: '',
          files,
          rootDir: `s3://${this.bucket}/${this.#releaseKey(sku, version)}`,
        };
      }
      if (this.layout === 'bundle') {
        return {
          available: false,
          reason: `Remote private release ${sku}@${version} is not present in object storage.`,
          files: [],
          rootDir: '',
        };
      }
    }
    return this.#inspectObjectTree(sku, version, this.layout === 'auto');
  }
}

/**
 * Build the configured artifact storage adapter (local directory or S3/R2 private bucket).
 * @param {import('../config.mjs').WebConfig} config
 * @param {{ fetchImpl?: typeof fetch }} [options]
 * @returns {ArtifactStorageAdapter}
 */
export function createArtifactStorage(config, options = {}) {
  if (config.privateArtifactsStorage === 's3' && config.privateArtifactsS3) {
    return new S3ArtifactStorage({
      bucket: config.privateArtifactsS3.bucket,
      region: config.privateArtifactsS3.region,
      endpoint: config.privateArtifactsS3.endpoint,
      prefix: config.privateArtifactsS3.prefix,
      accessKeyId: config.privateArtifactsS3.accessKeyId,
      secretAccessKey: config.privateArtifactsS3.secretAccessKey,
      forcePathStyle: config.privateArtifactsS3.forcePathStyle,
      releasePublicKeyPem: config.privateArtifactsS3.manifestPublicKeyPem || config.licensePublicKeyPem,
      manifestPublicKeyPem: config.privateArtifactsS3.manifestPublicKeyPem,
      layout: config.privateArtifactsS3.layout ?? 'bundle',
      fetchImpl: options.fetchImpl,
    });
  }
  return new LocalArtifactStorage(config.privateArtifactsDir);
}
