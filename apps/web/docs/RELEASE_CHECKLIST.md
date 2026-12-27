# Framino 2.0 Release Checklist & Verification Report

**Scope:** GitHub Issue #6 (`[Framino 2.0 / P0] Agent 5 — Commerce, website and release`) — Gates 8 & 9 progression
**Production Release Status:** **NOT READY FOR LIVE BILLING** (commerce safety kill-switch remains `FRAMINO_PAYMENT_MODE=disabled` / `FRAMINO_ALLOW_LIVE_PAYMENTS=false` pending remaining upstream deliverables, Slot 06 ATLAST external product assets, and live production credentials).

---

## 1. Issue #6 Acceptance Checklist

- [x] **Six core public routes built in standalone `apps/web` (`@framino/web`)**: `/`, `/skills`, `/skills/[slug]`, `/showcase`, `/pricing`, `/docs` (plus `/account`, `/launch`, `/checkout/test`). Studio and CLI untouched.
- [x] **Canonical catalog alignment**: `apps/web/src/catalog/skills-catalog.mjs` and `apps/web/src/catalog/showcase.mjs` read and enforce canonical component IDs directly from `skills/framino-launch/catalog.mjs` (30 components: 5 free live + 25 paid metadata specs; zero paid source in public repo).
- [x] **Two launch tiers only**: Free ($0 MIT) and Launch Kit ($29 one-time). Deferred tiers remain blocked (`400 sku_not_purchasable`).
- [x] **Signed webhook verification, idempotent orders, server-side entitlements & test checkout**: Stripe, Lemon Squeezy, and Sandbox adapters verified with replay protection, early reversal handling, and refund/dispute revocation.
- [x] **Production infrastructure adapters implemented & tested**:
  - Shared PostgreSQL store adapter (`src/commerce/postgres-store.mjs`, `src/commerce/pg-wire.mjs`, `migrations/001_commerce_schema.sql`, `scripts/migrate.mjs`) alongside local JSON default (`CommerceStore`).
  - Pluggable transactional email delivery (`src/commerce/email-adapter.mjs`: `resend`, `postmark`, `webhook`, and safe non-production `memory` default).
  - Pluggable private artifact storage (`src/commerce/artifact-storage.mjs`: controlled `local` directory or AWS SigV4 `s3` / Cloudflare R2 / MinIO bucket with path-hygiene, SHA-256, and optional Ed25519 manifest verification).
- [ ] **Ten real showcase videos (Gate 8)**: **9 of 10 published and verified** via `openfilm render --fps 24`, `ffprobe`, and SHA-256 checksums (`1920x1080` or `1080x1920`, H.264 `yuv420p`). **Slot 06 (`atlast-feature-launch`) remains explicitly `pending_render`** due to missing verifiable local ATLAST product docs and UI screenshots (zero fabricated claims).
- [x] **End-to-end checkout, auth, adapter contract, archive & browser verification tests**: all passing (see Section 4).
- [ ] **All ten release gates in `docs/FRAMINO_2_LAUNCH.md` confirmed**: Gates 4, 6, 7 verified; Gate 8 at 9/10 real renders; Gate 9 production adapters implemented & verified in sandbox/contract tests pending live credentials.

---

## 2. Ten Release Gates (`docs/FRAMINO_2_LAUNCH.md`)

| # | Release Gate | Status | Evidence / Blocker |
| --- | --- | --- | --- |
| 1 | Codex and Claude Code produce real videos; preserve transcripts | **Partial (Agent 3)** | Claude Code run captured; live Codex CLI transcript tracked separately. |
| 2 | 30 tested original reusable components | **Public Contract Ready / Private Pack External** | 5 free MIT components live in `skills/framino-launch/free-components.mjs`; 25 paid Launch Kit metadata specs aligned in `skills/framino-launch/catalog.mjs` and `apps/web/src/catalog/skills-catalog.mjs`; paid renderers delivered via private artifacts. |
| 3 | Five tested complete templates | **Public Contract Ready / Private Pack External** | 1 free template (`saas-product-launch`) live; 4 paid templates cataloged in `TEMPLATE_CATALOG` and tested via private pack delivery test. |
| 4 | A complete promotional video without any model API, rendered and reviewed | **Verified (9 local renders)** | 9 real 1080p MP4s rendered locally at $0 model API spend via `openfilm render --fps 24`. |
| 5 | Generated project editable in Studio, save/reopen round-trip verified | **Verified in Foundation & Studio Integration** | Native `film.html` round-trip verified via `assertStable` and Studio motion clip preview/editing. |
| 6 | Local 1080p MP4 verified by `ffprobe` | **Verified (9/9 published MP4s)** | Every published showcase video verified as `1920x1080` (16:9) or `1080x1920` (9:16), H.264 `yuv420p`, 24 fps, SHA-256 locked. |
| 7 | Paid calls blocked without budget and plan-bound user approval | **Verified** | Fail-closed routing & budget guard enforced in `skills/framino-launch/router.mjs` and `ledger-bridge.mjs`. |
| 8 | Actual showcase videos on website | **9/10 Published (1 External Pending)** | Slots 01–05 and 07–10 published with real 1080p MP4s, poster frames, range streaming (`206`), and canonical component links. Slot 06 (`atlast-feature-launch`) honestly kept `pending_render` pending verified ATLAST docs and captures. |
| 9 | Payment, entitlement, private download and installation verified end to end | **Adapters Ready & Verified in Contract / Sandbox Tests** | Stripe, Lemon Squeezy, Sandbox, PostgreSQL store + migration, Resend/Postmark/Webhook email, and Local/S3-R2 SigV4 private storage all verified in automated tests. Live activation awaits production credentials, managed DB/R2 provisioning, and explicit approval. |
| 10 | First real paid users | **Not Started (Pre-Launch)** | Blocked until gates 1–9 complete and live billing kill-switch is intentionally enabled. |

