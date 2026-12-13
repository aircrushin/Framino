# Framino Launch Kit — Motion Skills Library

> Module owner: Agent 2 (Motion Skills Library). Execution contract: `docs/FRAMINO_2_LAUNCH.md`. Shared production rules: `AGENTS.md` and `docs/FRAMINO_INTEGRATION_CONTRACT.md`.

## 1. Architecture & Public/Private Distribution Boundary

The Framino Launch Kit (`v0.2.0`, `schemaVersion: 1`) is built strictly on top of OpenFilm's existing native HTML page renderer (`window.film.frame(t)`) and `film.html` serializer (`packages/framino-production/src/film.mjs` -> `packages/openfilm/src/film-doc.mjs`). No shared engine interfaces, renderers, Studio internals, or Phase 2 manifest modules were modified, and zero external npm dependencies were added.

### Strict IP separation

- **Public repository (`skills/framino-launch/`)** ships only:
  - `schema.mjs`: versioned component schema contract (`SCHEMA_VERSION = 1`), strict typed field validators (`string`, `color`, `number`, `boolean`, `enum`, `asset`, `stringList`, `series`, `items`), shared deterministic easing/color/DOM runtime (`sharedMotionRuntime`), and strict-CSP standalone HTML builder (`buildStandalonePage`).
  - `catalog.mjs`: public metadata, typed parameter schemas, defaults, composability flags, and `16:9` + `9:16` usage examples for all **30 components** and **5 templates**. Contains **zero** paid renderer or paid template implementation code.
  - `free-components.mjs`: native deterministic OpenFilm implementations of the **5 free components**.
  - `motion.mjs`: public facade exporting the backward-compatible `registry` (5 free components), full `catalog`, `templateCatalog`, free `launchTemplate`, `buildTemplate`, `normalizeScene`, `renderPage`, and fail-closed private pack loader (`registerPrivatePack`, `loadPrivatePack`, `clearPrivatePack`, `getPrivatePackStatus`).
  - `launch.mjs`: CLI and `createLaunchProject` scaffolder supporting single-track and multi-track (overlay + video) native OpenFilm projects.
  - `router.mjs`: existing pure dry-run routing planner (untouched).
- **Controlled private pack (`@framino/launch-kit-private`, maintained outside this public repository)** ships:
  - The **25 paid component renderers** (`components/{typography,product,data,transitions,branding,cta}.mjs`).
  - The **4 paid commercial video templates** (`templates.mjs`).
  - Pack entry point (`index.mjs`) exporting `{ schemaVersion: 1, packVersion: '0.2.0', renderers, templates }`.

### Fail-closed runtime guarantees

- Calling `component(id)`, `renderPage({ id })`, or `buildTemplate(templateId)` for a paid ID without a loaded private pack throws an error with `code: 'PAID_PACK_REQUIRED'`.
- `loadPrivatePack(packPath)` accepts local filesystem paths only (remote URLs are rejected) and validates `schemaVersion`, prevents overriding any free component or free template, and rejects unknown IDs.
- Every standalone page enforces `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'`, assigns text via `textContent`, escapes JSON payload `<`, `U+2028`, and `U+2029`, and derives every frame purely from `t` (history-independent).
- Generated clips carry `data-shot-id`, `data-framino-motion`, `data-framino-motion-version`, and `data-framino-test="true"` until replaced with verified production assets.
- `film.html` is generated through `packages/framino-production/src/film.mjs` (`filmHtml` + `assertStable`) and project creation refuses existing directories (`EEXIST`).

## 2. Motion Component Inventory (30 Components across 6 Categories)

Every component supports `16:9` (`1920x1080`) and `9:16` (`1080x1920`), `engine: 'motion'`, `editable: true`, `schemaVersion: 1`, `version: '0.1.0'`, typed defaults, strict validation, and at least two validated usage examples (`16:9` and `9:16`).

### Typography (6: 1 free, 5 paid)

