// Framino Launch Kit shared motion component schema, validation, and OpenFilm page builder.
// Zero external dependencies; strict CSP; deterministic frame(t) runtime.

export const SCHEMA_VERSION = 1;
export const VERSION = '0.1.0';
export const KIT_VERSION = '0.2.0';

export const ASPECT_RATIOS = Object.freeze(['16:9', '9:16']);
export const CATEGORIES = Object.freeze([
  'typography',
  'product',
  'data',
  'transitions',
  'branding',
  'cta',
]);

export const VIEWPORTS = Object.freeze({
  '16:9': Object.freeze({ w: 1920, h: 1080 }),
  '9:16': Object.freeze({ w: 1080, h: 1920 }),
});

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;
const SAFE_ASSET_RE = /^assets\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.(?:png|jpe?g|webp)$/i;
const CONTROL_CHAR_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

export const isRecord = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
export const isHexColor = (x) => typeof x === 'string' && HEX_COLOR_RE.test(x);
export const isSafeAsset = (x) => typeof x === 'string' && SAFE_ASSET_RE.test(x);
export const isValidDuration = (x) =>
  Number.isFinite(x) && x >= 0.5 && x <= 120 && Math.round(x * 1000) / 1000 === x;

export function escapeJSON(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function deepFreeze(value) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    for (const item of value) deepFreeze(item);
    return Object.freeze(value);
  }
  for (const v of Object.values(value)) deepFreeze(v);
  return Object.freeze(value);
}

export function cloneData(value) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(cloneData);
  const out = {};
  for (const [k, v] of Object.entries(value)) out[k] = cloneData(v);
  return out;
}

