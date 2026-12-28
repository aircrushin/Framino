# Framino Studio HTML Sandbox Isolation Security Review

**Status:** Completed for Framino 2.0 Release Gate 5

**Scope:** All HTML preview, film viewer, library trial, bridge messaging, and Launch Kit motion rendering surfaces in `packages/openfilm/studio/`

## 1. Threat Model & Trust Boundaries

Studio renders HTML documents from four distinct trust tiers:

1. **Studio Editor UI (`127.0.0.1:<studioPort>`):** Trusted application shell holding the `HttpOnly`, `SameSite=Strict` session cookie (`openfilm_session`) and CSRF-checked access to `/api/*` project read/write routes.
2. **Verified Launch Kit Motion Templates (`skills/framino-launch/` + offline-verified Ed25519 pack):** Static, strict-CSP HTML templates whose runtime binds validated JSON parameters via `textContent` only.
3. **OpenFilm Built-in Library Pages (`/api/library/pages/...`):** Bundled first-party text, sticker, and transition templates shipped with OpenFilm.
4. **Project Scene HTML (`scenes/*.html` on `localhost:<filmPort>`):** User-owned or third-party HTML files inside a project directory. Any third-party HTML page opened in Studio must be treated as **untrusted active content**.

The primary security goals are:

- Untrusted HTML must not read Studio's session credentials, invoke Studio `/api/*` mutation endpoints, navigate the top-level Studio window, open popups, trigger blocking modal dialogs, or bypass Launch Kit schema validation.
- Launch Kit previews (`FraminoMotion.tsx`) must execute only verified strict-CSP templates in an opaque-origin sandbox, never raw project HTML.
- Any residual boundary where arbitrary third-party HTML is not fully isolated (such as outbound network access or shared film-origin storage) must be explicitly documented before allowing untrusted third-party marketplaces.

## 2. Inventory of Audited Surfaces

| Surface | File | Origin / Source | Sandbox & Policy (After Hardening) | Notes |
| --- | --- | --- | --- | --- |
| Motion Browser & Inspector Preview | `packages/openfilm/studio/ui/src/components/FraminoMotion.tsx` | Opaque (`srcDoc` from verified template only) | `sandbox="allow-scripts"`, `referrerPolicy="no-referrer"`, strict meta CSP verified via `hasStrictMotionCsp()` | No `allow-same-origin`; no `postMessage`; `localStorage` and Studio origin inaccessible. |
| Main Film Viewer | `packages/openfilm/studio/ui/src/editor/Preview.tsx` | Separate loopback site (`localhost:<filmPort>`) via HMAC project token | `sandbox="allow-scripts allow-same-origin"`, `referrerPolicy="no-referrer"` | Cross-site from `127.0.0.1:<studioPort>`; blocks top navigation, popups, modals, downloads, and forms. |
| Media Drawer Page Preview | `packages/openfilm/studio/ui/src/components/SourcePreview.tsx` | Separate loopback site (`localhost:<filmPort>`) | `sandbox="allow-scripts allow-same-origin"`, `referrerPolicy="no-referrer"` | Matches main viewer boundary. |
| Library Trial / Transition / Text Style Previews | `packages/openfilm/studio/ui/src/components/library/{LibraryTrial,OnPicture,TextStyleSample}.tsx` | Studio editor origin (`/api/library/pages/...`) | `sandbox="allow-scripts allow-same-origin"`, `referrerPolicy="no-referrer"` | Blocks top navigation, popups, modals, and forms; see Residual Risk R3 below. |
| Film Page Bridge (`postMessage`) | `packages/openfilm/studio/server/bridge.js` | Runs on `filmOrigin` inside viewer iframe | Requires `e.origin === EDITOR && e.source === parent && e.data?.source === 'openfilm-studio'` | Matches `stage.js:2301` source verification. |
| Stage Editor Bridge (`postMessage`) | `packages/openfilm/studio/server/stage.js` | Runs on `filmOrigin` inside viewer iframe | Requires `e.origin === EDITOR && e.source === parent && e.data?.source === 'openfilm-studio'` | Already verified; no untrusted message injection. |
| Project Page Static Server | `packages/openfilm/studio/server/pages.mjs` | `localhost:<filmPort>` (distinct site from `127.0.0.1`) | Per-project HMAC token (`/<token>/...`), path-traversal check via `inside()`, `X-Content-Type-Options: nosniff`, `Cache-Control: no-store` | Intentionally omits HTTP CSP so user pages can use fonts/libraries (see R1). |
| Brand Controls & Motion Parameter Pipeline | `packages/openfilm/studio/ui/src/lib/framino-motion.ts` | Pure client-side validation + OpenFilm `film.html` `data-*` & `overrides` | Strict hex (`#RRGGBB`), length & control-char checks, allowlisted `BRAND_FONTS` map, byte-for-byte `readMotion()` verification | Zero raw HTML or arbitrary CSS injection; hand-edited pages remain read-only. |

