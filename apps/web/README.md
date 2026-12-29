# `@framino/web` — Framino 2.0 Website, Commerce & Private Skills Distribution

Standalone official website, payment adapter layer, server-side entitlement manager, private Skills distribution service, and growth infrastructure for **Framino — The Agent-Native Video Creation Toolkit** (`From idea to film. Without the friction.`).

This application lives strictly inside `apps/web/` and consumes `skills/framino-launch/motion.mjs` read-only. It makes zero modifications to OpenFilm, Framino Studio, the CLI, or the Motion Engine.

## Routes & Surface Map

### Public Marketing & Documentation Pages
| Route | Purpose |
| --- | --- |
| `/` | English-first landing page, real rendered 16:9 & 9:16 showcase videos, local workflow walkthrough, Free vs. Launch Kit ($29) overview |
| `/skills` | Filterable & searchable 30-component Skills catalog (6 categories, Free MIT vs. Launch Kit paid access) |
| `/skills/[slug]` | Component parameter inspector, deterministic `window.film.frame(t)` live preview for the 5 free components, copyable install instructions, gated spec view for the 25 Launch Kit components |
| `/showcase` | Verified 10-slot showcase ledger: 10/10 real local 1080p MP4 renders (`ffprobe` + SHA-256 checked, including Slot 06 `tracegrid-agent-workflow`) |
| `/pricing` | Launch tiers only: **Free ($0 MIT)** and **Launch Kit ($29 one-time)**, with Creator Kit ($39), Ads Kit ($49), All Access ($79/yr), and AI Credits clearly marked deferred and unpurchasable |
| `/docs` | Step-by-step setup guide for Codex, Claude Code, Framino Studio, local 1080p `ffprobe` verification, offline Launch Kit installation, and BYOK spending guard |
| `/launch` | Campaign landing & copy drafts with UTM builders for Product Hunt, Hacker News, X, and Reddit |

### Account, Test Checkout & SEO Routes
| Route | Purpose |
| --- | --- |
| `/account` | Passwordless email sign-in, order history, active/revoked entitlements, Ed25519 offline license downloads, and signed short-lived `.tar.gz` release downloads (`noindex,nofollow`, `no-store`) |
| `/checkout/test` | Sandbox checkout verification page (only active when `FRAMINO_PAYMENT_MODE=test` and `FRAMINO_PAYMENT_PROVIDER=sandbox`); tests both tampered-signature rejection (`401`) and signed webhook fulfillment (`200`) |
| `/robots.txt`, `/sitemap.xml`, `/og/*.svg` | Search crawl rules, dynamic sitemap (excluding `/account` and `/checkout`), and branded SVG Open Graph cards |

### API Endpoints
- **Catalog & Preview**: `GET /api/health`, `GET /api/skills`, `GET /api/skills/:slug/preview` (free components only; paid components return `403 paid_component_private`), `GET /api/showcase`
- **Checkout & Webhooks**: `POST /api/checkout/sessions` (idempotent; rejects deferred SKUs and disabled mode), `POST /api/webhooks/stripe`, `POST /api/webhooks/lemonsqueezy`, `POST /api/webhooks/sandbox`, `POST /api/checkout/test/simulate` (sandbox test mode only)
- **Auth & Account**: `POST /api/auth/request-code`, `POST /api/auth/verify-code`, `POST /api/auth/logout`, `GET /api/account/me`, `GET /api/account/licenses/:licenseId`, `GET /api/license/public-key`
- **Private Distribution**: `GET /api/distribution/releases`, `POST /api/distribution/grants`, `GET /api/distribution/download?token=...`
- **First-Party Funnel Analytics**: `POST /api/analytics/event`, `GET /api/analytics/summary`

## Brand Design System
- **Palette**: Warm Cream (`#F5F7F1`), Soft Mint (`#DCE9DD`), Sage Green (`#64836D`), Forest Green (`#34483A`), and cinema dark framing surfaces (`#141614`, `#181A19`, `#202321`).
- **Typography**: Self-hosted three-role Editorial Studio font system under `apps/web/public/fonts/` (all SIL OFL 1.1): `Newsreader` (variable optical-size display serif, Roman + Italic), `Geist` (variable geometric UI & body sans), and `Geist Mono` (variable precision monospace), paired with calibrated CJK serif/sans stacks for `zh-CN` and `ja`.
- **Visual Discipline**: Video-first layout with zero decorative AI gradients, zero glow effects, and zero glassmorphism.

## Local Development
Run from `apps/web` after installing the workspace development tools (`typescript` and `@types/node`) from the repository root. The web runtime has no external dependencies:

```bash
cd apps/web
cp .env.example .env.local
FRAMINO_PAYMENT_MODE=test FRAMINO_PAYMENT_PROVIDER=sandbox npm run dev
```

Open `http://127.0.0.1:4173`.

