# Framino 2.0 Release Checklist & Verification Report

**Scope:** Framino 2.0 unified integration (`aircrushin/framino-integrate` — combining w1 Catalog/Release Hosting, w2 Codex CLI/Windows Fixes, w3 Studio Brand/i18n/Sandbox Hardening, and w4 Showcase/Production Commerce Adapters)
**Production Release Status:** **NOT READY FOR LIVE BILLING** (commerce safety kill-switch remains `FRAMINO_PAYMENT_MODE=disabled` / `FRAMINO_ALLOW_LIVE_PAYMENTS=false` pending out-of-repo paid Launch Kit source pack, Slot 06 ATLAST external product assets, production hosting/credentials, `gitleaks` scan, and explicit maintainer approval).

---

## 1. Integrated Deliverables Checklist

- [x] **Six core public routes built in standalone `apps/web` (`@framino/web`)**: `/`, `/skills`, `/skills/[slug]`, `/showcase`, `/pricing`, `/docs` (plus `/account`, `/launch`, `/checkout/test`).
- [x] **Authoritative 30-component & 5-template catalog alignment with drift guard (w1)**: `apps/web/src/catalog/skills-catalog.mjs` derives read-only from `skills/framino-launch/catalog.mjs` (5 free live + 25 paid metadata specs; zero paid source in public repo), enforced by `apps/web/scripts/build.mjs` and `apps/web/test/catalog-alignment.test.mjs`.
- [x] **Verified Codex CLI + Claude Code transcripts & Windows CLI fixes (w2)**: Gate 1 verified with real `codex-cli 0.180.0` + Claude Code transcripts in `docs/FRAMINO_2_AGENT_TRANSCRIPTS.md` and Windows compatibility fixes in `skills/framino-launch/launch.mjs` and `packages/framino-production/test/agent-router-cli.test.mjs`.
- [x] **Studio brand controls, 5-locale i18n & iframe sandbox hardening (w3)**: project-level brand controls persisted in `film.html`, 5-locale coverage (`en`, `zh-CN`, `ja`, `ko`, `es`), iframe sandbox isolation & security review (`docs/FRAMINO_STUDIO_SANDBOX_REVIEW.md`), and Windows Studio render verification (`1920x1080` H.264).
- [x] **Unified production commerce, email & signed S3/R2 private hosting (w1 + w4)**:
  - Shared PostgreSQL store adapter (`src/commerce/postgres-store.mjs`, `src/commerce/pg-wire.mjs`, `migrations/001_commerce_schema.sql`, `scripts/migrate.mjs`) alongside local JSON default (`CommerceStore`).
  - Pluggable transactional email delivery (`src/commerce/email-adapter.mjs`: `resend`, `postmark`, `webhook`, and non-production `memory` default; live mode fails closed on `memory`).
  - Unified private artifact storage (`src/commerce/artifact-storage.mjs` + `src/commerce/distribution.mjs`) using one `FRAMINO_PRIVATE_ARTIFACTS_*` env contract: local mounted volume or zero-dep AWS SigV4 S3/R2 defaulting to `package-release.mjs` Ed25519-signed bundles (`layout=bundle`: `release.tar.gz` + `.sig`, verified fail-closed before gunzip) with explicit opt-in prefixed object trees (`layout=objects`, fail-closed Ed25519 `RELEASE_MANIFEST.json`/`.sig` verification), plus `install-kit.mjs` install command formatting and `verifyKit` offline verification.
- [x] **Two launch tiers only**: Free ($0 MIT) and Launch Kit ($29 one-time). Deferred tiers remain blocked (`400 sku_not_purchasable`).
- [ ] **Ten real showcase videos (Gate 8)**: **9 of 10 published and verified** via `openfilm render --fps 24`, `ffprobe`, and SHA-256 checksums (`1920x1080` or `1080x1920`, H.264 `yuv420p`) on `/showcase` (with slots 01 and 02 featured on `/` linking to `/showcase`). **Slot 06 (`atlast-feature-launch`) remains explicitly `pending_render`** pending external ATLAST docs and UI captures.
- [ ] **All ten release gates confirmed for live billing**: Gates 1, 4, 5, 6 verified; Gate 7 is enforced in `skills/framino-launch` (`router.mjs`/`ledger-bridge.mjs`) and manifest-bound `skills/framino-production/ledger.mjs` while direct unrouted `openfilm get video` CLI invocations still rely on per-clip Studio confirmation; Gates 2, 3, 8, 9 await external private pack, Slot 06 ATLAST assets, live infrastructure/credentials, and `gitleaks`; Gate 10 awaits intentional live activation.