## 3. Concrete Findings & Code Hardening Applied

### F1 (Medium) — Missing `sandbox` and `referrerPolicy` on Film Viewer and Preview Iframes
- **Before:** `Preview.tsx`, `SourcePreview.tsx`, `LibraryTrial.tsx`, `OnPicture.tsx`, and `TextStyleSample.tsx` rendered `<iframe>` elements with no `sandbox` attribute and no `referrerPolicy`. An untrusted project HTML page inside the viewer could navigate `window.top`, open popups (`window.open`), stall the UI with blocking `alert()`/`confirm()` dialogs, or trigger unwanted downloads.
- **Hardening applied:**
  - Added `sandbox="allow-scripts allow-same-origin"` and `referrerPolicy="no-referrer"` to all five iframe hosts.
  - `allow-top-navigation`, `allow-top-navigation-by-user-activation`, `allow-popups`, `allow-modals`, `allow-downloads`, and `allow-forms` are explicitly omitted.
  - Because `Preview.tsx` and `SourcePreview.tsx` load from `localhost:<filmPort>` while Studio runs on `127.0.0.1:<studioPort>`, retaining `allow-same-origin` preserves same-origin access between `film.html` and its own `scenes/*.html` clips on `filmOrigin` without granting access to Studio's editor origin.

