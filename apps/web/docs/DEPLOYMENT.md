# Framino 2.0 Web, Commerce & Private Release Hosting Guide

This guide covers local sandbox verification, staging/preview deployment, private Launch Kit packaging and Ed25519 signing, controlled remote hosting (S3 / Cloudflare R2 or external mounted volume), and the exact prerequisites required before enabling live payments for `@framino/web`.

> **Safety Rule:** Do **not** deploy Production or activate live charging until all 10 release gates in `docs/FRAMINO_2_LAUNCH.md` are verified and explicitly approved. Never commit paid Launch Kit source files, Ed25519 private keys, or storage credentials to the public repository.

---

## 1. Local Sandbox Setup & Full E2E QA

### 1.1 Generate Persistent Secrets & Ed25519 Release Signing Keypair
Generate a 32-byte session secret and an Ed25519 keypair used to sign both buyer offline licenses (`framino-license.json`), download checksum manifests (`CHECKSUMS.sig`), and remote release bundles (`release.tar.gz.sig`):

```bash
node -e "console.log('FRAMINO_SESSION_SECRET=' + require('node:crypto').randomBytes(32).toString('hex'))"
```

```bash
node -e "
const { generateKeyPairSync } = require('node:crypto');
const { publicKey, privateKey } = generateKeyPairSync('ed25519', {
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
console.log('FRAMINO_LICENSE_PRIVATE_KEY_B64=' + Buffer.from(privateKey).toString('base64'));
console.log('FRAMINO_LICENSE_PUBLIC_KEY_B64=' + Buffer.from(publicKey).toString('base64'));
"
```

Store the private key exclusively in your secrets manager (never in Git, `apps/web/public/`, or `apps/web/dist/`). Publish or save the SPKI public PEM (`issuer.pem`) through an independent trusted channel (the `/account` portal and `/api/license/public-key`).

### 1.2 Stage the Private Launch Kit Outside the Checkout
Paid Launch Kit files (25 paid motion components + 4 paid commercial templates) must **never** live inside the public Git repository or inside `apps/web/public/`.

From the repository root, run `stage-kit.mjs` pointing at the maintainer-controlled private pack entry file and a fresh destination **outside** the checkout:

```bash
node skills/framino-launch/stage-kit.mjs \
  /var/lib/framino-private-source/index.mjs \
  /var/lib/framino-private-releases
```

`stage-kit.mjs` validates schema version (`1`), pack version (`0.2.0`), all 25 paid components and 4 paid templates in both `16:9` and `9:16`, pre-renders Studio's `studio-pages.json` (confirming every scene is byte-for-byte parameter-editable), and writes the verified layout:

```text
/var/lib/framino-private-releases/
  launch-kit/
    1.0.0/
      SKILL.md
      index.mjs
      templates.mjs
      studio-pages.json
      components/
        typography.mjs
        product.mjs
        data.mjs
        transitions.mjs
        branding.mjs
        cta.mjs
```

At download time, `@framino/web` inspects this release (blocking symlinks, reserved filenames, and path traversal), embeds `framino-license.json` (Ed25519-signed for that buyer) and `OFFLINE_RIGHTS.txt`, computes `CHECKSUMS.sha256` over all files, signs `CHECKSUMS.sha256` with Ed25519 into `CHECKSUMS.sig`, and streams `framino-launch-kit-1.0.0.tar.gz`.

### 1.3 Run Locally in Sandbox Mode
```bash
cd apps/web
FRAMINO_PAYMENT_MODE=test \
FRAMINO_PAYMENT_PROVIDER=sandbox \
FRAMINO_PRIVATE_ARTIFACTS_DIR=/var/lib/framino-private-releases \
npm run dev
```

Verify:
1. Visit `/pricing`, submit an email, and follow the redirect to `/checkout/test`.
2. Click **Test tampered signature (401)** and confirm `HTTP 401` with zero entitlement granted.
3. Click **Send signed paid webhook** and confirm redirect to `/account`.
4. Sign in via `/account` using the test-mode verification code, download `framino-license.json`, and request a short-lived signed `.tar.gz` download.
5. Run the automated delivery test against your local private pack:
   ```bash
   FRAMINO_LAUNCH_PACK=/var/lib/framino-private-source/index.mjs \
     node --test apps/web/test/launch-kit-delivery.test.mjs
   ```

