# Third-party notices

Framino is built on top of OpenFilm (MIT License, https://github.com/openfilm/openfilm). The full generated license
bundle for Studio's editor and the desktop shell ships in `THIRD_PARTY_LICENSES.txt` alongside each built UI and is
served directly by Studio at `/THIRD_PARTY_LICENSES.txt`.

## Studio editor (`packages/openfilm/studio/ui/dist`)

- **Inter** by Rasmus Andersson, via `@fontsource-variable/inter`: SIL Open Font License 1.1
  (https://openfontlicense.org).
- **React**, **React DOM**, **scheduler**, and **use-sync-external-store**: MIT License, Meta Platforms, Inc. and
  affiliates.
- **Lucide** icons (`lucide-react`): ISC License, Lucide Contributors; portions derived from **Feather** (MIT License,
  Cole Bemis — see `packages/openfilm/licenses/Feather-MIT.txt`).
- **Simple Icons** social brand marks: CC0 1.0 Universal (https://github.com/simple-icons/simple-icons — see
  `packages/openfilm/licenses/Simple-Icons-CC0.txt`). Brand names and trademarks belong to their respective owners.
- **Tailwind CSS** (`@tailwindcss/vite`, generated utility styles): MIT License, Tailwind Labs, Inc. (see
  `packages/openfilm/licenses/Tailwind-MIT.txt`).
- **React Flow** (`@xyflow/react`, `@xyflow/system`): MIT License, webkid GmbH; with **zustand** (MIT License,
  Paul Henschel), **classcat** (MIT License, Jorge Bucaran), and **d3** modules (`d3-drag`, `d3-selection`, `d3-zoom`,
  `d3-transition`, `d3-interpolate`, `d3-dispatch`, `d3-color`, `d3-timer`: ISC License, Mike Bostock; `d3-ease`:
  BSD 3-Clause License, Mike Bostock / Robert Penner).

## Desktop shell (`apps/desktop/shell/dist`)

In addition to the Studio editor dependencies above, the desktop shell bundles:

- **Lexical** (`lexical`, `@lexical/*`): MIT License, Meta Platforms, Inc. and affiliates.
- **Zod** (`zod`): MIT License, Colin McDonnell.
- **Zustand** (`zustand`): MIT License, Paul Henschel.

## CLI and runtime dependencies (`packages/openfilm`)

- **playwright-core**: Apache License 2.0, Microsoft Corporation (downloads a headless Chromium on first use).
- **OpenFilm media library** (`packages/openfilm/library/`): CC0 1.0 Universal; emoji stickers are Microsoft Fluent
  Emoji (MIT License). See `packages/openfilm/library/LICENSE.md`.
- **Semantic search** (`packages/openfilm/src/library-semantic.mjs`, optional, fetched on first use):
  `multilingual-e5-small` by Liang Wang et al., Microsoft (MIT License), via `Xenova/multilingual-e5-small` int8 ONNX
  export, run in **ONNX Runtime Web** (`onnxruntime-web`, MIT License, Microsoft Corporation).

## Self-hosted website and landing fonts

- **Framino website (`apps/web/public/fonts/`)**: **Newsreader** (The Newsreader Project Authors), **Geist**, and
  **Geist Mono** (The Geist Project Authors) under the SIL Open Font License 1.1. The full license text ships in
  `apps/web/public/fonts/OFL.txt` and in built output at `apps/web/dist/public/fonts/OFL.txt`.
- **Landing page (`landing/assets/fonts/`)**: **IBM Plex Sans** (variable) and **IBM Plex Mono** by IBM Corp.:
  SIL Open Font License 1.1, 2017 IBM Corp. with Reserved Font Name "Plex" (https://github.com/IBM/plex). The full
  license text ships in `landing/assets/fonts/OFL.txt`.

## Verification

- `pnpm build` generates and verifies `THIRD_PARTY_LICENSES.txt` for both Studio and the desktop shell against
  `scripts/ui-notices.tsv`.
- `pnpm check:notices` runs notice collector tests and verifies all built UIs, self-hosted fonts, and notice documents.
- `pnpm check:pack` verifies that the packed `openfilm` npm tarball contains `LICENSE`, `THIRD_PARTY_NOTICES.md`,
  `library/LICENSE.md`, `licenses/`, and verified `studio/ui/dist/THIRD_PARTY_LICENSES.txt`.