### F2 (Medium) — `previewPage()` CSP Directive Injection & Dot-Segment Normalization Risk
- **Before:** `previewPage(page, folder)` in `packages/openfilm/studio/ui/src/lib/framino-motion.ts` rewrote `img-src 'self'` and `base-uri 'none'` using `new URL('assets/', folder).href` without validating that `folder` lacked `;`, query/hash suffixes, credentials, or raw `..` traversal segments prior to WHATWG URL normalization.
- **Hardening applied:**
  - Added raw pre-parse rejection for `?`, `#`, `;`, `\`, `..` path segments, and percent-encoded dot/slash/backslash sequences (`%2e`, `%2f`, `%5c`).
  - Restricted `root.pathname` to `/^\/[A-Za-z0-9/._-]*\/$/` and required `http:` or `https:` with empty username, password, search, and hash.
  - Required `hasStrictMotionCsp(page)` before performing any CSP or `<base>` rewrite.

### F3 (Medium) — Missing Strict-CSP Gate on Installed Motion Templates Before `srcdoc` Preview
- **Before:** `mergeMotionKit()` verified JSON payload equality against `validateScene()` but did not verify that each installed template retained the exact strict motion CSP meta tag and lacked a `<base>` element; `Preview` in `FraminoMotion.tsx` also rendered `change.page` without re-checking the CSP tag.
- **Hardening applied:**
  - Exported `STRICT_MOTION_CSP` and `hasStrictMotionCsp(page)` in `packages/openfilm/studio/ui/src/lib/framino-motion.ts`.
  - Enforced `hasStrictMotionCsp(page)` in `mergeMotionKit()` (rejecting any pack that weakens CSP as a unit) and in `FraminoMotion.tsx` `Preview` (failing closed to `null` if strict CSP or finite timing checks fail).

### F4 (Low-Medium) — `bridge.js` `postMessage` Listener Missing `e.source === parent` Check
- **Before:** `packages/openfilm/studio/server/bridge.js` verified `e.origin === EDITOR` and `e.data?.source === 'openfilm-studio'`, but unlike `stage.js:2301`, did not verify `e.source === parent`.
- **Hardening applied:**
  - Updated `packages/openfilm/studio/server/bridge.js` to require `e.source === parent`, preventing any other window or sibling frame from spoofing playback/seek control messages.

## 4. Verified Existing Controls

- **Cross-site editor/film split (`server.mjs`, `pages.mjs`, `http.mjs`):** Studio serves the editor on `127.0.0.1:<port>` and project pages on `localhost:<filmPort>`. Browsers treat `127.0.0.1` and `localhost` as distinct sites; `openfilm_session` is `HttpOnly; SameSite=Strict`, and state-changing `/api/*` routes enforce `Origin` / `Sec-Fetch-Site` checks.
- **Opaque-origin Launch Kit preview (`FraminoMotion.tsx`):** Preview iframes use `sandbox="allow-scripts"` (without `allow-same-origin`). Verified in Chromium that scripts inside the preview frame cannot access `localStorage` or the parent Studio DOM.
- **Byte-for-byte edit gate (`readMotion`):** Only pages whose full HTML exactly equals `renderMotion(def, parsedScene)` are editable in Motion Inspector or touched by Project Brand sync. Any hand-edited or third-party HTML page is rejected as read-only and never overwritten or executed inside `FraminoMotion.tsx`.
- **Text-only data binding & allowlisted typography:** Launch Kit components render user strings via `textContent` and validate schemas via `skills/framino-launch/schema.mjs`. Project Brand Controls validate names, initials, hex colors, and map font presets exclusively through a static allowlist (`BRAND_FONTS`) written to OpenFilm clip `overrides`.

## 5. Residual Risks & Architectural Boundaries

The following boundaries are inherent to OpenFilm's current local-authoring architecture and **must be resolved before onboarding an untrusted third-party HTML component marketplace**:

- **R1 — Outbound Network Requests from Arbitrary Project HTML:** `pages.mjs` intentionally omits an HTTP `Content-Security-Policy` header (verified by `server.test.mjs`) so custom user pages can reference external fonts or libraries and Studio can be embedded. Official Launch Kit pages carry their own `<meta http-equiv="Content-Security-Policy">` with `connect-src 'none'`, but an arbitrary third-party HTML scene without that meta tag can make outbound network requests when viewed in Studio.
- **R2 — Shared `filmOrigin` Storage & Parent-Frame Reachability:** Every open project served by a Studio instance shares `localhost:<filmPort>` Web Storage (`localStorage`, `IndexedDB`, Cache Storage), separated only by per-project HMAC path prefixes. In addition, child `scenes/*.html` iframes share `filmOrigin` with `film.html` so `timeline.mjs` and `stage.js` can inspect `contentDocument`. A malicious third-party scene page can read `filmOrigin` storage or tamper with the `film.html` preview DOM, though it still cannot access Studio's editor origin (`127.0.0.1:<studioPort>`), session cookie, or `/api/*` endpoints.
- **R3 — Library Pages Served on Studio's Editor Origin:** `LibraryTrial.tsx`, `OnPicture.tsx`, and `TextStyleSample.tsx` load `/api/library/pages/...` from Studio's own origin with `sandbox="allow-scripts allow-same-origin"` (required for `SameSite=Strict` bundled font assets and `TextStyleSample` animation sync). This is acceptable only while library HTML remains strictly first-party/bundled. Community or third-party library HTML **must not** be served on the editor origin; it should be moved to a dedicated isolated preview origin (or rendered without `allow-same-origin`).
- **R4 — Local Export Execution Context:** `openfilm render` runs project HTML in local headless Chromium. Opening or rendering untrusted third-party HTML projects outside a container/VM carries standard browser-sandbox assumptions and should only be done with trusted or verified Launch Kit pages.

## 6. Verification Evidence

| Check | Scope | Result |
| --- | --- | --- |
| `node --test packages/openfilm/studio/ui/src/lib/framino-motion.test.ts` | `hasStrictMotionCsp`, `previewPage` CSP injection & dot-segment traversal rejection, brand round-trip & manual-edit preservation | Pass |
| `node --test packages/openfilm/studio/server/bridge.test.mjs` | Rejects spoofed `e.source !== parent` messages while keeping valid playback/seek bridge intact | Pass |
| `node --test packages/openfilm/studio/framino-motion.test.mjs` | Playwright Chromium waits for the untrusted scene `<script>` execution probe (`data-probe-done="true"`) and verifies viewer `sandbox="allow-scripts allow-same-origin"`, Motion Browser `sandbox="allow-scripts"`, `referrerpolicy="no-referrer"`, distinct `filmOrigin`, blocked popups/top-navigation/modals, and read-only enforcement on untrusted HTML | Pass |
| `node --test packages/openfilm/studio/server/server.test.mjs packages/openfilm/studio/library-trial.test.mjs` | Regression check for server isolation headers and library trial iframe behavior after sandbox hardening | Pass |

## 7. Gate Verdict

- **Launch Kit native motion pages (free + verified paid pack):** **Approved** for Release Gate 5. Strict meta CSP, opaque-origin `srcdoc` preview, byte-for-byte `readMotion()` verification, `textContent`-only rendering, and hardened viewer/bridge boundaries are implemented and verified.
- **Arbitrary untrusted third-party HTML scenes / future community HTML marketplace:** **Conditionally bounded (not approved for untrusted multi-tenant HTML without R1–R3 follow-ups).** Opening untrusted third-party project folders remains a local-trust boundary documented in R1–R4.
