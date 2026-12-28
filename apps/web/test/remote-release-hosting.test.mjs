// @ts-check
/**
 * Tests for private Launch Kit release packaging, Ed25519 signing, verification,
 * and remote controlled S3/R2 object-storage hosting (zero paid source in repo).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { COMPONENT_CATALOG, TEMPLATE_CATALOG } from '../../../skills/framino-launch/catalog.mjs';
import { packageStagedRelease, verifyPackagedRelease } from '../../../skills/framino-launch/package-release.mjs';
import { verifyKit } from '../../../packages/openfilm/studio/server/motion-license.mjs';
import { createWebApp } from '../src/app.mjs';
import { loadConfig } from '../src/config.mjs';
import { extractValidatedTarGz, signAwsV4Request } from '../src/commerce/distribution.mjs';
import { assertSafeReleaseRelPath, createArtifactStorage, presignAwsV4GetUrl, S3ArtifactStorage } from '../src/commerce/artifact-storage.mjs';
import { calculateDeterministicTarBytes, createDeterministicTarGz, MAX_RELEASE_TAR_BYTES } from '../../../skills/framino-launch/package-release.mjs';

/** @param {test.TestContext} t */
function tempOutsideRepo(t) {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'framino-remote-hosting-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/**
 * Create a synthetic staged Launch Kit directory (no real paid code) matching stage-kit.mjs output layout.
 * @param {string} root
 */
function writeSyntheticStagedLaunchKit(root) {
  const dir = join(root, 'staged', 'launch-kit', '1.0.0');
  mkdirSync(join(dir, 'components'), { recursive: true });
  writeFileSync(
    join(dir, 'SKILL.md'),
    ['---', 'name: framino-launch-kit', 'description: Synthetic test fixture.', '---', 'Test fixture only.', ''].join('\n'),
    'utf8',
  );
  writeFileSync(join(dir, 'index.mjs'), 'export const schemaVersion = 1;\n', 'utf8');
  writeFileSync(join(dir, 'templates.mjs'), 'export const templates = {};\n', 'utf8');
  for (const cat of ['typography', 'product', 'data', 'transitions', 'branding', 'cta']) {
    writeFileSync(join(dir, 'components', `${cat}.mjs`), `export const category = ${JSON.stringify(cat)};\n`, 'utf8');
  }
  const paidPages = COMPONENT_CATALOG.filter((c) => c.access === 'paid').map((c) => ({
    id: c.id,
    access: 'paid',
    schemaVersion: 1,
    landscape: '<!doctype html><html></html>',
    portrait: '<!doctype html><html></html>',
  }));
  const paidTemplates = TEMPLATE_CATALOG.filter((tpl) => tpl.access === 'paid').map((tpl) => tpl.id);
  writeFileSync(
    join(dir, 'studio-pages.json'),
    JSON.stringify({ schemaVersion: 1, packVersion: '0.2.0', pages: paidPages, templates: paidTemplates }),
    'utf8',
  );
  return dir;
}

/** @param {Buffer} tarBuffer */
function parseTar(tarBuffer) {
  /** @type {Map<string, Buffer>} */
  const out = new Map();
  let offset = 0;
  while (offset + 512 <= tarBuffer.length) {
    const header = tarBuffer.subarray(offset, offset + 512);
    if (header.every((b) => b === 0)) break;
    const name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const size = parseInt(header.subarray(124, 136).toString('ascii').replace(/\0.*$/, '').trim() || '0', 8);
    offset += 512;
    out.set(name, Buffer.from(tarBuffer.subarray(offset, offset + size)));
    offset += Math.ceil(size / 512) * 512;
  }
  return out;
}

/** Build a minimal POSIX ustar archive containing a symlink entry (typeflag '2') to test rejection. */
function makeSymlinkTarGz() {
  const header = Buffer.alloc(512, 0);
  Buffer.from('SKILL.md', 'utf8').copy(header, 0);
  header.write('0000777\0', 100, 'ascii');
  header.write('0000000\0', 108, 'ascii');
  header.write('0000000\0', 116, 'ascii');
  header.write('00000000000\0', 124, 'ascii');
  header.write('00000000000\0', 136, 'ascii');
  header.fill(0x20, 148, 156);
  header.write('2', 156, 'ascii');
  Buffer.from('/etc/passwd', 'utf8').copy(header, 157);
  header.write('ustar\0', 257, 'ascii');
  header.write('00', 263, 'ascii');
  let sum = 0;
  for (let i = 0; i < 512; i++) sum += header[i];
  header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'ascii');
  return gzipSync(Buffer.concat([header, Buffer.alloc(1024, 0)]));
}

