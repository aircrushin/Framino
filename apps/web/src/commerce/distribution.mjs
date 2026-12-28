// @ts-check
import { createHash, createHmac, createPrivateKey, sign, timingSafeEqual } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import {
  ArtifactStorageError,
  createArtifactStorage,
  extractValidatedTarGz,
  inspectLocalPrivateArtifact,
  SAFE_SKU,
  SAFE_VERSION,
  signAwsV4Headers,
} from './artifact-storage.mjs';
import { findActiveEntitlement, verifyOfflineLicense } from './entitlements.mjs';

/**
 * @typedef {import('../config.mjs').WebConfig} WebConfig
 * @typedef {import('./store.mjs').CommerceStoreAdapter} CommerceStoreAdapter
 * @typedef {import('./store.mjs').OfflineLicenseCertificate} OfflineLicenseCertificate
 * @typedef {import('./artifact-storage.mjs').ArtifactStorageAdapter} ArtifactStorageAdapter
 */

export { extractValidatedTarGz };
export { signAwsV4Headers as signAwsV4Request };

export class DistributionError extends Error {
  /** @param {string} message @param {number} statusCode @param {string} code */
  constructor(message, statusCode, code) {
    super(message);
    this.name = 'DistributionError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

/**
 * Inspect a private release artifact folder on local disk outside the public repo.
 * Preserved as a synchronous export for direct unit tests; delegates to LocalArtifactStorage checks.
 * @param {string} artifactsRoot
 * @param {string} sku
 * @param {string} version
 */
export function inspectPrivateArtifact(artifactsRoot, sku, version) {
  try {
    return inspectLocalPrivateArtifact(artifactsRoot, sku, version);
  } catch (err) {
    if (err instanceof ArtifactStorageError) {
      throw new DistributionError(err.message, err.statusCode, err.code);
    }
    throw err;
  }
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

/**
 * Check whether a private release is available in configured storage (local mounted volume or remote S3/R2).
 * @param {{ config: WebConfig, storage?: ArtifactStorageAdapter, sku: string, version: string, fetchImpl?: typeof fetch }} params
 */
export async function checkPrivateArtifactAvailability({ config, storage, sku, version, fetchImpl = fetch }) {
  const adapter = storage ?? createArtifactStorage(config, { fetchImpl });
  try {
    return await adapter.checkAvailability(sku, version);
  } catch (err) {
    if (err instanceof ArtifactStorageError) {
      throw new DistributionError(err.message, err.statusCode, err.code);
    }
    throw err;
  }
}

/**
 * Issue a short-lived HMAC-signed download grant after confirming active server-side entitlement.
 * @param {{ store: CommerceStoreAdapter, config: WebConfig, storage?: ArtifactStorageAdapter, email: string, sku: string, version: string, nowSec?: number, fetchImpl?: typeof fetch }} params
 */
export async function createSignedDownloadGrant({
  store,
  config,
  storage,
  email,
  sku,
  version,
  nowSec,
  fetchImpl = fetch,
}) {
  if (!SAFE_SKU.test(sku) || !SAFE_VERSION.test(version)) {
    throw new DistributionError('Invalid package or version.', 400, 'invalid_release_id');
  }
  const entitlement = await findActiveEntitlement(store, email, sku, version, config.paymentMode);
  if (!entitlement) {
    throw new DistributionError('No active entitlement found for this version.', 403, 'entitlement_required');
  }
  const adapter = storage ?? createArtifactStorage(config, { fetchImpl });
  let inspected;
  try {
    inspected = await adapter.checkAvailability(sku, version);
  } catch (err) {
    if (err instanceof ArtifactStorageError) {
      throw new DistributionError(err.message, err.statusCode, err.code);
    }
    throw err;
  }
  if (!inspected.available) {
    throw new DistributionError(inspected.reason, 503, 'artifact_unavailable');
  }

  await store.recordAudit('distribution.grant_issued', {
    email: entitlement.buyerEmail,
    sku,
    version,
    licenseId: entitlement.licenseId,
    ttlSeconds: config.downloadTtlSeconds,
    storage: adapter.mode,
  });

  // Compute expiry after async storage and audit operations so short TTL grants do not expire in flight.
  const issuedAtSec = nowSec ?? Math.floor(Date.now() / 1000);
  const exp = issuedAtSec + config.downloadTtlSeconds;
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
 * @param {{ store: CommerceStoreAdapter, config: WebConfig, storage?: ArtifactStorageAdapter, token: string, nowSec?: number, fetchImpl?: typeof fetch }} params
 */
export async function fulfillSignedDownload({
  store,
  config,
  storage,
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
  const buyerEntitlements = await store.listEntitlementsByEmail(payload.email);
  const entitlement = buyerEntitlements.find((ent) => ent.licenseId === payload.licenseId) ?? null;
  const entitlementOrder = entitlement ? await store.getOrder(entitlement.orderId) : null;
  if (
    !entitlement ||
    entitlement.status !== 'active' ||
    entitlement.sku !== payload.sku ||
    !entitlement.entitledVersions.includes(payload.version) ||
    entitlementOrder?.mode !== config.paymentMode
  ) {
    throw new DistributionError('Entitlement is no longer active for this package version.', 403, 'entitlement_revoked');
  }
  const license = await store.getLicense(entitlement.licenseId);
  if (!license) {
    throw new DistributionError('Offline license certificate not found.', 500, 'license_missing');
  }

  const adapter = storage ?? createArtifactStorage(config, { fetchImpl });
  let inspected;
  try {
    inspected = await adapter.inspectRelease(payload.sku, payload.version);
  } catch (err) {
    if (err instanceof ArtifactStorageError) {
      throw new DistributionError(err.message, err.statusCode, err.code);
    }
    throw err;
  }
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

  await store.recordAudit('distribution.downloaded', {
    email: payload.email,
    sku: payload.sku,
    version: payload.version,
    licenseId: license.licenseId,
    bytes: tarGz.length,
    sha256: archiveSha256,
    storage: adapter.mode,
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
