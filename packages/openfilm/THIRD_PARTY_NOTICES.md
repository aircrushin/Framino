# Third-party notices

The full generated license bundle for Studio's editor ships at `studio/ui/dist/THIRD_PARTY_LICENSES.txt` and is served
directly by Studio at `/THIRD_PARTY_LICENSES.txt`. Supplemental license texts and source attributions live in
`licenses/`.

Studio's editor (`studio/ui/dist`) bundles:

- **Inter** by Rasmus Andersson, via `@fontsource-variable/inter`: SIL Open Font License 1.1
  (https://openfontlicense.org).
- **React**, **React DOM**, **scheduler**, and **use-sync-external-store**: MIT License, Meta Platforms, Inc. and
  affiliates.
- **Lucide** icons (`lucide-react`): ISC License, Lucide Contributors; portions derived from **Feather** (MIT License,
  Cole Bemis — see `licenses/Feather-MIT.txt`).
- **Simple Icons** social brand marks: CC0 1.0 Universal (https://github.com/simple-icons/simple-icons — see
  `licenses/Simple-Icons-CC0.txt`). Brand names and trademarks belong to their respective owners.
- **Tailwind CSS** (`@tailwindcss/vite`, generated utility styles): MIT License, Tailwind Labs, Inc. (see
  `licenses/Tailwind-MIT.txt`).
- **React Flow** (`@xyflow/react`, `@xyflow/system`), the canvas: MIT License, webkid GmbH; with **zustand** (MIT
  License, Paul Henschel), **classcat** (MIT License, Jorge Bucaran) and the **d3** modules it uses (`d3-drag`,
  `d3-selection`, `d3-zoom`, `d3-transition`, `d3-interpolate`, `d3-dispatch`, `d3-color`, `d3-timer`: ISC License,
  Mike Bostock; `d3-ease`: BSD 3-Clause License, Mike Bostock / Robert Penner).

The CLI depends on **playwright-core** (Apache License 2.0, Microsoft Corporation), which downloads a headless Chromium
on first use.

The built-in media library (`library/`) is dedicated under CC0 1.0 Universal, except emoji stickers which are Microsoft
Fluent Emoji (MIT License). See `library/LICENSE.md`.

The library's semantic search (`src/library-semantic.mjs`) fetches on first use, and its vectors (`library/vectors.i8`)
are made with, **multilingual-e5-small** by Liang Wang et al., Microsoft (MIT License), as the int8 ONNX export of
`Xenova/multilingual-e5-small`; it runs it in **ONNX Runtime Web** (`onnxruntime-web`, MIT License, Microsoft
Corporation), fetched likewise.

The offline Discover snapshot (`skill-catalog-seed.json`) includes OpenFilm's Replicate skill at its pinned commit
from `openfilm/skill-replicate` (MIT License, 2026 OpenFilm contributors). The snapshot retains the full license
and source commit. It is a discovery fallback, not an automatically installed skill.
