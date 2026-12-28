# Framino 2.0 Agent Production Transcripts (Issue #4)

This document records verified production runs of the Framino 2.0 Agent workflow (`skills/framino-launch/`) driven directly by a coding agent without any standalone LLM runtime.

Personal filesystem paths and local Studio session query tokens have been redacted to `<repo>`, `<tmp>`, and `<redacted>` to comply with `scripts/audit-public.mjs` and `AGENTS.md` Hard Rule 8.

---

## Summary of Runs

| Agent Runtime | Environment | Status | Paid API Calls | Real Vendor Clips | Local / `agent-code` Assets |
| --- | --- | --- | --- | --- | --- |
| Claude Code (`2.1.337`) | macOS arm64, Node `v24.13.0`, Chromium `149.0.7827.55`, ffmpeg `8.0.1` | **PASS** (offline 11-stage workflow + `look` + 1080p MP4 `render` + `ffprobe` + mixed-media preflight) | `0` | `0` | `6` motion scenes (`agent-code`) + `1` local UI screenshot PNG fixture |
| Codex CLI (`codex-cli 0.180.0`) | Windows 11 x64, Node `v24.12.0`, Chromium `149.0.7827.55`, ffmpeg `8.0.1` (`h264_nvenc`) | **PASS** (offline 11-stage workflow + `validate` + `look` + 1080p 30fps MP4 `render` + `ffprobe` + mixed-media preflight) | `0` | `0` | `6` motion scenes (`agent-code`) + `1` local UI screenshot PNG |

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

## 2. Real Codex CLI Production Transcript (PASS)