---

## 2. Private Package Release Runbook (Packaging, Ed25519 Signing & Remote Controlled Hosting)

`@framino/web` supports two controlled storage backends for private Launch Kit releases (`FRAMINO_PRIVATE_ARTIFACTS_STORAGE`):

- **Option A (`local`)**: an external read-only private volume mounted at `FRAMINO_PRIVATE_ARTIFACTS_DIR` (Docker, VPS, Fly.io volume, Railway volume, Kubernetes PVC).
- **Option B (`s3`)**: a private S3-compatible object storage bucket (AWS S3 or Cloudflare R2) authenticated via zero-dependency AWS Signature Version 4 and verified end-to-end with Ed25519.

### 2.1 Option A — External Mounted Private Volume (`local`)
1. Run `stage-kit.mjs` into an empty staging directory outside the repository.
2. Sync `<staging-root>/launch-kit/1.0.0/` onto the host's encrypted private volume (for example `/var/lib/framino-private-releases/launch-kit/1.0.0/`), mounted read-only (`ro`) into the `@framino/web` container.
3. Set environment variables:
   ```env
   FRAMINO_PRIVATE_ARTIFACTS_STORAGE=local
   FRAMINO_PRIVATE_ARTIFACTS_DIR=/var/lib/framino-private-releases
   ```
4. Confirm `GET /api/commerce/status` reports `"privateArtifactsStorage": "local"` and `"privateReleaseAvailable": true`.

### 2.2 Option B — Remote Controlled S3 / Cloudflare R2 Private Bucket (`s3`)

#### Step 1: Package and Ed25519-sign the staged release
Run `package-release.mjs` on the staged directory created in §1.2. It enforces strict Launch Kit completeness (all 10 files, 25 paid components, 4 paid templates), builds a deterministic `release.tar.gz`, computes `release.sha256`, and signs `release.tar.gz` with your Ed25519 private key:

```bash
# Sign using the same Ed25519 key configured in FRAMINO_LICENSE_PRIVATE_KEY_B64:
node skills/framino-launch/package-release.mjs \
  /var/lib/framino-private-releases/launch-kit/1.0.0 \
  /var/lib/framino-release-bundles/launch-kit-1.0.0 \
  --private-key-env FRAMINO_LICENSE_PRIVATE_KEY_B64 \
  --sku launch-kit \
  --version 1.0.0
```

This produces four files outside the checkout:
- `release.tar.gz` — deterministic base archive of the 10 staged Launch Kit files (contains **no** buyer license)
- `release.tar.gz.sig` — 88-character base64 Ed25519 signature over the exact `release.tar.gz` bytes
- `release.sha256` — SHA-256 checksum record
- `release-meta.json` — non-secret inventory (`fileCount`, `bytes`, `sha256`, `keyFingerprint`, per-file hashes)

#### Step 2: Verify the packaged bundle offline before uploading
```bash
node skills/framino-launch/package-release.mjs \
  --verify /var/lib/framino-release-bundles/launch-kit-1.0.0 \
  --public-key /var/lib/framino-keys/issuer.pem \
  --sku launch-kit \
  --version 1.0.0
```

#### Step 3: Provision a locked-down private bucket
- **Block all public access** (no public bucket policy, no R2 custom public domain, no `r2.dev` subdomain).
- Create a dedicated **read-only** credential for `@framino/web` scoped solely to `s3:GetObject` (which also permits `HEAD`) on `arn:aws:s3:::<bucket>/private-releases/*` (or the equivalent Cloudflare R2 Object Read-Only token restricted to that single bucket).
- Use a separate short-lived write credential only from the maintainer release environment to upload new versions.

#### Step 4: Upload the signed release artifacts
**AWS S3 example:**
```bash
BUNDLE=/var/lib/framino-release-bundles/launch-kit-1.0.0
DEST=s3://<private-bucket>/private-releases/launch-kit/1.0.0

aws s3 cp "$BUNDLE/release.tar.gz" "$DEST/release.tar.gz" \
  --content-type application/gzip \
  --metadata file-count=10
aws s3 cp "$BUNDLE/release.tar.gz.sig" "$DEST/release.tar.gz.sig" \
  --content-type text/plain
aws s3 cp "$BUNDLE/release.sha256" "$DEST/release.sha256" \
  --content-type text/plain
```

