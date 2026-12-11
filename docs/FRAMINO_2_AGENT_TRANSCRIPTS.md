# Framino 2.0 Agent Production Transcripts (Issue #4)

This document records verified production runs of the Framino 2.0 Agent workflow (`skills/framino-launch/`) driven directly by a coding agent without any standalone LLM runtime.

Personal filesystem paths and local Studio session query tokens have been redacted to `<repo>`, `<tmp>`, and `<redacted>` to comply with `scripts/audit-public.mjs` and `AGENTS.md` Hard Rule 8.

---

## Summary of Runs

| Agent Runtime | Environment | Status | Paid API Calls | Real Vendor Clips | Local / `agent-code` Assets |
| --- | --- | --- | --- | --- | --- |
| Claude Code (`2.1.337`) | macOS arm64, Node `v24.13.0`, Chromium `149.0.7827.55`, ffmpeg `8.0.1` | **PASS** (offline 11-stage workflow + `look` + 1080p MP4 `render` + `ffprobe` + mixed-media preflight) | `0` | `0` | `6` motion scenes (`agent-code`) + `1` local UI screenshot PNG fixture |
| Codex CLI (`codex-cli 0.167.0`) | Same host (`codex login status`: logged in via ChatGPT) | **BLOCKED (network timeout)** — API endpoint unreachable in this shell; no transcript fabricated | `0` | `0` | `0` |

---

## 1. Real Claude Code Production Transcript (PASS)

- **Date:** 2026-12-10
- **Branch:** `feat/framino-2-agent-cli`
- **Goal:** Produce a 12-second 16:9 zero-paid-API launch video for **PulseGrid** targeting engineering leads (`#2F6F4E`, local UI screenshot, verified metric `42%` faster incident triage), verify frame determinism (`openfilm look`), render a 1080p MP4 (`openfilm render`), probe output streams (`ffprobe`), and verify fail-closed mixed-media routing and `prepare-paid` preflight.

### Step 1: Component & Skill Discovery

```sh
node skills/framino-launch/launch.mjs components list --ratio 16:9
node skills/framino-launch/launch.mjs skills search launch
node skills/framino-launch/launch.mjs skills verify
```

Observed results:
- `components list --ratio 16:9` -> `ok: true`, 5 free versioned components: `title-reveal@0.1.0`, `metric-count@0.1.0`, `product-browser-reveal@0.1.0`, `brand-reveal@0.1.0`, `cta-card@0.1.0`.
- `skills search launch` -> `ok: true`, `count: 3` (`framino/framino-launch@0.2.0`, `framino/framino`, `framino/framino-production`).
- `skills verify` -> `ok: true`, `checked: 0` (no user-installed external skill lockfile entries yet).

### Step 2: Dry-Run Workflow & Storyboard Review

Spec written to `<tmp>/pulsegrid-spec.json` (`durationSec: 12`, `aspectRatio: "16:9"`, `accentColor: "#2F6F4E"`, `screenshot: "<tmp>/pulsegrid-ui.png"`, `verifiedMetric: { value: 42, unit: "%", title: "Faster incident triage.", subtitle: "Measured across Q3 on-call rotations." }`, `budgetCents: 0`).

```sh
node skills/framino-launch/launch.mjs workflow --spec <tmp>/pulsegrid-spec.json --dry-run
node skills/framino-launch/launch.mjs storyboard --spec <tmp>/pulsegrid-spec.json --format markdown
```

Observed dry-run result:
```json
{
  "ok": true,
  "dryRun": true,
  "planHash": "e6d3b33085f9ae793acfb1eabebfc74c1727daf4b4b4d4313a4ea77b17366fba",
  "zeroPaidApiReady": true,
  "reservedCents": 0,
  "parameterErrors": []
}
```

Observed storyboard summary (6 shots, 12.0s total, 0 cents):
- `sh01` (`sc01`, `1.6s`): `motion` (`brand-reveal@0.1.0`) — `0 cents`
- `sh02` (`sc02`, `2.0s`): `motion` (`title-reveal@0.1.0`) — `0 cents`
- `sh03` (`sc03`, `3.2s`): `motion` (`product-browser-reveal@0.1.0`, with local screenshot) — `0 cents`
- `sh04` (`sc04`, `1.6s`): `motion` (`metric-count@0.1.0`, `42%`) — `0 cents`
- `sh05` (`sc05`, `2.0s`): `motion` (`title-reveal@0.1.0`) — `0 cents`
- `sh06` (`sc06`, `1.6s`): `motion` (`cta-card@0.1.0`) — `0 cents`

### Step 3: Local Project Assembly & Status Inspection

```sh
node skills/framino-launch/launch.mjs workflow --spec <tmp>/pulsegrid-spec.json --out <tmp>/pulsegrid-claude
node skills/framino-launch/launch.mjs status <tmp>/pulsegrid-claude
```

Observed outputs:
- Written artifacts: `film.html`, `assets/product.png` (4,425 bytes), `scenes/sh01.html`..`sh06.html`, `production/{manifest.json,script.md,storyboard.md,route-plan.json,launch-plan.json}`.
- `status`: `ok: true`, `manifest_version: "0.2"`, `film.valid: true`, `film.edited: false`, `film.rev: "d714e08bea0884f197fba38d31a247c5e63fcab409dd0394fdd26c89b21c8a14"`, `film.clipCount: 6`, `shots.placedCount: 6`, `assets.realValidCount: 0`, `assets.testValidCount: 6`, `tasks.total: 0`, `needsRecovery: false`.

### Step 4: Frame Determinism (`openfilm look`), 1080p Render (`openfilm render`), and `ffprobe`

