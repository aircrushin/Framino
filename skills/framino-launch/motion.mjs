// Framino Launch Kit v0.1: native OpenFilm motion pages; no network or paid models.
export const VERSION = '0.1.0';
const ratios = Object.freeze(['16:9', '9:16']);
const base = { title: 'Introducing Framino', subtitle: 'From idea to film.', background: '#F5F7F1', accentColor: '#64836D' };
const definitions = [
  ['title-reveal', 'typography', 5, {}, 'A restrained editorial title with a moving rule.'],
  ['metric-count', 'data', 5, { value: 100, unit: '%' }, 'An animated metric with a progress accent.'],
  ['product-browser-reveal', 'product', 8, { screenshot: '', label: 'Your product' }, 'A browser frame with an optional local product screenshot.'],
  ['brand-reveal', 'branding', 5, { initials: 'F' }, 'A brand monogram with a geometric reveal.'],
  ['cta-card', 'cta', 5, { action: 'Get started' }, 'A closing headline with a call to action.'],
];
export const registry = Object.freeze(definitions.map(([id, category, duration, extra, description]) => Object.freeze({
  id, category, duration, description, version: VERSION, engine: 'motion', editable: true,
  aspectRatios: ratios, access: 'free', props: Object.freeze({ ...base, ...extra }),
})));

const isRecord = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const color = x => typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x);
const safeAsset = x => typeof x === 'string' && /^assets\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.(?:png|jpe?g|webp)$/i.test(x);
const validDuration = x => Number.isFinite(x) && x >= 0.5 && x <= 120 && Math.round(x * 1000) / 1000 === x;
export function component(id) {
  const found = registry.find(item => item.id === id);
  if (!found) throw new Error('Unknown motion component: ' + id);
  return found;
}
export function normalizeScene(input) {
  if (!isRecord(input)) throw new TypeError('Expected a motion scene');
  const def = component(input.id);
  const duration = input.duration ?? def.duration;
  const aspectRatio = input.aspectRatio ?? '16:9';
  if (!validDuration(duration)) throw new RangeError('Duration must be 0.5–120 seconds, to the millisecond');
  if (!ratios.includes(aspectRatio)) throw new RangeError('Unsupported aspect ratio');
  const overrides = input.props ?? {};
  if (!isRecord(overrides)) throw new TypeError('Expected props object');
  for (const key of Object.keys(overrides)) {
    if (!Object.hasOwn(def.props, key)) throw new Error('Unknown prop: ' + key);
  }
  const props = { ...def.props, ...overrides };
  for (const [key, value] of Object.entries(props)) {
    if (key === 'background' || key === 'accentColor') {
      if (!color(value)) throw new TypeError('Expected six-digit hex color: ' + key);
    } else if (key === 'value') {
      if (!Number.isFinite(value) || Math.abs(value) > 1e9) throw new TypeError('Invalid metric');
    } else if (key === 'screenshot') {
      if (value !== '' && !safeAsset(value)) throw new TypeError('Expected a project-relative raster asset');
    } else if (typeof value !== 'string' || value.length > (key === 'initials' ? 4 : 160)) {
      throw new TypeError('Invalid text prop: ' + key);
    }
  }
  return { id: def.id, version: def.version, duration, aspectRatio, props };
}

const escapeJSON = value => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