**Cloudflare R2 example (Wrangler):**
```bash
BUNDLE=/var/lib/framino-release-bundles/launch-kit-1.0.0
BUCKET=<private-r2-bucket>
PREFIX=private-releases/launch-kit/1.0.0

wrangler r2 object put "$BUCKET/$PREFIX/release.tar.gz" --file "$BUNDLE/release.tar.gz" --content-type application/gzip
wrangler r2 object put "$BUCKET/$PREFIX/release.tar.gz.sig" --file "$BUNDLE/release.tar.gz.sig" --content-type text/plain
wrangler r2 object put "$BUCKET/$PREFIX/release.sha256" --file "$BUNDLE/release.sha256" --content-type text/plain
```

#### Step 5: Configure `@framino/web` runtime environment
```env
FRAMINO_PRIVATE_ARTIFACTS_STORAGE=s3
FRAMINO_PRIVATE_ARTIFACTS_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com
FRAMINO_PRIVATE_ARTIFACTS_BUCKET=<private-bucket>
FRAMINO_PRIVATE_ARTIFACTS_REGION=auto
FRAMINO_PRIVATE_ARTIFACTS_PREFIX=private-releases
FRAMINO_PRIVATE_ARTIFACTS_ACCESS_KEY_ID=<read-only-access-key-id>
FRAMINO_PRIVATE_ARTIFACTS_SECRET_ACCESS_KEY=<read-only-secret-access-key>
FRAMINO_PRIVATE_ARTIFACTS_FORCE_PATH_STYLE=true
```

(For AWS S3, set `FRAMINO_PRIVATE_ARTIFACTS_ENDPOINT=https://s3.<region>.amazonaws.com` and `FRAMINO_PRIVATE_ARTIFACTS_REGION=<region>`.)

At download time, `@framino/web`:
1. Verifies the buyer's short-lived HMAC download grant and live server-side entitlement (catching revocations/refunds).
2. Fetches `release.tar.gz` and `release.tar.gz.sig` from the private bucket using AWS Signature Version 4 (`redirect: 'error'`).
3. Verifies the Ed25519 signature of `release.tar.gz` against `FRAMINO_LICENSE_PUBLIC_KEY_B64` **before** decompressing (tampered bucket objects fail closed with `503 artifact_signature_invalid`).
4. Extracts and validates every entry in memory (enforcing 50 MiB decompression cap, regular-file-only tar entries, zero symlinks, zero path traversal).
5. Embeds the buyer's signed `framino-license.json`, `OFFLINE_RIGHTS.txt`, `CHECKSUMS.sha256`, and Ed25519 `CHECKSUMS.sig`, and streams `framino-launch-kit-1.0.0.tar.gz`.

### 2.3 Buyer Offline Verification & CLI / Studio Installation
After downloading `framino-launch-kit-1.0.0.tar.gz` and saving the account's Ed25519 public key as `issuer.pem` (obtained separately from `/account`, never from inside the archive):

```bash
mkdir -p /tmp/framino-kit-extract
tar -xzf /path/to/framino-launch-kit-1.0.0.tar.gz -C /tmp/framino-kit-extract
node skills/framino-launch/install-kit.mjs /tmp/framino-kit-extract/framino-launch-kit-1.0.0 --public-key /path/to/issuer.pem
node skills/framino-launch/launch.mjs templates
```

`install-kit.mjs` verifies `CHECKSUMS.sig`, every SHA-256 entry in `CHECKSUMS.sha256`, `OFFLINE_RIGHTS.txt`, `framino-license.json` (Ed25519 signature + `keyFingerprint` + `sku` + `entitledVersions` + `mode === 'live'`), and `studio-pages.json` (25 paid components + 4 paid templates) before pinning the issuer PEM and moving the installation into place. Reload Studio so `GET /api/motion-kit` discovers all 25 paid components.

---

## 3. Staging / Preview Deployment (Vercel)

