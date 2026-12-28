# Codex & Claude Code Integration Guide (Framino 2.0)

Framino 2.0 does **not** ship or require a standalone LLM runtime, proxy server, or API key vault. Your existing **Claude Code** or **Codex** agent drives the 11-stage video production workflow directly using local shell tool calls and deterministic Framino CLI modules.

## How Agents Collaborate Without a Separate LLM Runtime

| Responsibility | Handled By |
| --- | --- |
| Natural-language understanding, copywriting, beat refinement, user Q&A | User's own **Codex** or **Claude Code** session |
| Deterministic Brief normalization, Storyboard schema, Scene Classification | `skills/framino-launch/workflow.mjs` & `router.mjs` |
| Component discovery, strict parameter & semver validation | `skills/framino-launch/registry.mjs` |
| Budget accounting, `planHash` binding, fail-closed spending guard | `skills/framino-launch/router.mjs` & `ledger-bridge.mjs` |
| Idempotent retries, crash recovery, duplicate-charge prevention | `skills/framino-production/ledger.mjs` + `ledger-bridge.mjs` |
| `film.html` assembly, Studio editing, `look`, `render`, `ffprobe` | `packages/framino-production` + existing `openfilm` CLI |

---

## Setup in Claude Code

1. Open a checkout of the Framino repository. An installed copy of only the `framino-launch` skill folder is not enough: these commands import `packages/openfilm` and `packages/framino-production`.
2. Claude Code reads `CLAUDE.md` -> `AGENTS.md` and discovers `skills/framino-launch/SKILL.md`.
3. Verify local tooling before starting:
   ```sh
   node packages/openfilm/bin/openfilm.mjs doctor
   node skills/framino-launch/launch.mjs skills list
   node skills/framino-launch/launch.mjs components list
   ```

## Setup in Codex

1. Open the Framino repository in Codex (`codex` CLI or Codex desktop).
2. Codex reads `AGENTS.md` directly and invokes `skills/framino-launch/SKILL.md` when asked to create a launch or promotional video.
3. Verify local tooling:
   ```sh
   node packages/openfilm/bin/openfilm.mjs doctor
   node skills/framino-launch/launch.mjs skills search launch
   ```
4. **Windows notes:**
   - Windows PowerShell 5.1 writes UTF-8 with a leading BOM (`\uFEFF`) by default; `launch.mjs` accepts BOM-prefixed JSON files, and when capturing `plan` stdout to a file in PowerShell 5.1, write UTF-8 explicitly (e.g. via `[IO.File]::WriteAllText` or Node) rather than default UTF-16LE `>` redirection.
   - On Windows, `codex exec -s workspace-write` runs inside a restricted token that blocks `child_process.spawn` (`browserType.launch: spawn EPERM`) for Playwright Chromium during `openfilm look` and `openfilm render`. Run rendering steps with `-s danger-full-access` in a trusted local workspace or execute `openfilm look` / `openfilm render` in an unsandboxed host shell.

---

## Example 1: Zero-Paid-API Product Launch Video (Recommended Default)

**User prompt to Codex or Claude Code:**
> Make a 30-second 16:9 launch video for "PulseGrid" targeting engineering leads. Use brand color `#2F6F4E`, include my screenshot `./pulsegrid-ui.png`, and highlight our verified metric: `42%` faster incident triage. Do not spend any money on AI video.

### Step-by-step tool calls the Agent runs

1. **Inspect available motion components and skills:**
   ```sh
   node skills/framino-launch/launch.mjs components list --ratio 16:9
   ```
2. **Author a bespoke workflow spec JSON (`./pulsegrid-spec.json`) using the Agent's copywriting, then dry-run:**
   ```json
   {
     "idea": "30-second 16:9 launch video for PulseGrid targeting engineering leads",
     "product": "PulseGrid",
     "audience": "engineering leads",
     "aspectRatio": "16:9",
     "durationSec": 30,
     "accentColor": "#2F6F4E",
     "screenshot": "./pulsegrid-ui.png",
     "verifiedMetric": {
       "value": 42,
       "unit": "%",
       "title": "Faster incident triage.",
       "subtitle": "Measured across Q3 engineering on-call rotations."
     },
     "budgetCents": 0
   }
   ```
   ```sh
   node skills/framino-launch/launch.mjs workflow --spec ./pulsegrid-spec.json --dry-run
   ```
   Verify in the JSON output:
   - `ok: true`
   - `routePlan.summary.zeroPaidApiReady: true`
   - `routePlan.reservedCents: 0`
   - `parameterErrors: []`
3. **Present the Storyboard markdown to the user:**
   ```sh
   node skills/framino-launch/launch.mjs storyboard --spec ./pulsegrid-spec.json --format markdown
   ```
4. **Assemble the editable OpenFilm + Phase 2 project into a new folder:**
   ```sh
   node skills/framino-launch/launch.mjs workflow --spec ./pulsegrid-spec.json --out ./pulsegrid-launch
   ```
5. **Check project status, open Studio, verify frames, render 1080p MP4, and probe:**
   ```sh
   node skills/framino-launch/launch.mjs status ./pulsegrid-launch
   node packages/openfilm/bin/openfilm.mjs open ./pulsegrid-launch
   (cd ./pulsegrid-launch && node ../packages/openfilm/bin/openfilm.mjs look)
   (cd ./pulsegrid-launch && node ../packages/openfilm/bin/openfilm.mjs render)
   ffprobe -v error -show_format -show_streams ./pulsegrid-launch/pulsegrid-launch.mp4
   ```

---

## Example 2: Mixed-Media Campaign With Manual Overrides, Budget Cap, and Safe Recovery