export function validateField(key, value, spec) {
  switch (spec.type) {
    case 'string': {
      const max = spec.maxLength ?? 160;
      const min = spec.minLength ?? 0;
      if (typeof value !== 'string' || value.length < min || value.length > max || CONTROL_CHAR_RE.test(value)) {
        throw new TypeError('Invalid text prop: ' + key);
      }
      return value;
    }
    case 'color': {
      if (spec.allowTransparent && value === 'transparent') return value;
      if (!isHexColor(value)) {
        throw new TypeError('Expected six-digit hex color: ' + key);
      }
      return value;
    }
    case 'number': {
      const min = spec.min ?? -1e9;
      const max = spec.max ?? 1e9;
      if (!Number.isFinite(value) || value < min || value > max) {
        throw new TypeError('Invalid numeric prop: ' + key);
      }
      if (spec.integer && !Number.isInteger(value)) {
        throw new TypeError('Expected integer prop: ' + key);
      }
      return value;
    }
    case 'boolean': {
      if (typeof value !== 'boolean') {
        throw new TypeError('Expected boolean prop: ' + key);
      }
      return value;
    }
    case 'enum': {
      if (typeof value !== 'string' || !spec.values.includes(value)) {
        throw new TypeError('Invalid enum prop ' + key + ': expected one of ' + spec.values.join(', '));
      }
      return value;
    }
    case 'asset': {
      if (value !== '' && !isSafeAsset(value)) {
        throw new TypeError('Expected a project-relative raster asset: ' + key);
      }
      return value;
    }
    case 'stringList': {
      const min = spec.minItems ?? 1;
      const max = spec.maxItems ?? 12;
      const itemMax = spec.itemMaxLength ?? 80;
      if (!Array.isArray(value) || value.length < min || value.length > max) {
        throw new TypeError('Invalid list prop: ' + key);
      }
      return value.map((item, idx) => {
        if (typeof item !== 'string' || item.length === 0 || item.length > itemMax || CONTROL_CHAR_RE.test(item)) {
          throw new TypeError('Invalid list item at ' + key + '[' + idx + ']');
        }
        return item;
      });
    }
    case 'series': {
      const min = spec.minItems ?? 2;
      const max = spec.maxItems ?? 8;
      if (!Array.isArray(value) || value.length < min || value.length > max) {
        throw new TypeError('Invalid series prop: ' + key);
      }
      return value.map((entry, idx) => {
        if (!isRecord(entry)) throw new TypeError('Invalid series item at ' + key + '[' + idx + ']');
        const allowed = new Set(['label', 'value', 'display', 'accent']);
        for (const k of Object.keys(entry)) {
          if (!allowed.has(k)) throw new Error('Unknown series field: ' + k);
        }
        if (typeof entry.label !== 'string' || !entry.label.length || entry.label.length > 48 || CONTROL_CHAR_RE.test(entry.label)) {
          throw new TypeError('Invalid series label at ' + key + '[' + idx + ']');
        }
        if (!Number.isFinite(entry.value) || Math.abs(entry.value) > 1e9 || (spec.positive && entry.value <= 0)) {
          throw new TypeError('Invalid series value at ' + key + '[' + idx + ']');
        }
        const out = { label: entry.label, value: entry.value };
        if (entry.display !== undefined) {
          if (typeof entry.display !== 'string' || entry.display.length > 24 || CONTROL_CHAR_RE.test(entry.display)) {
            throw new TypeError('Invalid series display at ' + key + '[' + idx + ']');
          }
          out.display = entry.display;
        }
        if (entry.accent !== undefined) {
          if (typeof entry.accent !== 'boolean') throw new TypeError('Invalid series accent flag');
          out.accent = entry.accent;
        }
        return out;
      });
    }
    case 'items': {
      const min = spec.minItems ?? 1;
      const max = spec.maxItems ?? 8;
      if (!Array.isArray(value) || value.length < min || value.length > max) {
        throw new TypeError('Invalid items prop: ' + key);
      }
      return value.map((entry, idx) => {
        if (!isRecord(entry)) throw new TypeError('Invalid object at ' + key + '[' + idx + ']');
        for (const k of Object.keys(entry)) {
          if (!Object.hasOwn(spec.itemSchema, k)) {
            throw new Error('Unknown field ' + k + ' in ' + key + '[' + idx + ']');
          }
        }
        const out = {};
        for (const [fieldKey, fieldSpec] of Object.entries(spec.itemSchema)) {
          const raw = entry[fieldKey] !== undefined ? entry[fieldKey] : fieldSpec.default;
          if (raw === undefined) throw new TypeError('Missing required field ' + fieldKey + ' in ' + key + '[' + idx + ']');
          out[fieldKey] = validateField(key + '[' + idx + '].' + fieldKey, raw, fieldSpec);
        }
        return out;
      });
    }
    default:
      throw new Error('Unsupported schema field type: ' + spec.type);
  }
}

export function validateProps(schema, defaults, overrides = {}) {
  if (!isRecord(overrides)) throw new TypeError('Expected props object');
  for (const key of Object.keys(overrides)) {
    if (!Object.hasOwn(schema, key)) throw new Error('Unknown prop: ' + key);
  }
  const merged = {};
  for (const [key, spec] of Object.entries(schema)) {
    const raw = Object.hasOwn(overrides, key) ? overrides[key] : cloneData(defaults[key]);
    merged[key] = validateField(key, raw, spec);
  }
  return merged;
}

export function validateScene(def, input) {
  if (!isRecord(input)) throw new TypeError('Expected a motion scene');
  const duration = input.duration ?? def.duration;
  const aspectRatio = input.aspectRatio ?? '16:9';
  if (!isValidDuration(duration)) {
    throw new RangeError('Duration must be 0.5-120 seconds, to the millisecond');
  }
  if (!def.aspectRatios.includes(aspectRatio)) {
    throw new RangeError('Unsupported aspect ratio: ' + aspectRatio);
  }
  const props = validateProps(def.schema, def.props, input.props ?? {});
  return {
    id: def.id,
    version: def.version,
    category: def.category,
    access: def.access,
    duration,
    aspectRatio,
    props,
  };
}

