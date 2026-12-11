# Framino 2.0 Web & Commerce Deployment Guide

This guide covers local sandbox verification, staging/preview deployment, and the exact prerequisites required before enabling live payments for `@framino/web`.

> **Safety Rule:** Do **not** deploy Production or activate live charging until all 10 release gates in `docs/FRAMINO_2_LAUNCH.md` are verified and explicitly approved.

---

## 1. Local Sandbox Setup & Full E2E QA

### Generate Persistent Local Secrets (Optional in Test, Required in Live)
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

### Mount Private Release Artifacts Outside the Repository
Paid Launch Kit files must **never** live inside the public Git repository or inside `apps/web/public/`.

Expected directory structure under `FRAMINO_PRIVATE_ARTIFACTS_DIR` (for example `/var/lib/framino-private-releases` or a temporary directory in QA):

```text
<FRAMINO_PRIVATE_ARTIFACTS_DIR>/
  launch-kit/
    1.0.0/
      SKILL.md
      manifest.json
      components/...
      templates/...
```

At download time, `@framino/web` inspects this directory (blocking symlinks and path traversal), computes SHA-256 hashes, embeds `CHECKSUMS.sha256`, `OFFLINE_RIGHTS.txt`, and the buyer's Ed25519-signed `framino-license.json`, and streams `framino-launch-kit-1.0.0.tar.gz`.

### Run Locally in Sandbox Mode
```bash
cd apps/web
FRAMINO_PAYMENT_MODE=test \
FRAMINO_PAYMENT_PROVIDER=sandbox \
FRAMINO_PRIVATE_ARTIFACTS_DIR=/tmp/framino-private-qa \
npm run dev
```

Verify:
1. Visit `/pricing`, submit an email, and follow redirect to `/checkout/test`.
2. Click **Reject tampered signature** and confirm `HTTP 401` with zero entitlement granted.
3. Click **Send signed paid webhook** and confirm redirect to `/account`.
4. Sign in via `/account` using the test-mode verification code, download `framino-license.json`, and request a short-lived signed `.tar.gz` download.

---

## 2. Staging / Preview Deployment (Vercel)

Vercel runs more than one instance, and `CommerceStore` keeps a single in-memory snapshot of a JSON file. Setting `FRAMINO_DATA_DIR` does not make that safe: one instance can miss a code or payment the other accepted, and two instances can overwrite the file. While `VERCEL` is set, `loadConfig()` forces `FRAMINO_PAYMENT_MODE=disabled`. `POST /api/auth/request-code` and `POST /api/auth/verify-code` return `503` with `auth_unavailable`, and `POST /api/webhooks/*` returns `503` with `webhooks_unavailable` before any commerce state is written, so a provider can retry after the store is shared. Public pages still render. Turn commerce on only after the store is replaced with one that is safe across instances, or run the app on a single host.

- **Root Directory**: `apps/web`
- **Framework Preset**: `Other` (`"framework": null` in `vercel.json`)
- **Build Command**: `node scripts/build.mjs`
- **Output Directory**: `dist/public`
- **Rewrites**: All dynamic HTML, SEO, OG, and `/api/*` routes rewrite to `/api/index.mjs`; static assets (`/styles/*`, `/js/*`, `/fonts/*`, `/media/*`, `/brand/*`) serve directly from `dist/public`.

### Staging Environment Variables
Configure in Vercel Preview / Staging (never Production until gates pass):

- `FRAMINO_PUBLIC_URL`: `https://<your-staging-domain>`
- `FRAMINO_PAYMENT_MODE`: forced to `disabled` on Vercel. Use `test` only on a single-instance host.
- `FRAMINO_PAYMENT_PROVIDER`: `stripe` or `lemonsqueezy` (or `sandbox` for internal QA)
- `FRAMINO_ALLOW_LIVE_PAYMENTS`: `false`
- `FRAMINO_SESSION_SECRET`: 64-char hex secret
- `FRAMINO_LICENSE_PRIVATE_KEY_B64` & `FRAMINO_LICENSE_PUBLIC_KEY_B64`: staging Ed25519 keypair
- Provider test keys (`STRIPE_SECRET_KEY` with test prefix + `STRIPE_WEBHOOK_SECRET`, or Lemon Squeezy test credentials)

