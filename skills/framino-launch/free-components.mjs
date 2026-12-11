// Framino Launch Kit: the five free native OpenFilm motion components.
// Pure deterministic frame(t) rendering, 16:9 and 9:16 responsive choreography, zero network dependencies.

import { buildStandalonePage } from './schema.mjs';

// ---------------------------------------------------------------------------
// 1. title-reveal (Typography — Free)
// ---------------------------------------------------------------------------
const TITLE_REVEAL_CSS = [
  '#stage{display:flex;flex-direction:column;justify-content:center;padding:9vmin 11vmin}',
  '.tr-frame{position:relative;z-index:2;display:flex;flex-direction:column;gap:2.6vmin;max-width:138vmin;width:100%}',
  '.tr-frame.center{align-items:center;text-align:center;margin:0 auto}',
  '.tr-corner{position:absolute;width:2.4vmin;height:2.4vmin;border-color:var(--border-strong);border-style:solid;border-width:0;pointer-events:none;z-index:2}',
  '.tr-c-tl{top:5vmin;left:5vmin;border-top-width:1.5px;border-left-width:1.5px}',
  '.tr-c-tr{top:5vmin;right:5vmin;border-top-width:1.5px;border-right-width:1.5px}',
  '.tr-c-bl{bottom:5vmin;left:5vmin;border-bottom-width:1.5px;border-left-width:1.5px}',
  '.tr-c-br{bottom:5vmin;right:5vmin;border-bottom-width:1.5px;border-right-width:1.5px}',
  '.tr-meta{position:absolute;top:5.2vmin;right:9.2vmin;z-index:2;font-size:1.45vmin;letter-spacing:0.14em;color:var(--ink-muted);text-transform:uppercase}',
  '#accent-rule{height:0.55vmin;width:13vmin;background:var(--accent);border-radius:999px;transform-origin:left center}',
  '.center #accent-rule{transform-origin:center center}',
  '#headline{margin:0;font-size:clamp(38px,9.2vmin,148px);font-weight:760;letter-spacing:-0.05em;line-height:1.01;color:var(--ink);overflow-wrap:break-word;max-width:100%}',
  '#subtitle{margin:0;font-size:clamp(18px,3.1vmin,46px);font-weight:450;line-height:1.38;letter-spacing:-0.015em;color:var(--ink-2);max-width:74%;overflow-wrap:break-word}',
  '.center #subtitle{max-width:82%}',
  '@media (orientation:portrait){#stage{padding:11vmin 8vmin}.tr-frame{gap:3.6vmin}#headline{font-size:clamp(34px,10.2vmin,116px);line-height:1.04}#subtitle{font-size:clamp(16px,4.1vmin,44px);max-width:100%}.tr-meta{top:5.4vmin;right:8.5vmin;font-size:2vmin}}',
].join('\n');

function titleRevealRuntime(scene, M) {
  const { duration, props: p } = scene;
  const stage = document.getElementById('stage');
  stage.dataset.component = scene.id;
  M.applyTheme(stage, p.background, p.accentColor);

  if (p.showGrid) M.el('div', 'ambient-grid', null, stage);
  M.el('div', 'ambient-vignette', null, stage);
  const corners = ['tr-c-tl', 'tr-c-tr', 'tr-c-bl', 'tr-c-br'].map((c) => M.el('div', 'tr-corner ' + c, null, stage));
  const meta = M.el('div', 'tr-meta mono tabular', '00:00.0', stage);

  const frame = M.el('div', 'tr-frame' + (p.align === 'center' ? ' center' : ''), null, stage, 'visual');
  const eyebrowWrap = p.eyebrow ? M.el('div', 'eyebrow', null, frame, 'eyebrow') : null;
  if (eyebrowWrap) {
    M.el('span', 'eyebrow-dot', null, eyebrowWrap);
    M.el('span', '', p.eyebrow, eyebrowWrap);
  }
  const rule = M.el('div', '', null, frame, 'accent-rule');
  const headline = M.el('h1', '', p.title, frame, 'headline');
  const subtitle = M.el('p', '', p.subtitle, frame, 'subtitle');

  const rail = M.el('div', 'progress-rail', null, stage);
  const fill = M.el('div', 'progress-fill', null, rail, 'progress');

  M.mountFilm({
    duration,
    frame(t) {
      const cIn = M.easeOutExpo(M.seg(t, 0, 0.55));
      const ruleP = M.easeOutExpo(M.seg(t, 0.04, 0.68));
      const eyeP = M.easeOutCubic(M.seg(t, 0.0, 0.45));
      const headP = M.easeOutExpo(M.seg(t, 0.08, 0.78));
      const subP = M.easeOutQuint(M.seg(t, 0.24, 0.95));
      const drift = M.lerp(1, 1.018, M.clamp(t / duration));
      const out = M.exitCurve(t, duration, 0.36);

      for (const c of corners) {
        c.style.opacity = String(0.75 * cIn * out);
      }
      const sec = Math.floor(t);
      const tenths = Math.floor((t - sec) * 10);
      meta.textContent = '00:' + String(sec).padStart(2, '0') + '.' + tenths;
      meta.style.opacity = String(0.85 * cIn * out);

      frame.style.transform = 'scale(' + drift.toFixed(4) + ')';
      if (eyebrowWrap) {
        eyebrowWrap.style.opacity = String(eyeP * out);
        eyebrowWrap.style.transform = 'translateY(' + M.lerp(14, 0, eyeP).toFixed(2) + 'px)';
      }
      rule.style.transform = 'scaleX(' + (ruleP * out).toFixed(4) + ')';
      rule.style.opacity = String(Math.min(1, ruleP * 1.4) * out);

      const clipBottom = M.lerp(100, 0, headP);
      headline.style.opacity = String(M.clamp(headP * 1.35) * out);
      headline.style.clipPath = 'inset(0 0 ' + clipBottom.toFixed(2) + '% 0)';
      headline.style.transform = 'translateY(' + M.lerp(30, 0, headP).toFixed(2) + 'px)';

      subtitle.style.opacity = String(subP * out);
      subtitle.style.transform = 'translateY(' + M.lerp(18, 0, subP).toFixed(2) + 'px)';

      fill.style.transform = 'scaleX(' + M.clamp(t / duration).toFixed(4) + ')';
    },
  });
}