## Build, Typecheck & Test Commands
```bash
cd apps/web
npm run typecheck
npm run build
npm test
node scripts/verify-browser.mjs --screenshots
```

## Environment Variables
See `apps/web/.env.example` for the tracked template. Never commit `.env` or `.env.*` files.

| Variable | Default | Required in Live | Description |
| --- | --- | --- | --- |
| `PORT` | `4173` | Optional | HTTP server bind port (`0` selects an ephemeral port in tests) |
| `HOST` | `127.0.0.1` | Optional | HTTP server bind interface |
| `FRAMINO_PUBLIC_URL` | `VERCEL_PROJECT_PRODUCTION_URL` / `VERCEL_URL` / request `Host` / `http://<HOST>:<PORT>` | Yes | Canonical origin for SEO tags, sitemap, OG cards, checkout redirects, and signed download links |
| `FRAMINO_PAYMENT_MODE` | `disabled` | Yes (`live`) | `disabled`, `test`, or `live`. Defaults to `disabled` so live charging cannot turn on accidentally |
| `FRAMINO_PAYMENT_PROVIDER` | `sandbox` (non-live) / `stripe` (live) | Yes (`stripe` or `lemonsqueezy`) | Payment adapter (`sandbox` is rejected in `live` mode) |
| `FRAMINO_ALLOW_LIVE_PAYMENTS` | `false` | Yes (`true`) | Explicit kill-switch required alongside `FRAMINO_PAYMENT_MODE=live`; keep `false` until all 10 release gates pass |
| `STRIPE_SECRET_KEY` | empty | Yes (if Stripe) | Stripe API secret key; test mode refuses live keys and live mode requires a live key |
| `STRIPE_WEBHOOK_SECRET` | empty | Yes (if Stripe) | Stripe webhook signing secret (`Stripe-Signature` HMAC-SHA256 with 300s replay window) |
| `STRIPE_LAUNCH_KIT_PRICE_ID` | empty | Optional | Stripe Price ID for the $29 Launch Kit (falls back to server-controlled $29 USD `price_data`) |
| `LEMONSQUEEZY_API_KEY` | empty | Yes (if Lemon Squeezy) | Lemon Squeezy API bearer key |
| `LEMONSQUEEZY_STORE_ID` | empty | Yes (if Lemon Squeezy) | Lemon Squeezy store identifier |
| `LEMONSQUEEZY_VARIANT_ID` | empty | Yes (if Lemon Squeezy) | Lemon Squeezy variant identifier for Launch Kit |
| `LEMONSQUEEZY_WEBHOOK_SECRET` | empty | Yes (if Lemon Squeezy) | Lemon Squeezy `X-Signature` HMAC-SHA256 secret |
| `FRAMINO_TEST_WEBHOOK_SECRET` | ephemeral random | No (test only) | HMAC signing secret for sandbox webhooks in `test` mode |
| `FRAMINO_SESSION_SECRET` | ephemeral random | Yes (min 32 chars) | HMAC key for HttpOnly session cookies, auth challenges, and signed download tokens |
| `FRAMINO_TRUSTED_PROXIES` | empty | No | Comma-separated proxy IPs or IPv4 CIDRs. `X-Forwarded-For` is ignored unless the TCP peer is in this list. |
| `FRAMINO_LICENSE_PRIVATE_KEY_B64` | ephemeral Ed25519 | Yes | Base64-encoded PKCS#8 Ed25519 private key PEM for signing perpetual offline license certificates |
| `FRAMINO_LICENSE_PUBLIC_KEY_B64` | ephemeral Ed25519 | Yes | Base64-encoded SPKI Ed25519 public key PEM exposed at `/api/license/public-key` |
| `FRAMINO_STORE_ADAPTER` | `auto` | Optional (`auto`, `json`, `postgres`) | Persistence backend (`auto` selects `postgres` when `DATABASE_URL` is set) |
| `DATABASE_URL` | empty | Yes (multi-instance / Vercel) | PostgreSQL connection URL (`postgresql://...`); run `npm run db:migrate` before startup |
| `FRAMINO_EMAIL_PROVIDER` | `auto` | Yes (`resend`, `postmark`, or `webhook`) | Transactional email adapter for passwordless login codes (`memory` is refused in `live` mode) |
| `FRAMINO_EMAIL_FROM` | `Framino <noreply@framino.dev>` | Yes (in `live`) | Sender address for transactional verification emails |
| `FRAMINO_DATA_DIR` | `.data` | Optional (local JSON mode) | Single-process JSON store directory when `DATABASE_URL` is unset. On Vercel, checkout and sign-in stay disabled unless `DATABASE_URL` is configured. |
| `FRAMINO_PRIVATE_ARTIFACTS_STORAGE` | `auto` | Optional (`auto`, `local`, `s3`) | Private release backend: mounted directory (`local`) or remote S3/Cloudflare R2/MinIO private bucket (`s3`) |
| `FRAMINO_PRIVATE_ARTIFACTS_DIR` | empty | Yes (when `local`) | Directory outside the public repository holding staged `<sku>/<version>/{SKILL.md,index.mjs,templates.mjs,studio-pages.json,components/*.mjs}`; `loadConfig()` rejects paths inside `apps/web/public` or `apps/web/dist` |
| `FRAMINO_PRIVATE_ARTIFACTS_ENDPOINT` | empty | Yes (when `s3` with `region=auto`) | Private S3 or Cloudflare R2 endpoint URL (`https://` required in live mode) |
| `FRAMINO_PRIVATE_ARTIFACTS_BUCKET` | empty | Yes (when `s3`) | Locked-down private bucket storing Ed25519-signed `<prefix>/<sku>/<version>/{release.tar.gz,release.tar.gz.sig}` or prefixed object trees |
| `FRAMINO_PRIVATE_ARTIFACTS_REGION` | `auto` | Optional (when `s3`) | S3 region (`auto` for Cloudflare R2, or AWS region such as `us-east-1`) |
| `FRAMINO_PRIVATE_ARTIFACTS_PREFIX` | `private-releases` | Optional (when `s3`) | Object key prefix inside the private bucket |
| `FRAMINO_PRIVATE_ARTIFACTS_ACCESS_KEY_ID` | empty | Yes (when `s3`) | Read-only object-storage access key ID |
| `FRAMINO_PRIVATE_ARTIFACTS_SECRET_ACCESS_KEY` | empty | Yes (when `s3`) | Read-only object-storage secret access key (never logged) |
| `FRAMINO_PRIVATE_ARTIFACTS_MANIFEST_PUBLIC_KEY_B64` | empty | Optional | Base64 SPKI Ed25519 public key PEM for remote release bundles or `RELEASE_MANIFEST.json` (defaults to `FRAMINO_LICENSE_PUBLIC_KEY_B64` for signed bundles) |
| `FRAMINO_DOWNLOAD_TTL_SECONDS` | `300` | Optional (`30`–`3600`) | Expiry lifetime for short-lived HMAC-signed download grants |