// This function is serialized into a standalone page. It must not close over module state.
function pageRuntime() {
  const { id, duration, props: p } = JSON.parse(document.getElementById('scene-data').textContent);
  const $ = id => document.getElementById(id);
  const root = $('stage');
  const headline = $('headline');
  const subtitle = $('subtitle');
  const visual = $('visual');
  const marker = $('marker');
  const progress = $('progress');
  root.dataset.component = id;
  root.style.setProperty('--bg', p.background);
  root.style.setProperty('--accent', p.accentColor);
  headline.textContent = p.title;
  subtitle.textContent = p.subtitle;
  const add = (tag, cls, value, parent = visual) => {
    const el = document.createElement(tag);
    el.className = cls;
    if (value !== undefined) el.textContent = value;
    parent.append(el);
    return el;
  };
  let number, image;
  if (id === 'metric-count') {
    number = add('div', 'metric', '0');
    add('div', 'unit', p.unit);
  } else if (id === 'product-browser-reveal') {
    const browser = add('div', 'browser');
    add('div', 'browser-top', p.label, browser);
    if (p.screenshot) {
      image = add('img', 'screenshot', undefined, browser);
      image.alt = p.label;
      image.src = '../' + p.screenshot;
    } else {
      const empty = add('div', 'placeholder', undefined, browser);
      add('span', 'placeholder-label', 'Product preview', empty);
      add('span', 'placeholder-line', undefined, empty);
      add('span', 'placeholder-line short', undefined, empty);
    }
  } else if (id === 'brand-reveal') {
    add('div', 'monogram', p.initials);
  } else if (id === 'cta-card') {
    add('div', 'action', p.action + '  ↗');
  } else {
    add('div', 'rule');
  }
  const clamp = x => Math.max(0, Math.min(1, x));
  const ease = x => 1 - Math.pow(1 - clamp(x), 3);
  const ready = image ? image.decode() : Promise.resolve();
  window.film = {
    duration, ready,
    frame(t) {
      const time = Math.max(0, Math.min(duration, t));
      const enter = ease(time / Math.min(0.8, duration / 2));
      const next = ease((time - 0.12) / Math.min(0.85, duration / 2));
      headline.style.opacity = String(enter);
      headline.style.transform = 'translateY(' + (1-enter)*28 + 'px)';
      subtitle.style.opacity = String(next);
      subtitle.style.transform = 'translateY(' + (1-next)*16 + 'px)';
      visual.style.opacity = String(next);
      visual.style.transform = 'translateY(' + (1-next)*24 + 'px) scale(' + (0.94 + next*0.06) + ')';
      marker.style.transform = 'scaleX(' + enter + ')';
      progress.style.transform = 'scaleX(' + clamp(time / duration) + ')';
      if (number) number.textContent = String(Math.round(p.value * ease(time / Math.min(1.8, duration))));
    },
  };
  window.film.frame(0);
}
const styles = [
  '*{box-sizing:border-box}html,body{width:100%;height:100%;margin:0;overflow:hidden}',
  'body{font-family:system-ui,-apple-system,sans-serif;color:#202321}',
  '#stage{position:relative;display:flex;flex-direction:column;justify-content:center;gap:2.5vmin;width:100%;height:100%;padding:8vmin 10vmin;background:var(--bg);overflow:hidden}',
  '#marker{height:0.6vmin;width:10vmin;background:var(--accent);transform-origin:left;border-radius:2px}',
  '#headline{font-size:clamp(24px,8vmin,130px);font-weight:750;letter-spacing:-0.055em;line-height:1.02;overflow-wrap:anywhere;margin:0}',
  '#subtitle{font-size:3.5vmin;line-height:1.35;max-width:90%;overflow-wrap:anywhere;margin:0}',
  '#visual{display:flex;align-items:center;gap:2vmin;max-width:100%;min-width:0;transform-origin:center}',
  '#progress{position:absolute;bottom:0;left:0;width:100%;height:0.5vmin;transform-origin:left;background:var(--accent)}',
  '.metric{font-size:18vmin;font-weight:800;letter-spacing:-0.07em;color:var(--accent);line-height:1}',
  '.unit{font-size:6vmin;font-weight:650}',
  '.browser{width:min(100%,94vmin);background:#fff;border:1px solid #CDD4CD;border-radius:1.8vmin;overflow:hidden;box-shadow:0 2vmin 6vmin #0002}',
  '.browser-top{background:#E3E9E2;padding:1.5vmin 2vmin;font-size:2vmin;font-weight:600;overflow-wrap:anywhere}',
  '.screenshot{display:block;width:100%;height:38vmin;object-fit:contain;background:#fff}',
  '.placeholder{padding:4vmin;min-height:24vmin;display:grid;gap:2vmin;align-content:center;background:#F4F7F3}',
  '.placeholder-label{font-size:3vmin;font-weight:650}.placeholder-line{height:1.4vmin;background:#CEDBD0;border-radius:5px;width:75%}.short{width:48%}',
  '.monogram{background:var(--accent);color:#fff;width:16vmin;height:16vmin;border-radius:4vmin;display:grid;place-items:center;font-size:9vmin;font-weight:800}',
  '.action{background:var(--accent);color:#fff;font-size:4vmin;font-weight:700;padding:2.2vmin 4vmin;border-radius:1.4vmin;overflow-wrap:anywhere;max-width:100%}',
  '.rule{height:1vmin;width:36vmin;background:var(--accent);border-radius:4px}',
  '@media (orientation:portrait){#stage{padding:10vmin;gap:4vmin}#headline{font-size:11vmin}#subtitle{font-size:5vmin}.browser{width:100%}.screenshot{height:45vmin}}',
].join('\n');

export function renderPage(input) {
  const scene = normalizeScene(input);
  const viewport = scene.aspectRatio === '16:9' ? 'width=1920, height=1080' : 'width=1080, height=1920';
  return '<!doctype html>\n<html lang="en"><meta charset="utf-8"><meta name="viewport" content="' + viewport +
    '"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src \'self\'; connect-src \'none\'; base-uri \'none\'; form-action \'none\'">' +
    '<style>' + styles + '</style><body><main id="stage"><div id="marker"></div><h1 id="headline"></h1><p id="subtitle"></p><div id="visual"></div><div id="progress"></div></main>' +
    '<script id="scene-data" type="application/json">' + escapeJSON(scene) + '</script><script>(' + pageRuntime.toString() + ')();</script></body></html>\n';
}

export function launchTemplate({ aspectRatio = '16:9', product = 'Framino', screenshot = '', accentColor = '#64836D' } = {}) {
  const scenes = [
    { id:'brand-reveal', duration:4, props:{ title:product, subtitle:'Meet a better way to create.', initials:product.slice(0,2) } },
    { id:'title-reveal', duration:5, props:{ title:'From idea to film.', subtitle:'Make your next launch easier.' } },
    { id:'product-browser-reveal', duration:8, props:{ title:'Your workflow, in one place.', subtitle:product, label:product, screenshot } },
    { id:'metric-count', duration:4, props:{ title:'Made for creative control.', subtitle:'Demo metric: replace with your verified data.', value:100, unit:'%' } },
    { id:'title-reveal', duration:5, props:{ title:'Create freely.', subtitle:'Keep every output editable.' } },
    { id:'cta-card', duration:4, props:{ title:'Get started with ' + product, subtitle:'Make something worth sharing.', action:'Explore the toolkit' } },
  ];
  return scenes.map(scene => normalizeScene({ ...scene, aspectRatio, props:{ ...scene.props, accentColor } }));
}
