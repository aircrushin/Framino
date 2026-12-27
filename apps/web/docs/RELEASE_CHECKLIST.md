# Framino 2.0 Release Checklist & Verification Report (Agent 5)

**Scope:** GitHub Issue #6 (`[Framino 2.0 / P0] Agent 5 — Commerce, website and release`)
**Branch:** `feat/framino-2-commerce` (branched from `feat/framino-2-launch-foundation`)
**Production Release Status:** **NOT READY FOR LIVE BILLING** (commerce safety kill-switch remains `FRAMINO_PAYMENT_MODE=disabled` / `FRAMINO_ALLOW_LIVE_PAYMENTS=false` pending Agents 1–4 deliverables, remaining showcase renders, and production credentials).

---

## 1. Issue #6 Acceptance Checklist

- [x] **Six core public routes built in standalone `apps/web` (`@framino/web`)**: `/`, `/skills`, `/skills/[slug]`, `/showcase`, `/pricing`, `/docs` (plus `/account`, `/launch`, `/checkout/test`). Studio and CLI untouched.
- [x] **English-first brand positioning & design**: `Framino — The Agent-Native Video Creation Toolkit` / `From idea to film. Without the friction.`; Warm Cream, Soft Mint, Sage Green, Forest Green palette; real videos centered; no third-party video model count marketing; no decorative AI gradients or fake testimonials.
- [x] **Two launch tiers only**: Free ($0 MIT: 5 components, 1 template, local render, Studio) and Launch Kit ($29 one-time: 30 components, 5 templates, commercial output rights, private versioned distribution, perpetual offline rights for purchased version). Creator Kit, Ads Kit, All Access, AI Credits, cloud render, and third-party marketplace are explicitly deferred and rejected by `/api/checkout/sessions` (`400 sku_not_purchasable`).
- [x] **Signed webhook verification, idempotent orders, server-side entitlements & test checkout**: Stripe (`Stripe-Signature` HMAC + 300s replay tolerance), Lemon Squeezy (`X-Signature` HMAC), and Sandbox test adapter verified; checkout return URLs never fake payment success; refund/dispute webhooks revoke entitlements and block delayed `paid` reactivation (`409`).
- [x] **Private versioned distribution & offline rights**: `FRAMINO_PRIVATE_ARTIFACTS_DIR` enforced outside `apps/web/public` and `apps/web/dist`; paid component preview returns `403 paid_component_private`; signed short-lived download grants stream `.tar.gz` bundles with `CHECKSUMS.sha256`, `OFFLINE_RIGHTS.txt`, and Ed25519-signed `framino-license.json`.
- [x] **SEO, Growth Funnel & Launch Assets**: canonical URLs, meta/OG/Twitter tags, dynamic `/robots.txt`, `/sitemap.xml`, `/og/*.svg`, JSON-LD (`SoftwareApplication`, `ItemList`, `BreadcrumbList`, `VideoObject`, `Product`, `HowTo`), first-party UTM & funnel telemetry (`/api/analytics/event`), and `/launch` channel copy for Product Hunt, Hacker News, X, and Reddit.
- [ ] **Ten real showcase videos**: **2 of 10 published and verified** (`framino-launch-16x9.mp4`, `framino-vertical-9x16.mp4`); **8 of 10 explicitly marked `pending_render`** until real product captures and renders complete (no fabricated renders).
- [x] **End-to-end checkout, auth, download & browser verification tests**: automated unit, security, E2E archive, and headless Playwright tests passing (see Section 4).
- [ ] **All ten release gates in `docs/FRAMINO_2_LAUNCH.md` confirmed**: 5 gates satisfied or verified in sandbox; 5 gates remain open (see Section 2).

---

## 2. Ten Release Gates (`docs/FRAMINO_2_LAUNCH.md`)