export function defineComponent({ id, category, access, duration, description, schema, examples = [], composable = {}, version = VERSION }) {
  if (!CATEGORIES.includes(category)) throw new Error('Unknown category: ' + category);
  if (access !== 'free' && access !== 'paid') throw new Error('Invalid access tier: ' + access);
  if (!isValidDuration(duration)) throw new RangeError('Invalid default duration for ' + id);
  const props = {};
  for (const [key, spec] of Object.entries(schema)) {
    if (!Object.hasOwn(spec, 'default')) throw new Error('Schema field missing default: ' + id + '.' + key);
    props[key] = validateField(id + '.' + key, cloneData(spec.default), spec);
  }
  const def = {
    id,
    version,
    schemaVersion: SCHEMA_VERSION,
    category,
    access,
    duration,
    description,
    engine: 'motion',
    editable: true,
    aspectRatios: ASPECT_RATIOS,
    composable: {
      overlay: Boolean(composable.overlay),
      transition: Boolean(composable.transition),
      transparentCapable: Boolean(composable.transparentCapable),
      trackRole: composable.trackRole ?? (composable.transition ? 'overlay' : 'video'),
    },
    schema,
    props,
    examples,
  };
  // Validate every example against the component's own schema.
  for (const ex of examples) {
    validateScene(def, { id, ...ex });
  }
  return deepFreeze(def);
}

// Shared base CSS injected into every native OpenFilm motion component page.
export const BASE_PAGE_CSS = [
  '*{box-sizing:border-box;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale}',
  'html,body{width:100%;height:100%;margin:0;padding:0;overflow:hidden}',
  'body{font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display","Inter","Helvetica Neue",system-ui,sans-serif;color:var(--ink,#111412);background:var(--bg,#F5F7F1)}',
  'code,pre,.mono{font-family:"SF Mono","JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,monospace}',
  '.tabular{font-variant-numeric:tabular-nums}',
  '#stage{position:relative;width:100%;height:100%;overflow:hidden;background:var(--bg,#F5F7F1);color:var(--ink,#111412)}',
  '#stage.transparent-stage{background:transparent}',
  '.ambient-grid{position:absolute;inset:0;pointer-events:none;background-image:linear-gradient(to right,var(--grid-line) 1px,transparent 1px),linear-gradient(to bottom,var(--grid-line) 1px,transparent 1px);background-size:8vmin 8vmin;opacity:0.42;mask-image:radial-gradient(ellipse 85% 85% at 50% 50%,#000 45%,transparent 100%);-webkit-mask-image:radial-gradient(ellipse 85% 85% at 50% 50%,#000 45%,transparent 100%)}',
  '.ambient-vignette{position:absolute;inset:0;pointer-events:none;background:radial-gradient(ellipse 90% 80% at 50% 35%,var(--accent-wash),transparent 72%)}',
  '.eyebrow{display:inline-flex;align-items:center;gap:1.1vmin;font-size:1.7vmin;font-weight:600;letter-spacing:0.12em;text-transform:uppercase;color:var(--accent);padding:0.75vmin 1.6vmin;border-radius:999px;border:1px solid var(--accent-border);background:var(--accent-soft);max-width:100%}',
  '.eyebrow-dot{width:0.75vmin;height:0.75vmin;border-radius:999px;background:var(--accent);flex-shrink:0}',
  '.progress-rail{position:absolute;left:0;bottom:0;width:100%;height:0.4vmin;background:var(--border);overflow:hidden}',
  '.progress-fill{width:100%;height:100%;background:var(--accent);transform-origin:left center}',
  '@media (orientation:portrait){.eyebrow{font-size:2.4vmin;padding:1.1vmin 2.2vmin}.eyebrow-dot{width:1vmin;height:1vmin}}',
].join('\n');

