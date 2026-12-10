---
name: framino-launch
description: Create an editable 30-second local product-launch demo with native OpenFilm motion components. Use for SaaS launch videos, product introductions, and no-model-cost motion graphics.
---

# Framino Launch Kit (development preview)

Use the existing checkout. Read AGENTS.md, docs/FRAMINO_2_LAUNCH.md and docs/FRAMINO_COMPONENT_PROTOCOL.md before work. This preview ships five free components and one demo template; it is not the paid kit.

1. Confirm product, audience, aspect ratio, brand color and a real screenshot if available. Ask for verified product claims; never present the template's placeholder metric as a fact.
2. Run `node skills/framino-launch/launch.mjs list` to inspect the current registry.
3. Run `node skills/framino-launch/launch.mjs create <new-folder> --product <name> --ratio 16:9` from the repository root. Optionally add `--screenshot <local-file> --accent <hex-color>`. The directory must not already exist.
4. Inspect the six scene pages and `production/launch-plan.json`. Replace demo copy with approved claims. Use native Studio edits; never reconstruct film.html as a string.
5. Open the project using the existing `openfilm open <folder>` command, inspect it in Studio, then use the existing `openfilm look` and `openfilm render` commands from the film folder. Verify output with ffprobe. Do not claim rendering succeeded before it does.
6. For mixed-media planning, provide a JSON array of shots to `node skills/framino-launch/launch.mjs plan <shots.json> --budget-cents N`. This is dry-run only. Valid existing assets take precedence, followed by explicit motion components. Unknown estimates or missing approval block AI routes. Actual paid calls must use the existing production skill, approved script/storyboard, provider confirmation and task ledger. Never use --yes without approval in the current session.

The development demo is marked agent-code/test; no model-generated assets or commercial results are claimed. Keep source, assets and edit in the same project folder. There is no new runtime, gateway, or cloud renderer in this slice.