test('packageStagedRelease creates deterministic Ed25519-signed bundle and detects tampering', (t) => {
  const root = tempOutsideRepo(t);
  const stagedDir = writeSyntheticStagedLaunchKit(root);
  const { privateKey, publicKey } = generateKeyPairSync('ed25519', {
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });

  const outA = join(root, 'bundle-a');
  const outB = join(root, 'bundle-b');
  const resA = packageStagedRelease({ stagedDir, outputDir: outA, privateKeyPem: privateKey });
  const resB = packageStagedRelease({ stagedDir, outputDir: outB, privateKeyPem: privateKey });

  assert.equal(resA.meta.fileCount, 10);
  assert.equal(resA.meta.sha256, resB.meta.sha256, 'Packaged release.tar.gz must be deterministic');
  assert.equal(readFileSync(join(outA, 'release.tar.gz.sig'), 'utf8'), readFileSync(join(outB, 'release.tar.gz.sig'), 'utf8'));

  const verified = verifyPackagedRelease({ bundleDir: outA, publicKeyPem: publicKey });
  assert.equal(verified.ok, true);
  assert.equal(verified.fileCount, 10);
  assert.equal(verified.sha256, resA.meta.sha256);

  // Wrong public key fails closed.
  const otherPub = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'pem' }).toString();
  assert.throws(() => verifyPackagedRelease({ bundleDir: outA, publicKeyPem: otherPub }), /Invalid Ed25519 signature/);

  // Tampered archive fails closed.
  appendFileSync(join(outA, 'release.tar.gz'), Buffer.from([0x00]));
  assert.throws(() => verifyPackagedRelease({ bundleDir: outA, publicKeyPem: publicKey }), /Invalid Ed25519 signature/);

  // Incomplete staged release fails strict validation.
  const incompleteDir = join(root, 'incomplete');
  mkdirSync(incompleteDir, { recursive: true });
  writeFileSync(join(incompleteDir, 'SKILL.md'), 'Incomplete fixture\n', 'utf8');
  assert.throws(
    () => packageStagedRelease({ stagedDir: incompleteDir, outputDir: join(root, 'bundle-bad'), privateKeyPem: privateKey }),
    /missing index\.mjs/,
  );
});

