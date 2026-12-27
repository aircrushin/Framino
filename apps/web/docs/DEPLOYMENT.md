# Framino 2.0 Web & Commerce Deployment Guide

This guide covers local sandbox verification, staging/preview deployment, production infrastructure adapters (PostgreSQL, transactional email, and S3/R2 private artifact storage), and the exact prerequisites required before enabling live payments for `@framino/web`.

> **Safety Rule:** Do **not** activate live charging (`FRAMINO_PAYMENT_MODE=live` / `FRAMINO_ALLOW_LIVE_PAYMENTS=true`) until all 10 release gates in `docs/FRAMINO_2_LAUNCH.md` are verified and explicitly approved.

---

## 1. Local Sandbox Setup & Full E2E QA

By default, `@framino/web` runs with zero external infrastructure dependencies:
- **Store**: local atomic JSON `CommerceStore` (`FRAMINO_DATA_DIR=.data`)
- **Email**: safe in-memory outbox (`FRAMINO_EMAIL_PROVIDER=memory`)
- **Private artifacts**: controlled local directory (`FRAMINO_PRIVATE_ARTIFACTS_DIR`)
- **Payments**: `FRAMINO_PAYMENT_MODE=disabled`, `FRAMINO_ALLOW_LIVE_PAYMENTS=false`

### Generate Persistent Secrets (Optional in Test, Required in Live)
Generate a 32-byte session secret and an Ed25519 keypair for offline license signing:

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

### Mount Private Release Artifacts Outside the Repository (Local Mode)
Paid Launch Kit files must **never** live inside the public Git repository or inside `apps/web/public/` or `apps/web/dist/`.

Expected directory structure under `FRAMINO_PRIVATE_ARTIFACTS_DIR` (for example `/var/lib/framino-private-releases`):

```text
<FRAMINO_PRIVATE_ARTIFACTS_DIR>/
  launch-kit/
    1.0.0/
      SKILL.md
      manifest.json
      components/...
      templates/...
```

At download time, `@framino/web` inspects the release (blocking symlinks, reserved generated filenames, and path traversal), computes SHA-256 hashes, embeds `CHECKSUMS.sha256`, `CHECKSUMS.sig` (Ed25519), `OFFLINE_RIGHTS.txt`, and the buyer's Ed25519-signed `framino-license.json`, and streams `framino-launch-kit-1.0.0.tar.gz`.

### Run Locally in Sandbox Mode
```bash
cd apps/web
FRAMINO_PAYMENT_MODE=test \
FRAMINO_PAYMENT_PROVIDER=sandbox \
FRAMINO_EXPOSE_DEV_AUTH_CODE=true \
FRAMINO_PRIVATE_ARTIFACTS_DIR=/tmp/framino-private-qa \
npm run dev
```

Verify:
1. Visit `/pricing`, submit an email, and follow redirect to `/checkout/test`.
2. Click **Test tampered signature (401)** and confirm `HTTP 401` with zero entitlement granted.
3. Click **Send signed paid webhook** and confirm redirect to `/account`.
4. Sign in via `/account` using the verification code, download `framino-license.json`, and request a short-lived signed `.tar.gz` download.

---

## 2. Production Adapters (Database, Email, Remote Private Storage)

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

### 2.3 Remote Private Artifact Storage (S3 / Cloudflare R2 / MinIO)
Paid release packages can be served either from a mounted private directory (`FRAMINO_PRIVATE_ARTIFACTS_DIR`) or from a private S3-compatible bucket (`src/commerce/artifact-storage.mjs`) using zero-dependency AWS Signature Version 4 signing.

Expected bucket layout:
```text
s3://<bucket>/<prefix>/launch-kit/1.0.0/
  SKILL.md
  manifest.json
  components/...
  templates/...
  RELEASE_MANIFEST.json   # optional; required if FRAMINO_ARTIFACTS_MANIFEST_PUBLIC_KEY_B64 is set
  RELEASE_MANIFEST.sig    # optional Ed25519 base64 signature over RELEASE_MANIFEST.json
```

Security protections enforced on every remote fetch:
- Rejects path traversal (`..`), unsafe filenames, Windows device names, case collisions, POSIX ustar > 99-byte paths, and pre-existing generated filenames (`CHECKSUMS.sha256`, `CHECKSUMS.sig`, `framino-license.json`, `OFFLINE_RIGHTS.txt`).
- Verifies object `x-amz-meta-sha256` metadata header when present.
- Verifies Ed25519-signed `RELEASE_MANIFEST.json` + `RELEASE_MANIFEST.sig` when `FRAMINO_ARTIFACTS_MANIFEST_PUBLIC_KEY_B64` is configured.
- Dynamically bundles the buyer's signed `framino-license.json`, `OFFLINE_RIGHTS.txt`, `CHECKSUMS.sha256`, and Ed25519 `CHECKSUMS.sig` into the streamed `.tar.gz`.