// ---------------------------------------------------------------------------
// 2. product-browser-reveal (Product UI — Free)
// ---------------------------------------------------------------------------
const BROWSER_REVEAL_CSS = [
  '#stage{display:flex;flex-direction:column;justify-content:space-between;padding:5.5vmin 7.5vmin 6vmin;gap:3vmin}',
  '.pb-header{position:relative;z-index:2;display:flex;align-items:flex-end;justify-content:space-between;gap:4vmin;width:100%}',
  '.pb-titles{display:flex;flex-direction:column;gap:1.1vmin;min-width:0;max-width:68%}',
  '#headline{margin:0;font-size:clamp(28px,5.1vmin,76px);font-weight:750;letter-spacing:-0.045em;line-height:1.05;color:var(--ink);overflow-wrap:break-word}',
  '#subtitle{margin:0;font-size:clamp(15px,2.2vmin,30px);font-weight:450;color:var(--ink-2);line-height:1.35;max-width:44vmin;text-align:right;overflow-wrap:break-word}',
  '.pb-viewport{position:relative;z-index:2;flex:1;min-height:0;display:flex;align-items:center;justify-content:center;perspective:1800px}',
  '.pb-window{width:100%;height:100%;max-height:66vmin;background:var(--surface);border:1px solid var(--border-strong);border-radius:1.8vmin;box-shadow:var(--shadow);display:flex;flex-direction:column;overflow:hidden;transform-origin:center 60%}',
  '.pb-chrome{display:flex;align-items:center;gap:2vmin;padding:1.35vmin 2vmin;background:var(--surface-2);border-bottom:1px solid var(--border);flex-shrink:0}',
  '.pb-dots{display:flex;gap:0.8vmin;flex-shrink:0}',
  '.pb-dot{width:1.1vmin;height:1.1vmin;border-radius:999px;background:var(--border-strong)}',
  '.pb-url{flex:1;max-width:56vmin;margin:0 auto;display:flex;align-items:center;justify-content:center;gap:0.8vmin;padding:0.55vmin 1.8vmin;border-radius:0.8vmin;background:var(--surface);border:1px solid var(--border);font-size:1.45vmin;color:var(--ink-2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
  '.pb-tab{font-size:1.45vmin;font-weight:600;color:var(--ink-muted);white-space:nowrap;max-width:24vmin;overflow:hidden;text-overflow:ellipsis}',
  '.pb-body{position:relative;flex:1;min-height:0;background:var(--bg);display:flex;align-items:center;justify-content:center;overflow:hidden}',
  '.pb-img{width:100%;height:100%;object-fit:contain;display:block;transform-origin:center center}',
  '.pb-mock{width:100%;height:100%;display:grid;grid-template-columns:22% 1fr;gap:0;background:var(--surface)}',
  '.pb-sidebar{border-right:1px solid var(--border);padding:2.4vmin;display:flex;flex-direction:column;gap:1.5vmin;background:var(--surface-2)}',
  '.pb-nav{height:1.5vmin;border-radius:0.5vmin;background:var(--border)}',
  '.pb-nav.active{background:var(--accent);opacity:0.85}',
  '.pb-canvas{padding:3vmin;display:flex;flex-direction:column;justify-content:space-between;gap:2.2vmin}',
  '.pb-canvas-top{display:flex;align-items:center;justify-content:space-between;gap:2vmin}',
  '.pb-pill{font-size:1.4vmin;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:var(--accent);background:var(--accent-soft);border:1px solid var(--accent-border);padding:0.6vmin 1.3vmin;border-radius:999px}',
  '.pb-preview-note{font-size:1.35vmin;color:var(--ink-muted)}',
  '.pb-cards{display:grid;grid-template-columns:repeat(3,1fr);gap:1.8vmin;flex:1}',
  '.pb-card{border:1px solid var(--border);border-radius:1.2vmin;padding:2vmin;background:var(--surface-2);display:flex;flex-direction:column;justify-content:space-between}',
  '.pb-card-line{height:1.1vmin;border-radius:999px;background:var(--border-strong);width:68%}',
  '.pb-card-bar{height:1.2vmin;border-radius:999px;background:var(--accent);transform-origin:left center}',
  '.pb-timeline{position:relative;height:9.2vmin;border:1px solid var(--border);border-radius:1.2vmin;padding:1.4vmin 1.8vmin;background:var(--surface-2);display:flex;flex-direction:column;justify-content:center;gap:1vmin;overflow:hidden}',
  '.pb-track{display:flex;gap:1vmin;height:1.8vmin}',
  '.pb-clip{border-radius:0.45vmin;height:100%}',
  '.pb-playhead{position:absolute;top:0.6vmin;bottom:0.6vmin;left:0;width:2px;background:var(--accent);box-shadow:0 0 0 2px var(--accent-soft);pointer-events:none}',
  '@media (orientation:portrait){#stage{padding:8vmin 6.5vmin 8vmin;gap:4vmin}.pb-header{flex-direction:column;align-items:flex-start;gap:1.8vmin}.pb-titles{max-width:100%}#headline{font-size:clamp(28px,7.2vmin,82px)}#subtitle{text-align:left;max-width:100%;font-size:clamp(16px,3.6vmin,38px)}.pb-window{max-height:92vmin}.pb-mock{grid-template-columns:1fr}.pb-sidebar{display:none}.pb-cards{grid-template-columns:1fr;gap:1.5vmin}.pb-url{max-width:44vmin;font-size:2vmin}.pb-tab{display:none}}',
].join('\n');

