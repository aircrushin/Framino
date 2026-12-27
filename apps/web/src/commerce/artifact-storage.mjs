// @ts-check
/**
 * Pluggable private artifact storage adapter for Launch Kit release delivery.
 *
 * Supports:
 *  - `local`: controlled directory outside the repo (`FRAMINO_PRIVATE_ARTIFACTS_DIR`), with symlink/traversal guards.
 *  - `s3`: S3 / Cloudflare R2 / MinIO compatible private object storage signed with zero-dependency AWS SigV4,
 *          with strict relative-path hygiene, reserved-filename blocking, SHA-256 verification, and optional
 *          Ed25519 release-manifest signature verification.
 *
 * Never logs credentials, access keys, or signed URLs.
 */
import { createHash, createHmac, createPublicKey, verify as cryptoVerify } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

export const SAFE_SKU = /^[a-z0-9][a-z0-9-]{1,40}$/;
export const SAFE_VERSION = /^\d+\.\d+\.\d+$/;
export const GENERATED_NAMES = new Set([
  'checksums.sha256',
  'checksums.sig',
  'framino-license.json',
  'offline_rights.txt',
]);
const RESERVED_REMOTE_META = new Set(['release_manifest.json', 'release_manifest.sig']);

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
 * @typedef {object} ArtifactStorageAdapter
 * @property {'local' | 's3'} mode
 * @property {boolean} configured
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
      !/^[A-Za-z0-9_.@+ -]+$/.test(lower)
      || /[. ]$/.test(lower)
      || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/.test(lower)
    ) {
      throw new ArtifactStorageError('Unsafe or ambiguous archive path.', 400, 'invalid_release_path');
    }
  }
  const lowerPath = relPath.toLowerCase();
  if (seenLowerPaths.has(lowerPath)) {
    throw new ArtifactStorageError('Duplicate or case-colliding archive path.', 400, 'invalid_release_path');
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
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name.startsWith('.') && entry.name !== '.well-known') continue;
      const name = entry.name.toLowerCase();
      if (dir === releaseReal && GENERATED_NAMES.has(name)) {
        throw new ArtifactStorageError('Release contains a reserved generated filename.', 400, 'reserved_release_filename');
      }
      if (!/^[A-Za-z0-9_.@+ -]+$/.test(name) || /[. ]$/.test(name) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/.test(name) || names.has(name)) {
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

/** @param {string} str */
function encodeRfc3986(str) {
  return encodeURIComponent(str).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

/** @param {string} pathname */
function encodeS3Path(pathname) {
  return pathname.split('/').map((seg) => encodeRfc3986(seg)).join('/');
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
 *   payloadHash?: string,
 *   now?: Date,
 * }} params
 */
export function signAwsV4Headers({ method, url, region, accessKeyId, secretAccessKey, payloadHash = sha256Hex(''), now = new Date() }) {
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const host = url.host;
  const canonicalUri = encodeS3Path(url.pathname || '/');
  const sortedParams = [...url.searchParams.entries()]
    .sort(([aKey, aVal], [bKey, bVal]) => aKey.localeCompare(bKey) || aVal.localeCompare(bVal));
  const canonicalQuery = sortedParams
    .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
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
  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n');
  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, 's3');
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
  const sortedParams = [...signedUrl.searchParams.entries()]
    .sort(([aKey, aVal], [bKey, bVal]) => aKey.localeCompare(bKey) || aVal.localeCompare(bVal));
  const canonicalQuery = sortedParams
    .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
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

  /** @param {string} sku @param {string} version @returns {Promise<InspectedRelease>} */
  async inspectRelease(sku, version) {
    return inspectLocalPrivateArtifact(this.rootDir, sku, version);
  }
}

