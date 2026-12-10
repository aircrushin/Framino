# Framino native component protocol

Status: **frozen v1.0.0** for the Launch Kit preview, 2026-12-11. The runtime gate is `skills/framino-launch/protocol.mjs` and the native adapter is `motionAdapter` in `skills/framino-launch/motion.mjs`.

This protocol lets the component library, agent tooling and Studio integrations share one versioned shape. It does not add a project format or replace OpenFilm's Production Manifest.

## Component definition

Every registry entry has these fields.

| Field | Type and rule |
| --- | --- |
| `id` | lowercase slug matching `[a-z][a-z0-9-]*` |
| `category` | `typography`, `product`, `data`, `transitions`, `branding` or `cta` |
| `duration` | seconds, finite, from `0.5` through `120`, rounded to milliseconds |
| `aspectRatios` | one or more of `16:9` and `9:16` |
| `engine` | `motion` for this native page adapter |
| `editable` | `true` |
| `version` | semantic version, currently `0.1.0` for the preview definitions |
| `access` | `free` or `paid` |
| `props` | closed object of typed defaults |

Definitions are immutable after registration. Prop keys are closed. Colors are six-digit hex values, raster assets are project-relative `assets/` paths, metric values are finite numbers within ±1e9, and text values are bounded strings.

## Component instance

An instance is the only input accepted by a renderer.

```js
{
  id: 'title-reveal',
  version: '0.1.0',
  duration: 5,
  aspectRatio: '16:9',
  props: { title: 'From idea to film.', subtitle: 'Make your next launch easier.' }
}
```

The instance version must equal the registered definition version. Unknown IDs, stale versions, unsupported ratios, unknown props, unsafe asset paths and invalid typed values fail before page generation.

## Native adapter interface

`motionAdapter` is the frozen v1 boundary.

```ts
type FraminoComponentAdapter = {
  protocolVersion: '1.0.0';
  engine: 'motion';
  registry: readonly ComponentDefinition[];
  resolve(id: string): ComponentDefinition;
  normalize(input: unknown): ComponentInstance;
  render(input: unknown): string;
};
```

`render` returns a standalone HTML page with `window.film = { duration, ready, frame(t) }`. The page derives every visual state from `t`, assigns user text with `textContent`, has no remote requests, and is valid as an OpenFilm iframe clip. `film.html` remains serialized only through `film-doc.mjs`.

## Engine compatibility decision

The native page protocol and HyperFrames have the same useful primitive. Both render HTML/CSS/JavaScript by seeking a deterministic frame and encode through FFmpeg. Their project and adapter surfaces are different.

| Concern | Framino/OpenFilm | HyperFrames (audited at `b0e65c62b41b8ca2b538be0d1e17074991f8a4f4`) |
| --- | --- | --- |
| Project entry | `film.html` parsed by `film-doc.mjs` | `index.html` composition tree |
| Timed visual | `<iframe>` clip with `at` and `time` | any `.clip` element with `data-start` and `data-duration` |
| Nested page | iframe `src="scenes/name.html"` | `data-composition-src="compositions/name.html"` and `<template>` |
| Frame adapter | `window.film.frame(t)` | runtime timelines and `FrameAdapter.seekFrame(frame)` |
| Studio metadata | preserved `data-*` attributes | HyperFrames-specific `data-*` attributes |
| License | OpenFilm MIT | HyperFrames Apache-2.0 |

HyperFrames' `div` composition roots, `data-start`/`data-duration` scheduling and `window.__timelines` are not valid OpenFilm film clips or page protocol fields. Directly adopting its runtime would also add a new dependency and a second project/edit model. The launch preview therefore keeps native OpenFilm pages and records this as an adapter boundary for a future, separately reviewed bridge.

The HyperFrames repository is Apache-2.0. Its README and package metadata were reviewed for this comparison. No HyperFrames code or dependency is copied into Framino, so no additional license notice or dependency pin is required by this change.

## Determinism and security requirements

- A host may call `frame(t)` in any order and may repeat a time. Components must repaint from `t`, with no playback history, wall clock or unseeded randomness.
- Pages must not self-run when `window.filmHost` is present.
- User text uses `textContent`. Arbitrary HTML, remote URLs, CSS overrides and traversal paths are rejected.
- A generated page is `origin: agent-code` and its clips carry `data-framino-test="true"` until a real asset is selected through the existing production flow.
