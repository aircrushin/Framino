---
name: framino-launch
description: Produce an editable promotional or product-launch video with Framino 2.0 using the structured 11-stage Agent workflow, Scene Router, motion component registry, and crash-safe Generation Ledger. Prioritizes zero-paid-API native OpenFilm motion graphics and works directly in Codex and Claude Code without any extra LLM runtime.
---

# Framino 2.0 Launch Kit & Agent Workflow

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
   A `dispatch` action carries the exact `request`, `provider`, `model`, `take`, and `cliArgs` the approved plan authorized. Run those arguments and nothing else: rebuilding the request from the current manifest or from provider settings would spend money on a request the approval never covered. Confirm the spend in this session (`--confirm-spend`); a saved approval does not carry over. Then follow `skills/framino-production/SKILL.md` for `beginCall` -> `openfilm get video` -> `succeedCall` / `failCall` -> `record()` -> `assemble()`, using the dispatch action's request verbatim.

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
