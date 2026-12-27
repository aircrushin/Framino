# Studio motion editing

## Status

Studio ships five public components and discovers another 25 from a verified Launch Kit installation. The Launch CLI creates projects from one free template and four installed templates in landscape or portrait. The commercial download flow was exercised locally in sandbox mode, with zero live orders and zero model calls.

### Install and run

From a source checkout with Node 22.18+ and dependencies installed, use `corepack pnpm dev` for interactive Studio. Free components require no extra files. For a purchased release, save the account's public PEM separately from the archive. Keep downloads, extracted files and projects containing paid pages outside the public checkout. Extract into a fresh empty directory. Run the following from the checkout, substituting the extracted folder and independently obtained PEM.

```bash
node skills/framino-launch/install-kit.mjs ../extracted/framino-launch-kit-1.0.0 --public-key ../issuer.pem
node skills/framino-launch/launch.mjs templates
node skills/framino-launch/launch.mjs create ../my-launch --template feature-announcement --product Demo --ratio 16:9
node packages/openfilm/bin/openfilm.mjs open ../my-launch
```

- Installation uses `kits/launch-kit/1.0.0` under the shared Studio home (`OPENFILM_SHARED_HOME`, then `OPENFILM_HOME`, then `~/.openfilm`). The installer verifies the source and the copy, stores the issuer PEM beside the installation and refuses to overwrite either. For a separate installation, set `FRAMINO_KIT_DIR` to a fresh absolute destination for the installer, CLI and Studio. `FRAMINO_KIT_PUBLIC_KEY` can name a separate absolute issuer file. Reload Studio after installation.
- Sandbox licenses require a separate `FRAMINO_KIT_DIR`, `--allow-test` during installation and `FRAMINO_KIT_ALLOW_TEST=1` at runtime. They grant no commercial rights. Never use the developer overrides `--pack` or `FRAMINO_LAUNCH_PACK` on downloaded files. They load trusted maintainer code directly.
- In **Library > Motion kit**, search by name or ID, preview and insert at the playhead. Select a single timeline clip and open **Properties > Motion kit** to adjust fields, reorder list items, change duration, toggle transparent backgrounds where supported or switch components. Apply commits the draft. Reset discards it. Replace demo claims and numbers with verified material.
- With no clip selected, open **Properties > Project brand** to configure project-level brand name, initials, accent color, stage background, and an allowlisted font stack preset. Brand values persist via standard OpenFilm `data-framino-brand-*` attributes in `film.html` (zero film format changes) and survive save/reopen round-trips. Newly inserted Launch Kit clips inherit the active project brand; **Apply to motion clips** updates unmodified native Launch Kit clips while preserving per-clip manual edits (`data-framino-manual`), trims, styles, overrides, hand-edited custom HTML pages, and locked tracks.

### Files and architecture

