// @ts-check
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, verify } from 'node:crypto';
import { verifyKit } from '../../../packages/openfilm/studio/server/motion-license.mjs';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { loadConfig } from '../src/config.mjs';
import { createWebApp } from '../src/app.mjs';
import { verifyOfflineLicense } from '../src/commerce/entitlements.mjs';

/**
 * Minimal POSIX USTAR reader for verifying downloaded .tar.gz archives without shelling out.
 * @param {Buffer} tarBuffer
 * @returns {Map<string, Buffer>}
 */
function parseTarEntries(tarBuffer) {
  /** @type {Map<string, Buffer>} */
  const files = new Map();
  let offset = 0;
  while (offset + 512 <= tarBuffer.length) {
    const header = tarBuffer.subarray(offset, offset + 512);
    if (header.every((b) => b === 0)) break;
    const name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const prefix = header.subarray(345, 500).toString('utf8').replace(/\0.*$/, '');
    const fullName = prefix ? `${prefix}/${name}` : name;
    const sizeOctal = header.subarray(124, 136).toString('utf8').replace(/\0.*$/, '').trim();
    const size = parseInt(sizeOctal || '0', 8);
    offset += 512;
    const content = Buffer.from(tarBuffer.subarray(offset, offset + size));
    files.set(fullName, content);
    offset += Math.ceil(size / 512) * 512;
  }
  return files;
}