| ID | Tier | Default Duration | Track Role | Summary |
| --- | --- | --- | --- | --- |
| `title-reveal` | Free | 5.0s | `video` | Editorial masked headline with architectural rule, eyebrow badge, alignment (`left` / `center`), optional grid, and baseline settle. |
| `kinetic-statement` | Paid | 4.0s | `video` | High-tempo word-by-word kinetic keynote statement with configurable `highlightWord` accent sweep and `kicker`. |
| `split-headline` | Paid | 5.0s | `video` | Asymmetric Swiss grid split pairing a monumental headline with a supporting thesis column, `tag`, and monospace `footnote`. |
| `editorial-quote` | Paid | 5.0s | `video` | Pull-quote with masked reveal, accent rule, `author`, and `role` attribution. |
| `chapter-opener` | Paid | 3.5s | `video` | Numbered editorial chapter slate with tabular `chapterNumber`, `sectionLabel`, and hairline draw. |
| `feature-headline-stack` | Paid | 4.5s | `video` | Sequential 2-4 line statement stack (`lines`) with active-line focus and vertical accent rail. |

### Product UI (8: 1 free, 7 paid)

| ID | Tier | Default Duration | Track Role | Summary |
| --- | --- | --- | --- | --- |
| `product-browser-reveal` | Free | 8.0s | `video` | Elevated desktop browser frame with window chrome, optional local `screenshot` (`assets/...`), `label`, `url`, and slow push-in. |
| `mobile-device-showcase` | Paid | 6.0s | `video` | Hardware smartphone bezel with Dynamic Island, optional mobile `screenshot`, `appName`, `badge`, and `highlights` bullets. |
| `ui-spotlight-zoom` | Paid | 5.5s | `video` | Deterministic camera pan/zoom (`focusX`, `focusY`, `zoomScale`) into a focal UI region with floating callout annotation. |
| `feature-card-grid` | Paid | 5.5s | `video` | 3-4 card architectural bento grid (`cards`) with geometric SVG glyphs and sequential highlight sweep. |
| `command-palette-demo` | Paid | 5.5s | `video` | Command palette simulation with deterministic typing (`query`), `shortcut` badge, selectable `actions`, and `statusText`. |
| `code-snippet-reveal` | Paid | 5.5s | `video` | Minimal developer editor frame (`filename`) with line-numbered staged `lines` reveal and `outputBadge`. |
| `notification-toast-stack` | Paid | 4.5s | `video` | Real-time product event stack (`events`) where incoming status cards displace prior rows. |
| `before-after-split` | Paid | 5.0s | `video` | Vertical wipe divider sweeping between `beforeLabel`/`beforeMetric`/`beforeImage` and `afterLabel`/`afterMetric`/`afterImage`. |

### Data Visualization (5: 1 free, 4 paid)

> All default data visualization values are explicitly marked as demo metrics and must be replaced with verified measurements before commercial publication.

| ID | Tier | Default Duration | Track Role | Summary |
| --- | --- | --- | --- | --- |
| `metric-count` | Free | 5.0s | `video` | Hero tabular-numeral counter (`value`, `prefix`, `unit`, `decimals`) with segmented gauge and benchmark `delta` pill. |
| `bar-chart-race` | Paid | 4.5s | `video` | Horizontal comparative bar chart (`bars`, 2-6 items) with magnitude-scaled axis ticks, staggered extrusion, and tabular values. |
| `line-trend-chart` | Paid | 5.0s | `video` | SVG trajectory curve (`points`, 4-8 items) drawn via deterministic `stroke-dashoffset`, dynamic axis headroom, and `peakLabel`. |
| `kpi-bento-grid` | Paid | 4.5s | `video` | Three-tile executive KPI strip (`metrics`, 3 items) with independent animated counters, hairline accent bars, and notes. |
| `donut-breakdown` | Paid | 4.5s | `video` | Radial ring breakdown chart (`segments`, 2-5 items) with deterministic arc sweeps, `centerLabel`, and tabular legend. |

### Transitions (4: 0 free, 4 paid — Overlay & Standalone Capable)

All transition components set `composable: { overlay: true, transition: true, transparentCapable: true, trackRole: 'overlay' }` and default `background: 'transparent'` for multi-track compositing on OpenFilm's top `data-framino-track="overlay"` section.

