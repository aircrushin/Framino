# Studio motion editing

## Status

The Studio workflow supports the five public Launch Kit components. In a film project, open **Library > Motion kit**, select a component, play its preview and insert at the playhead. Select a single motion clip in the timeline, then use **Properties > Motion kit** to edit its fields, duration and brand colors or switch components. Apply commits the draft; reset discards it. The new controls are localized in English, Simplified Chinese, Japanese, Korean and Spanish.

### Files and architecture

- `packages/openfilm/studio/ui/vite.config.ts` and `ui/src/framino-motion.d.ts` expose the free pages rendered at build time by the [native adapter](FRAMINO_COMPONENT_PROTOCOL.md#native-adapter-interface). This keeps the renderer's serialized functions intact through UI minification. Building from source requires the repository's `skills/framino-launch` folder.
- `ui/src/lib/framino-motion.ts` validates scene data using the shared schema and plans native `insert` or `fields` operations. `ui/src/components/{FraminoMotion,ProjectView}.tsx` and `ui/src/components/library/LibraryDrawer.tsx` connect the library, preview, inspector, page API and existing edit history. Labels live in `ui/src/i18n/{en,zh-CN,ja,ko,es}.ts`.
- [Integration contract §§1, 2.1 and 9](FRAMINO_INTEGRATION_CONTRACT.md): `film.html` remains authoritative. A new user clip has no shot ID. A replacement preserves the selected clip's identity, shot attributes, style, placement and overrides. Changing parameters alone retains source trims. A new duration or replacement starts the new page at source time zero, accounting for playback speed. Extension into a following clip is refused. Pages are local `agent-code` and clips carry `data-framino-test="true"`. No provider or production ledger writes are involved.
- A preview uses a bundled template in a sandboxed `srcdoc` iframe with scripts allowed but no same-origin permission. Project page text is not injected. Only a supported version whose scene data regenerates the original page byte for byte is editable. This boundary applies to the new preview, not to arbitrary pages in the existing film host. Saving checks the original revision, creates a fresh page in `scenes/`, then issues one Studio edit. Shared and historical pages are not overwritten.

### Run and verify

From the repository root, use `corepack pnpm dev` for interactive Studio. Build the UI before running the browser test. The export check needs Chromium, ffmpeg and ffprobe.

| Command | Observed result |
| --- | --- |
| `corepack pnpm --filter openfilm build:ui` | Built; Vite warned about chunks over 500 kB. |
| `corepack pnpm typecheck` | All 5 workspace projects completed. |
| `FRAMINO_TEST_RENDER=1 node --test packages/openfilm/studio/framino-motion.test.mjs` | 1 pass, 0 fail. Chromium checked overlap refusal, replacement, retiming, preservation of a split sibling and manual style, reload, parameter editing, sandboxed preview and insertion. Local export: ffprobe reported H.264, 1920x1080, 120 frames at a requested 24 fps. Three final test clips, zero provider clips. |
| `node --test packages/openfilm/studio/ui/src/lib/framino-motion.test.ts packages/openfilm/studio/ui/src/editor/undo.test.ts packages/framino-production/test/{motion-library,launch-foundation}.test.mjs` | 28 tests: 27 pass, 0 fail, 1 skipped (private pack). Includes CLI page parity in both orientations, special text, custom pages, invalid input, locks, stale clips and undo. |
| `node scripts/audit-public.mjs` | Failed: 1 generic-api-key finding in `apps/web/public/js/site.js:5`, unchanged from HEAD. No CJK, private, path or dependency findings. |
| `git diff --check` | No whitespace errors. |

### Limits and next steps

- Private components are not bundled. Integrate them only through a trusted installed-pack interface. Custom or unavailable scenes remain read-only in this inspector.
- Retained page versions can accumulate, including an unreferenced page if the film changes between the page write and the edit. Do not delete old pages without checking history and shared references.
- The browser test ran in English. The other four locales were typechecked, not visually reviewed. The full monorepo test suite was not run. The unrelated web audit finding remains unresolved.
