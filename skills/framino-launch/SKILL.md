---
name: framino-launch
description: Create editable native OpenFilm product-launch videos using the 30-component Framino Launch Kit contract and 5 templates (5 free components and 1 free template included locally; 25 paid components and 4 paid templates loadable via controlled local private pack), and run the structured 11-stage Agent workflow with the Scene Router and crash-safe Generation Ledger. Prioritizes zero-paid-API native motion and works directly in Codex and Claude Code without any extra LLM runtime.
---

# Framino Launch Kit

Use the existing checkout. Read `AGENTS.md`, `docs/FRAMINO_2_LAUNCH.md`, and `docs/FRAMINO_MOTION_LIBRARY.md` before work.

The public repository ships:
- The shared schema, validation, deterministic `frame(t)` runtime, and 30-component / 5-template catalog contract.
- **5 free components**: `title-reveal`, `product-browser-reveal`, `metric-count`, `brand-reveal`, `cta-card`.
- **1 free template**: `saas-product-launch` (30s, 6 scenes, `16:9` and `9:16`).
- Verified offline installation for the **25 paid components** and **4 paid templates** (`website-showcase`, `feature-announcement`, `app-introduction`, `brand-launch-film`). Follow [Studio installation instructions](../../docs/FRAMINO_STUDIO_MOTION.md#install-and-run). The CLI automatically discovers installed releases. Reserve `--pack` and `FRAMINO_LAUNCH_PACK` for trusted developer sources only. Never point these overrides at a download.

## Workflow

1. Confirm product name, template, aspect ratio (`16:9` or `9:16`), brand accent color (`#RRGGBB`), optional background color, and a local product screenshot if available. Ask for verified product claims; never present placeholder or demo metrics as facts.
2. Inspect the catalog and installation status:
   - `node skills/framino-launch/launch.mjs list` (all installed components, 5 by default)
   - `node skills/framino-launch/launch.mjs catalog` (all 30 components + 5 templates, with `installed` status)
   - `node skills/framino-launch/launch.mjs templates` (the 5 video templates)
   - Filter by category or tier: `node skills/framino-launch/launch.mjs catalog --category product --access paid`
3. Preview any installed standalone component HTML:
   - `node skills/framino-launch/launch.mjs preview title-reveal --ratio 16:9`
   - `node skills/framino-launch/launch.mjs preview title-reveal --ratio 9:16`
4. Generate a new editable OpenFilm project (directory must not already exist):
   - Free template:
     `node skills/framino-launch/launch.mjs create ./my-launch --product Framino --ratio 16:9 --accent '#64836D'`
   - With a real product screenshot:
     `node skills/framino-launch/launch.mjs create ./my-launch --product Framino --ratio 16:9 --screenshot docs/framino-studio.png`
   - With the verified Launch Kit installed, keep projects containing paid pages outside the public checkout:
     `node skills/framino-launch/launch.mjs create ../my-showcase --template website-showcase --product Framino --ratio 16:9`
5. Inspect the generated scene HTML pages and `production/launch-plan.json`. Replace demo copy and placeholder metrics with verified claims. Use native OpenFilm Studio edits or `film-doc.mjs`; never reconstruct `film.html` as a raw string.
6. Visually verify and export locally using existing OpenFilm commands from the generated film folder:
   - `node packages/openfilm/bin/openfilm.mjs look` (contact sheet + determinism check)
   - `node packages/openfilm/bin/openfilm.mjs look 12.5` (full-resolution single frame)
   - `node packages/openfilm/bin/openfilm.mjs render` (1080p MP4 export)
   - Verify the exported MP4 with `ffprobe`. Never claim rendering succeeded before verifying output.
7. For mixed-media dry-run routing, use the Agent workflow below. Valid existing assets take precedence, followed by explicit registered motion components. Unknown estimates or missing user approval fail closed. Paid generative calls must go through the existing production skill, approved storyboard, provider confirmation, and task ledger.

## Guardrails

- Paid component and paid template source code must never be committed to this public repository.
- Every generated clip carries `data-framino-motion`, `data-framino-motion-version`, and `data-framino-test="true"` until replaced with verified production assets.
- Keep source, assets, and edits inside the same project folder. No new runtime, gateway, or cloud renderer is introduced.

# Framino 2.0 Agent Workflow

Use this skill when a user asks for a product launch video, SaaS promo, feature walkthrough, or mixed-media campaign video. It runs directly inside the user's own **Codex** or **Claude Code** session with **no standalone LLM runtime**, keeps full `openfilm` CLI compatibility, and defaults to a **zero-paid-API workflow**. This preview ships five free components and one demo template; it is not the paid kit.

Read `AGENTS.md`, `docs/FRAMINO_2_LAUNCH.md`, `docs/FRAMINO_COMPONENT_PROTOCOL.md`, and `docs/FRAMINO_INTEGRATION_CONTRACT.md` before changing project files. See `skills/framino-launch/AGENTS_GUIDE.md` for complete Codex and Claude Code invocation examples.

## Core Principles (Binding)

1. **Zero-paid-API first:** Prefer reusing existing valid assets (`reuse`), then registered native OpenFilm motion components (`motion`), and only route to generative AI video (`ai-video`) when strictly necessary.
2. **No unapproved spending:** Every paid shot must carry an explicit integer USD-cents estimate, fit within the session budget cap, and hold user approval bound to the exact `planHash`, budget ceiling, approved Phase 2 `script` + `storyboard`, and provider confirmation. Never pass `--yes` without explicit approval in the current session, and never pass `--force`.
3. **Never fake results or claims:** Never present placeholder metrics as verified facts, never fabricate provider receipts, and never hardcode or log API keys.
4. **Preserve editability:** `film.html` is written only via `film-doc.mjs` / Phase 2 `adapter.mjs`, never string-templated HTML, and existing directories are never overwritten (`EEXIST`).
5. **Ledger-backed recovery:** Before any paid retry or resume, always run `recover` so crashed `running` tasks are settled against disk and vanished clips are marked `abandoned` — never double-charge a take.

## Structured 11-Stage Workflow

Execute in order (run from the repository root; `openfilm` commands run inside the film folder):

```
Idea -> Brief -> Script -> Storyboard -> Scene Classification ->
Component Selection -> Parameter Generation -> Asset Preparation ->
Project Assembly -> Studio -> Export
```

### Step 1: Discover Available Components and Skills

```sh
node skills/framino-launch/launch.mjs components list
node skills/framino-launch/launch.mjs skills list
node skills/framino-launch/launch.mjs skills verify
```

### Step 2: Dry-Run Idea -> Brief -> Script -> Storyboard -> Route Plan

Ask the user only for missing details (product name, audience, aspect ratio `16:9` or `9:16`, brand color, local screenshot, verified metric claims). Never invent product metrics.

```sh
node skills/framino-launch/launch.mjs workflow "Create a 30s 16:9 launch video for Acme Flow targeting indie developers" \
  --product "Acme Flow" --ratio 16:9 --accent "#64836D" --dry-run
```

To render human-readable Script + Storyboard markdown for user review:

```sh
node skills/framino-launch/launch.mjs storyboard "Create a 30s 16:9 launch video for Acme Flow" \
  --product "Acme Flow" --format markdown
```

To validate custom component parameters authored by Codex or Claude Code before assembly:

```sh
node skills/framino-launch/launch.mjs validate ./scene-specs.json
```

### Step 3: Assemble the Zero-Paid-API Project Locally

Once the copy and storyboard look right, assemble into a **new** project directory (refuses existing directories):

```sh
node skills/framino-launch/launch.mjs workflow "Create a 30s 16:9 launch video for Acme Flow" \
  --product "Acme Flow" --ratio 16:9 --accent "#64836D" \
  --screenshot ./path/to/screenshot.png --out ./acme-flow-launch
```

Or use the fast 6-shot preview template command (preserved from Launch Kit v0.1):

```sh
node skills/framino-launch/launch.mjs create ./acme-flow-launch --product "Acme Flow" --ratio 16:9
```

### Step 4: Inspect Status, Open in Studio, Look, Render, and Verify

```sh
node skills/framino-launch/launch.mjs status ./acme-flow-launch
openfilm open ./acme-flow-launch
cd ./acme-flow-launch
openfilm look
openfilm render
ffprobe -v error -show_format -show_streams ./acme-flow-launch.mp4
```

Do not claim Studio preview or rendering succeeded until the commands complete and `ffprobe` verifies the output streams.

## Mixed-Media Routing, Budget Cap, Approval & Recovery

When a project includes shots that genuinely require generative video:

1. **Estimate budget and save the same route plan (dry-run, zero spend).** Pass the same flags to both commands. `budget` does not write a file; redirect `plan` yourself:
   ```sh
   node skills/framino-launch/launch.mjs budget ./shots.json --budget-cents 250 --auto-motion --overrides ./overrides.json
   node skills/framino-launch/launch.mjs plan ./shots.json --budget-cents 250 --auto-motion --overrides ./overrides.json > ./route-plan.json
   ```
   Each shot reports `route` (`reuse` | `motion` | `ai-video` | `blocked`), `reason`, `explanation`, `estimatedCents`, `budgetUsedCents`, `budgetRemainingCents`, and `budgetSharePct`, along with a deterministic SHA-256 `planHash`.
2. **Stop for user approval.** Present the exact `planHash`, per-shot cost breakdown, total `reservedCents`, and budget cap. Also ensure `production/script.md` and `production/storyboard.md` are approved in `production/manifest.json`. Write `./approval.json` only after the person confirms that plan. It is not created by `plan`:
   ```json
   {
     "state": "approved",
     "planHash": "<planHash from route-plan.json>",
     "budgetCents": 250,
     "reservedCents": 120,
     "maxBudgetCents": 250,
     "providerConfirmation": true,
     "approvedBy": "user",
     "approvedAt": "2026-12-11T00:00:00Z"
   }
   ```
   Do not put `sessionId` in the file. `--confirm-spend` binds the confirmation to the process that is about to preflight; a saved file does not carry it.
   When recording an initial plan approval or replacing a previously approved plan bound in `production/manifest.json` (`manifest.routing.plan_hash`), persist the newly approved plan into the manifest before running `prepare-paid` (otherwise preflight fails closed with `approval-plan-mismatch`):
   ```sh
   node --input-type=module -e "
     import { readFileSync } from 'node:fs';
     import { recordPlanApprovalInManifest } from './skills/framino-launch/ledger-bridge.mjs';
     const plan = JSON.parse(readFileSync('./route-plan.json', 'utf8'));
     const approval = JSON.parse(readFileSync('./approval.json', 'utf8'));
     await recordPlanApprovalInManifest('./my-project', plan, approval);
   "
   ```
3. **Recover before every paid run:**
   ```sh
   node skills/framino-launch/launch.mjs recover ./my-project --dry-run
   node skills/framino-launch/launch.mjs recover ./my-project
   ```
4. **Preflight paid calls without bypassing guards:**
   ```sh
   node skills/framino-launch/launch.mjs prepare-paid ./my-project ./route-plan.json \
     --approval ./approval.json --confirm-spend --provider <connected-provider> --model <model>
   ```
   A `dispatch` action carries the exact `request`, `provider`, `model`, `take`, `chargeCents`, and `cliArgs` the approved plan authorized. Run those arguments and nothing else: rebuilding the request from the current manifest or from provider settings would spend money on a request the approval never covered. Confirm the spend in this session (`--confirm-spend`); a saved approval does not carry over. Then follow `skills/framino-production/SKILL.md` for `beginCall(root, { shot, take, provider, model, request, planHash: plan.planHash, estimatedCents: action.chargeCents })` -> `openfilm get video` -> `succeedCall` / `failCall` -> `record()` -> `assemble()`, passing the approved `planHash` (matching `manifest.routing.plan_hash`) and `estimatedCents: action.chargeCents` along with the dispatch action's request verbatim.

## CLI Quick Reference

| Command | Purpose |
| --- | --- |
| `launch.mjs list` | List built-in free motion components (v0.1 compat) |
| `launch.mjs components list \| search <q>` | Query and search motion components |
| `launch.mjs preview <component>` | Output standalone HTML page for a component |
| `launch.mjs validate <spec.json>` | Strict parameter & semver validation |
| `launch.mjs skills list \| search <q>` | Query and search installed/repo Agent Skills |
| `launch.mjs skills install \| update \| verify` | Install, update, and verify skill semver + SHA-256 integrity |
| `launch.mjs workflow <idea> [--out DIR] [--dry-run]` | Run the full 11-stage Agent workflow |
| `launch.mjs storyboard <idea> [--format markdown]` | Generate structured Storyboard + Route Plan |
| `launch.mjs plan <shots.json> [--budget-cents N]` | Compute deterministic Route Plan and `planHash` |
| `launch.mjs budget <shots.json> [--budget-cents N]` | Itemized budget & cost estimate (dry-run) |
| `launch.mjs create <new-folder> [--dry-run]` | Local template project generation |
| `launch.mjs status <project-dir>` | Inspect manifest, edits, assets, and ledger state |
| `launch.mjs recover <project-dir> [--dry-run]` | Crash recovery for Generation Ledger tasks |
| `launch.mjs prepare-paid <project-dir> <plan.json>` | Dry-run preflight for plan-approved paid shots |
| `launch.mjs catalog [--category CAT] [--access free\|paid]` | Full 30-component and 5-template contract with install status |
| `launch.mjs templates` | List the 5 video templates |