function productBrowserRuntime(scene, M) {
  const { duration, props: p } = scene;
  const stage = document.getElementById('stage');
  stage.dataset.component = scene.id;
  M.applyTheme(stage, p.background, p.accentColor);
  M.el('div', 'ambient-grid', null, stage);
  M.el('div', 'ambient-vignette', null, stage);

  const header = M.el('div', 'pb-header', null, stage);
  const titles = M.el('div', 'pb-titles', null, header);
  const eyebrow = p.eyebrow ? M.el('div', 'eyebrow', null, titles, 'eyebrow') : null;
  if (eyebrow) {
    M.el('span', 'eyebrow-dot', null, eyebrow);
    M.el('span', '', p.eyebrow, eyebrow);
  }
  const headline = M.el('h1', '', p.title, titles, 'headline');
  const subtitle = M.el('p', '', p.subtitle, header, 'subtitle');

  const viewport = M.el('div', 'pb-viewport', null, stage, 'visual');
  const win = M.el('div', 'pb-window', null, viewport, 'browser');
  const chrome = M.el('div', 'pb-chrome', null, win);
  const dots = M.el('div', 'pb-dots', null, chrome);
  for (let i = 0; i < 3; i++) M.el('span', 'pb-dot', null, dots);
  const urlBar = M.el('div', 'pb-url mono', p.url || p.label, chrome);
  urlBar.id = 'browser-url';
  M.el('div', 'pb-tab', p.label, chrome, 'browser-label');

  const body = M.el('div', 'pb-body', null, win);
  let image = null;
  const bars = [];
  const clips = [];
  if (p.screenshot) {
    image = M.el('img', 'pb-img', null, body, 'screenshot');
    image.alt = p.label;
    image.src = '../' + p.screenshot;
  } else {
    const mock = M.el('div', 'pb-mock', null, body);
    const side = M.el('div', 'pb-sidebar', null, mock);
    for (let i = 0; i < 5; i++) {
      const n = M.el('div', 'pb-nav' + (i === 1 ? ' active' : ''), null, side);
      n.style.width = (56 + ((i * 17) % 34)) + '%';
    }
    const canvas = M.el('div', 'pb-canvas', null, mock);
    const top = M.el('div', 'pb-canvas-top', null, canvas);
    M.el('span', 'pb-pill', p.label || 'Product Preview', top);
    M.el('span', 'pb-preview-note mono', 'Preview placeholder · attach --screenshot', top);
    const cards = M.el('div', 'pb-cards', null, canvas);
    const widths = [0.84, 0.64, 0.92];
    for (let i = 0; i < 3; i++) {
      const card = M.el('div', 'pb-card', null, cards);
      M.el('div', 'pb-card-line', null, card);
      const bar = M.el('div', 'pb-card-bar', null, card);
      bar.dataset.target = String(widths[i]);
      bars.push(bar);
    }
    const tl = M.el('div', 'pb-timeline', null, canvas);
    const track1 = M.el('div', 'pb-track', null, tl);
    const track2 = M.el('div', 'pb-track', null, tl);
    const playhead = M.el('div', 'pb-playhead', null, tl);
    clips.playhead = playhead;
    const cSpecs = [
      [track1, 24, 'var(--accent)'], [track1, 34, 'var(--accent-border)'], [track1, 28, 'var(--accent)'],
      [track2, 42, 'var(--border-strong)'], [track2, 36, 'var(--accent-soft)'],
    ];
    for (const [tr, pct, bg] of cSpecs) {
      const c = M.el('div', 'pb-clip', null, tr);
      c.style.width = pct + '%';
      c.style.background = bg;
      clips.push(c);
    }
  }

  const rail = M.el('div', 'progress-rail', null, stage);
  const fill = M.el('div', 'progress-fill', null, rail, 'progress');
  const ready = image ? image.decode() : Promise.resolve();

  M.mountFilm({
    duration,
    ready,
    frame(t) {
      const hP = M.easeOutExpo(M.seg(t, 0, 0.65));
      const sP = M.easeOutQuint(M.seg(t, 0.14, 0.8));
      const wP = M.easeOutExpo(M.seg(t, 0.18, 1.15));
      const drift = M.lerp(1, 1.032, M.seg(t, 0.9, duration));
      const out = M.exitCurve(t, duration, 0.36);

      if (eyebrow) {
        eyebrow.style.opacity = String(hP * out);
        eyebrow.style.transform = 'translateY(' + M.lerp(12, 0, hP).toFixed(2) + 'px)';
      }
      headline.style.opacity = String(hP * out);
      headline.style.transform = 'translateY(' + M.lerp(20, 0, hP).toFixed(2) + 'px)';
      subtitle.style.opacity = String(sP * out);
      subtitle.style.transform = 'translateY(' + M.lerp(16, 0, sP).toFixed(2) + 'px)';

      const rx = M.lerp(7, 0, wP);
      const ty = M.lerp(36, 0, wP);
      const sc = M.lerp(0.94, 1, wP) * drift;
      win.style.opacity = String(M.clamp(wP * 1.3) * out);
      win.style.transform = 'translateY(' + ty.toFixed(2) + 'px) rotateX(' + rx.toFixed(2) + 'deg) scale(' + sc.toFixed(4) + ')';

      if (image) {
        const imgZoom = M.lerp(1.04, 1.0, M.easeOutCubic(M.seg(t, 0.3, 2.2)));
        image.style.transform = 'scale(' + imgZoom.toFixed(4) + ')';
      } else {
        bars.forEach((bar, i) => {
          const pBar = M.easeOutExpo(M.stagger(t, i, 0.14, 0.9, 0.55));
          const target = Number(bar.dataset.target);
          bar.style.transform = 'scaleX(' + (target * pBar).toFixed(4) + ')';
        });
        clips.forEach((c, i) => {
          const pClip = M.easeOutCubic(M.stagger(t, i, 0.1, 0.65, 0.7));
          c.style.opacity = String(pClip);
          c.style.transform = 'translateX(' + M.lerp(-18, 0, pClip).toFixed(2) + 'px)';
        });
        if (clips.playhead) {
          const sweep = M.seg(t, 0.8, Math.max(1.2, duration - 0.4));
          clips.playhead.style.left = M.lerp(4, 94, sweep).toFixed(2) + '%';
          clips.playhead.style.opacity = String(M.easeOutCubic(M.seg(t, 0.6, 1.0)) * out);
        }
      }
      fill.style.transform = 'scaleX(' + M.clamp(t / duration).toFixed(4) + ')';
    },
  });
}