| ID | Tier | Default Duration | Track Role | Summary |
| --- | --- | --- | --- | --- |
| `curtain-wipe` | Paid | 1.0s | `overlay` | Multi-panel architectural curtain sweep (`direction`: `left` / `right` / `up` / `split`) with accent edge and peak `label`. |
| `iris-aperture` | Paid | 1.0s | `overlay` | Optical geometric aperture wipe (`shape`: `circle` / `rounded`) with concentric precision ring. |
| `kinetic-title-bridge` | Paid | 1.2s | `overlay` | Full-bleed typographic interstitial band (`title`, `panelColor`) sweeping cleanly between acts. |
| `shutter-blinds` | Paid | 1.0s | `overlay` | Staggered architectural shutter slats (`slats`: 4-8, `orientation`: `vertical` / `horizontal`). |

### Branding (4: 1 free, 3 paid)

| ID | Tier | Default Duration | Track Role | Summary |
| --- | --- | --- | --- | --- |
| `brand-reveal` | Free | 5.0s | `video` | Architectural monogram emblem (`initials`), registration frame, wordmark (`title`), and tagline (`subtitle`). |
| `logo-wall-marquee` | Paid | 4.5s | `video` | Ecosystem wordmark marquee (`brands`, 4-8 names) with deterministic horizontal drift and edge fade. |
| `brand-manifesto` | Paid | 4.5s | `video` | Poster-grade brand manifesto frame with corner marks, `brandName`, `edition`, and `footerNote`. |
| `product-badge-lockup` | Paid | 3.5s | `video` | Keynote release badge (`badgeText`), monogram `initials`, title lockup, and `meta` spec strip. |

### CTA (3: 1 free, 2 paid)

| ID | Tier | Default Duration | Track Role | Summary |
| --- | --- | --- | --- | --- |
| `cta-card` | Free | 5.0s | `video` | Closing headline with tactile CTA pill (`action`), sheen sweep, arrow micro-motion, and display `url`. |
| `pricing-tier-reveal` | Paid | 5.0s | `video` | Two-tier offer comparison (`tiers`, 2 items) with highlight state and three feature rows per tier. |
| `qr-download-outro` | Paid | 4.5s | `video` | End-card with deterministic ISO/IEC 18004 Version 4-L scannable SVG QR matrix (`url`), `badge`, and CLI `command` pill. |

## 3. Commercial Video Template Inventory (5 Templates)

All 30 components are exercised across the five templates. Every template supports both `16:9` and `9:16`.

| Template ID | Name | Tier | Duration | Scenes + Overlays | Components Used |
| --- | --- | --- | --- | --- | --- |
| `saas-product-launch` | SaaS Product Launch | Free | 30.0s | 6 video scenes, 0 overlays | `brand-reveal`, `title-reveal` (x2), `product-browser-reveal`, `metric-count`, `cta-card` |
| `website-showcase` | Website Showcase | Paid | 34.0s | 7 video scenes, 1 overlay | `product-badge-lockup`, `curtain-wipe` (overlay), `product-browser-reveal`, `ui-spotlight-zoom`, `feature-card-grid`, `before-after-split`, `logo-wall-marquee`, `cta-card` |
| `feature-announcement` | Feature Announcement | Paid | 28.0s | 6 video scenes, 1 overlay | `kinetic-statement`, `kinetic-title-bridge` (overlay), `command-palette-demo`, `code-snippet-reveal`, `bar-chart-race`, `notification-toast-stack`, `cta-card` |
| `app-introduction` | App Introduction | Paid | 32.0s | 7 video scenes, 1 overlay | `brand-reveal`, `iris-aperture` (overlay), `feature-headline-stack`, `mobile-device-showcase`, `notification-toast-stack`, `kpi-bento-grid`, `editorial-quote`, `qr-download-outro` |
| `brand-launch-film` | Brand Launch Film | Paid | 36.0s | 8 video scenes, 1 overlay | `brand-manifesto`, `chapter-opener`, `split-headline`, `shutter-blinds` (overlay), `line-trend-chart`, `donut-breakdown`, `product-browser-reveal`, `pricing-tier-reveal`, `cta-card` |

## 4. Usage Examples

### CLI usage (from repository root)