- **Date:** 2026-12-27
- **Binary:** `codex-cli 0.180.0` (`codex login status` reported `Logged in using ChatGPT`)
- **Environment:** Windows 11 x64 (`win32`), Node `v24.12.0`, Playwright Chromium Headless Shell `149.0.7827.55`, ffmpeg/ffprobe `8.0.1` (`h264_nvenc`)
- **Invocation:** Non-interactive `codex exec --ephemeral --json -s danger-full-access -c 'approval_policy="never"' -C <repo> -o <tmp>/codex-final.md - < <tmp>/prompt.txt > <tmp>/codex-events.jsonl` (using `-s danger-full-access` on Windows because `workspace-write`'s restricted token blocks `child_process.spawn` for Playwright/Chromium; see Windows notes below).
- **Goal:** Run the complete Framino 2.0 Launch Kit offline production loop for **PulseGrid** (12s 16:9, `#2F6F4E`, local UI screenshot, verified metric `42%` faster incident triage, `budgetCents: 0`), validate custom component parameters, assemble the native OpenFilm project, verify frame determinism (`openfilm look`), render a 1080p 30fps MP4 (`openfilm render --fps 30`), probe streams with `ffprobe`, and verify fail-closed mixed-media routing and `prepare-paid` preflight with zero paid provider calls.

### Step 1: Component & Skill Discovery

```sh
node skills/framino-launch/launch.mjs components list --ratio 16:9
node skills/framino-launch/launch.mjs skills search launch
node skills/framino-launch/launch.mjs skills verify
```

Observed results:
- `components list --ratio 16:9` -> `ok: true`, 5 free versioned components: `title-reveal@0.1.0`, `product-browser-reveal@0.1.0`, `metric-count@0.1.0`, `brand-reveal@0.1.0`, `cta-card@0.1.0`.
- `skills search launch` -> `ok: true`, `count: 4` (including bundled `framino/framino-launch@0.2.0`, `framino/framino`, and `framino/framino-production`).
- `skills verify` -> `ok: true`, `checked: 1`, `status: "verified"`, `issues: []`.

### Step 2: Parameter Validation, Dry-Run Workflow & Storyboard Review

Codex copied the local Studio UI screenshot into `<tmp>/pulsegrid-ui.png` (94,224 bytes), authored `<tmp>/scene-specs.json` (two custom component specs: `title-reveal` and `metric-count`) and `<tmp>/pulsegrid-spec.json` (`durationSec: 12`, `aspectRatio: "16:9"`, `accentColor: "#2F6F4E"`, `verifiedMetric: { value: 42, unit: "%", title: "Faster incident triage.", subtitle: "Measured across Q3 on-call rotations." }`, `budgetCents: 0`), and ran:

```sh
node skills/framino-launch/launch.mjs validate <tmp>/scene-specs.json
node skills/framino-launch/launch.mjs workflow --spec <tmp>/pulsegrid-spec.json --dry-run
node skills/framino-launch/launch.mjs storyboard --spec <tmp>/pulsegrid-spec.json --format markdown
```

Observed results:
- `validate` -> `ok: true`, `total: 2`, `validCount: 2`, `invalidCount: 0`.
- `workflow --dry-run`:
```json
{
  "ok": true,
  "dryRun": true,
  "planHash": "f6eaf871b89f43669c7222a15cb0bf5c8df4dfcc097f6ec9a2a5bd5f49524fd1",
  "zeroPaidApiReady": true,
  "reservedCents": 0,
  "parameterErrors": []
}
```
- `storyboard --format markdown` -> 6 scenes totaling `12s` (`sc01 1.6s`, `sc02 2s`, `sc03 3.2s`, `sc04 1.6s`, `sc05 2s`, `sc06 1.6s`), `Budget Cap: 0 cents ($0.00)`.

### Step 3: Native Project Assembly & Status Inspection

```sh
node skills/framino-launch/launch.mjs workflow --spec <tmp>/pulsegrid-spec.json --out <tmp>/pulsegrid-codex
node skills/framino-launch/launch.mjs status <tmp>/pulsegrid-codex
```

Observed outputs:
- Written artifacts: `film.html` (1,730 bytes), `assets/product.png` (94,224 bytes), `captions/film.vtt`, `scenes/sh01.html`..`sh06.html`, `production/{manifest.json,script.md,storyboard.md,route-plan.json,launch-plan.json}`.
- `status`: `ok: true`, `manifest_version: "0.2"`, `film.valid: true`, `film.edited: false`, `film.rev: "d714e08bea0884f197fba38d31a247c5e63fcab409dd0394fdd26c89b21c8a14"`, `film.clipCount: 6`, `shots.placedCount: 6`, `assets.realValidCount: 0`, `assets.testValidCount: 6`, `tasks.total: 0`, `needsRecovery: false`.

### Step 4: Frame Determinism (`openfilm look`), 1080p 30fps Render (`openfilm render`), and `ffprobe`

```sh
(cd <tmp>/pulsegrid-codex && node <repo>/packages/openfilm/bin/openfilm.mjs look)
(cd <tmp>/pulsegrid-codex && node <repo>/packages/openfilm/bin/openfilm.mjs render --fps 30)
ffprobe -v error -print_format json -show_format -show_streams <tmp>/pulsegrid-codex/pulsegrid-codex.mp4
```

Observed `openfilm look` output (paths and session token redacted):
```text
project  <tmp>/pulsegrid-codex
Studio   http://127.0.0.1:4747/open?key=<redacted>&to=%2Fprojects%2F<redacted>
  drawing 12 frames twice (0s–12s) and mixing the sound…
film  1920×1080 · 12s · 0 sounds
✓ 12 frames drawn twice, in two shuffled orders: same t, same picture
→ .film\cache\look\0-12s.png
```

Observed `openfilm render --fps 30` output:
```text
  rendering 360 frames with 2 browsers…
→ pulsegrid-codex.mp4
  360 frames · 12s at 30 fps · 1920×1080 · 2 workers · h264_nvenc · 24.6 s
```

Observed `ffprobe` stream & format summary (independently verified against the rendered MP4):
```json
{
  "codec": "h264",
  "profile": "Main",
  "codec_tag_string": "avc1",
  "width": 1920,
  "height": 1080,
  "display_aspect_ratio": "16:9",
  "fps": "30/1",
  "nb_frames": "360",
  "pix_fmt": "yuv420p",
  "color_space": "bt709",
  "duration": "12.000000",
  "size": "4452933",
  "bit_rate": "2968622",
  "encoder": "Lavc62.11.100 h264_nvenc"
}
```

### Step 5: Safe Mixed-Media Routing, Recovery, and Approval-Bound Preflight (Zero Paid Calls)

Using `<tmp>/mixed-shots.json` (`sh01`: `title-reveal`, 0 cents; `sh02`: `requiresGenerative: true`, `estimatedCents: 120`, `duration_sec: 4`, `aspect_ratio: "16:9"`, route-pinned with `generation_prompt`, `provider: "fal"`, `model: "seedance-2.0"`, `resolution: "1080p"`):

```sh
node skills/framino-launch/launch.mjs budget <tmp>/mixed-shots.json --budget-cents 200
node skills/framino-launch/launch.mjs plan <tmp>/mixed-shots.json --budget-cents 200 > <tmp>/route-plan.json
node skills/framino-launch/launch.mjs recover <tmp>/pulsegrid-codex --dry-run
```

Observed `budget` / `plan` / `recover` results:
- Note on fail-closed route pinning: an initial `<tmp>/mixed-shots.json` without route-pinned `generation_prompt`, `provider`, `model`, and `resolution` produced `planHash: "e787e388b24f39748a9b92c2c2e7bf15be9da1e315061bfc15a3e648f1a1166a"`, and `prepare-paid` refused dispatch with `request-plan-mismatch` until the shot pinned those fields.
- Pinned route plan `planHash`: `8d197cb4d8a7ba3b01b4cb6b7a0a4456afc0c76c971436343a352de168d189c8` (`budgetCents: 200`, `reservedCents: 120`, `remainingBudgetCents: 80`).
- `sh01`: `route: "motion"`, `componentId: "title-reveal"`, `estimatedCents: 0`.
- `sh02`: `route: "blocked"`, `reason: "approval-required"`, `estimatedCents: 120`, `budgetSharePct: 60`, `requiresApproval: true`.
- `recover --dry-run`: `ok: true`, `resolved: []`, `abandoned: []`.

Preflight verification against `<tmp>/mixed-proj` (a scratch copy with `script` and `storyboard` marked `approved` in `production/manifest.json`):
1. **Without provider confirmation** (`providerConfirmation: false`, no `--confirm-spend`):
   ```sh
   node skills/framino-launch/launch.mjs prepare-paid <tmp>/mixed-proj <tmp>/route-plan.json \
     --approval <tmp>/approval-false.json --provider fal --model seedance-2.0
   ```
   Exited with code `1`: `ok: false`, `dryRun: true`, `approvalCheck.code: "provider-confirmation-required"`, `budget.plannedSpendCents: 0`, `budget.remainingCents: 200`, `sh02.action: "blocked"`.
2. **With exact `planHash` + `providerConfirmation: true` + `--confirm-spend`** (dry-run preflight, zero network/provider calls):
   ```sh
   node skills/framino-launch/launch.mjs prepare-paid <tmp>/mixed-proj <tmp>/route-plan.json \
     --approval <tmp>/approval-true.json --confirm-spend --provider fal --model seedance-2.0
   ```
   Exited with code `0`: `ok: true`, `dryRun: true`, `budget.plannedSpendCents: 120`, `budget.remainingCents: 80`, `sh02.action: "dispatch"`, `request_key: "f677737d570f1728ed5f33d53d157810c3a846bde47bb8422ca1190956b0de6d"`, and `cliArgs` (`get video --via fal --model seedance-2.0 --prompt ... --duration 4 --aspect-ratio 16:9 --resolution 1080p --out sh02-t1`) contained neither `--yes` nor `--force`.

### Windows Compatibility Findings Exposed & Fixed During Codex CLI Verification

An initial Windows run with `-s workspace-write` surfaced four real platform issues:
1. **PowerShell UTF-8 BOM JSON (`skills/framino-launch/launch.mjs`):** Windows PowerShell 5.1 writes UTF-8 files with a leading BOM (`\uFEFF`), which caused `readJsonFile()` to fail `JSON.parse()`. Fixed by stripping a leading `\uFEFF` in `readJsonFile()`, with regression tests.
2. **`plan` vs `budget` input-shape mismatch (`skills/framino-launch/launch.mjs`):** `budget` accepted both `[...]` and `{ "shots": [...] }`, whereas `plan` rejected `{ "shots": [...] }`. Fixed `plan` to accept the same `{ shots, overrides?, budgetCents? }` wrapper as `budget`, with regression tests.
3. **Unprivileged Windows `symlink` test (`packages/framino-production/test/agent-router-cli.test.mjs`):** The unreadable skill-lock test called `fs.symlink`, failing with `EPERM` on Windows without Developer Mode. Updated the test on `win32` to verify `readSkillLock()` returns `corrupt_lock` on an unreadable non-`ENOENT` directory at the lock path while keeping the POSIX symlink check.
4. **Windows Codex `workspace-write` sandbox + Playwright:** On Windows, `codex exec -s workspace-write` blocks `child_process.spawn` inside Node (`browserType.launch: spawn EPERM`) for Chromium headless shell. Documented in `skills/framino-launch/AGENTS_GUIDE.md`.

### Reproducible Codex CLI Verification Harness

Keep raw `codex-events.jsonl` and `codex-final.md` captures outside the repository and redact local paths, keys, bearer tokens, signed URLs, and Studio session URLs before archiving any excerpt.

```sh
CODEX_OUT=$(mktemp -d /tmp/framino-codex-transcript-XXXXXX)
# On macOS/Linux use: -s workspace-write --add-dir "$CODEX_OUT" --add-dir "$HOME/.openfilm"
# On Windows (for Playwright/Chromium look & render) use: -s danger-full-access
codex exec --ephemeral --json -s workspace-write -c 'approval_policy="never"' -C "$(pwd)" \
  --add-dir "$CODEX_OUT" --add-dir "$HOME/.openfilm" \
  -o "$CODEX_OUT/codex-final.md" - <<EOF > "$CODEX_OUT/codex-events.jsonl"
Read skills/framino-launch/SKILL.md and skills/framino-launch/AGENTS_GUIDE.md. Do not edit repo files; write all outputs under $CODEX_OUT.
Run components list --ratio 16:9, validate, workflow --dry-run, storyboard --format markdown, workflow --out $CODEX_OUT/pulsegrid-codex,
status $CODEX_OUT/pulsegrid-codex, openfilm look, openfilm render --fps 30, ffprobe on the MP4,
and a dry-run mixed-media budget/plan/prepare-paid check with zero paid provider calls.
EOF
```