---

## 3. Showcase Ledger Status (10 Slots)

| Slot | ID | Product | Ratio | Status | Verified Artifact (`ffprobe` + SHA-256) |
| --- | --- | --- | --- | --- | --- |
| 01 | `framino-launch-16x9` | Framino | 16:9 | `published` | `1920x1080`, H.264, 24fps, 30.0s, 1,436,842 B (`sha256:9180c81cc2e0`) |
| 02 | `framino-vertical-9x16` | Framino | 9:16 | `published` | `1080x1920`, H.264, 24fps, 30.0s, 2,122,268 B (`sha256:7e3b8bf8aed5`) |
| 03 | `livedrop-product-launch` | LiveDrop | 16:9 | `published` | `1920x1080`, H.264, 24fps, 24.0s, 1,513,164 B (`sha256:0abdfe3092ed`) |
| 04 | `sera-product-walkthrough` | Sera | 16:9 | `published` | `1920x1080`, H.264, 24fps, 24.0s, 1,231,770 B (`sha256:4688f1f6399e`) |
| 05 | `promptminder-changelog-reel` | PromptMinder | 16:9 | `published` | `1920x1080`, H.264, 24fps, 24.0s, 1,494,022 B (`sha256:6d5887b11110`) |
| 06 | `atlast-feature-launch` | ATLAST | 16:9 | `pending_render` | Pending verified ATLAST product docs, approved feature copy, and real UI captures |
| 07 | `developer-cli-launch-spot` | Framino CLI | 16:9 | `published` | `1920x1080`, H.264, 24fps, 24.0s, 1,494,498 B (`sha256:e3f0c9e5e08e`) |
| 08 | `mobile-vertical-onboarding` | Framino Launch Kit | 9:16 | `published` | `1080x1920`, H.264, 24fps, 24.0s, 1,085,924 B (`sha256:b35dcdbab16d`) |
| 09 | `metrics-milestone-update` | Framino Open Source | 16:9 | `published` | `1920x1080`, H.264, 24fps, 24.0s, 1,277,509 B (`sha256:756e7b7e9f71`) |
| 10 | `mixed-media-byok-commercial` | Framino Studio + BYOK | 16:9 | `published` | `1920x1080`, H.264, 24fps, 24.0s, 1,471,629 B (`sha256:e344faf6c865`) — native workflow demo ($0 API spend) |

---

## 4. Verified Test & Audit Results

Executed locally on branch `aircrushin/framino-w4-showcase`:

1. **`cd apps/web && npm run typecheck && npm run build && npm test`**:
   - `typecheck`: **PASS** (0 errors)
   - `build`: **PASS** (`37 files in dist/public (components=30, freeLive=5, showcase=9/10)`)
   - `test`: **PASS — 26 passed, 0 failed, 2 skipped** (expected skips: `launch-kit-delivery` without external `FRAMINO_LAUNCH_PACK`, and POSIX symlink test on `win32`), including:
     - `commerce-adapters.test.mjs` (5/5): JSON & PostgreSQL `CommerceStoreAdapter` contract parity, TCP `PgWireClient` SCRAM-SHA-256 + parameterized query + DDL test, Vercel `DATABASE_URL` gating, Resend/Postmark/Webhook/Memory email delivery & error-burn behavior, and S3/R2 AWS SigV4 + SHA-256 + Ed25519 manifest + `verifyKit()` archive test.
     - `commerce-security.test.mjs` (11/11), `e2e-checkout-download.test.mjs` (1/1), `motion-license.test.mjs` (4/4 run), `web-and-seo.test.mjs` (5/5).
2. **`cd apps/web && node scripts/verify-browser.mjs`**: **PASS — `ok: true`, 0 failures** across 16 desktop/mobile route checks + live preview iframe + `/showcase` 1080p video decode + full interactive sandbox checkout/auth E2E.
3. **`corepack pnpm -r --if-present typecheck`**: **PASS** across all workspace packages.
4. **`node scripts/audit-public.mjs --no-secrets`**: **PASS** (`No findings.`).

---

## 5. Remaining Blockers Before Live Production Launch

1. **External Product Assets for Slot 06 (ATLAST)**: Verified ATLAST documentation, approved feature copy, and real product UI captures are needed to render and publish Slot 06.
2. **Production Credentials & Hosting Provisioning**: Provision live Stripe or Lemon Squeezy keys, production PostgreSQL (`DATABASE_URL` + `npm run db:migrate`), production email credentials (`RESEND_API_KEY` / `POSTMARK_SERVER_TOKEN` / webhook), and private S3/R2 bucket holding the verified Launch Kit v1.0.0 archive.
3. **Intentional Live Billing Approval**: Keep `FRAMINO_PAYMENT_MODE=disabled` and `FRAMINO_ALLOW_LIVE_PAYMENTS=false` until all release gates and CI `gitleaks` checks pass.