test('end-to-end buyer journey: UTM landing -> test checkout -> signed webhook -> auth -> signed .tar.gz download -> offline license check', async () => {
  const rootDir = mkdtempSync(join(tmpdir(), 'framino-e2e-'));
  const dataDir = join(rootDir, 'data');
  const artifactsDir = join(rootDir, 'private-releases');
  const kitDir = join(artifactsDir, 'launch-kit', '1.0.0');
  mkdirSync(join(kitDir, 'templates'), { recursive: true });
  writeFileSync(join(kitDir, 'SKILL.md'), '# Framino Launch Kit v1.0.0\nOffline installable skill package.\n', 'utf8');
  writeFileSync(join(kitDir, 'templates', 'product-launch.json'), JSON.stringify({ id: 'product-launch', scenes: 6 }, null, 2) + '\n', 'utf8');

  const config = loadConfig({
    PORT: '0',
    HOST: '127.0.0.1',
    FRAMINO_PUBLIC_URL: 'https://framino.dev',
    FRAMINO_PAYMENT_MODE: 'test',
    FRAMINO_PAYMENT_PROVIDER: 'sandbox',
    FRAMINO_TEST_WEBHOOK_SECRET: randomBytes(24).toString('hex'),
    FRAMINO_SESSION_SECRET: randomBytes(24).toString('hex'),
    FRAMINO_DATA_DIR: dataDir,
    FRAMINO_PRIVATE_ARTIFACTS_DIR: artifactsDir,
    FRAMINO_EXPOSE_DEV_AUTH_CODE: 'true',
  });
  const app = createWebApp({ config });
  const server = createServer((req, res) => {
    void app.handler(req, res);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = /** @type {import('node:net').AddressInfo} */ (server.address());
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // 1. Track UTM landing + pricing view + checkout start via analytics API
    const utm = { utm_source: 'producthunt', utm_medium: 'launch', utm_campaign: 'framino_2_launch_kit' };
    for (const evt of [
      { event: 'utm_landing', path: '/', label: 'producthunt', utm },
      { event: 'page_view', path: '/', utm },
      { event: 'pricing_view', path: '/pricing', utm },
      { event: 'checkout_start', path: '/pricing', label: 'launch-kit', utm },
    ]) {
      const res = await fetch(`${baseUrl}/api/analytics/event`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...evt, sessionId: 'sess_e2e_visitor' }),
      });
      assert.equal(res.status, 202);
    }

    // 2. Start checkout session for Launch Kit ($29)
    const chkRes = await fetch(`${baseUrl}/api/checkout/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sku: 'launch-kit', email: 'maker@studio.dev', idempotencyKey: 'idem_e2e_001' }),
    });
    assert.equal(chkRes.status, 201);
    const chk = await chkRes.json();
    assert.match(chk.checkoutUrl, /\/checkout\/test\?session_id=/);

    // 3. Render test checkout page and confirm bad signature is rejected
    const chkUrl = new URL(chk.checkoutUrl);
    const testPageRes = await fetch(`${baseUrl}${chkUrl.pathname}${chkUrl.search}`);
    assert.equal(testPageRes.status, 200);
    assert.match(await testPageRes.text(), /Sandbox checkout verification/i);

    const badSim = await fetch(`${baseUrl}/api/checkout/test/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId: chk.order.id, action: 'bad_signature' }),
    });
    assert.equal(badSim.status, 401);

    // 4. Complete signed webhook payment
    const paidSim = await fetch(`${baseUrl}/api/checkout/test/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId: chk.order.id, action: 'paid' }),
    });
    assert.equal(paidSim.status, 200);
    const paid = await paidSim.json();
    assert.equal(paid.order.status, 'paid');
    assert.equal(paid.entitlement.status, 'active');

    // 5. Passwordless login on /account
    const challenge = await (await fetch(`${baseUrl}/api/auth/request-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'maker@studio.dev' }),
    })).json();
    const verifyRes = await fetch(`${baseUrl}/api/auth/verify-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ challengeId: challenge.challengeId, code: challenge.devPreviewCode }),
    });
    assert.equal(verifyRes.status, 200);
    const cookie = (verifyRes.headers.get('set-cookie') ?? '').split(';')[0];

    // 6. Inspect /account SSR page and public Ed25519 key
    const accountHtml = await (await fetch(`${baseUrl}/account`, { headers: { Cookie: cookie } })).text();
    assert.ok(accountHtml.includes('maker@studio.dev'));
    assert.ok(accountHtml.includes(paid.entitlement.licenseId));
    assert.ok(accountHtml.includes('Download private package (.tar.gz)'));

    const pubKeyRes = await (await fetch(`${baseUrl}/api/license/public-key`)).json();
    assert.equal(pubKeyRes.algorithm, 'Ed25519');

    // 7. Download standalone license JSON and verify offline signature
    const licRes = await fetch(`${baseUrl}/api/account/licenses/${paid.entitlement.licenseId}`, {
      headers: { Cookie: cookie },
    });
    assert.equal(licRes.status, 200);
    const licJson = await licRes.json();
    assert.equal(verifyOfflineLicense(licJson, pubKeyRes.publicKeyPem).valid, true);
    assert.match(licJson.offlineRights, /Perpetual offline rights/i);
    assert.match(licJson.offlineRights, /Commercial video output permitted/i);

    // 8. List private releases, issue signed short-lived download grant, and download .tar.gz
    const releasesRes = await (await fetch(`${baseUrl}/api/distribution/releases`, { headers: { Cookie: cookie } })).json();
    assert.equal(releasesRes.releases.length, 1);
    assert.equal(releasesRes.releases[0].available, true);
    assert.equal(releasesRes.releases[0].fileCount, 2);

    const grant = await (await fetch(`${baseUrl}/api/distribution/grants`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ sku: 'launch-kit', version: '1.0.0' }),
    })).json();
    assert.equal(grant.sku, 'launch-kit');
    assert.equal(grant.version, '1.0.0');

    const dlUrl = new URL(grant.downloadUrl);
    const dlRes = await fetch(`${baseUrl}${dlUrl.pathname}${dlUrl.search}`);
    assert.equal(dlRes.status, 200);
    assert.equal(dlRes.headers.get('content-type'), 'application/gzip');
    const archiveBytes = Buffer.from(await dlRes.arrayBuffer());
    const computedSha = createHash('sha256').update(archiveBytes).digest('hex');
    assert.equal(dlRes.headers.get('x-content-sha256'), computedSha);

    // 9. Verify archive contents, CHECKSUMS.sha256, OFFLINE_RIGHTS.txt, and embedded Ed25519 license
    const tarBytes = gunzipSync(archiveBytes);
    const entries = parseTarEntries(tarBytes);
    const rootPrefix = 'framino-launch-kit-1.0.0';
    assert.ok(entries.has(`${rootPrefix}/SKILL.md`));
    assert.ok(entries.has(`${rootPrefix}/templates/product-launch.json`));
    assert.ok(entries.has(`${rootPrefix}/CHECKSUMS.sha256`));
    assert.ok(entries.has(`${rootPrefix}/framino-license.json`));
    assert.ok(entries.has(`${rootPrefix}/OFFLINE_RIGHTS.txt`));

    const checksums = entries.get(`${rootPrefix}/CHECKSUMS.sha256`);
    const signature = entries.get(`${rootPrefix}/CHECKSUMS.sig`);
    assert.ok(checksums && signature);
    assert.ok(verify(null, checksums, pubKeyRes.publicKeyPem, Buffer.from(signature.toString(), 'base64')));
    const checksumLines = checksums.toString().trimEnd().split('\n');
    assert.equal(checksumLines.length, entries.size - 2);
    for (const line of checksumLines) {
      const [expectedHash, relPath] = line.split(/\s{2}/);
      const raw = entries.get(`${rootPrefix}/${relPath}`);
      assert.ok(raw, `archive missing ${relPath}`);
      assert.equal(createHash('sha256').update(raw).digest('hex'), expectedHash);
    }
    const embeddedLicense = JSON.parse(entries.get(`${rootPrefix}/framino-license.json`)?.toString('utf8') ?? '{}');
    assert.equal(embeddedLicense.licenseId, paid.entitlement.licenseId);
    assert.equal(verifyOfflineLicense(embeddedLicense, pubKeyRes.publicKeyPem).valid, true);
    const rightsText = entries.get(`${rootPrefix}/OFFLINE_RIGHTS.txt`)?.toString('utf8') ?? '';
    assert.match(rightsText, /Test license only/);
    assert.match(rightsText, /FRAMINO_KIT_DIR.*--allow-test/);
    assert.ok(rightsText.includes('node skills/framino-launch/install-kit.mjs <extracted-folder> --public-key <trusted-public-key.pem>'));
    const extracted = join(rootDir, rootPrefix);
    mkdirSync(join(extracted, 'templates'), { recursive: true });
    for (const name of ['SKILL.md', 'templates/product-launch.json', 'CHECKSUMS.sha256', 'CHECKSUMS.sig', 'framino-license.json', 'OFFLINE_RIGHTS.txt']) {
      const content = entries.get(`${rootPrefix}/${name}`);
      assert.ok(content);
      writeFileSync(join(extracted, name), content);
    }
    assert.throws(() => verifyKit(extracted, pubKeyRes.publicKeyPem), /Test or unknown/);
    assert.deepEqual(verifyKit(extracted, pubKeyRes.publicKeyPem, { allowTest: true }), { mode: 'test' });

    // 10. Confirm funnel analytics summary recorded UTM source & campaign
    const summary = await (await fetch(`${baseUrl}/api/analytics/summary`)).json();
    assert.equal(summary.utm.bySource.producthunt, 4);
    assert.equal(summary.utm.byCampaign.framino_2_launch_kit, 4);
    assert.equal(summary.counts.checkout_start, 1);

    // 11. Logout invalidates session cookie
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, { method: 'POST', headers: { Cookie: cookie } });
    assert.equal(logoutRes.status, 200);
    const postLogout = await fetch(`${baseUrl}/api/account/me`, { headers: { Cookie: cookie } });
    assert.equal(postLogout.status, 401);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    rmSync(rootDir, { recursive: true, force: true });
  }
});