Environment variables:
- `FRAMINO_ARTIFACTS_STORAGE`: `auto` | `local` | `s3` (`auto` picks `s3` when `FRAMINO_ARTIFACTS_S3_BUCKET` is set)
- `FRAMINO_ARTIFACTS_S3_BUCKET`: private bucket name
- `FRAMINO_ARTIFACTS_S3_REGION`: `auto` (Cloudflare R2) or AWS region (e.g. `us-east-1`)
- `FRAMINO_ARTIFACTS_S3_ENDPOINT`: custom endpoint URL for R2/MinIO (e.g. `https://<account>.r2.cloudflarestorage.com`)
- `FRAMINO_ARTIFACTS_S3_PREFIX`: key prefix (default `releases`)
- `FRAMINO_ARTIFACTS_S3_ACCESS_KEY_ID` & `FRAMINO_ARTIFACTS_S3_SECRET_ACCESS_KEY`: read-only bucket credentials
- `FRAMINO_ARTIFACTS_S3_FORCE_PATH_STYLE`: `true` (default for R2/MinIO) or `false`
- `FRAMINO_ARTIFACTS_MANIFEST_PUBLIC_KEY_B64`: optional base64 PEM Ed25519 public key for verifying `RELEASE_MANIFEST.json`

---

## 3. Staging / Preview Deployment (Vercel)

Without `DATABASE_URL`, `VERCEL=1` forces `FRAMINO_PAYMENT_MODE=disabled` and disables `/api/auth/*` and `/api/webhooks/*` (`503`) so multi-instance serverless workers can never diverge on local JSON files. Once `DATABASE_URL` is configured (PostgreSQL store adapter active), Vercel instances share commerce state safely.

- **Root Directory**: `apps/web`
- **Framework Preset**: `Other` (`"framework": null` in `vercel.json`)
- **Build Command**: `node scripts/build.mjs`
- **Output Directory**: `dist/public`
- **Rewrites**: Dynamic HTML, SEO, OG, and `/api/*` routes rewrite to `/api/index.mjs`; static assets serve directly from `dist/public`.

### Provider Webhook Endpoint Paths
- **Stripe**: `POST https://<domain>/api/webhooks/stripe` (events: `checkout.session.completed`, `charge.refunded`, `charge.dispute.created`)
- **Lemon Squeezy**: `POST https://<domain>/api/webhooks/lemonsqueezy` (events: `order_created`, `order_refunded`)

---

## 4. Production Readiness Checklist Before Live Billing

1. **Database**: Provision managed PostgreSQL (`DATABASE_URL`) and run `npm run db:migrate` (`001_commerce_schema.sql`).
2. **Email**: Configure `RESEND_API_KEY`, `POSTMARK_SERVER_TOKEN`, or `FRAMINO_EMAIL_WEBHOOK_URL` plus `FRAMINO_EMAIL_FROM`.
3. **Private Artifacts**: Upload the verified Launch Kit v1.0.0 release to private S3/R2 (`FRAMINO_ARTIFACTS_S3_*`) or a mounted private volume (`FRAMINO_PRIVATE_ARTIFACTS_DIR`) outside Git.
4. **Keys & Secrets**: Set persistent `FRAMINO_SESSION_SECRET` (32+ bytes), `FRAMINO_LICENSE_PRIVATE_KEY_B64`, `FRAMINO_LICENSE_PUBLIC_KEY_B64`, and `FRAMINO_TRUSTED_PROXIES` (if behind a reverse proxy).
5. **Live Payment Credentials**: Configure verified Stripe or Lemon Squeezy live keys and webhook signing secret.
6. **All 10 Release Gates Verified**: Confirm every gate in `apps/web/docs/RELEASE_CHECKLIST.md`.
7. **Explicit Flip of Kill-Switch**: Only after steps 1–6 pass and maintainers approve, set:
   - `FRAMINO_PAYMENT_MODE=live`
   - `FRAMINO_ALLOW_LIVE_PAYMENTS=true`
   - `FRAMINO_PAYMENT_PROVIDER=stripe` (or `lemonsqueezy`)

---

## 5. Emergency Kill-Switch & Rollback

- **Pause new purchases immediately**: set `FRAMINO_PAYMENT_MODE=disabled` and redeploy/restart. Leaving `FRAMINO_PAYMENT_MODE=live` while setting `FRAMINO_ALLOW_LIVE_PAYMENTS=false` causes `loadConfig()` to refuse startup (fail closed).
- **Revoke a refunded/disputed order**: issue the refund in Stripe or Lemon Squeezy; the signed webhook marks the entitlement `revoked` and invalidates outstanding download grants.
- **Perpetual offline continuity**: buyers who already downloaded their purchased version retain full offline usage via `framino-license.json` with zero runtime dependency on the web server.
