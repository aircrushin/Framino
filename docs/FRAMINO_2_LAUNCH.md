# Framino 2.0 — Launch Kit execution contract

Status: development preview, not a commercial release. Base audited via GitHub: main at 5360b295346f93f357dcaca4234aa73483281c9a.

## Product direction

Framino — The Agent-Native Video Creation Toolkit. Sell repeatable video production capabilities rather than compute alone. The first commercial target is the $29 one-time Launch Kit for founders and independent developers. Free tier: five motion components, one full template, native local render and Studio. Paid target: 30 components, five templates, commercial output rights and perpetual use of the purchased version. Creator Kit ($39), Ads Kit ($49), $79/year All Access and separately purchased AI credits ($10+) are subsequent hypotheses, not live offers.

## Day 1–2 engine and contract gate

Existing README, SPEC, AGENTS, integration contract, Phase 2 context, production film bridge and adapter were inspected. Phase 2 reports a real MiniMax H3 E2E run, with provider confirmation and the task ledger. Do not regress it. OpenFilm already implements deterministic page rendering through window.film.frame(t). Use native pages first, retaining the current renderer, film.html format, Studio, CLI compatibility and existing production ledger. HyperFrames compatibility and license testing are still required before adopting it; no new dependency has been installed.

The preview schema is a versioned component registry (id, category, duration, aspectRatios, engine, editable, version, access and typed default props). Instances have id, version, duration, aspectRatio and validated props. Text is assigned via textContent; arbitrary HTML, remote URLs and CSS are not accepted. Pages are generated only by trusted source code; Studio isolation for arbitrary third-party pages needs a separate security review. Page frame state is derived from t, not playback history. Native iframe clips carry motion ID/version via data-* and use the existing film serializer. Production/launch-plan.json is a preview plan, NOT a replacement Production Manifest. Project generation refuses existing directories; do not use it to overwrite an existing edit.

Routing contract: validated existing media > explicit registered motion > explicitly requested generative video with a known estimate, remaining budget and user approval. Unknown input fails closed. Amounts are integer USD cents. The router is a pure planner, not authorization or execution; provider confirmation, script/storyboard approval and ledger idempotency remain mandatory. A later implementation must bind approval to the exact plan hash and budget and enforce it at execution.

## Scope and sequencing

| Owner | Priority | Work and acceptance |
| --- | --- | --- |
| Agent 1 — engine | P0 | Compare HyperFrames with native format, review licenses, test three native components in Chromium and verify a 1920x1080 MP4 with ffprobe. Keep OpenFilm intact; pin any added dependency. |
| Agent 2 — library | P0 | Build 30 original components (Typography 6, Product UI 8, Data 5, Transitions 4, Branding 4, CTA 3), five complete templates. Include preview, parameter schema, defaults, examples, both ratios, deterministic frame and visual tests. Current preview: five free components, one template. |
| Agent 3 — Agent/CLI | P0 | Connect registry discovery, shot classification, normalized parameters and budget-bound approval to existing manifest and ledger; support Codex and Claude Code, install/version checks, dry-run, retry, resume. Capture real transcripts. Never bypass existing spending guard. |
| Agent 4 — Studio | P0 | Add component browser, preview, inspector controls, insert/replace/retime, brand controls, save/reopen/export tests. Preserve manual edits and existing format, sandbox untrusted HTML. All five locales. |
| Agent 5 — Commerce | P0 | Build /, /skills, /skills/[slug], /showcase, /pricing, /docs. Show real videos, not model lists. Free and $29 paid launch; verified signed webhook, idempotent orders, versioned entitlements, private artifacts, offline rights, SEO and funnel. Use test mode until provider and keys are configured; no fake paid state. Keep paid source out of this public repo. |
| Media engine | P1 | Retain existing BYOK video generation. Credits/gateway were explicitly removed in Phase 2; reintroducing them is a new commercial scope requiring provider billing, cost/reconciliation, security and refunds. Do not silently change existing behavior. |
| Cloud render / third-party market | P2 | Defer. No GPU cluster, broad model integration or new runtime. |

Day 1–2: contracts and compatibility. Day 3–5: first components, routing and first template. Day 6–8: 30 components and Studio. Day 9–10: site, payment and distribution. Day 11–12: ten real showcases and E2E. Day 13–14: release and paid validation. Dates are targets, not promises.

## Status of this change

Implemented: five free component definitions and standalone HTML page rendering, one six-shot/30-second native demo template, local project creation, dry-run scene routing, an agent skill, and unit/integration test source. The versioned component protocol is frozen in `docs/FRAMINO_COMPONENT_PROTOCOL.md`, enforced by `skills/framino-launch/protocol.mjs`, and exposed to consumers through the `motionAdapter` interface. No external model is invoked by this preview. No new runtime or dependencies. Both aspect ratios are represented. Product screenshot is optional; when omitted the page is labeled as a preview placeholder. The demo metric is explicitly marked for replacement by verified data.

Files: `skills/framino-launch/{motion,router,launch,protocol}.mjs` and `SKILL.md`; `packages/framino-production/test/{launch-foundation,launch-chromium}.test.mjs`; `docs/FRAMINO_COMPONENT_PROTOCOL.md`; this execution contract. Existing editor, serializer and Phase 2 manifest untouched.

Run from repo root (Node 22.18+, existing dependencies, Chromium and ffmpeg):
```sh
node skills/framino-launch/launch.mjs list
node skills/framino-launch/launch.mjs create ./my-launch --product Framino --ratio 16:9
node skills/framino-launch/launch.mjs create ./my-launch-vertical --product Framino --ratio 9:16
node --test packages/framino-production/test/launch-foundation.test.mjs
corepack pnpm typecheck
node scripts/audit-public.mjs
```

