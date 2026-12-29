# Framino 2.0 Web, Commerce & Private Release Hosting Guide

This guide covers local sandbox verification, staging/preview deployment, production infrastructure adapters (PostgreSQL, transactional email, and unified local/S3-R2 private artifact storage), private Launch Kit packaging and Ed25519 signing, and the exact prerequisites required before enabling live payments for `@framino/web`.

> **Safety Rule:** Do **not** activate live charging (`FRAMINO_PAYMENT_MODE=live` / `FRAMINO_ALLOW_LIVE_PAYMENTS=true`) until all 10 release gates in `docs/FRAMINO_2_LAUNCH.md` are verified and explicitly approved. Never commit paid Launch Kit source files, Ed25519 private keys, or storage credentials to the public repository.

---

## 1. Local Sandbox Setup & Full E2E QA

By default, `@framino/web` runs with zero external infrastructure dependencies:
- **Store**: local atomic JSON `CommerceStore` (`FRAMINO_DATA_DIR=.data`)
- **Email**: safe in-memory outbox (`FRAMINO_EMAIL_PROVIDER=memory`)
- **Private artifacts**: controlled local directory (`FRAMINO_PRIVATE_ARTIFACTS_DIR`)
- **Payments**: `FRAMINO_PAYMENT_MODE=disabled`, `FRAMINO_ALLOW_LIVE_PAYMENTS=false`

### 1.1 Generate Persistent Secrets & Ed25519 Release Signing Keypair
Generate a 32-byte session secret and an Ed25519 keypair used to sign buyer offline licenses (`framino-license.json`), download checksum manifests (`CHECKSUMS.sig`), and remote release bundles (`release.tar.gz.sig`):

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
Paid Launch Kit files (25 paid motion components + 4 paid commercial templates) must **never** live inside the public Git repository or inside `apps/web/public/` or `apps/web/dist/`.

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

At download time, `@framino/web` inspects this release (blocking symlinks, reserved generated filenames, and path traversal), embeds `framino-license.json` (Ed25519-signed for that buyer) and `OFFLINE_RIGHTS.txt`, computes `CHECKSUMS.sha256` over all files, signs `CHECKSUMS.sha256` with Ed25519 into `CHECKSUMS.sig`, and streams `framino-launch-kit-1.0.0.tar.gz`.

### 1.3 Run Locally in Sandbox Mode
```bash
cd apps/web
FRAMINO_PAYMENT_MODE=test \
FRAMINO_PAYMENT_PROVIDER=sandbox \
FRAMINO_EXPOSE_DEV_AUTH_CODE=true \
FRAMINO_PRIVATE_ARTIFACTS_DIR=/var/lib/framino-private-releases \
npm run dev
```

Verify:
1. Visit `/pricing`, submit an email, and follow the redirect to `/checkout/test`.
2. Click **Test tampered signature (401)** and confirm `HTTP 401` with zero entitlement granted.
3. Click **Send signed paid webhook** and confirm redirect to `/account`.
4. Sign in via `/account` using the test-mode verification code, download `framino-license.json`, and request a short-lived signed `.tar.gz` download.
5. From the repository root, run the automated delivery test against your local private pack:
   ```bash
   # Run from the repository root
   FRAMINO_LAUNCH_PACK=/var/lib/framino-private-source/index.mjs \
     node --test apps/web/test/launch-kit-delivery.test.mjs
   ```

---

## 2. Production Infrastructure Adapters

All three production adapters are built into `@framino/web` with zero extra npm runtime dependencies and are activated purely via environment variables.

### 2.1 Shared PostgreSQL Store (`DATABASE_URL`)
Multi-instance and serverless hosts (Vercel, Fly.io, Cloud Run, Kubernetes) **must** use PostgreSQL rather than local JSON files.

- **Adapter selection**: `FRAMINO_STORE_ADAPTER=auto` (default) automatically selects `PostgresCommerceStore` (`src/commerce/postgres-store.mjs`) when `DATABASE_URL` or `FRAMINO_DATABASE_URL` is set, and falls back to JSON `CommerceStore` otherwise. Set `FRAMINO_STORE_ADAPTER=postgres` to require PostgreSQL explicitly.
- **Driver**: automatically uses `pg.Pool` if `pg` is installed in the deployment environment, and falls back to the built-in zero-dependency PostgreSQL Wire Protocol v3 client (`src/commerce/pg-wire.mjs`, supporting TLS `sslmode`, SCRAM-SHA-256, MD5, cleartext auth, and parameterized extended queries).
- **Migration**: apply `apps/web/migrations/001_commerce_schema.sql` before serving live traffic:

