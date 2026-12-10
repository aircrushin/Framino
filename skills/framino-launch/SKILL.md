---
name: framino-launch
description: Create editable native OpenFilm product-launch videos using the 30-component Framino Launch Kit contract and 5 templates (5 free components and 1 free template included locally; 25 paid components and 4 paid templates loadable via controlled local private pack).
---

# Framino Launch Kit

Use the existing checkout. Read `AGENTS.md`, `docs/FRAMINO_2_LAUNCH.md`, and `docs/FRAMINO_MOTION_LIBRARY.md` before work.

The public repository ships:
- The shared schema, validation, deterministic `frame(t)` runtime, and 30-component / 5-template catalog contract.
- **5 free components**: `title-reveal`, `product-browser-reveal`, `metric-count`, `brand-reveal`, `cta-card`.
- **1 free template**: `saas-product-launch` (30s, 6 scenes, `16:9` and `9:16`).
- Fail-closed private pack loading (`loadPrivatePack`, `--pack <local-path>`, or `FRAMINO_LAUNCH_PACK`) for the **25 paid components** and **4 paid templates** (`website-showcase`, `feature-announcement`, `app-introduction`, `brand-launch-film`).

## Workflow

1. Confirm product name, template, aspect ratio (`16:9` or `9:16`), brand accent color (`#RRGGBB`), optional background color, and a local product screenshot if available. Ask for verified product claims; never present placeholder or demo metrics as facts.
2. Inspect the catalog and installation status:
   - `node skills/framino-launch/launch.mjs list` (the 5 free components)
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
   - With a controlled local private pack (25 paid components + 4 paid templates):
     `node skills/framino-launch/launch.mjs create ./my-showcase --template website-showcase --product Framino --ratio 16:9 --pack /path/to/framino-launch-kit-private/index.mjs`
     (or set `FRAMINO_LAUNCH_PACK=/path/to/framino-launch-kit-private/index.mjs`).
5. Inspect the generated scene HTML pages and `production/launch-plan.json`. Replace demo copy and placeholder metrics with verified claims. Use native OpenFilm Studio edits or `film-doc.mjs`; never reconstruct `film.html` as a raw string.
6. Visually verify and export locally using existing OpenFilm commands from the generated film folder:
   - `node packages/openfilm/bin/openfilm.mjs look` (contact sheet + determinism check)
   - `node packages/openfilm/bin/openfilm.mjs look 12.5` (full-resolution single frame)
   - `node packages/openfilm/bin/openfilm.mjs render` (1080p MP4 export)
   - Verify the exported MP4 with `ffprobe`. Never claim rendering succeeded before verifying output.
7. For mixed-media dry-run routing:
   - `node skills/framino-launch/launch.mjs plan <shots.json> --budget-cents N`
   - Valid existing assets take precedence, followed by explicit registered motion components. Unknown estimates or missing user approval fail closed. Paid generative calls must go through the existing production skill, approved storyboard, provider confirmation, and task ledger.

## Guardrails

- Paid component and paid template source code must never be committed to this public repository.
- Every generated clip carries `data-framino-motion`, `data-framino-motion-version`, and `data-framino-test="true"` until replaced with verified production assets.
- Keep source, assets, and edits inside the same project folder. No new runtime, gateway, or cloud renderer is introduced.