// Shared deterministic motion runtime helpers serialized cleanly into standalone OpenFilm pages.
// Must not close over any Node.js module state.
export function sharedMotionRuntime() {
  const clamp = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const seg = (t, t0, t1) => (t1 <= t0 ? (t >= t0 ? 1 : 0) : clamp((t - t0) / (t1 - t0)));
  const easeOutCubic = (x) => 1 - Math.pow(1 - clamp(x), 3);
  const easeInCubic = (x) => Math.pow(clamp(x), 3);
  const easeOutQuint = (x) => 1 - Math.pow(1 - clamp(x), 5);
  const easeOutExpo = (x) => {
    const c = clamp(x);
    return c >= 1 ? 1 : 1 - Math.pow(2, -10 * c);
  };
  const easeInExpo = (x) => {
    const c = clamp(x);
    return c <= 0 ? 0 : Math.pow(2, 10 * c - 10);
  };
  const easeInOutQuart = (x) => {
    const c = clamp(x);
    return c < 0.5 ? 8 * c * c * c * c : 1 - Math.pow(-2 * c + 2, 4) / 2;
  };
  const easeOutBack = (x, s = 1.15) => {
    const c = clamp(x) - 1;
    return 1 + (s + 1) * c * c * c + s * c * c;
  };
  const spring = (t, stiffness = 220, damping = 26) => {
    if (t <= 0) return 0;
    const w0 = Math.sqrt(stiffness);
    const zeta = damping / (2 * w0);
    if (zeta >= 1) {
      const e = Math.exp(-w0 * t);
      return clamp(1 - e * (1 + w0 * t), 0, 1.08);
    }
    const wd = w0 * Math.sqrt(1 - zeta * zeta);
    const env = Math.exp(-zeta * w0 * t);
    return 1 - env * (Math.cos(wd * t) + (zeta * w0 / wd) * Math.sin(wd * t));
  };
  const stagger = (t, index, step, dur, start = 0) => seg(t, start + index * step, start + index * step + dur);
  const exitCurve = (t, duration, outSec = 0.42) => {
    if (outSec <= 0 || duration < outSec * 2.2) return 1;
    return 1 - easeInCubic(seg(t, duration - outSec, duration));
  };

  const hexToRgb = (hex) => {
    if (!hex || hex === 'transparent') return [17, 20, 18];
    const h = hex.replace('#', '');
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  };
  const luminance = (hex) => {
    const [r, g, b] = hexToRgb(hex).map((c) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const rgba = (hex, alpha) => {
    const [r, g, b] = hexToRgb(hex);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha + ')';
  };
  const mixHex = (hexA, hexB, k) => {
    const a = hexToRgb(hexA);
    const b = hexToRgb(hexB);
    const t = clamp(k);
    const c = [0, 1, 2].map((i) => Math.round(lerp(a[i], b[i], t)).toString(16).padStart(2, '0'));
    return '#' + c.join('');
  };

  const applyTheme = (root, bg, accent) => {
    const transparent = bg === 'transparent';
    const effectiveBg = transparent ? '#0D100F' : bg;
    const isDark = luminance(effectiveBg) < 0.34;
    const accentLum = luminance(accent);
    const ink = isDark ? '#F3F5F3' : '#121513';
    const ink2 = isDark ? 'rgba(243,245,243,0.74)' : 'rgba(18,21,19,0.68)';
    const inkMuted = isDark ? 'rgba(243,245,243,0.46)' : 'rgba(18,21,19,0.44)';
    const surface = isDark ? mixHex(effectiveBg, '#FFFFFF', 0.055) : '#FFFFFF';
    const surface2 = isDark ? mixHex(effectiveBg, '#FFFFFF', 0.10) : mixHex(effectiveBg, '#121513', 0.045);
    const border = isDark ? 'rgba(255,255,255,0.11)' : 'rgba(18,21,19,0.11)';
    const borderStrong = isDark ? 'rgba(255,255,255,0.20)' : 'rgba(18,21,19,0.20)';
    const gridLine = isDark ? 'rgba(255,255,255,0.055)' : 'rgba(18,21,19,0.055)';
    const accentSoft = rgba(accent, isDark ? 0.16 : 0.11);
    const accentBorder = rgba(accent, isDark ? 0.36 : 0.28);
    const accentWash = rgba(accent, isDark ? 0.13 : 0.09);
    const accentInk = accentLum > 0.48 ? '#111412' : '#FFFFFF';
    const shadow = isDark ? '0 3vmin 8vmin rgba(0,0,0,0.55)' : '0 2.5vmin 7vmin rgba(17,24,20,0.12)';
    const vars = {
      '--bg': transparent ? 'transparent' : bg,
      '--accent': accent,
      '--ink': ink,
      '--ink-2': ink2,
      '--ink-muted': inkMuted,
      '--surface': surface,
      '--surface-2': surface2,
      '--border': border,
      '--border-strong': borderStrong,
      '--grid-line': gridLine,
      '--accent-soft': accentSoft,
      '--accent-border': accentBorder,
      '--accent-wash': accentWash,
      '--accent-ink': accentInk,
      '--shadow': shadow,
    };
    for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
    if (transparent) {
      document.documentElement.style.background = 'transparent';
      document.body.style.background = 'transparent';
      root.classList.add('transparent-stage');
    }
    root.dataset.theme = isDark ? 'dark' : 'light';
    return { isDark, ink, ink2, inkMuted, surface, surface2, border, accentInk };
  };

  const el = (tag, cls, text, parent, id) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (id) node.id = id;
    if (text !== undefined && text !== null) node.textContent = String(text);
    if (parent) parent.append(node);
    return node;
  };

  const svgEl = (tag, attrs = {}, parent) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    if (parent) parent.append(node);
    return node;
  };

  const formatNum = (value, decimals = 0) => {
    const fixed = Number(value).toFixed(decimals);
    const parts = fixed.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return parts.join('.');
  };

  const mountFilm = ({ duration, ready = Promise.resolve(), frame }) => {
    const film = {
      duration,
      ready,
      frameReadsOverrides: true,
      frame(t) {
        const safeT = Number.isFinite(t) ? Math.max(0, Math.min(duration, t)) : 0;
        frame(safeT);
      },
    };
    window.film = film;
    film.frame(0);
    // The preview loop plays a page opened on its own. A host drives frame() itself and
    // may seek backwards, so the loop stops the moment one is present.
    if (!window.filmHost) {
      let start = null;
      const loop = (now) => {
        if (window.filmHost) return;
        if (start === null) start = now;
        const elapsed = (now - start) / 1000;
        film.frame(duration > 0 ? elapsed % duration : elapsed);
        requestAnimationFrame(loop);
      };
      Promise.resolve(typeof ready === 'function' ? ready() : ready).then(() => {
        if (!window.filmHost) requestAnimationFrame(loop);
      });
    }
  };

  return {
    clamp, lerp, seg,
    easeOutCubic, easeInCubic, easeOutQuint, easeOutExpo, easeInExpo, easeInOutQuart, easeOutBack,
    spring, stagger, exitCurve,
    hexToRgb, luminance, rgba, mixHex, applyTheme,
    el, svgEl, formatNum, mountFilm,
  };
}