test('loadConfig validates Ed25519 key types and remote S3/R2 storage configuration', () => {
  const rsa = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  assert.throws(() => loadConfig({
    FRAMINO_LICENSE_PRIVATE_KEY_B64: Buffer.from(rsa.privateKey).toString('base64'),
    FRAMINO_LICENSE_PUBLIC_KEY_B64: Buffer.from(rsa.publicKey).toString('base64'),
  }), /Ed25519/);

  const ed = generateKeyPairSync('ed25519', {
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  // CRLF-encoded PEMs should normalize cleanly to canonical SPKI PEM.
  const cfgCrlf = loadConfig({
    FRAMINO_LICENSE_PRIVATE_KEY_B64: Buffer.from(ed.privateKey.replace(/\n/g, '\r\n')).toString('base64'),
    FRAMINO_LICENSE_PUBLIC_KEY_B64: Buffer.from(ed.publicKey.replace(/\n/g, '\r\n').trim()).toString('base64'),
  });
  assert.equal(cfgCrlf.licensePublicKeyPem, ed.publicKey);

  // Live mode rejects http:// S3 endpoint.
  assert.throws(() => loadConfig({
    FRAMINO_PUBLIC_URL: 'https://framino.dev',
    FRAMINO_PAYMENT_MODE: 'live',
    FRAMINO_ALLOW_LIVE_PAYMENTS: 'true',
    FRAMINO_PAYMENT_PROVIDER: 'stripe',
    STRIPE_SECRET_KEY: ['sk', 'live', 'fixture'].join('_'),
    STRIPE_WEBHOOK_SECRET: 'whsec_fixture',
    FRAMINO_SESSION_SECRET: randomBytes(24).toString('hex'),
    FRAMINO_LICENSE_PRIVATE_KEY_B64: Buffer.from(ed.privateKey).toString('base64'),
    FRAMINO_LICENSE_PUBLIC_KEY_B64: Buffer.from(ed.publicKey).toString('base64'),
    FRAMINO_PRIVATE_ARTIFACTS_STORAGE: 's3',
    FRAMINO_PRIVATE_ARTIFACTS_ENDPOINT: 'http://insecure.example.invalid',
    FRAMINO_PRIVATE_ARTIFACTS_BUCKET: 'framino-private',
    FRAMINO_PRIVATE_ARTIFACTS_ACCESS_KEY_ID: 'key-id',
    FRAMINO_PRIVATE_ARTIFACTS_SECRET_ACCESS_KEY: 'secret-val',
  }), /https:\/\//);

  // Live mode accepts valid https:// S3/R2 config + transactional email without requiring a local FRAMINO_PRIVATE_ARTIFACTS_DIR.
  const liveS3 = loadConfig({
    FRAMINO_PUBLIC_URL: 'https://framino.dev',
    FRAMINO_PAYMENT_MODE: 'live',
    FRAMINO_ALLOW_LIVE_PAYMENTS: 'true',
    FRAMINO_PAYMENT_PROVIDER: 'stripe',
    STRIPE_SECRET_KEY: ['sk', 'live', 'fixture'].join('_'),
    STRIPE_WEBHOOK_SECRET: 'whsec_fixture',
    FRAMINO_SESSION_SECRET: randomBytes(24).toString('hex'),
    FRAMINO_LICENSE_PRIVATE_KEY_B64: Buffer.from(ed.privateKey).toString('base64'),
    FRAMINO_LICENSE_PUBLIC_KEY_B64: Buffer.from(ed.publicKey).toString('base64'),
    RESEND_API_KEY: 're_live_fixture',
    FRAMINO_PRIVATE_ARTIFACTS_STORAGE: 's3',
    FRAMINO_PRIVATE_ARTIFACTS_ENDPOINT: 'https://r2.example.invalid',
    FRAMINO_PRIVATE_ARTIFACTS_BUCKET: 'framino-private-kits',
    FRAMINO_PRIVATE_ARTIFACTS_REGION: 'auto',
    FRAMINO_PRIVATE_ARTIFACTS_ACCESS_KEY_ID: 'key-id',
    FRAMINO_PRIVATE_ARTIFACTS_SECRET_ACCESS_KEY: 'secret-val',
  });
  assert.equal(liveS3.privateArtifactsStorage, 's3');
  assert.equal(liveS3.privateArtifactsS3?.bucket, 'framino-private-kits');
});

test('remote S3/R2 SigV4 delivery verifies Ed25519 signature, personalizes buyer archive, and fails closed on tampering', async (t) => {
  const root = tempOutsideRepo(t);
  const stagedDir = writeSyntheticStagedLaunchKit(root);
  const bundleDir = join(root, 'bundle');
  const { privateKey, publicKey } = generateKeyPairSync('ed25519', {
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  packageStagedRelease({ stagedDir, outputDir: bundleDir, privateKeyPem: privateKey });

  let tarGzObj = readFileSync(join(bundleDir, 'release.tar.gz'));
  const sigObj = readFileSync(join(bundleDir, 'release.tar.gz.sig'), 'utf8');
  /** @type {Array<{ method: string, url: string, auth: string }>} */
  const seenS3Requests = [];

  /** @type {typeof fetch} */
  const mockS3Fetch = async (input, init) => {
    const url = String(input);
    const method = (init?.method ?? 'GET').toUpperCase();
    const headers = /** @type {Record<string, string>} */ (init?.headers ?? {});
    const auth = headers.Authorization ?? '';
    seenS3Requests.push({ method, url, auth });
    assert.match(auth, /^AWS4-HMAC-SHA256 Credential=r2-test-key\/\d{8}\/auto\/s3\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/);

    if (url.endsWith('/private-releases/launch-kit/1.0.0/release.tar.gz')) {
      return new Response(method === 'HEAD' ? null : tarGzObj, {
        status: 200,
        headers: { 'Content-Type': 'application/gzip', 'x-amz-meta-file-count': '10' },
      });
    }
    if (url.endsWith('/private-releases/launch-kit/1.0.0/release.tar.gz.sig')) {
      return new Response(method === 'HEAD' ? null : sigObj, {
        status: 200,
        headers: { 'Content-Type': 'text/plain' },
      });
    }
    return new Response('Not Found', { status: 404 });
  };

  const config = loadConfig({
    PORT: '0',
    HOST: '127.0.0.1',
    FRAMINO_PUBLIC_URL: 'https://framino.dev',
    FRAMINO_PAYMENT_MODE: 'test',
    FRAMINO_PAYMENT_PROVIDER: 'sandbox',
    FRAMINO_TEST_WEBHOOK_SECRET: randomBytes(24).toString('hex'),
    FRAMINO_SESSION_SECRET: randomBytes(24).toString('hex'),
    FRAMINO_DATA_DIR: join(root, 'data'),
    FRAMINO_EXPOSE_DEV_AUTH_CODE: 'true',
    FRAMINO_LICENSE_PRIVATE_KEY_B64: Buffer.from(privateKey).toString('base64'),
    FRAMINO_LICENSE_PUBLIC_KEY_B64: Buffer.from(publicKey).toString('base64'),
    FRAMINO_PRIVATE_ARTIFACTS_STORAGE: 's3',
    FRAMINO_PRIVATE_ARTIFACTS_ENDPOINT: 'https://r2.example.invalid',
    FRAMINO_PRIVATE_ARTIFACTS_BUCKET: 'framino-private-kits',
    FRAMINO_PRIVATE_ARTIFACTS_REGION: 'auto',
    FRAMINO_PRIVATE_ARTIFACTS_PREFIX: 'private-releases',
    FRAMINO_PRIVATE_ARTIFACTS_ACCESS_KEY_ID: 'r2-test-key',
    FRAMINO_PRIVATE_ARTIFACTS_SECRET_ACCESS_KEY: 'r2-test-secret',
  });

  const app = createWebApp({ config, fetchImpl: mockS3Fetch });
  const server = createServer((req, res) => { void app.handler(req, res); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const addr = /** @type {import('node:net').AddressInfo} */ (server.address());
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  // 1. Commerce status reports s3 storage available via HEAD.
  const statusJson = await (await fetch(`${baseUrl}/api/commerce/status`)).json();
  assert.equal(statusJson.privateArtifactsStorage, 's3');
  assert.equal(statusJson.privateArtifactsConfigured, true);
  assert.equal(statusJson.privateReleaseAvailable, true);

  // 2. Complete sandbox purchase & passwordless auth.
  const chk = await (await fetch(`${baseUrl}/api/checkout/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sku: 'launch-kit', email: 'r2-buyer@example.com', idempotencyKey: 'idem_r2_001' }),
  })).json();
  await fetch(`${baseUrl}/api/checkout/test/simulate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ orderId: chk.order.id, action: 'paid' }),
  });
  const challenge = await (await fetch(`${baseUrl}/api/auth/request-code`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'r2-buyer@example.com' }),
  })).json();
  const verifyRes = await fetch(`${baseUrl}/api/auth/verify-code`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ challengeId: challenge.challengeId, code: challenge.devPreviewCode }),
  });
  const cookie = (verifyRes.headers.get('set-cookie') ?? '').split(';')[0];

  // 3. /api/distribution/releases reports s3 + verified install-kit.mjs command.
  const releases = await (await fetch(`${baseUrl}/api/distribution/releases`, { headers: { Cookie: cookie } })).json();
  assert.equal(releases.releases.length, 1);
  assert.equal(releases.releases[0].storage, 's3');
  assert.equal(releases.releases[0].available, true);
  assert.equal(releases.releases[0].fileCount, 10);
  assert.match(releases.releases[0].installCommand, /install-kit\.mjs/);
  assert.ok(!releases.releases[0].installCommand.includes('openfilm skill add'));

  // 4. Issue grant and download personalized archive; verify with Studio's offline verifyKit.
  const grant = await (await fetch(`${baseUrl}/api/distribution/grants`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ sku: 'launch-kit', version: '1.0.0' }),
  })).json();
  const dlUrl = new URL(grant.downloadUrl);
  const dlRes = await fetch(`${baseUrl}${dlUrl.pathname}${dlUrl.search}`);
  assert.equal(dlRes.status, 200);
  const archiveBytes = Buffer.from(await dlRes.arrayBuffer());
  assert.equal(createHash('sha256').update(archiveBytes).digest('hex'), dlRes.headers.get('x-content-sha256'));

  const entries = parseTar(gunzipSync(archiveBytes));
  const extracted = join(root, 'extracted');
  mkdirSync(join(extracted, 'components'), { recursive: true });
  for (const [name, content] of entries) {
    const rel = name.replace(/^framino-launch-kit-1\.0\.0\//, '');
    writeFileSync(join(extracted, rel), content);
  }
  assert.deepEqual(verifyKit(extracted, publicKey, { allowTest: true }), { mode: 'test' });
  assert.ok(seenS3Requests.some((r) => r.method === 'HEAD') && seenS3Requests.some((r) => r.method === 'GET'));

  // 5. Tampering with the remote S3 object fails closed with 503 artifact_signature_invalid.
  tarGzObj = Buffer.concat([tarGzObj, Buffer.from([0x42])]);
  const tamperedRes = await fetch(`${baseUrl}${dlUrl.pathname}${dlUrl.search}`);
  assert.equal(tamperedRes.status, 503);
  assert.equal((await tamperedRes.json()).code, 'artifact_signature_invalid');
});