- For release engineering, run `node skills/framino-launch/stage-kit.mjs <trusted-pack/index.mjs> <fresh-private-artifacts-root>` outside any public output path. Point the sandbox website's `FRAMINO_PRIVATE_ARTIFACTS_DIR` at that root. `skills/framino-launch/{stage-kit,kit-paths,install-kit}.mjs` handle staging and installation. Release `launch-kit@1.0.0` carries pack `0.2.0`, schema 1. `apps/web/src/commerce/distribution.mjs` signs the SHA-256 manifest covering the payload, instructions and buyer certificate with Ed25519 after rechecking entitlement. Buyer instructions live in `apps/web/src/web/pages/docs.mjs` and `skills/framino-launch/SKILL.md`.
- `packages/openfilm/studio/server/{motion-license,motion-kit,server}.mjs` verify the installation offline. Authorized `GET /api/motion-kit` returns status and prebuilt page definitions only. The Studio server does not import installed code. `skills/framino-launch/{launch,motion,registry}.mjs` load the verified CLI implementation and refresh the component registry. An unavailable automatic installation leaves free components usable. Explicit developer pack errors fail the command. CLI and Studio share `catalog.mjs` and `schema.mjs` validation.
- `packages/openfilm/studio/ui/vite.config.ts` and `ui/src/framino-motion.d.ts` expose only free pages rendered by the [native adapter](FRAMINO_COMPONENT_PROTOCOL.md#native-adapter-interface) before UI minification. `ui/src/api.ts`, `ui/src/lib/framino-motion.ts` and `ui/src/components/FraminoMotion.tsx` connect installed pages to the existing drawer, inspector and native edit history. Labels live in `ui/src/i18n/{en,zh-CN,ja,ko,es}.ts`.
- [Integration contract §§1, 2.1 and 9](FRAMINO_INTEGRATION_CONTRACT.md) governs `film.html`, shot identity and provenance. A user insertion has no invented shot ID. Replacements retain identity, shot attributes, style, placement and overrides. Parameter changes retain source trims. Retiming and replacement account for playback speed and reject overlap. Pages are local `agent-code` with `data-framino-test="true"`. There are no provider or production ledger writes from the inspector.
- The preview uses a bundled or verified strict-CSP template in a sandboxed `srcdoc` iframe (`sandbox="allow-scripts"`, `referrerPolicy="no-referrer"`, no `allow-same-origin`). The film viewer and page/library previews enforce `sandbox="allow-scripts allow-same-origin"` with `referrerPolicy="no-referrer"` and strict `postMessage` source checks (`e.source === parent`). Only scenes whose parameters regenerate the original page byte for byte are editable. Saving checks page revision, creates a fresh file in `scenes/` and issues one `insert` or `fields` edit. Shared and historical pages remain intact. See [FRAMINO_STUDIO_SANDBOX_REVIEW.md](FRAMINO_STUDIO_SANDBOX_REVIEW.md) for the full threat model, hardening details, and residual boundaries for untrusted third-party HTML.

### Verification

Build the UI first. Browser tests require Chromium, ffmpeg and ffprobe. In the table, `$PACK` denotes the absolute path to a trusted local private entry outside the checkout. The website test removes staged artifacts and runs the CLI and Studio without the developer override.

| Command | Observed result |
| --- | --- |
| `corepack pnpm --filter openfilm build:ui` | Built with a Vite chunk size warning. |
| `corepack pnpm typecheck` | All five workspace projects completed. |
| `FRAMINO_TEST_RENDER=1 node --test packages/openfilm/studio/framino-motion.test.mjs` | 4 pass, 0 fail (verified on Windows Chromium). Covers motion edit/replace/retime/reopen/insert + 1080p MP4 export (`h264`, `1920x1080`, `120` frames via `ffprobe`); project brand persistence, round-trip, sync and manual/custom/locked preservation; iframe sandbox isolation and untrusted HTML read-only enforcement; and all 5 locales (`en`, `zh-CN`, `ja`, `ko`, `es`) with zero page errors and zero missing keys. |
| `FRAMINO_LAUNCH_PACK="$PACK" node --test packages/framino-production/test/motion-library.test.mjs packages/openfilm/studio/ui/src/lib/{framino-motion,i18n-placeholders}.test.ts packages/openfilm/studio/ui/src/editor/undo.test.ts` | 26 pass, 0 fail, 0 skipped. Covers 30 components, both orientations, five templates, typed fields and undo. |
| `node --test packages/framino-production/test/{agent-router-cli,launch-foundation,launch-chromium}.test.mjs` | 25 pass, 0 fail, 0 skipped. |
| `FRAMINO_LAUNCH_PACK="$PACK" FRAMINO_TEST_STUDIO=1 FRAMINO_TEST_RENDER=1 node --test apps/web/test/*.test.mjs` | 33 pass, 0 fail, 0 skipped. A damaged installation retained free CLI access and disabled paid rendering. Includes `e2e-checkout-download`, `motion-license` and `launch-kit-delivery`. All four paid projects round-tripped. `packages/openfilm/studio/launch-kit-browser.mjs` verified 30 choices and edited a chart value and display label in Feature Announcement. The reopened project exported H.264 1920x1080, 672 frames at 24 fps. All media in these two export tests was local test content, zero provider clips. |
| `node scripts/audit-public.mjs` | Failed on one pre-existing `generic-api-key` finding at `apps/web/public/js/site.js:5`, unchanged from HEAD. Zero CJK, private, path or dependency findings. |
| `git diff --check` | No whitespace errors. |

### Limits and next steps

- Template creation uses the CLI. Studio edits the resulting project. Custom or unavailable scenes remain read-only in this inspector. Retained pages can accumulate, including an unreferenced page if the film changes between page write and edit. Check history and shared references before removing files.
- Windows Chromium browser tests now verify Studio motion editing, Project Brand Controls, iframe sandbox isolation, all five locales (`en`, `zh-CN`, `ja`, `ko`, `es`), and 1080p H.264 MP4 export. Arbitrary third-party HTML scenes remain subject to the residual boundaries documented in [FRAMINO_STUDIO_SANDBOX_REVIEW.md](FRAMINO_STUDIO_SANDBOX_REVIEW.md).
- Resolve the existing public audit finding, provision protected release storage and complete the [launch gates](FRAMINO_2_LAUNCH.md) before any live rollout. No live checkout or production deployment was performed.