### Provider Webhook Endpoint Paths
- **Stripe**: `POST https://<domain>/api/webhooks/stripe` (events: `checkout.session.completed`, `charge.refunded`, `charge.dispute.created`)
- **Lemon Squeezy**: `POST https://<domain>/api/webhooks/lemonsqueezy` (events: `order_created`, `order_refunded`)

---

## 3. Production Readiness Prerequisites (Required Before Live Billing)

The current `@framino/web` implementation ships a zero-dependency atomic JSON `CommerceStore` (`src/commerce/store.mjs`) and local filesystem private artifact reader (`src/commerce/distribution.mjs`) suitable for single-node hosts, CI, and staging verification. **Before enabling real live payments (`FRAMINO_PAYMENT_MODE=live`):**

1. **Durable Database Adapter**: On Vercel, checkout and sign-in stay disabled even when `FRAMINO_DATA_DIR` is set. `api/index.mjs` uses OS temp storage only as a scratch directory for that disabled runtime. Production must either:
   - Swap `CommerceStore` behind its existing method interface to managed Postgres (Neon / Supabase / RDS), **or**
   - Deploy `@framino/web` (`node src/server.mjs`) on a persistent single-instance host / container with a mounted durable volume for `FRAMINO_DATA_DIR` and encrypted daily backups. If that host sits behind a reverse proxy, set `FRAMINO_TRUSTED_PROXIES` to the proxy addresses. `X-Forwarded-For` is ignored unless the TCP peer is in that list.
2. **Private Artifact Storage**: Host signed versioned Launch Kit releases outside Git — either on a persistent private volume mounted at `FRAMINO_PRIVATE_ARTIFACTS_DIR` or via private object storage (S3 / Cloudflare R2 / private Blob bucket) wired into `distribution.mjs`.
3. **Transactional Email Delivery**: In `live` mode, `createEmailChallenge()` intentionally suppresses `devPreviewCode` from HTTP responses. Wire a transactional email provider (Postmark / Resend / SES) in `src/commerce/auth.mjs` to email the 6-digit login code before opening `/account` to live buyers.
4. **Live Payment Account & Keys**: Provision verified Stripe or Lemon Squeezy live credentials, configure the production webhook URL, verify signature validation against live webhook signing secrets, and confirm the $29 Launch Kit SKU.
5. **All 10 Release Gates Verified**: Complete every checkbox in `apps/web/docs/RELEASE_CHECKLIST.md`.
6. **Explicit Flip of Kill-Switch**: Only after steps 1–5 pass and maintainers approve, set:
   - `FRAMINO_PAYMENT_MODE=live`
   - `FRAMINO_ALLOW_LIVE_PAYMENTS=true`
   - `FRAMINO_PAYMENT_PROVIDER=stripe` (or `lemonsqueezy`)

---

## 4. Emergency Kill-Switch & Rollback

- **Pause new purchases immediately**: set `FRAMINO_PAYMENT_MODE=disabled` and redeploy/restart. Leaving `FRAMINO_PAYMENT_MODE=live` while setting only `FRAMINO_ALLOW_LIVE_PAYMENTS=false` makes `loadConfig()` refuse startup. Disabled mode rejects checkout with `503 payments_disabled`, while public docs, showcase, and existing buyer accounts remain online.
- **Revoke a refunded/disputed order**: issue the refund in Stripe or Lemon Squeezy; the signed `charge.refunded` / `order_refunded` webhook marks the entitlement `revoked` and invalidates outstanding download grants.
- **Perpetual offline continuity**: buyers who already downloaded their purchased version retain full offline usage via `framino-license.json` with zero runtime dependency on the web server.