Then open my-launch in native Studio and run the existing look/render commands from that folder, verify with ffprobe. The issue #2 engine gates were executed on 2026-12-11.

## Issue #2 verification

The HyperFrames comparison and license review are recorded in `docs/FRAMINO_COMPONENT_PROTOCOL.md`. HyperFrames uses Apache-2.0 and a separate composition/runtime model. Framino keeps the native OpenFilm `film.html` and `window.film.frame(t)` surfaces, so no HyperFrames dependency was added.

| Command | Result |
| --- | --- |
| `node --test packages/framino-production/test/launch-foundation.test.mjs packages/framino-production/test/launch-chromium.test.mjs` | **8 pass, 0 fail** |
| `node scripts/audit-public.mjs` | **No findings, 2882 files** |
| `pnpm typecheck` | **4 workspace projects pass** (`packages/framino-production`, `packages/openfilm`, `packages/shared`, `apps/desktop`) |
| `openfilm look --count 3` on a generated 16:9 project | **3 frames drawn twice in shuffled orders, same picture** |
| `openfilm render --fps 30 --workers 1` on the same project | **900 frames, 30s, 1920×1080, h264_videotoolbox** |
| `ffprobe -v error -select_streams v:0 -show_entries stream=codec_name,width,height,pix_fmt,r_frame_rate,avg_frame_rate,nb_frames,duration -of json project.mp4` | **H.264, 1920×1080, yuv420p, 30/1, 900 frames, 30.000000s** |

The Chromium test covers `title-reveal`, `metric-count` and `brand-reveal`. Each page is requested at repeated and out-of-order times and the repeated DOM frame is identical. The generated film's `openfilm look` run also drew shuffled frames with the same picture. The render is a local `agent-code` demo and remains marked `data-framino-test="true"`. It contains no model-generated or commercial asset.

The machine reports Node `v22.16.0`, below the repository's declared `>=22.18` requirement. The direct `pnpm typecheck` run passed with pnpm `9.15.9`. The literal `corepack pnpm typecheck` wrapper is affected by this checkout's environment selecting a nested pnpm `11.0.9`, so it exits before typechecking. No repository file or lockfile was changed to work around that host issue.

## Release gates (all must be demonstrated, not assumed)

- [x] Codex and Claude Code produce real videos; preserve transcripts. (Verified in `docs/FRAMINO_2_AGENT_TRANSCRIPTS.md`: Claude Code on 2026-12-10 and `codex-cli 0.180.0` on 2026-12-27, both zero-paid-API 1080p MP4s verified by `ffprobe`.)
- [ ] 30 tested original reusable components. (All 30 public component contracts and `@framino/web` catalog slugs are aligned and drift-guarded in `apps/web/test/catalog-alignment.test.mjs`; 5 free MIT components are live; the 25 paid renderers remain in the out-of-repo private pack `FRAMINO_LAUNCH_PACK`.)
- [ ] Five tested complete templates. (1 free template live and all 5 template contracts + Ed25519 signed delivery pipeline verified in `apps/web/test/remote-release-hosting.test.mjs`; the 4 paid template renderers remain in the out-of-repo private pack.)
- [x] A complete promotional video without any model API, rendered and reviewed. (9 real 1080p MP4 showcase films rendered locally at $0 model API spend via `openfilm render --fps 24` in `apps/web/public/media/`.)
- [x] Generated project editable in Studio, save/reopen round-trip verified. (Studio native motion editing, project brand controls, 5-locale i18n, iframe sandbox hardening in `docs/FRAMINO_STUDIO_SANDBOX_REVIEW.md`, save/reopen round-trip, and `1920x1080` MP4 render verified in `packages/openfilm/studio/framino-motion.test.mjs`.)
- [x] Local 1080p MP4 verified by ffprobe. (All 9 published showcase MP4s, Codex/Claude Code agent renders, and Studio render verified as 1080p H.264 `yuv420p` via `ffprobe`.)
- [ ] Paid calls blocked without budget and plan-bound user approval. (`skills/framino-launch` `router.mjs`/`ledger-bridge.mjs` enforces fail-closed `planHash` + budget cap + session-scoped spend confirmation, and `skills/framino-production/ledger.mjs` enforces manifest-bound `plan_hash` + budget ceilings when configured; direct unrouted `skills/framino-production` / `openfilm get video` CLI invocations still rely on script/storyboard approval and per-clip Studio confirmation.)
- [ ] Actual showcase videos on website. (`/` features Slots 01 and 02 and links to `/showcase`, where all 9/10 verified 1080p MP4s are published; Slot 06 `atlast-feature-launch` remains `pending_render` pending verified external ATLAST product docs and UI captures.)
- [ ] Payment, entitlement, private download and installation verified end to end. (Sandbox/contract E2E, PostgreSQL store + migrations, Resend/Postmark/Webhook email, unified local/S3-R2 SigV4 hosting with fail-closed Ed25519 verification, `package-release.mjs`, and `install-kit.mjs` commands verified in `@framino/web`; live production hosting/credentials, out-of-repo private pack upload, `gitleaks` audit, and live billing approval remain pending.)
- [ ] First real paid users. (Blocked until all remaining gates complete and live billing kill-switch is explicitly approved.)

Marketing: demonstrate LiveDrop, Sera, promptMinder, Framino and ATLAST using actual assets; publish finished films and a free component on social channels. First-month targets: 5,000 visitors, 500 free installs, 50 paying customers ($1,450 gross at $29), explicitly hypothetical. No paid release until verified.