// ---------------------------------------------------------------------------
// 3. metric-count (Data Visualization — Free)
// ---------------------------------------------------------------------------
const METRIC_COUNT_CSS = [
  '#stage{display:flex;flex-direction:column;justify-content:center;padding:8vmin 10vmin}',
  '.mc-wrap{position:relative;z-index:2;display:flex;flex-direction:column;gap:3.2vmin;max-width:136vmin;width:100%}',
  '.mc-top{display:flex;align-items:center;justify-content:space-between;gap:2vmin;flex-wrap:wrap}',
  '.mc-delta{font-size:1.7vmin;font-weight:550;color:var(--ink-2);padding:0.8vmin 1.6vmin;border-radius:999px;border:1px solid var(--border-strong);background:var(--surface)}',
  '.mc-hero{display:flex;align-items:baseline;gap:1.6vmin;line-height:0.94}',
  '#metric-value{font-size:clamp(64px,20vmin,250px);font-weight:820;letter-spacing:-0.06em;color:var(--accent);margin:0}',
  '#metric-unit{font-size:clamp(28px,7vmin,88px);font-weight:700;letter-spacing:-0.03em;color:var(--ink)}',
  '.mc-gauge-box{display:flex;flex-direction:column;gap:1.1vmin;width:100%;max-width:110vmin}',
  '.mc-bars{display:grid;grid-template-columns:repeat(24,1fr);gap:0.7vmin;height:3.6vmin;align-items:end}',
  '.mc-seg{width:100%;height:100%;border-radius:0.45vmin;background:var(--border);transform-origin:bottom center}',
  '.mc-scale{display:flex;justify-content:space-between;font-size:1.75vmin;font-weight:500;color:var(--ink-muted);letter-spacing:0.08em}',
  '.mc-copy{display:flex;flex-direction:column;gap:1vmin;padding-top:1.2vmin;border-top:1px solid var(--border)}',
  '#headline{margin:0;font-size:clamp(26px,4.8vmin,68px);font-weight:730;letter-spacing:-0.04em;line-height:1.08;color:var(--ink);overflow-wrap:break-word}',
  '#subtitle{margin:0;font-size:clamp(15px,2.4vmin,32px);color:var(--ink-2);line-height:1.4;overflow-wrap:break-word}',
  '@media (orientation:portrait){#stage{padding:10vmin 7.5vmin}.mc-wrap{gap:4.2vmin}#metric-value{font-size:clamp(64px,22vmin,210px)}#metric-unit{font-size:clamp(24px,8vmin,72px)}.mc-bars{height:4.4vmin;gap:0.55vmin}#headline{font-size:clamp(26px,6.8vmin,74px)}#subtitle{font-size:clamp(16px,3.6vmin,38px)}.mc-delta{font-size:2.2vmin}.mc-scale{font-size:1.9vmin}}',
].join('\n');