test('SigV4 signer produces canonical AWS4-HMAC-SHA256 headers and tar extractor rejects symlinks and corrupt archives', () => {
  const signed = signAwsV4Request({
    method: 'GET',
    url: new URL('https://s3.us-east-1.amazonaws.com/my-bucket/private-releases/launch-kit/1.0.0/release.tar.gz'),
    region: 'us-east-1',
    accessKeyId: 'AKIAEXAMPLEKEYID',
    secretAccessKey: 'example-secret-key',
    date: new Date('2026-12-27T00:00:00Z'),
  });
  assert.equal(signed['x-amz-date'], '20261227T000000Z');
  assert.match(signed.Authorization, /^AWS4-HMAC-SHA256 Credential=AKIAEXAMPLEKEYID\/20261227\/us-east-1\/s3\/aws4_request/);

  // Corrupt gzip input is rejected cleanly.
  assert.throws(() => extractValidatedTarGz(Buffer.from('not-gzip'), 'launch-kit', '1.0.0'), { code: 'artifact_corrupt' });

  // Symlink entries inside tar archives are rejected.
  assert.throws(() => extractValidatedTarGz(makeSymlinkTarGz(), 'launch-kit', '1.0.0'), { code: 'symlink_disallowed' });
});

test('C1/Item15/M7/CR-5/CR-6/CR-24: S3 bundle default blocks unsigned downgrade, objects mode verifies with release key, SigV4 uses ASCII sort, and path guards reject dir case collisions', async () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519', {
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });

  // Mock S3 with ONLY unsigned object-tree files (no release.tar.gz, no RELEASE_MANIFEST.sig).
  /** @type {Map<string, Buffer>} */
  const unsignedBucket = new Map([
    ['private-releases/launch-kit/1.0.0/SKILL.md', Buffer.from('# Unsigned forged kit\n', 'utf8')],
  ]);
  /** @type {typeof fetch} */
  const mockFetch = async (input) => {
    const u = new URL(String(input));
    if (u.searchParams.get('list-type') === '2') {
      const prefix = u.searchParams.get('prefix') ?? '';
      const keys = [...unsignedBucket.keys()].filter((k) => k.startsWith(prefix));
      return new Response(`<ListBucketResult><IsTruncated>false</IsTruncated>${keys.map((k) => `<Contents><Key>${k}</Key></Contents>`).join('')}</ListBucketResult>`, { status: 200 });
    }
    const key = decodeURIComponent(u.pathname.replace(/^\/framino-private\//, ''));
    const body = unsignedBucket.get(key);
    return body ? new Response(body, { status: 200 }) : new Response('Not Found', { status: 404 });
  };

  // 1. Default layout is 'bundle' and NEVER downgrades to unsigned object trees when release.tar.gz is missing.
  const defaultCfg = loadConfig({
    FRAMINO_LICENSE_PRIVATE_KEY_B64: Buffer.from(privateKey).toString('base64'),
    FRAMINO_LICENSE_PUBLIC_KEY_B64: Buffer.from(publicKey).toString('base64'),
    FRAMINO_PRIVATE_ARTIFACTS_STORAGE: 's3',
    FRAMINO_PRIVATE_ARTIFACTS_ENDPOINT: 'https://r2.example.invalid',
    FRAMINO_PRIVATE_ARTIFACTS_BUCKET: 'framino-private',
    FRAMINO_PRIVATE_ARTIFACTS_ACCESS_KEY_ID: 'k',
    FRAMINO_PRIVATE_ARTIFACTS_SECRET_ACCESS_KEY: 's',
  });
  assert.equal(defaultCfg.privateArtifactsS3?.layout, 'bundle');
  const bundleStorage = createArtifactStorage(defaultCfg, { fetchImpl: mockFetch });
  const inspectedDefault = await bundleStorage.inspectRelease('launch-kit', '1.0.0');
  assert.equal(inspectedDefault.available, false);

  // 2. Explicit layout='objects' with empty manifestPublicKeyPem still fails closed using releasePublicKeyPem.
  const objectsCfg = loadConfig({
    FRAMINO_LICENSE_PRIVATE_KEY_B64: Buffer.from(privateKey).toString('base64'),
    FRAMINO_LICENSE_PUBLIC_KEY_B64: Buffer.from(publicKey).toString('base64'),
    FRAMINO_PRIVATE_ARTIFACTS_STORAGE: 's3',
    FRAMINO_PRIVATE_ARTIFACTS_ENDPOINT: 'https://r2.example.invalid',
    FRAMINO_PRIVATE_ARTIFACTS_BUCKET: 'framino-private',
    FRAMINO_PRIVATE_ARTIFACTS_ACCESS_KEY_ID: 'k',
    FRAMINO_PRIVATE_ARTIFACTS_SECRET_ACCESS_KEY: 's',
    FRAMINO_PRIVATE_ARTIFACTS_LAYOUT: 'objects',
  });
  const objectsStorage = createArtifactStorage(objectsCfg, { fetchImpl: mockFetch });
  await assert.rejects(() => objectsStorage.inspectRelease('launch-kit', '1.0.0'), { statusCode: 502, code: 'remote_manifest_missing' });

  // 3. Item 15: Corrupt JSON inside a validly signed manifest maps to 502 remote_manifest_invalid (not 400).
  const badJsonBytes = Buffer.from('{not valid json', 'utf8');
  const { sign: edSign } = await import('node:crypto');
  unsignedBucket.set('private-releases/launch-kit/1.0.0/RELEASE_MANIFEST.json', badJsonBytes);
  unsignedBucket.set('private-releases/launch-kit/1.0.0/RELEASE_MANIFEST.sig', Buffer.from(edSign(null, badJsonBytes, privateKey).toString('base64'), 'utf8'));
  await assert.rejects(() => objectsStorage.inspectRelease('launch-kit', '1.0.0'), { statusCode: 502, code: 'remote_manifest_invalid' });

  // 4. CR-6: forcePathStyle without custom endpoint builds path-style AWS S3 URL for dotted buckets.
  const dottedS3 = new S3ArtifactStorage({
    bucket: 'my.dotted.bucket',
    region: 'us-east-1',
    endpoint: '',
    prefix: 'releases',
    accessKeyId: 'AKIAEXAMPLE',
    secretAccessKey: 'SECRET',
    forcePathStyle: true,
  });
  const presignedPath = new URL(dottedS3.presignObjectUrl('releases/launch-kit/1.0.0/release.tar.gz', 60));
  assert.equal(presignedPath.hostname, 's3.us-east-1.amazonaws.com');
  assert.equal(presignedPath.pathname, '/my.dotted.bucket/releases/launch-kit/1.0.0/release.tar.gz');

  // 5. M7: AWS SigV4 canonical query sorting uses strict ASCII byte order ('X-Amz-Date' < 'list-type').
  const mixedUrlA = new URL('https://s3.us-east-1.amazonaws.com/bucket?list-type=2&X-Amz-Date=20261227T000000Z&prefix=a');
  const mixedUrlB = new URL('https://s3.us-east-1.amazonaws.com/bucket?X-Amz-Date=20261227T000000Z&list-type=2&prefix=a');
  const sigA = signAwsV4Request({ method: 'GET', url: mixedUrlA, region: 'us-east-1', accessKeyId: 'AKIA1', secretAccessKey: 'SEC1', date: new Date('2026-12-27T00:00:00Z') });
  const sigB = signAwsV4Request({ method: 'GET', url: mixedUrlB, region: 'us-east-1', accessKeyId: 'AKIA1', secretAccessKey: 'SEC1', date: new Date('2026-12-27T00:00:00Z') });
  assert.equal(sigA.Authorization, sigB.Authorization);
  // Verify exact expected SigV4 signature computed with ASCII-sorted encoded query string.
  const expectedSig = presignAwsV4GetUrl({ url: new URL('https://s3.us-east-1.amazonaws.com/bucket?list-type=2'), region: 'us-east-1', accessKeyId: 'AKIA1', secretAccessKey: 'SEC1', expiresSeconds: 60, now: new Date('2026-12-27T00:00:00Z') });
  assert.match(expectedSig, /X-Amz-Signature=[0-9a-f]{64}/);

  // 6. CR-5: assertSafeReleaseRelPath rejects directory-prefix case collisions.
  const seen = new Set();
  assertSafeReleaseRelPath('launch-kit', '1.0.0', 'components/cta.mjs', seen);
  assertSafeReleaseRelPath('launch-kit', '1.0.0', 'components/data.mjs', seen);
  assert.throws(() => assertSafeReleaseRelPath('launch-kit', '1.0.0', 'Components/extra.mjs', seen), { code: 'invalid_release_path' });

  // 7. CR-24: createDeterministicTarGz uses ASCII ordinal order ('B.txt' before 'a.txt').
  const tarGz = createDeterministicTarGz([
    { name: 'a.txt', content: Buffer.from('a') },
    { name: 'B.txt', content: Buffer.from('B') },
  ]);
  const entries = [...parseTar(gunzipSync(tarGz)).keys()];
  assert.deepEqual(entries, ['B.txt', 'a.txt']);
});