```bash
# List the 5 free components (backward-compatible format)
node skills/framino-launch/launch.mjs list

# Inspect the full 30-component & 5-template catalog with installation flags
node skills/framino-launch/launch.mjs catalog
node skills/framino-launch/launch.mjs catalog --category data
node skills/framino-launch/launch.mjs catalog --access paid
node skills/framino-launch/launch.mjs templates

# Emit standalone OpenFilm HTML for a single component
node skills/framino-launch/launch.mjs preview title-reveal --ratio 16:9 > /tmp/title-16x9.html
node skills/framino-launch/launch.mjs preview metric-count --ratio 9:16 > /tmp/metric-9x16.html

# Assemble an editable free OpenFilm launch project (16:9 and 9:16)
node skills/framino-launch/launch.mjs create ./my-launch-16x9 --product Framino --ratio 16:9 --accent '#64836D'
node skills/framino-launch/launch.mjs create ./my-launch-9x16 --product Framino --ratio 9:16 --accent '#64836D'

# Assemble a paid template using a controlled local private pack
node skills/framino-launch/launch.mjs create ./my-showcase \
  --template website-showcase \
  --product Framino \
  --ratio 16:9 \
  --pack /path/to/framino-launch-kit-private/index.mjs
```

### Programmatic ESM API

```js
import {
  catalog,
  normalizeScene,
  renderPage,
  loadPrivatePack,
  buildTemplate,
} from './skills/framino-launch/motion.mjs';
import { createLaunchProject } from './skills/framino-launch/launch.mjs';

// Validate any of the 30 components against the public schema contract
const scene = normalizeScene({
  id: 'title-reveal',
  aspectRatio: '16:9',
  duration: 5,
  props: { eyebrow: 'RELEASE 2.0', title: 'From idea to film.' },
});
const html = renderPage(scene);

// Optional: load a controlled local private pack for paid components & templates
await loadPrivatePack('/path/to/framino-launch-kit-private/index.mjs');
const filmPlan = buildTemplate('feature-announcement', { product: 'Framino', aspectRatio: '9:16' });
await createLaunchProject('./release-drop', { template: 'feature-announcement', product: 'Framino', aspectRatio: '9:16' });
```

### Visual verification and local 1080p export via OpenFilm

```bash
cd ./my-launch-16x9
node /path/to/repo/packages/openfilm/bin/openfilm.mjs look
node /path/to/repo/packages/openfilm/bin/openfilm.mjs look 12.5
node /path/to/repo/packages/openfilm/bin/openfilm.mjs render
ffprobe -v error -show_entries format=duration,size:stream=codec_name,width,height,r_frame_rate -of json ./my-launch-16x9.mp4
```

## 5. Status

**Signed delivery and Studio integration (2026-12-13).** The CLI now discovers a verified installation automatically. The website signs the release manifest and Studio loads the installed page definitions at runtime. See [Studio motion editing](FRAMINO_STUDIO_MOTION.md) for the changed files, installation procedure, sandbox tests and remaining release requirements.

### Original library delivery

1. **What was implemented:**
   - Shared versioned motion schema, field validation, strict-CSP page builder, and deterministic `frame(t)` runtime in `skills/framino-launch/schema.mjs`.
   - Complete 30-component / 5-template public catalog metadata, schemas, defaults, composability declarations, and `16:9` + `9:16` examples in `skills/framino-launch/catalog.mjs`.
   - 5 free native OpenFilm component implementations in `skills/framino-launch/free-components.mjs`.
   - Fail-closed private pack loader, overlay-track composition support, and backward-compatible public API in `skills/framino-launch/motion.mjs` and `skills/framino-launch/launch.mjs`.
   - Updated agent skill instructions (`skills/framino-launch/SKILL.md`), module documentation (`docs/FRAMINO_MOTION_LIBRARY.md`), and automated test suite (`packages/framino-production/test/motion-library.test.mjs`).
   - 25 paid component renderers and 4 paid commercial templates delivered out-of-band in the local controlled private package `@framino/launch-kit-private` (kept strictly outside this public repository).
2. **Files changed (public repository):**
   - Added: `skills/framino-launch/schema.mjs`, `skills/framino-launch/catalog.mjs`, `skills/framino-launch/free-components.mjs`, `docs/FRAMINO_MOTION_LIBRARY.md`, `packages/framino-production/test/motion-library.test.mjs`.
   - Modified: `skills/framino-launch/motion.mjs`, `skills/framino-launch/launch.mjs`, `skills/framino-launch/SKILL.md`.
   - Untouched: OpenFilm core engine, `film-doc.mjs`, `router.mjs`, Studio, and Phase 2 manifest/adapter files.