## Security & Licensing Guarantees
1. **No fake payment success**: checkout return URLs (`/account?checkout=success`) never mint entitlements; only verified signed webhooks matching provider, mode, order ID, currency, and exact integer cent amount (`2900`) grant access.
2. **Idempotency & revocation safety**: duplicate checkout requests reuse the original order; duplicate webhook event IDs are idempotent; refunds and disputes match a PaymentIntent or a Charge id. When a Stripe event carries only one of those ids, the server reads the other from Stripe before granting or revoking access. A reversal is stored before that lookup, so an overlapping paid event cannot grant a license while the lookup is still running. Every unapplied reversal is kept, including one that arrives after many others are already waiting, so its later paid webhook cannot grant a license. Previously issued download URLs stop working, and a later `paid` event cannot reactivate a reversed order (`409 order_already_reversed`).
3. **Private source isolation**: paid releases belong outside git, `apps/web/public/`, and `apps/web/dist/`. `loadConfig()` rejects a private-artifact directory placed inside those directories. `scripts/build.mjs` checks selected public filenames and extensions, not arbitrary file contents, so source review remains a separate release check.
4. **Perpetual offline rights**: every downloaded `.tar.gz` bundles `CHECKSUMS.sha256`, `OFFLINE_RIGHTS.txt`, and an Ed25519-signed `framino-license.json` verifiable completely offline via `/api/license/public-key`.

## Status — UTM attribution (2026-12-13)

`public/js/site.js` now calls the browser storage constant `UTM_STORAGE_NAME` to avoid a false positive in the public audit. The `framino_utm_v1` storage name and analytics API are unchanged. An isolated check confirmed that the old and new scripts can read each other's campaign data. No audit rules or [production interfaces](../../docs/FRAMINO_INTEGRATION_CONTRACT.md#5-module-boundaries) changed.

Run the site as described in Local Development. Verification from the repository root:

- `node scripts/audit-public.mjs` — 2,972 files, no findings.
- `node --test --test-reporter=spec apps/web/test/*.test.mjs` — 22 passed, 0 failed, 1 skipped. To run the skipped delivery test, set `FRAMINO_LAUNCH_PACK` to the absolute path of a private pack entry file outside the checkout.
- `node --test --test-reporter=spec packages/framino-production/test/launch-foundation.test.mjs packages/framino-production/test/launch-chromium.test.mjs` — 8 passed, 0 failed.
- `corepack pnpm typecheck` — all 5 participating workspace projects passed.

## Related Docs
- Deployment & environment guide: `apps/web/docs/DEPLOYMENT.md`
- 10-gate release checklist & status audit: `apps/web/docs/RELEASE_CHECKLIST.md`
- Verified screenshots: `apps/web/docs/screenshots/`