---

## 2. Ten Release Gates (`docs/FRAMINO_2_LAUNCH.md`)

| # | Release Gate | Status | Evidence / Blocker |
| --- | --- | --- | --- |
| 1 | Codex and Claude Code produce real videos; preserve transcripts | **Verified (w2)** | Both Claude Code (2026-12-10) and `codex-cli 0.180.0` (2026-12-27) real zero-API-spend 1080p MP4 transcripts archived and `ffprobe`-verified in `docs/FRAMINO_2_AGENT_TRANSCRIPTS.md`. |
| 2 | 30 tested original reusable components | **Public Contract Aligned / Private Pack External** | All 30 component slugs, schemas, durations, ratios, and access tiers align read-only from `skills/framino-launch/catalog.mjs` (`catalog-alignment.test.mjs` + `scripts/build.mjs`). 5 free MIT components are live; 25 paid component renderers live strictly outside the public repo (`FRAMINO_LAUNCH_PACK`). |
| 3 | Five tested complete templates | **Public Contract & Signed Delivery Ready / Private Pack External** | 1 free template (`saas-product-launch`) live; 4 paid templates aligned in `TEMPLATE_CATALOG`. `remote-release-hosting.test.mjs` verifies `package-release.mjs` Ed25519 bundle signing, S3/R2 SigV4 fail-closed delivery, `verifyKit` offline verification, and `install-kit.mjs` command formatting against a synthetic staged fixture; `launch-kit-delivery.test.mjs` (which executes `stage-kit.mjs` and `install-kit.mjs` end-to-end) remains skipped until the out-of-repo `FRAMINO_LAUNCH_PACK` is supplied. |
| 4 | A complete promotional video without any model API, rendered and reviewed | **Verified (9 local renders)** | 9 real 1080p MP4s rendered locally at $0 model API spend via `openfilm render --fps 24` and published in `apps/web/public/media/`. |
| 5 | Generated project editable in Studio, save/reopen round-trip verified | **Verified (w3)** | Studio native motion editing, project brand controls, 5-locale UI, iframe sandbox hardening (`docs/FRAMINO_STUDIO_SANDBOX_REVIEW.md`), save/reopen round-trip, and `1920x1080` render pass in `packages/openfilm/studio/framino-motion.test.mjs` (4/4). |
| 6 | Local 1080p MP4 verified by `ffprobe` | **Verified** | All 9 published showcase MP4s (`1920x1080` or `1080x1920`, H.264 `yuv420p`, 24 fps, SHA-256 locked) plus Codex/Claude Code and Studio renders verified via `ffprobe`. |
| 7 | Paid calls blocked without budget and plan-bound user approval | **Partially Verified (`framino-launch` Enforced / Direct `openfilm get video` Pending)** | `skills/framino-launch` (`router.mjs` + `ledger-bridge.mjs`) enforces fail-closed `planHash` binding, budget caps, and session-scoped spend confirmation (`@framino/production` tests), and `skills/framino-production/ledger.mjs` enforces manifest-bound `plan_hash` + budget ceilings when configured (`skills/framino-production/ledger.test.mjs`). Direct unrouted `skills/framino-production` / `openfilm get video` CLI invocations still rely on script/storyboard approval and per-clip Studio confirmation. |
| 8 | Actual showcase videos on website | **9/10 Published (1 External Pending)** | `/` embeds Slots 01 and 02 and links to `/showcase`, where all 9 published films (Slots 01–05 and 07–10) are published with real 1080p MP4s, poster frames, HTTP `206` range streaming, and canonical component links. Slot 06 (`atlast-feature-launch`) remains `pending_render` awaiting verified ATLAST docs and captures. |
| 9 | Payment, entitlement, private download and installation verified end to end | **Adapters & Signed Delivery Verified in Sandbox / Contract Tests** | Stripe, Lemon Squeezy, Sandbox, transactional PostgreSQL + `001_commerce_schema.sql`, Resend/Postmark/Webhook email, unified Local/S3-R2 SigV4 storage with fail-closed Ed25519 verification (`bundle` default + opt-in `objects`), `package-release.mjs` signing, `verifyKit` offline checks, and `install-kit.mjs` command output verified in `@framino/web` unit/contract tests (`launch-kit-delivery.test.mjs` end-to-end `stage-kit.mjs`/`install-kit.mjs` execution awaits external `FRAMINO_LAUNCH_PACK`). Live activation awaits production credentials, managed infra, external private pack upload, and `gitleaks`. |
| 10 | First real paid users | **Not Started (Pre-Launch)** | Blocked until gates 1–9 complete and live billing kill-switch (`FRAMINO_PAYMENT_MODE=live` / `FRAMINO_ALLOW_LIVE_PAYMENTS=true`) is explicitly approved. |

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