```bash
cd apps/web
DATABASE_URL="postgresql://user:pass@host:5432/framino?sslmode=require" npm run db:migrate
```

Schema tables provisioned by `001_commerce_schema.sql`:
- `framino_orders` (unique `idempotency_key`, indexed `buyer_email`, provider session/payment/charge refs)
- `framino_webhook_events` (unique `(provider, event_id)` deduplication)
- `framino_pending_reversals` (early refund/dispute barrier preventing delayed paid grants)
- `framino_entitlements` (unique `order_id`, unique `license_id`, active/revoked status)
- `framino_licenses` (immutable Ed25519 offline certificates)
- `framino_sessions` & `framino_auth_challenges` (single-use login codes, rate-limit windows, failure lockouts)
- `framino_audit_log` & `framino_schema_migrations`

Environment variables:
- `DATABASE_URL` (or `FRAMINO_DATABASE_URL`): `postgresql://...` connection string (Neon, Supabase, RDS, or self-hosted Postgres)
- `FRAMINO_STORE_ADAPTER`: `auto` | `json` | `postgres`
- `FRAMINO_PG_SSL_MODE`: optional override (`disable` | `prefer` | `require` | `verify-ca` | `verify-full`)
- `FRAMINO_PG_AUTO_MIGRATE`: `false` (recommended in production; run `npm run db:migrate` during deploy)

### 2.2 Transactional Email Delivery (Passwordless Login Codes)
In `live` mode, `loadConfig()` refuses startup if `FRAMINO_EMAIL_PROVIDER` resolves to `memory`, and `devPreviewCode` is never returned in HTTP responses.

Supported providers (`src/commerce/email-adapter.mjs`):
- **`resend`**: set `RESEND_API_KEY` and `FRAMINO_EMAIL_FROM` (e.g. `Framino <noreply@framino.dev>`).
- **`postmark`**: set `POSTMARK_SERVER_TOKEN` and `FRAMINO_EMAIL_FROM`.
- **`webhook`** (custom SMTP-HTTP relay): set `FRAMINO_EMAIL_WEBHOOK_URL`, `FRAMINO_EMAIL_FROM`, and optionally `FRAMINO_EMAIL_WEBHOOK_SECRET` (signs `X-Framino-Email-Signature: t=<unix>,v1=<hmac-sha256>`) and/or `FRAMINO_EMAIL_WEBHOOK_BEARER_TOKEN`.
- **`memory`**: default in `disabled`/`test` mode when no email credentials are set; stores deliveries in memory for local QA/tests without logging verification codes.

If upstream email delivery fails, `/api/auth/request-code` burns the undelivered challenge and returns `502 email_delivery_failed`.

### 2.3 Unified Private Artifact Storage (`local` or `s3`)
`@framino/web` uses one unified storage adapter (`src/commerce/artifact-storage.mjs`) configured by `FRAMINO_PRIVATE_ARTIFACTS_*` environment variables:

- **Option A (`local`)**: an external read-only private volume mounted at `FRAMINO_PRIVATE_ARTIFACTS_DIR` (Docker, VPS, Fly.io volume, Railway volume, Kubernetes PVC).
- **Option B (`s3`)**: a private S3-compatible object storage bucket (AWS S3, Cloudflare R2, or MinIO) authenticated via zero-dependency AWS Signature Version 4 (`redirect: 'error'`), supporting:
  1. **Ed25519-signed release bundles (default, `FRAMINO_PRIVATE_ARTIFACTS_LAYOUT=bundle`)**: `<prefix>/<sku>/<version>/{release.tar.gz,release.tar.gz.sig}` produced by `skills/framino-launch/package-release.mjs`, verified fail-closed before decompression (never silently downgrading to unsigned object trees).
  2. **Prefixed object trees (opt-in, `FRAMINO_PRIVATE_ARTIFACTS_LAYOUT=objects`)**: `<prefix>/<sku>/<version>/*` with `x-amz-meta-sha256` checks and fail-closed Ed25519 `RELEASE_MANIFEST.json` + `RELEASE_MANIFEST.sig` verification whenever any Ed25519 verification key is configured.