function metricCountRuntime(scene, M) {
  const { duration, props: p } = scene;
  const stage = document.getElementById('stage');
  stage.dataset.component = scene.id;
  M.applyTheme(stage, p.background, p.accentColor);
  M.el('div', 'ambient-grid', null, stage);
  M.el('div', 'ambient-vignette', null, stage);

  const wrap = M.el('div', 'mc-wrap', null, stage, 'visual');
  const top = M.el('div', 'mc-top', null, wrap);
  const eyebrow = p.eyebrow ? M.el('div', 'eyebrow', null, top, 'eyebrow') : null;
  if (eyebrow) {
    M.el('span', 'eyebrow-dot', null, eyebrow);
    M.el('span', '', p.eyebrow, eyebrow);
  }
  const delta = p.delta ? M.el('div', 'mc-delta mono', p.delta, top, 'delta') : null;

  const hero = M.el('div', 'mc-hero', null, wrap);
  const numEl = M.el('div', 'tabular', '0', hero, 'metric-value');
  const unitEl = M.el('div', '', p.unit, hero, 'metric-unit');

  const gaugeBox = M.el('div', 'mc-gauge-box', null, wrap);
  const barsWrap = M.el('div', 'mc-bars', null, gaugeBox);
  const segs = [];
  const COUNT = 24;
  for (let i = 0; i < COUNT; i++) segs.push(M.el('div', 'mc-seg', null, barsWrap));
  const scale = M.el('div', 'mc-scale mono tabular', null, gaugeBox);
  for (const label of ['00', '25', '50', '75', '100']) M.el('span', '', label, scale);

  const copy = M.el('div', 'mc-copy', null, wrap);
  const headline = M.el('h1', '', p.title, copy, 'headline');
  const subtitle = M.el('p', '', p.subtitle, copy, 'subtitle');

  const rail = M.el('div', 'progress-rail', null, stage);
  const fill = M.el('div', 'progress-fill', null, rail, 'progress');

  M.mountFilm({
    duration,
    frame(t) {
      const enter = M.easeOutExpo(M.seg(t, 0, 0.55));
      const countDur = Math.min(2.1, duration * 0.58);
      const countP = M.easeOutExpo(M.seg(t, 0.08, 0.08 + countDur));
      const copyP = M.easeOutQuint(M.seg(t, 0.28, 0.98));
      const out = M.exitCurve(t, duration, 0.36);

      const current = p.value * countP;
      numEl.textContent = (p.prefix || '') + M.formatNum(current, p.decimals ?? 0);
      hero.style.opacity = String(enter * out);
      hero.style.transform = 'translateY(' + M.lerp(24, 0, enter).toFixed(2) + 'px)';
      unitEl.style.opacity = String(M.clamp(enter * 1.1) * out);

      if (eyebrow) eyebrow.style.opacity = String(enter * out);
      if (delta) {
        delta.style.opacity = String(copyP * out);
        delta.style.transform = 'translateY(' + M.lerp(10, 0, copyP).toFixed(2) + 'px)';
      }

      const activeRatio = p.unit === '%' ? M.clamp(Math.abs(p.value) / 100, 0.15, 1) : 0.88;
      const lit = activeRatio * countP * COUNT;
      const shimmerPos = M.seg(t, countDur * 0.75, duration - 0.5) * COUNT;
      for (let i = 0; i < COUNT; i++) {
        const segFill = M.clamp(lit - i);
        const isLit = segFill > 0.05;
        const pulse = isLit ? Math.max(0, 1 - Math.abs(i - shimmerPos) / 3.2) * 0.22 : 0;
        segs[i].style.background = isLit ? p.accentColor : 'var(--border)';
        segs[i].style.opacity = String((isLit ? M.clamp(0.45 + segFill * 0.55 + pulse) : 0.45) * out);
        segs[i].style.transform = 'scaleY(' + (0.45 + 0.55 * (isLit ? segFill : 0.55) + pulse * 0.35).toFixed(3) + ')';
      }
      scale.style.opacity = String(copyP * out);

      copy.style.opacity = String(copyP * out);
      headline.style.transform = 'translateY(' + M.lerp(16, 0, copyP).toFixed(2) + 'px)';
      subtitle.style.transform = 'translateY(' + M.lerp(12, 0, copyP).toFixed(2) + 'px)';
      fill.style.transform = 'scaleX(' + M.clamp(t / duration).toFixed(4) + ')';
    },
  });
}