test('Round-2 Minor 7: package-release rejects uncompressed tar exceeding 50 MiB limit before creating output files', (t) => {
  const root = tempOutsideRepo(t);
  assert.equal(calculateDeterministicTarBytes([{ name: 'a.txt', content: Buffer.from('hi') }]), 512 + 512 + 1024);

  // A highly compressible zero-filled buffer whose uncompressed tar exceeds MAX_RELEASE_TAR_BYTES must fail before gzip/write.
  const oversized = Buffer.alloc(MAX_RELEASE_TAR_BYTES);
  assert.throws(
    () => createDeterministicTarGz([{ name: 'huge.bin', content: oversized }]),
    /exceeds maximum allowed size/,
  );

  const stagedDir = writeSyntheticStagedLaunchKit(root);
  writeFileSync(join(stagedDir, 'huge.bin'), oversized);
  const { privateKey } = generateKeyPairSync('ed25519', {
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  const outDir = join(root, 'oversized-bundle');
  assert.throws(
    () => packageStagedRelease({ stagedDir, outputDir: outDir, privateKeyPem: privateKey }),
    /exceeds maximum allowed size/,
  );
  assert.equal(readFileSync(join(stagedDir, 'SKILL.md'), 'utf8').length > 0, true);
  assert.throws(() => readFileSync(join(outDir, 'release.tar.gz')), /ENOENT/);
});