```sh
(cd <tmp>/pulsegrid-claude && node <repo>/packages/openfilm/bin/openfilm.mjs look)
(cd <tmp>/pulsegrid-claude && node <repo>/packages/openfilm/bin/openfilm.mjs render --fps 10)
ffprobe -v error -print_format json -show_format -show_streams <tmp>/pulsegrid-claude/pulsegrid-claude.mp4
```

Observed `openfilm look` output (session key redacted):
```text
project  <tmp>/pulsegrid-claude
Studio   http://127.0.0.1:4747/open?key=<redacted>&to=%2Fprojects%2F<redacted>
  drawing 12 frames twice (0s–12s) and mixing the sound…
film  1920×1080 · 12s · 0 sounds
✓ 12 frames drawn twice, in two shuffled orders: same t, same picture
→ .film/cache/look/0-12s.png
```

Observed `openfilm render --fps 10` output:
```text
→ pulsegrid-claude.mp4
  120 frames · 12s at 10 fps · 1920×1080 · 1 worker · h264_videotoolbox · 13.1 s
```

Observed `ffprobe` stream & format summary:
```json
{
  "codec": "h264",
  "width": 1920,
  "height": 1080,
  "fps": "10/1",
  "pix_fmt": "yuv420p",
  "duration": "12.000000",
  "size": "643468"
}
```

### Step 5: Safe Mixed-Media Routing, Recovery, and Approval-Bound Preflight (Zero Paid Calls)

Using `<tmp>/mixed-shots.json` (`sh01`: `title-reveal`, 0 cents; `sh02`: `requiresGenerative: true`, `estimatedCents: 120`, `duration_sec: 4`, `aspect_ratio: "16:9"`):

```sh
node skills/framino-launch/launch.mjs budget <tmp>/mixed-shots.json --budget-cents 200
node skills/framino-launch/launch.mjs plan <tmp>/mixed-shots.json --budget-cents 200 > <tmp>/route-plan.json
node skills/framino-launch/launch.mjs recover <tmp>/pulsegrid-claude --dry-run
```

Observed `plan` / `budget` result:
- `planHash`: `23652b8ff7006a3f274fb1442d87550d6fe22d031ef6b52b3675c3a327c5e480`
- `sh01`: `route: "motion"`, `componentId: "title-reveal"`, `estimatedCents: 0`
- `sh02`: `route: "blocked"`, `reason: "approval-required"`, `estimatedCents: 120`, `budgetSharePct: 60`, `requiresApproval: true`
- `recover --dry-run`: `ok: true`, `resolved: []`, `abandoned: []`

Preflight verification against an approved scratch manifest copy:
1. **Without `providerConfirmation`** (`providerConfirmation: false`):
   ```sh
   node skills/framino-launch/launch.mjs prepare-paid <tmp>/mixed-proj <tmp>/route-plan.json \
     --approval <tmp>/approval-no-confirm.json --provider fal --model seedance-2.0
   ```
   Exited with code `1`: `ok: false`, `approvalCheck.code: "provider-confirmation-required"`, `budget.plannedSpendCents: 0`, `sh02.action: "blocked"`.
2. **With exact `planHash` + `providerConfirmation: true`** (dry-run preflight, zero network/provider calls):
   ```sh
   node skills/framino-launch/launch.mjs prepare-paid <tmp>/mixed-proj <tmp>/route-plan.json \
     --approval <tmp>/approval-confirmed.json --provider fal --model seedance-2.0
   ```
   Exited with code `0`: `ok: true`, `dryRun: true`, `budget.plannedSpendCents: 120`, `budget.remainingCents: 80`, `sh02.action: "dispatch"`, a sha256 request digest, and `cliArgs` (`get video --via fal --model seedance-2.0 ... --out sh02-t1`) contained neither `--yes` nor `--force`.

---

## 2. Codex CLI Production Run Attempt (Environment Blocked)

- **Date:** 2026-12-10
- **Binary:** `codex-cli 0.167.0` (`codex login status` reported `Logged in using ChatGPT`)
- **Commands attempted:**
  1. Full production prompt via `codex exec --ephemeral --json -s workspace-write -C <repo> --add-dir <tmp> --add-dir ~/.openfilm -o <tmp>/codex-final.md - < <tmp>/prompt.txt`
  2. Minimal connectivity smoke test via `echo 'Reply with the single word READY and do not run any tools.' | codex exec --ignore-user-config --ephemeral --json -s read-only -`
- **Observed failure:** Both invocations emitted `thread.started` and `turn.started`, then timed out waiting for the upstream model API (`ERROR codex_models_manager::manager: failed to refresh available models: request timed out`).
- **Status:** **Not verified in this shell.** No synthetic Codex transcript was written. Re-run the command below in an environment where Codex's upstream endpoint is reachable. Keep the raw `codex-events.jsonl` and `codex-final.md` captures local. Before appending any excerpt, redact API keys, bearer tokens, signed URLs, Studio session URLs, and local paths (`openfilm look` prints all three).

```sh
CODEX_OUT=$(mktemp -d /tmp/framino-codex-transcript-XXXXXX)
codex exec --ephemeral --json -s workspace-write -C "$(pwd)" --add-dir "$CODEX_OUT" --add-dir "$HOME/.openfilm" \
  -o "$CODEX_OUT/codex-final.md" - <<EOF > "$CODEX_OUT/codex-events.jsonl"
Read skills/framino-launch/SKILL.md. Do not edit repo files; write all outputs under $CODEX_OUT.
Run components list --ratio 16:9, workflow --dry-run, storyboard --format markdown, workflow --out $CODEX_OUT/pulsegrid-codex,
status $CODEX_OUT/pulsegrid-codex, openfilm look, openfilm render --fps 10, ffprobe on the MP4,
and a dry-run mixed-media budget/plan check with zero paid provider calls.
EOF
```