// ---------------------------------------------------------------------------
// 4. brand-reveal (Branding — Free)
// ---------------------------------------------------------------------------
const BRAND_REVEAL_CSS = [
  '#stage{display:flex;align-items:center;justify-content:center;padding:8vmin 10vmin}',
  '.br-lockup{position:relative;z-index:2;display:flex;align-items:center;gap:6vmin;max-width:132vmin}',
  '.br-mark-box{position:relative;width:24vmin;height:24vmin;display:grid;place-items:center;flex-shrink:0}',
  '.br-svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}',
  '#monogram{position:relative;z-index:2;width:16.5vmin;height:16.5vmin;border-radius:3.6vmin;background:var(--accent);color:var(--accent-ink);display:grid;place-items:center;font-size:7.6vmin;font-weight:820;letter-spacing:-0.05em;box-shadow:var(--shadow)}',
  '.br-copy{display:flex;flex-direction:column;gap:1.8vmin;min-width:0}',
  '.br-rule{width:14vmin;height:0.45vmin;background:var(--accent);border-radius:999px;transform-origin:left center}',
  '#headline{margin:0;font-size:clamp(36px,9vmin,136px);font-weight:790;letter-spacing:-0.055em;line-height:0.98;color:var(--ink);overflow-wrap:break-word}',
  '#subtitle{margin:0;font-size:clamp(18px,3vmin,42px);font-weight:450;color:var(--ink-2);line-height:1.35;max-width:74vmin;overflow-wrap:break-word}',
  '@media (orientation:portrait){#stage{padding:10vmin 7.5vmin}.br-lockup{flex-direction:column;text-align:center;gap:4.5vmin}.br-copy{align-items:center}.br-rule{transform-origin:center center}.br-mark-box{width:28vmin;height:28vmin}#monogram{width:19.5vmin;height:19.5vmin;font-size:9vmin}#headline{font-size:clamp(38px,11.5vmin,118px)}#subtitle{font-size:clamp(18px,4.2vmin,44px);max-width:100%}}',
].join('\n');