#### Option A — External Mounted Private Volume (`local`)
1. Run `stage-kit.mjs` into an empty staging directory outside the repository.
2. Sync `<staging-root>/launch-kit/1.0.0/` onto the host's encrypted private volume (for example `/var/lib/framino-private-releases/launch-kit/1.0.0/`), mounted read-only (`ro`) into the `@framino/web` container.
3. Set environment variables:
   ```env
   FRAMINO_PRIVATE_ARTIFACTS_STORAGE=local
   FRAMINO_PRIVATE_ARTIFACTS_DIR=/var/lib/framino-private-releases
   ```
4. Confirm `GET /api/commerce/status` reports `"privateArtifactsStorage": "local"` and `"privateReleaseAvailable": true`.

#### Option B — Remote Controlled S3 / Cloudflare R2 Private Bucket (`s3`)

**Step 1: Package and Ed25519-sign the staged release (from the repository root)**
First load and export `FRAMINO_LICENSE_PRIVATE_KEY_B64` from your secrets manager into the current shell (or pass `--private-key /path/to/private.pem` pointing to a key file stored outside the checkout), because the generator snippet in §1.1 only prints the variable without exporting it:

```bash
# Run from the repository root
# Option 1: load from your secrets manager (example: AWS Secrets Manager):
# export FRAMINO_LICENSE_PRIVATE_KEY_B64="$(aws secretsmanager get-secret-value --secret-id framino/license-private-key-b64 --query SecretString --output text)"
#
# Option 2: read silently into the current shell without recording the secret in shell history:
read -rsp "FRAMINO_LICENSE_PRIVATE_KEY_B64: " FRAMINO_LICENSE_PRIVATE_KEY_B64 && printf '\n'
export FRAMINO_LICENSE_PRIVATE_KEY_B64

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

**Step 2: Verify the packaged bundle offline before uploading (from the repository root)**
```bash
# Run from the repository root
node skills/framino-launch/package-release.mjs \
  --verify /var/lib/framino-release-bundles/launch-kit-1.0.0 \
  --public-key /var/lib/framino-keys/issuer.pem \
  --sku launch-kit \
  --version 1.0.0