Vercel runs more than one instance, and `CommerceStore` keeps a single in-memory snapshot of a JSON file. Setting `FRAMINO_DATA_DIR` does not make that safe: one instance can miss a code or payment the other accepted, and two instances can overwrite the file. While `VERCEL` is set, `loadConfig()` forces `FRAMINO_PAYMENT_MODE=disabled`. `POST /api/auth/request-code` and `POST /api/auth/verify-code` return `503` with `auth_unavailable`, and `POST /api/webhooks/*` returns `503` with `webhooks_unavailable` before any commerce state is written, so a provider can retry after the store is shared. Public pages still render. Turn commerce on only after the store is replaced with one that is safe across instances, or run the app on a single host.

- **Root Directory**: `apps/web`
- **Framework Preset**: `Other` (`"framework": null` in `vercel.json`)
- **Build Command**: `node scripts/build.mjs`
- **Output Directory**: `dist/public`
- **Rewrites**: All dynamic HTML, SEO, OG, and `/api/*` routes rewrite to `/api/index.mjs`; static assets (`/styles/*`, `/js/*`, `/fonts/*`, `/media/*`, `/brand/*`) serve directly from `dist/public`.

### Provider Webhook Endpoint Paths
- **Stripe**: `POST https://<domain>/api/webhooks/stripe` (events: `checkout.session.completed`, `charge.refunded`, `charge.dispute.created`)
- **Lemon Squeezy**: `POST https://<domain>/api/webhooks/lemonsqueezy` (events: `order_created`, `order_refunded`)

---

## 4. Production Readiness Prerequisites (Required Before Live Billing)

Before enabling real live payments (`FRAMINO_PAYMENT_MODE=live`):

1. **Durable Database Adapter**: Swap `CommerceStore` behind its existing method interface to managed Postgres (Neon / Supabase / RDS), **or** deploy `@framino/web` (`node src/server.mjs`) on a persistent single-instance host / container with a mounted durable volume for `FRAMINO_DATA_DIR` and encrypted daily backups. Set `FRAMINO_TRUSTED_PROXIES` if running behind a reverse proxy.
2. **Private Artifact Storage**: Stage and upload `launch-kit@1.0.0` via Option A (`FRAMINO_PRIVATE_ARTIFACTS_DIR`) or Option B (`FRAMINO_PRIVATE_ARTIFACTS_STORAGE=s3` with S3/R2) following §2 above, and confirm `GET /api/commerce/status` returns `privateReleaseAvailable: true`.
3. **Transactional Email Delivery**: In `live` mode, `createEmailChallenge()` intentionally suppresses `devPreviewCode` from HTTP responses. Wire a transactional email provider (Postmark / Resend / SES) in `src/commerce/auth.mjs` to email the 6-digit login code before opening `/account` to live buyers.
4. **Live Payment Account & Keys**: Provision verified Stripe or Lemon Squeezy live credentials, configure the production webhook URL, verify signature validation against live webhook signing secrets, and confirm the $29 Launch Kit SKU.
5. **All 10 Release Gates Verified**: Complete every checkbox in `apps/web/docs/RELEASE_CHECKLIST.md`.
6. **Explicit Flip of Kill-Switch**: Only after steps 1–5 pass and maintainers approve, set:
   - `FRAMINO_PAYMENT_MODE=live`
   - `FRAMINO_ALLOW_LIVE_PAYMENTS=true`
   - `FRAMINO_PAYMENT_PROVIDER=stripe` (or `lemonsqueezy`)

---

## 5. Emergency Kill-Switch & Rollback

- **Pause new purchases immediately**: set `FRAMINO_PAYMENT_MODE=disabled` and redeploy/restart. Leaving `FRAMINO_PAYMENT_MODE=live` while setting only `FRAMINO_ALLOW_LIVE_PAYMENTS=false` makes `loadConfig()` refuse startup. Disabled mode rejects checkout with `503 payments_disabled`, while public docs, showcase, and existing buyer accounts remain online.
- **Revoke a refunded/disputed order**: issue the refund in Stripe or Lemon Squeezy; the signed `charge.refunded` / `order_refunded` webhook marks the entitlement `revoked` and invalidates outstanding download grants.
- **Perpetual offline continuity**: buyers who already downloaded their purchased version retain full offline usage via `framino-license.json` with zero runtime dependency on the web server.