Suppose a 4-shot video reuses an existing valid intro clip (`sh01`), renders `sh02` and `sh04` with motion components, and requests generative AI video only for a bespoke hero b-roll shot (`sh03`) estimated at `$1.20` (`120` cents) under a `$2.00` (`200` cents) budget.

1. **Estimate budget and inspect the deterministic route plan (dry-run).** Use the same motion and override flags on both commands, and save the plan:
   ```sh
   node skills/framino-launch/launch.mjs budget ./mixed-shots.json --budget-cents 200 --auto-motion --overrides ./overrides.json
   node skills/framino-launch/launch.mjs plan ./mixed-shots.json --budget-cents 200 --auto-motion --overrides ./overrides.json > ./route-plan.json
   ```
   `budget` selects motion automatically and `plan` does not, so pass `--auto-motion` to both. Otherwise the saved plan is not the plan the person just priced. Both `budget` and `plan` accept either a JSON array `[...]` or `{ "shots": [...] }`. Paid generative shots must pin `generation_prompt`, `provider`, `model`, and `resolution` in the input so `prepare-paid` matches the approved route verbatim (unpinned paid routes fail closed with `request-plan-mismatch`). Notice that `sh03` is `route: "blocked"` with `reason: "approval-required"`, while `planHash` and `reservedCents: 120` are computed deterministically. Put any reused asset on the shot itself (`existingAsset` or `asset`). `budget` does not read a campaign manifest; pass `--manifest` to `plan` when the asset lives only there.
2. **Get explicit user approval** bound to that exact `planHash`, budget cap (`maxBudgetCents: 200`), and approved `script` + `storyboard` in `production/manifest.json`. Serialize it as `./approval.json` (`state`, `planHash`, `budgetCents`, `reservedCents`, `maxBudgetCents`, `providerConfirmation`, `approvedBy`, `approvedAt`). Do not invent `sessionId`. The next step's `--confirm-spend` binds the spend to that process. When recording an initial plan or replacing a prior plan already bound in `manifest.routing.plan_hash`, record the approved plan in the manifest before preflighting (otherwise `prepare-paid` fails closed with `approval-plan-mismatch`):
   ```sh
   node --input-type=module -e "
     import { readFileSync } from 'node:fs';
     import { recordPlanApprovalInManifest } from './skills/framino-launch/ledger-bridge.mjs';
     const plan = JSON.parse(readFileSync('./route-plan.json', 'utf8'));
     const approval = JSON.parse(readFileSync('./approval.json', 'utf8'));
     await recordPlanApprovalInManifest('./my-campaign', plan, approval);
   "
   ```
3. **Always run crash recovery before invoking any paid command:**
   ```sh
   node skills/framino-launch/launch.mjs recover ./my-campaign --dry-run
   node skills/framino-launch/launch.mjs recover ./my-campaign
   ```
4. **Preflight the approved plan against the Generation Ledger:**
   ```sh
   node skills/framino-launch/launch.mjs prepare-paid ./my-campaign ./route-plan.json \
     --approval ./approval.json --confirm-spend --provider <connected-provider> --model <model>
   ```
   Inspect `actions[]`: already-succeeded shots are marked `action: "skip"` (`chargeCents: 0`), preventing double charges. Only shots with `action: "dispatch"` proceed through `ledger.mjs` `beginCall(root, { shot, take, provider, model, request, planHash: plan.planHash, estimatedCents: action.chargeCents })` -> `openfilm get video` -> `succeedCall`/`failCall` -> `assets.mjs` `record()` -> `adapter.mjs` `assemble()`.

---

## Example 3: Managing Agent Skills With Version Pinning and Integrity Verification

```sh
# Search available skills
node skills/framino-launch/launch.mjs skills search production

# Dry-run install with semver range constraint
node skills/framino-launch/launch.mjs skills install ./my-custom-skill --version "^1.0.0" --dry-run

# Install and write SHA-256 lock metadata
node skills/framino-launch/launch.mjs skills install ./my-custom-skill --version "^1.0.0"

# Verify installed skill semver and SHA-256 file integrity
node skills/framino-launch/launch.mjs skills verify local/my-custom-skill --version "^1.0.0"

# Update an installed skill (blocks accidental downgrades by default)
node skills/framino-launch/launch.mjs skills update local/my-custom-skill --from ./my-custom-skill-v2 --version ">=1.1.0"
```

---

## Safety Rules Enforced by Code

- **Tampered plan hash:** Changing a shot's prompt, duration, override, or estimate changes `planHash`, immediately invalidating prior approval (`approval-plan-mismatch`).
- **Budget overflow:** Any shot exceeding remaining budget is blocked (`budget-exceeded`) or falls back to a registered motion component if `generativeOptional: true` and `fallbackComponentId` is set.
- **Missing estimate:** Generative shots without an integer `estimatedCents` fail closed (`estimate-required`).
- **Missing approval or provider confirmation:** `executePaidShot` and `preparePaidPlan` refuse execution without both plan-bound approval and `providerConfirmation: true`.
- **Duplicate calls & crash recovery:** `beginCall` refuses duplicate takes, `planCall` skips succeeded takes, and `recoverProject` settles crashed `running` tasks against disk before any retry.

---

## Verified Agent Production Transcripts

See `docs/FRAMINO_2_AGENT_TRANSCRIPTS.md` for recorded end-to-end **Claude Code** and **Codex CLI** (`codex-cli 0.180.0`) production transcripts (11-stage workflow, parameter validation, `openfilm look`, 1080p MP4 `render` + `ffprobe`, and fail-closed mixed-media `prepare-paid` preflight) and the reproducible Codex CLI verification harness.