/**
 * Remote S3 / Cloudflare R2 / MinIO compatible private artifact storage adapter.
 * Fetches signed objects under `<prefix>/<sku>/<version>/`, enforces identical path hygiene,
 * validates object SHA-256 metadata and optional Ed25519-signed release manifest, and returns
 * verified file buffers for buyer-specific licensed archive bundling.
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
   *   manifestPublicKeyPem?: string,
   *   fetchImpl?: typeof fetch,
   * }} options
   */
  constructor(options) {
    /** @type {'s3'} */
    this.mode = 's3';
    this.bucket = options.bucket;
    this.region = options.region || 'auto';
    this.endpoint = options.endpoint.replace(/\/+$/, '');
    this.prefix = options.prefix.replace(/^\/+|\/+$/g, '');
    this.accessKeyId = options.accessKeyId;
    this.secretAccessKey = options.secretAccessKey;
    this.forcePathStyle = options.forcePathStyle;
    this.manifestPublicKeyPem = options.manifestPublicKeyPem ?? '';
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.configured = Boolean(this.bucket && this.accessKeyId && this.secretAccessKey);
  }

  /** @param {string} [objectKey] @param {Record<string, string>} [query] */
  #buildUrl(objectKey = '', query = {}) {
    const base = this.endpoint
      ? new URL(this.endpoint)
      : new URL(`https://${this.bucket}.s3.${this.region}.amazonaws.com`);
    const cleanKey = objectKey.replace(/^\/+/, '');
    if (this.endpoint && this.forcePathStyle) {
      const basePath = base.pathname.replace(/\/+$/, '');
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

  /** @param {string} prefix */
  async #listKeys(prefix) {
    /** @type {string[]} */
    const allKeys = [];
    let continuationToken = '';
    while (true) {
      /** @type {Record<string, string>} */
      const query = { 'list-type': '2', prefix };
      if (continuationToken) query['continuation-token'] = continuationToken;
      const url = this.#buildUrl('', query);
      const headers = signAwsV4Headers({
        method: 'GET',
        url,
        region: this.region,
        accessKeyId: this.accessKeyId,
        secretAccessKey: this.secretAccessKey,
      });
      const res = await this.fetchImpl(url.toString(), { method: 'GET', headers });
      if (!res.ok) {
        throw new ArtifactStorageError(`Remote private storage listing failed (HTTP ${res.status}).`, 503, 'remote_storage_error');
      }
      const xml = await res.text();
      const page = parseListObjectsV2Xml(xml);
      allKeys.push(...page.keys);
      if (!page.isTruncated || !page.nextContinuationToken) break;
      continuationToken = page.nextContinuationToken;
    }
    return allKeys.sort((a, b) => a.localeCompare(b));
  }

  /** @param {string} key */
  async #getObject(key) {
    const url = this.#buildUrl(key);
    const headers = signAwsV4Headers({
      method: 'GET',
      url,
      region: this.region,
      accessKeyId: this.accessKeyId,
      secretAccessKey: this.secretAccessKey,
    });
    const res = await this.fetchImpl(url.toString(), { method: 'GET', headers });
    if (!res.ok) {
      throw new ArtifactStorageError(`Remote private storage object fetch failed (HTTP ${res.status}).`, 503, 'remote_storage_error');
    }
    const content = Buffer.from(await res.arrayBuffer());
    const sha256 = sha256Hex(content);
    const expectedMetaSha = (res.headers.get('x-amz-meta-sha256') ?? '').trim().toLowerCase();
    if (expectedMetaSha && expectedMetaSha !== sha256) {
      throw new ArtifactStorageError('Remote private artifact failed SHA-256 integrity check.', 502, 'remote_checksum_mismatch');
    }
    return { content, sha256 };
  }

  /** @param {string} sku @param {string} version @returns {Promise<InspectedRelease>} */
  async inspectRelease(sku, version) {
    assertValidReleaseId(sku, version);
    if (!this.configured) {
      return { available: false, reason: 'Remote S3/R2 private artifact storage credentials are incomplete.', files: [], rootDir: '' };
    }
    const releasePrefix = `${this.prefix ? `${this.prefix}/` : ''}${sku}/${version}/`;
    const keys = await this.#listKeys(releasePrefix);
    if (keys.length === 0) {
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

    for (const key of keys) {
      if (!key.startsWith(releasePrefix)) continue;
      const relPath = key.slice(releasePrefix.length);
      if (!relPath || relPath.endsWith('/')) continue; // skip directory placeholder keys
      const lower = relPath.toLowerCase();
      if (RESERVED_REMOTE_META.has(lower)) {
        const obj = await this.#getObject(key);
        if (lower === 'release_manifest.json') remoteManifestBytes = obj.content;
        if (lower === 'release_manifest.sig') remoteManifestSig = obj.content;
        continue;
      }
      assertSafeReleaseRelPath(sku, version, relPath, seenPaths);
      const obj = await this.#getObject(key);
      files.push({ relPath, bytes: obj.content.length, sha256: obj.sha256, content: obj.content });
    }

    if (this.manifestPublicKeyPem) {
      if (!remoteManifestBytes || !remoteManifestSig) {
        throw new ArtifactStorageError('Remote release is missing required Ed25519 RELEASE_MANIFEST.json/sig.', 502, 'remote_manifest_missing');
      }
      const pubKey = createPublicKey(this.manifestPublicKeyPem);
      const sigValid = cryptoVerify(null, remoteManifestBytes, pubKey, Buffer.from(remoteManifestSig.toString('utf8').trim(), 'base64'));
      if (!sigValid) {
        throw new ArtifactStorageError('Remote release manifest failed Ed25519 signature verification.', 502, 'remote_manifest_invalid');
      }
      const manifest = JSON.parse(remoteManifestBytes.toString('utf8'));
      if (manifest.sku !== sku || manifest.version !== version || !manifest.files || typeof manifest.files !== 'object') {
        throw new ArtifactStorageError('Remote release manifest metadata mismatch.', 502, 'remote_manifest_invalid');
      }
      const manifestKeys = Object.keys(manifest.files).sort();
      const fetchedKeys = files.map((f) => f.relPath).sort();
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
}

/**
 * Build the configured artifact storage adapter (local directory or S3/R2 private bucket).
 * @param {import('../config.mjs').WebConfig} config
 * @param {{ fetchImpl?: typeof fetch }} [options]
 * @returns {ArtifactStorageAdapter}
 */
export function createArtifactStorage(config, options = {}) {
  if (config.artifactsStorage === 's3') {
    return new S3ArtifactStorage({
      bucket: config.artifactsS3Bucket,
      region: config.artifactsS3Region,
      endpoint: config.artifactsS3Endpoint,
      prefix: config.artifactsS3Prefix,
      accessKeyId: config.artifactsS3AccessKeyId,
      secretAccessKey: config.artifactsS3SecretAccessKey,
      forcePathStyle: config.artifactsS3ForcePathStyle,
      manifestPublicKeyPem: config.artifactsManifestPublicKeyPem,
      fetchImpl: options.fetchImpl,
    });
  }
  return new LocalArtifactStorage(config.privateArtifactsDir);
}