function brandRevealRuntime(scene, M) {
  const { duration, props: p } = scene;
  const stage = document.getElementById('stage');
  stage.dataset.component = scene.id;
  M.applyTheme(stage, p.background, p.accentColor);
  M.el('div', 'ambient-grid', null, stage);
  M.el('div', 'ambient-vignette', null, stage);

  const lockup = M.el('div', 'br-lockup', null, stage, 'visual');
  const markBox = M.el('div', 'br-mark-box', null, lockup);
  const svg = M.svgEl('svg', { class: 'br-svg', viewBox: '0 0 200 200', fill: 'none' }, markBox);
  const outerRect = M.svgEl('rect', {
    x: '8', y: '8', width: '184', height: '184', rx: '38',
    stroke: p.accentColor, 'stroke-width': '1.8', 'stroke-opacity': '0.45',
    'stroke-dasharray': '720', 'stroke-dashoffset': '720',
  }, svg);
  const haloCircle = M.svgEl('circle', {
    cx: '100', cy: '100', r: '96',
    stroke: p.accentColor, 'stroke-width': '1', 'stroke-opacity': '0.18',
  }, svg);
  const monogram = M.el('div', '', p.initials.toUpperCase(), markBox, 'monogram');

  const copy = M.el('div', 'br-copy', null, lockup);
  const eyebrow = p.eyebrow ? M.el('div', 'eyebrow', null, copy, 'eyebrow') : null;
  if (eyebrow) {
    M.el('span', 'eyebrow-dot', null, eyebrow);
    M.el('span', '', p.eyebrow, eyebrow);
  }
  const headline = M.el('h1', '', p.title, copy, 'headline');
  const rule = M.el('div', 'br-rule', null, copy);
  const subtitle = M.el('p', '', p.subtitle, copy, 'subtitle');

  const rail = M.el('div', 'progress-rail', null, stage);
  const fill = M.el('div', 'progress-fill', null, rail, 'progress');

  M.mountFilm({
    duration,
    frame(t) {
      const ringP = M.easeOutExpo(M.seg(t, 0, 0.85));
      const markP = M.spring(Math.max(0, t - 0.08), 210, 24);
      const eyeP = M.easeOutCubic(M.seg(t, 0.18, 0.65));
      const headP = M.easeOutExpo(M.seg(t, 0.24, 0.92));
      const ruleP = M.easeOutExpo(M.seg(t, 0.36, 0.95));
      const subP = M.easeOutQuint(M.seg(t, 0.42, 1.1));
      const breathe = 1 + Math.sin(t * 1.4) * 0.015;
      const out = M.exitCurve(t, duration, 0.36);

      outerRect.setAttribute('stroke-dashoffset', String((1 - M.lerp(0.18, 1, ringP)) * 720));
      outerRect.setAttribute('opacity', String(out));
      haloCircle.setAttribute('r', String((92 * breathe).toFixed(2)));
      haloCircle.setAttribute('opacity', String(M.lerp(0.28, 1, ringP) * out));

      monogram.style.opacity = String(M.clamp(markP * 1.4) * out);
      monogram.style.transform = 'scale(' + (M.lerp(0.76, 1, markP) * M.lerp(1, 1.02, t / duration)).toFixed(4) + ')';

      if (eyebrow) {
        eyebrow.style.opacity = String(eyeP * out);
        eyebrow.style.transform = 'translateY(' + M.lerp(12, 0, eyeP).toFixed(2) + 'px)';
      }
      headline.style.opacity = String(M.clamp(headP * 1.3) * out);
      headline.style.clipPath = 'inset(0 0 ' + M.lerp(100, 0, headP).toFixed(2) + '% 0)';
      headline.style.transform = 'translateY(' + M.lerp(24, 0, headP).toFixed(2) + 'px)';

      rule.style.transform = 'scaleX(' + (ruleP * out).toFixed(4) + ')';
      subtitle.style.opacity = String(subP * out);
      subtitle.style.transform = 'translateY(' + M.lerp(16, 0, subP).toFixed(2) + 'px)';
      fill.style.transform = 'scaleX(' + M.clamp(t / duration).toFixed(4) + ')';
    },
  });
}

// ---------------------------------------------------------------------------
// 5. cta-card (CTA — Free)
// ---------------------------------------------------------------------------
const CTA_CARD_CSS = [
  '#stage{display:flex;align-items:center;justify-content:center;padding:8vmin}',
  '.cta-card{position:relative;z-index:2;width:min(100%,124vmin);padding:8vmin 9vmin;border-radius:2.6vmin;border:1px solid var(--border-strong);background:var(--surface);box-shadow:var(--shadow);display:flex;flex-direction:column;align-items:center;text-align:center;gap:2.6vmin}',
  '#headline{margin:0;font-size:clamp(34px,7.2vmin,112px);font-weight:780;letter-spacing:-0.05em;line-height:1.03;color:var(--ink);max-width:100%;overflow-wrap:break-word}',
  '#subtitle{margin:0;font-size:clamp(17px,2.7vmin,38px);font-weight:450;color:var(--ink-2);line-height:1.4;max-width:80%;overflow-wrap:break-word}',
  '#cta-button{position:relative;overflow:hidden;margin-top:1.4vmin;display:inline-flex;align-items:center;gap:1.5vmin;padding:2.2vmin 4.6vmin;border-radius:999px;background:var(--accent);color:var(--accent-ink);font-size:clamp(18px,3.1vmin,40px);font-weight:700;letter-spacing:-0.02em;max-width:100%}',
  '.cta-sheen{position:absolute;top:0;bottom:0;width:36%;background:linear-gradient(105deg,transparent,rgba(255,255,255,0.34),transparent);pointer-events:none}',
  '.cta-arrow{display:inline-block;font-weight:700}',
  '#cta-url{font-size:clamp(14px,2vmin,26px);letter-spacing:0.06em;color:var(--ink-muted);margin-top:0.5vmin}',
  '@media (orientation:portrait){#stage{padding:7vmin 5.5vmin}.cta-card{padding:8vmin 6vmin;gap:3.4vmin}#headline{font-size:clamp(32px,9.2vmin,98px)}#subtitle{font-size:clamp(16px,3.8vmin,40px);max-width:100%}#cta-button{padding:2.6vmin 5.4vmin;font-size:clamp(18px,4.2vmin,42px)}#cta-url{font-size:clamp(14px,2.8vmin,28px)}}',
].join('\n');