3. **Architecture and interfaces:**
   - Consumes `packages/framino-production/src/film.mjs` (`filmHtml`, `readFilmFile`, `assertStable`) per `docs/FRAMINO_INTEGRATION_CONTRACT.md` §1 and §2.1 (`data-shot-id`, `data-framino-track`).
   - Follows `docs/FRAMINO_2_LAUNCH.md` native page protocol (`window.film.frame(t)`, `data-framino-motion`, `data-framino-motion-version`, `data-framino-test="true"`, strict CSP, no new dependencies).
4. **How to run:**
   - Use `node skills/framino-launch/launch.mjs` commands listed in §4 above. Pass `--pack <local-path>` or `FRAMINO_LAUNCH_PACK=<local-path>` when testing against the local private pack.
5. **How to test:**
   - Public-only suite: `node --test packages/framino-production/test/*.test.mjs`
   - Full 30-component & 5-template integration suite (requires local private pack): `FRAMINO_LAUNCH_PACK=/path/to/framino-launch-kit-private/index.mjs node --test packages/framino-production/test/launch-foundation.test.mjs packages/framino-production/test/motion-library.test.mjs`
   - Typecheck: `pnpm typecheck`
   - Public boundary audit: `node scripts/audit-public.mjs` (or `--no-secrets` when `gitleaks` is not installed)
6. **Test results:**
   - Public-only `packages/framino-production/test/*.test.mjs`: **68 passed, 0 failed, 1 skipped** (optional private-pack integration test skipped when `FRAMINO_LAUNCH_PACK` is unset).
   - Full Launch Kit suite with local private pack (`FRAMINO_LAUNCH_PACK` set): **12 passed, 0 failed, 0 skipped** — validates all 30 components and 5 templates in `16:9` and `9:16`, deterministic `frame(t)` execution, fail-closed public boundaries, CLI commands, and ISO/IEC 18004 Version 4-L QR verification.
   - Workspace TypeScript check (`pnpm typecheck`): **passed** across `packages/framino-production`, `packages/shared`, `packages/openfilm`, and `apps/desktop`.
   - Visual Chromium verification (`openfilm look`): **10 / 10 template renders passed** (`saas-product-launch`, `website-showcase`, `feature-announcement`, `app-introduction`, `brand-launch-film` × `16:9` and `9:16`, exercising all 30 unique components) with **0 errors, 0 warnings**, and pixel-identical shuffled-order determinism.
   - Local 1080p MP4 export & `ffprobe` verification:
     - `saas-product-launch` (`16:9`, free): `1920x1080`, `h264`, `yuv420p`, `30/1` fps, `30.000000s`, `5,525,928` bytes.
     - `brand-launch-film` (`9:16`, paid + `shutter-blinds` overlay track): `1080x1920`, `h264`, `yuv420p`, `30/1` fps, `36.000000s`, `7,714,544` bytes.
   - Public repository boundary audit (`node scripts/audit-public.mjs --no-secrets`): **No findings** across 2,884 files (`gitleaks` binary not installed locally, so secret scan was skipped).
7. **Known issues / blockers:**
   - **Missing remote private storage for paid distribution:** No private GitHub repository, private npm registry, or signed commercial release bucket is provisioned in this workspace. Paid source code (`@framino/launch-kit-private`, 25 paid components + 4 paid templates) is stored locally outside the public git checkout and must NOT be committed to the public repository until Agent 5 / maintainers provision controlled private storage.
   - **Studio UI integration & commerce entitlement flow:** Component browser/inspector UI (Agent 4) and purchase/entitlement/private-pack download delivery (Agent 5) remain separate P0 tracks.
8. **Next steps:**
   - Provision a private repository or private artifact bucket for `@framino/launch-kit-private` and integrate it with Agent 5's entitlement download flow.
   - Connect `catalog` and `schema` metadata to Agent 4's Studio component browser and parameter inspector.
   - Connect `listCatalog` / `buildTemplate` / `loadPrivatePack` into Agent 3's CLI & agent orchestration.