```

**Step 3: Provision a locked-down private bucket**
- **Block all public access** (no public bucket policy, no R2 custom public domain, no `r2.dev` subdomain).
- Create a dedicated **read-only** credential for `@framino/web` scoped solely to `s3:GetObject` (which also permits `HEAD`) on `arn:aws:s3:::<bucket>/private-releases/*` (add `s3:ListBucket` on the prefix only if using the prefixed object-tree layout).
- Use a separate short-lived write credential only from the maintainer release environment to upload new versions.

**Step 4: Upload the signed release artifacts**
```bash
# AWS S3 example:
BUNDLE=/var/lib/framino-release-bundles/launch-kit-1.0.0
DEST=s3://<private-bucket>/private-releases/launch-kit/1.0.0

aws s3 cp "$BUNDLE/release.tar.gz" "$DEST/release.tar.gz" --content-type application/gzip --metadata file-count=10
aws s3 cp "$BUNDLE/release.tar.gz.sig" "$DEST/release.tar.gz.sig" --content-type text/plain
aws s3 cp "$BUNDLE/release.sha256" "$DEST/release.sha256" --content-type text/plain

# Cloudflare R2 example (Wrangler):
BUCKET=<private-r2-bucket>
PREFIX=private-releases/launch-kit/1.0.0
wrangler r2 object put "$BUCKET/$PREFIX/release.tar.gz" --file "$BUNDLE/release.tar.gz" --content-type application/gzip
wrangler r2 object put "$BUCKET/$PREFIX/release.tar.gz.sig" --file "$BUNDLE/release.tar.gz.sig" --content-type text/plain
wrangler r2 object put "$BUCKET/$PREFIX/release.sha256" --file "$BUNDLE/release.sha256" --content-type text/plain
```

**Step 5: Configure `@framino/web` runtime environment**
```env
FRAMINO_PRIVATE_ARTIFACTS_STORAGE=s3
FRAMINO_PRIVATE_ARTIFACTS_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com
FRAMINO_PRIVATE_ARTIFACTS_BUCKET=<private-bucket>
FRAMINO_PRIVATE_ARTIFACTS_REGION=auto
FRAMINO_PRIVATE_ARTIFACTS_PREFIX=private-releases
FRAMINO_PRIVATE_ARTIFACTS_ACCESS_KEY_ID=<read-only-access-key-id>
FRAMINO_PRIVATE_ARTIFACTS_SECRET_ACCESS_KEY=<read-only-secret-access-key>
FRAMINO_PRIVATE_ARTIFACTS_FORCE_PATH_STYLE=true
FRAMINO_PRIVATE_ARTIFACTS_LAYOUT=bundle
# Optional: separate Ed25519 SPKI public key (base64 PEM) for verifying remote release bundles or RELEASE_MANIFEST.json
FRAMINO_PRIVATE_ARTIFACTS_MANIFEST_PUBLIC_KEY_B64=
```

(For AWS S3, set `FRAMINO_PRIVATE_ARTIFACTS_ENDPOINT=https://s3.<region>.amazonaws.com` and `FRAMINO_PRIVATE_ARTIFACTS_REGION=<region>`. Live mode rejects non-`https://` values for `FRAMINO_PUBLIC_URL`, `FRAMINO_PRIVATE_ARTIFACTS_ENDPOINT`, `FRAMINO_EMAIL_WEBHOOK_URL`, and `FRAMINO_EMAIL_API_URL`.)

At download time, `@framino/web`:
1. Verifies the buyer's short-lived HMAC download grant and live server-side entitlement (catching revocations/refunds).
2. Fetches `release.tar.gz` and `release.tar.gz.sig` from the private bucket using AWS Signature Version 4 (`redirect: 'error'`). Default `bundle` layout never falls back to unsigned object trees; object-tree mode is opt-in via `FRAMINO_PRIVATE_ARTIFACTS_LAYOUT=objects` and requires fail-closed Ed25519 `RELEASE_MANIFEST.json`/`RELEASE_MANIFEST.sig` verification whenever a verification key is configured.
3. Verifies the Ed25519 signature of `release.tar.gz` **before** decompressing (tampered bucket objects fail closed with `503 artifact_signature_invalid`).
4. Enforces 50 MiB decompression cap, regular-file-only tar entries, zero symlinks, zero path traversal, Windows device-name/case-collision guards, POSIX ustar 99-byte path limits, and reserved-filename blocking (`CHECKSUMS.sha256`, `CHECKSUMS.sig`, `framino-license.json`, `OFFLINE_RIGHTS.txt`).
5. Embeds the buyer's signed `framino-license.json`, `OFFLINE_RIGHTS.txt`, `CHECKSUMS.sha256`, and Ed25519 `CHECKSUMS.sig`, and streams `framino-launch-kit-1.0.0.tar.gz`.

### 2.4 Buyer Offline Verification & CLI / Studio Installation
After downloading `framino-launch-kit-1.0.0.tar.gz` and saving the account's Ed25519 public key as `issuer.pem` (obtained separately from `/account`, never from inside the archive):

```bash
# Run from the repository root
mkdir -p /tmp/framino-kit-extract
tar -xzf /path/to/framino-launch-kit-1.0.0.tar.gz -C /tmp/framino-kit-extract
node skills/framino-launch/install-kit.mjs /tmp/framino-kit-extract/framino-launch-kit-1.0.0 --public-key /path/to/issuer.pem
node skills/framino-launch/launch.mjs templates
```

`install-kit.mjs` verifies `CHECKSUMS.sig`, every SHA-256 entry in `CHECKSUMS.sha256`, `OFFLINE_RIGHTS.txt`, `framino-license.json` (Ed25519 signature + `keyFingerprint` + `sku` + `entitledVersions` + `mode === 'live'`), and `studio-pages.json` (25 paid components + 4 paid templates) before pinning the issuer PEM and moving the installation into place. Reload Studio so `GET /api/motion-kit` discovers all 25 paid components.

---

## 3. Staging / Preview Deployment (Vercel)

Without `DATABASE_URL`, `VERCEL=1` forces `FRAMINO_PAYMENT_MODE=disabled` and disables `/api/auth/*` and `/api/webhooks/*` (`503`) so multi-instance serverless workers can never diverge on local JSON files. Once `DATABASE_URL` is configured (PostgreSQL store adapter active), Vercel instances share commerce state safely.

- **Root Directory**: `apps/web` (with monorepo source files outside Root Directory enabled so `skills/framino-launch/motion.mjs` resolves read-only)
- **Framework Preset**: `Other` (`"framework": null` in `vercel.json`)
- **Build Command**: `node scripts/build.mjs` (verifies all 10 showcase MP4s on disk, emits `dist/showcase-manifest.json`, and builds `dist/public`)
- **Output Directory**: `dist/public`
- **Function Bundle**: `api/index.mjs` includes `dist/showcase-manifest.json` and excludes `public/**` / `dist/public/**` so the 10 showcase MP4s serve directly from Vercel CDN with `200`/`206` byte-range streaming while keeping the serverless function lightweight.
- **Canonical Origin**: Resolved in strict priority order: `FRAMINO_PUBLIC_URL` → `VERCEL_PROJECT_PRODUCTION_URL` (or `VERCEL_URL` on preview deployments) → validated request `Host` → `http://<HOST>:<PORT>`.
- **Rewrites**: Dynamic HTML, SEO, OG, and `/api/*` routes rewrite to `/api/index.mjs`; static assets (`/styles/*`, `/js/*`, `/fonts/*`, `/media/*`, `/brand/*`) serve directly from `dist/public`.

### Provider Webhook Endpoint Paths
- **Stripe**: `POST https://<domain>/api/webhooks/stripe` (events: `checkout.session.completed`, `charge.refunded`, `charge.dispute.created`)
- **Lemon Squeezy**: `POST https://<domain>/api/webhooks/lemonsqueezy` (events: `order_created`, `order_refunded`)

---

## 4. Production Readiness Checklist Before Live Billing

1. **Database**: Provision managed PostgreSQL (`DATABASE_URL`) and run `npm run db:migrate` (`001_commerce_schema.sql`).
2. **Email**: Configure `RESEND_API_KEY`, `POSTMARK_SERVER_TOKEN`, or `FRAMINO_EMAIL_WEBHOOK_URL` plus `FRAMINO_EMAIL_FROM`.
3. **Private Artifacts**: Stage, sign (`package-release.mjs`), and upload the verified Launch Kit v1.0.0 release to private S3/R2 (`FRAMINO_PRIVATE_ARTIFACTS_*`) or a mounted private volume (`FRAMINO_PRIVATE_ARTIFACTS_DIR`) outside Git, and confirm `GET /api/commerce/status` returns `privateReleaseAvailable: true`.
4. **Keys & Secrets**: Set persistent `FRAMINO_SESSION_SECRET` (32+ bytes), `FRAMINO_LICENSE_PRIVATE_KEY_B64`, `FRAMINO_LICENSE_PUBLIC_KEY_B64`, and `FRAMINO_TRUSTED_PROXIES` (if behind a reverse proxy).
5. **Live Payment Credentials**: Configure verified Stripe or Lemon Squeezy live keys and webhook signing secret.
6. **All 10 Release Gates & Secret Audit Verified**: Confirm every gate in `apps/web/docs/RELEASE_CHECKLIST.md` and run `gitleaks` / `node scripts/audit-public.mjs`.
7. **Explicit Flip of Kill-Switch**: Only after steps 1–6 pass and maintainers approve, set:
   - `FRAMINO_PAYMENT_MODE=live`
   - `FRAMINO_ALLOW_LIVE_PAYMENTS=true`
   - `FRAMINO_PAYMENT_PROVIDER=stripe` (or `lemonsqueezy`)

---

## 5. Emergency Kill-Switch & Rollback

- **Pause new purchases immediately**: set `FRAMINO_PAYMENT_MODE=disabled` and redeploy/restart. Leaving `FRAMINO_PAYMENT_MODE=live` while setting `FRAMINO_ALLOW_LIVE_PAYMENTS=false` causes `loadConfig()` to refuse startup (fail closed).
- **Revoke a refunded/disputed order**: issue the refund in Stripe or Lemon Squeezy; the signed webhook marks the entitlement `revoked` and invalidates outstanding download grants.
- **Perpetual offline continuity**: buyers who already downloaded their purchased version retain full offline usage via `framino-license.json` with zero runtime dependency on the web server.