function ctaCardRuntime(scene, M) {
  const { duration, props: p } = scene;
  const stage = document.getElementById('stage');
  stage.dataset.component = scene.id;
  M.applyTheme(stage, p.background, p.accentColor);
  M.el('div', 'ambient-grid', null, stage);
  M.el('div', 'ambient-vignette', null, stage);

  const card = M.el('div', 'cta-card', null, stage, 'visual');
  const eyebrow = p.eyebrow ? M.el('div', 'eyebrow', null, card, 'eyebrow') : null;
  if (eyebrow) {
    M.el('span', 'eyebrow-dot', null, eyebrow);
    M.el('span', '', p.eyebrow, eyebrow);
  }
  const headline = M.el('h1', '', p.title, card, 'headline');
  const subtitle = M.el('p', '', p.subtitle, card, 'subtitle');
  const btn = M.el('div', '', null, card, 'cta-button');
  const sheen = M.el('div', 'cta-sheen', null, btn);
  M.el('span', '', p.action, btn);
  const arrow = M.el('span', 'cta-arrow', '→', btn);
  const urlEl = p.url ? M.el('div', 'mono', p.url, card, 'cta-url') : null;

  const rail = M.el('div', 'progress-rail', null, stage);
  const fill = M.el('div', 'progress-fill', null, rail, 'progress');

  M.mountFilm({
    duration,
    frame(t) {
      const cardP = M.easeOutExpo(M.seg(t, 0, 0.7));
      const headP = M.easeOutExpo(M.seg(t, 0.1, 0.78));
      const subP = M.easeOutQuint(M.seg(t, 0.24, 0.88));
      const btnP = M.spring(Math.max(0, t - 0.36), 240, 26);
      const urlP = M.easeOutCubic(M.seg(t, 0.55, 1.1));
      const sheenP = M.easeInOutQuart(M.seg(t, 1.25, 2.35));
      const arrowNudge = Math.sin(M.clamp(M.seg(t, 1.2, duration)) * Math.PI * 2) * 4;

      card.style.opacity = String(cardP);
      card.style.transform = 'translateY(' + M.lerp(28, 0, cardP).toFixed(2) + 'px) scale(' + M.lerp(0.96, 1, cardP).toFixed(4) + ')';

      if (eyebrow) eyebrow.style.opacity = String(headP);
      headline.style.opacity = String(headP);
      headline.style.clipPath = 'inset(0 0 ' + M.lerp(100, 0, headP).toFixed(2) + '% 0)';
      headline.style.transform = 'translateY(' + M.lerp(22, 0, headP).toFixed(2) + 'px)';

      subtitle.style.opacity = String(subP);
      subtitle.style.transform = 'translateY(' + M.lerp(14, 0, subP).toFixed(2) + 'px)';

      btn.style.opacity = String(M.clamp(btnP * 1.4));
      btn.style.transform = 'scale(' + M.lerp(0.88, 1, btnP).toFixed(4) + ')';
      sheen.style.left = M.lerp(-45, 130, sheenP).toFixed(2) + '%';
      sheen.style.opacity = sheenP > 0.01 && sheenP < 0.99 ? '1' : '0';
      arrow.style.transform = 'translateX(' + arrowNudge.toFixed(2) + 'px)';

      if (urlEl) urlEl.style.opacity = String(urlP);
      fill.style.transform = 'scaleX(' + M.clamp(t / duration).toFixed(4) + ')';
    },
  });
}

export const FREE_RENDERERS = Object.freeze({
  'title-reveal': (scene) => buildStandalonePage({ scene, css: TITLE_REVEAL_CSS, runtime: titleRevealRuntime }),
  'product-browser-reveal': (scene) => buildStandalonePage({ scene, css: BROWSER_REVEAL_CSS, runtime: productBrowserRuntime }),
  'metric-count': (scene) => buildStandalonePage({ scene, css: METRIC_COUNT_CSS, runtime: metricCountRuntime }),
  'brand-reveal': (scene) => buildStandalonePage({ scene, css: BRAND_REVEAL_CSS, runtime: brandRevealRuntime }),
  'cta-card': (scene) => buildStandalonePage({ scene, css: CTA_CARD_CSS, runtime: ctaCardRuntime }),
});