| # | Release Gate | Status | Evidence / Blocker |
| --- | --- | --- | --- |
| 1 | Codex and Claude Code produce real videos; preserve transcripts | **Blocked (Agent 3)** | Agent 3 PR #7 includes a real Claude Code run; live Codex CLI transcript still pending capture in a Codex runtime. |
| 2 | 30 tested original reusable components | **Contract & Web Catalog Aligned (Private Pack Hosted Out-of-Band)** | All 30 component slugs, categories, access tiers, durations, aspect ratios, and schemas in `@framino/web` now derive read-only from `skills/framino-launch/catalog.mjs` and are enforced by `catalog-alignment.test.mjs` and `scripts/build.mjs`. The 25 paid implementations remain strictly outside the public repo and are packaged via `stage-kit.mjs` + `package-release.mjs`. |
| 3 | Five tested complete templates | **Contract & Delivery Pipeline Ready (Private Pack Hosted Out-of-Band)** | All 5 template specs (`saas-product-launch`, `website-showcase`, `feature-announcement`, `app-introduction`, `brand-launch-film`) are aligned across CLI and web; Ed25519-signed remote S3/R2 and mounted-volume delivery is verified in `remote-release-hosting.test.mjs` and `launch-kit-delivery.test.mjs`. |
| 4 | A complete promotional video without any model API, rendered and reviewed | **Verified (2 renders)** | `apps/web/public/media/framino-launch-16x9.mp4` and `framino-vertical-9x16.mp4` rendered locally ($0 API spend) and inspected. |
| 5 | Generated project editable in Studio, save/reopen round-trip verified | **Blocked (Agent 4)** | Native `film.html` round-trip passes foundation tests; full Studio component browser/inspector/locale round-trip owned by Agent 4. |
| 6 | Local 1080p MP4 verified by `ffprobe` | **Verified** | `framino-launch-16x9.mp4`: `1920x1080`, `h264`, `24fps`, `30.000s`, `1,436,842` bytes. `framino-vertical-9x16.mp4`: `1080x1920`, `h264`, `24fps`, `30.000s`, `2,122,268` bytes. |
| 7 | Paid calls blocked without budget and plan-bound user approval | **Verified (foundation & Agent 3)** | `packages/framino-production/test/launch-foundation.test.mjs` (6/6 PASS) enforces fail-closed routing; full ledger bridge in Agent 3 PR #7. |
| 8 | Actual showcase videos on website | **Partial (2/10 published)** | 2 verified MP4s live on `/` and `/showcase` with range streaming (`206`) and poster frames; 8 slots explicitly tracked as `pending_render` (LiveDrop, Sera, promptMinder, ATLAST, and 4 additional real product cuts). |
| 9 | Payment, entitlement, private download and installation verified end to end | **Verified in Sandbox / Test Mode** | Proven via `commerce-security.test.mjs`, `e2e-checkout-download.test.mjs`, and `verify-browser.mjs`. Live payment provider verification awaits production Stripe/Lemon Squeezy account, durable DB adapter, private release hosting, and transactional email delivery. |
| 10 | First real paid users | **Not Started (Pre-Launch)** | Blocked until gates 1–9 complete and live billing is intentionally approved and enabled. |

---

## 3. Showcase Ledger Status (10 Slots)

| Slot | Title | Ratio | Status | Verified Artifact |
| --- | --- | --- | --- | --- |
| 01 | Framino Launch Cut (16:9) | 16:9 | `published` | `public/media/framino-launch-16x9.mp4` (`1920x1080`, 24fps, 30.0s, H.264) |
| 02 | Framino Vertical Cut (9:16) | 9:16 | `published` | `public/media/framino-vertical-9x16.mp4` (`1080x1920`, 24fps, 30.0s, H.264) |
| 03–10 | LiveDrop, Sera, promptMinder, ATLAST & 4 planned cuts | 16:9 / 9:16 | `pending_render` | Explicitly marked pending on `/showcase`; zero fabricated renders or quotes |

---

## 4. Verified Test & Audit Results

All commands below were executed locally on `feat/framino-2-commerce`:

1. **`cd apps/web && npm run typecheck`**: **PASS** (0 errors via `tsc --noEmit -p apps/web/tsconfig.json`).
2. **`cd apps/web && npm run build`**: **PASS** (`23 files in dist/public (components=30, freeLive=5, showcase=2/10)`, private-source & `window.film` checks passed).
3. **`cd apps/web && npm test`**: **PASS — 11/11 tests, 0 failures**:
   - `commerce-security.test.mjs` (5/5): kill-switch & private-artifacts-dir path guard, disabled mode + deferred SKU rejection, idempotent Stripe checkout + signed webhook + replay protection + refund revocation + delayed paid rejection (`409`), Lemon Squeezy signed webhook adapter, passwordless auth + single-use code + cross-account isolation + path traversal/tampered token/malformed cookie safety.
   - `e2e-checkout-download.test.mjs` (1/1): UTM landing -> checkout -> tampered sig `401` -> signed webhook `200` -> passwordless login -> Ed25519 offline license verify -> signed `.tar.gz` download -> `CHECKSUMS.sha256` & embedded license verify -> funnel summary -> logout invalidation.
   - `web-and-seo.test.mjs` (5/5): read-only motion protocol (5 free / 30 catalog), showcase ledger (2 published / 8 pending), all SSR routes + JSON-LD + security headers + `/account` noindex, SEO endpoints (`/robots.txt`, `/sitemap.xml`, `/og/*.svg`) + paid preview `403` + byte-range `206` + XSS escaping, `dist/public` build assertions.
4. **`cd apps/web && node scripts/verify-browser.mjs --screenshots`**: **PASS — 0 failures**:
   - 16/16 viewport checks (`1440x900` and `375x812` across `/`, `/skills`, `/skills/title-reveal`, `/showcase`, `/pricing`, `/docs`, `/account`, `/launch`): HTTP `200`, `0px` horizontal overflow, `0` broken images, `0` console errors.
   - Live motion preview iframe `window.film.frame` verified (`previewIframeLoaded: true`).
   - `/showcase` `<video>` decoded (`readyState: 4`, `1920x1080`, `30s`).
   - Full interactive browser E2E (`/pricing` -> `/checkout/test` bad sig `401` + signed paid webhook -> `/account` sign-in -> Active badge, download button, license link): **PASS**.
5. **Monorepo Regression Checks**:
   - `pnpm -r --if-present typecheck`: **PASS** across all 5 workspace projects (`apps/web`, `packages/shared`, `packages/framino-production`, `packages/openfilm`, `apps/desktop`).
   - `node --test packages/framino-production/test/launch-foundation.test.mjs`: **PASS** (6/6).
   - `pnpm check:pack`: **PASS** (`openfilm@0.3.2: 1868 files`, "The packages hold what they should.").
6. **Public Repository Audit**:
   - `node scripts/audit-public.mjs --no-secrets`: **PASS** (`No findings.` — verified after adding all docs and code).
   - **Unverified Limitation**: `gitleaks` is not installed in this local environment, so `node scripts/audit-public.mjs` without `--no-secrets` exits `1 (ENOENT)`. A manual regex scan across `apps/web` confirmed zero hardcoded credentials, private keys, or personal home paths; full `gitleaks` verification must run in GitHub Actions CI.

---

## 5. Open Blockers Before Live Production Launch

1. **Payment Provider Live Credentials**: No live Stripe or Lemon Squeezy merchant account/keys exist in this environment.
2. **Production Persistence & Email Delivery**: Replace local JSON `CommerceStore` with Postgres/Supabase/Neon (or persistent volume host), mount external private object storage for `FRAMINO_PRIVATE_ARTIFACTS_DIR`, and wire SMTP/Resend/Postmark for live login codes.
3. **Upstream Agents 1–4**: 30-component Launch Kit private release bundle (Agent 2), full Studio inspector/localization round-trip (Agent 4), and live Codex CLI transcript (Agent 3).
4. **Remaining 8 Showcase Renders**: Capture and render real product videos for LiveDrop, Sera, promptMinder, ATLAST, and the remaining 4 showcase slots.