export function buildStandalonePage({ scene, css = '', bodyMarkup = '<main id="stage"></main>', runtime }) {
  const vp = VIEWPORTS[scene.aspectRatio] ?? VIEWPORTS['16:9'];
  const viewport = 'width=' + vp.w + ', height=' + vp.h;
  const csp = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'";
  const combinedCss = css ? BASE_PAGE_CSS + '\n' + css : BASE_PAGE_CSS;
  const runtimeFn = typeof runtime === 'function' ? runtime.toString() : String(runtime);
  return [
    '<!doctype html>',
    '<html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="' + viewport + '">',
    '<meta http-equiv="Content-Security-Policy" content="' + csp + '">',
    '<style>' + combinedCss + '</style></head>',
    '<body>' + bodyMarkup,
    '<script id="scene-data" type="application/json">' + escapeJSON(scene) + '</script>',
    // Declared before the runtime so a host is visible when the preview loop decides
    // whether to start. A later injection never reaches a page set as content directly.
    '<script>window.filmHost = window.filmHost || { version: "0.1", name: "framino-launch" };</script>',
    '<script>(function(){',
    'const __scene = JSON.parse(document.getElementById("scene-data").textContent);',
    'const __M = (' + sharedMotionRuntime.toString() + ')();',
    '(' + runtimeFn + ')(__scene, __M);',
    '})();</script></body></html>',
  ].join('\n') + '\n';
}