## 4. Verified Full-Repo Regression Results

Executed locally on integration branch `aircrushin/framino-integrate` (2026-12-27):

1. **`corepack pnpm -r --if-present typecheck`**: **PASS — 5/5 workspace projects** (`apps/web`, `packages/framino-production`, `packages/openfilm`, `packages/shared`, `apps/desktop`).
2. **`corepack pnpm --filter @framino/production test`**: **PASS — 87 passed, 0 failed, 1 skipped** (external `FRAMINO_LAUNCH_PACK` private pack test skipped when unset; includes Windows symlink & CLI router tests).
3. **`node --test skills/framino-production/ledger.test.mjs`**: **PASS — 11 passed, 0 failed, 0 skipped**.
4. **Studio build & test suite**:
   - `corepack pnpm --filter openfilm run build:ui`: **PASS** (Vite production bundle built cleanly).
   - `node --test packages/openfilm/studio/ui/src/lib/framino-motion.test.ts packages/openfilm/studio/ui/src/lib/i18n-placeholders.test.ts packages/openfilm/studio/server/bridge.test.mjs packages/openfilm/studio/server/server.test.mjs`: **PASS — 74 passed, 0 failed, 2 skipped** (expected skips: Windows Developer Mode symlink test and external private pack test).
   - `FRAMINO_TEST_RENDER=1 node --test packages/openfilm/studio/framino-motion.test.mjs`: **PASS — 4 passed, 0 failed, 0 skipped** (includes real `1920x1080` H.264 120-frame render, project brand controls, iframe sandbox isolation, and 5-locale UI verification).
   - `node --test packages/openfilm/studio/library-trial.test.mjs`: **PASS — 12 passed, 0 failed, 0 skipped**.
5. **`apps/web` checks**:
   - `npm run typecheck`: **PASS** (0 errors).
   - `npm run build`: **PASS** (`37 files in dist/public (components=30, freeLive=5, showcase=9/10)`).
   - `npm test`: **PASS — 33 passed, 0 failed, 2 skipped** (expected skips: `launch-kit-delivery.test.mjs` without external `FRAMINO_LAUNCH_PACK`, and POSIX symlink test on `win32`), covering `catalog-alignment.test.mjs` (3/3), `remote-release-hosting.test.mjs` (4/4), `commerce-adapters.test.mjs` (5/5), `commerce-security.test.mjs` (11/11), `e2e-checkout-download.test.mjs` (1/1), `motion-license.test.mjs` (4/5, 1 skip), `web-and-seo.test.mjs` (5/5).
   - `node scripts/verify-browser.mjs`: **PASS — `ok: true`, 0 failures** across 16 desktop/mobile route checks, live preview iframe, `/showcase` 1080p video decode, and interactive browser checkout/auth E2E.
6. **Public safety & git hygiene**: `node scripts/audit-public.mjs --no-secrets` (`No findings.`) and `git diff --check main...HEAD` (clean).

---

## 5. Remaining External Blockers Before Live Production Launch

1. **Out-of-Repo Paid Launch Kit Source Pack (`FRAMINO_LAUNCH_PACK`)**: Supply the maintainer-controlled private source pack (25 paid components + 4 paid templates) outside Git to run `stage-kit.mjs`, `package-release.mjs`, and the currently skipped `launch-kit-delivery.test.mjs` + private-pack tests.
2. **Slot 06 (ATLAST) External Product Assets**: Verified ATLAST documentation, approved feature copy, and real product UI captures are needed to render and publish Slot 06.
3. **Production Hosting Infrastructure & Credentials**: Provision managed PostgreSQL (`DATABASE_URL` + `npm run db:migrate`), production transactional email credentials (`RESEND_API_KEY` / `POSTMARK_SERVER_TOKEN` / webhook), private S3/R2 bucket with uploaded Ed25519-signed Launch Kit v1.0.0 bundle, persistent `FRAMINO_SESSION_SECRET` and Ed25519 signing keys, and live Stripe or Lemon Squeezy credentials.
4. **Full Secret Scan (`gitleaks`)**: Run `node scripts/audit-public.mjs` with `gitleaks` installed (CI or release machine) in addition to the local `--no-secrets` pass.
5. **Explicit Live Billing Kill-Switch Approval**: Keep `FRAMINO_PAYMENT_MODE=disabled` and `FRAMINO_ALLOW_LIVE_PAYMENTS=false` until all release gates pass and maintainers explicitly authorize live charging.
