import React from 'react';
import { Play, Plus, RotateCcw } from 'lucide-react';
import pages from 'virtual:framino-motion';
import { api, type Clip } from '@/api';
import { useT } from '@/i18n';
import { lengthOf, motionChange, readMotion, type Change, type Scene, type Source } from '@/lib/framino-motion';
import { FIELD, INPUT, Section } from './inspector-fields';

const button = 'flex min-h-7 items-center justify-center gap-1.5 rounded-[var(--studio-radius)] px-2 text-[11px] font-medium hover:bg-[var(--bg-hover)] disabled:opacity-50';
type Host = { save: (change: Change) => Promise<string | null>; folder: string };
const key = (name: string) => `motionKit.${name}`;

function Preview({ change, folder }: { change: Change; folder: string }) {
  const t = useT();
  const [play, replay] = React.useReducer(n => n + 1, 0);
  const { scene, source, length } = change;
  const trimmed = source && length === lengthOf(source) && source.scene.id === scene.id;
  const start = trimmed ? source.clip.time?.[0] ?? 0 : 0;
  const speed = source?.clip.speed ?? 1;
  // No parent access or messages. The frame driver and template are bundled, never read from disk.
  const driver = `<script>const draw = s => window.film.frame(${start} + s * ${speed});
    if (${play}) { const begin = performance.now(); function tick(now) {
      const s = Math.max(0, (now - begin) / 1000); draw(Math.min(s, ${length}));
      if (s < ${length}) requestAnimationFrame(tick);
    } requestAnimationFrame(tick); } else draw(${length * 0.65});</script>`;
  let html = change.page;
  if (scene.props.screenshot) {
    const url = new URL(folder, location.href);
    if (url.protocol === 'http:' || url.protocol === 'https:') {
      const img = new URL(String(scene.props.screenshot), url);
      html = html.replace("img-src 'self'", `img-src ${img.origin}`)
        .replace("image.src = '../' + p.screenshot;", () => `image.src = ${JSON.stringify(img.href)};`);
    }
  }
  return <div className="relative grid place-items-center overflow-hidden rounded-[var(--studio-radius)] bg-[var(--bg-viewer)]">
    <iframe key={play} title={t(key('preview'))} sandbox="allow-scripts" tabIndex={-1} referrerPolicy="no-referrer"
      srcDoc={html.replace('</body>', () => driver + '</body>')}
      className="pointer-events-none border-0" style={scene.aspectRatio === '9:16' ? { height: 196, width: 110.25 } : { width: '100%', height: 'auto', aspectRatio: '16/9' }} />
    <button type="button" title={t(key('play'))} aria-label={t(key('play'))} onClick={replay}
      className="absolute bottom-1.5 left-1.5 grid size-7 place-items-center rounded-sm bg-[var(--studio-panel)] text-[var(--studio-text-primary)] hover:text-[var(--accent)]"><Play size={14} /></button>
  </div>;
}

export function MotionBrowser({ portrait, ...host }: Host & { portrait: boolean }) {
  const t = useT();
  const [def, choose] = React.useState(pages[0]);
  const change = motionChange(def, { ...def, aspectRatio: portrait ? '9:16' : '16:9' }, def.duration);
  return <div data-motion-browser="" className="min-w-0 flex-1 overflow-y-auto p-3 pb-[calc(var(--drawer-under,0px)+12px)] text-[11px]">
    <Preview key={def.id} change={change} folder={host.folder} />
    <div className="my-2 flex flex-col gap-0.5">
      {pages.map(item => <button key={item.id} type="button" aria-pressed={item === def} onClick={() => choose(item)}
        className={`${button} justify-between text-left aria-pressed:bg-[var(--studio-selection)]`}>
        <span>{t(key(item.id))}</span><span className="font-mono text-[var(--text-muted)]">{item.duration.toFixed(1)}s</span>
      </button>)}
    </div>
    <Save change={change} save={host.save} action="insert" />
  </div>;
}

function Save({ change, action, save }: Pick<Host, 'save'> & { change: Change | null; action: string }) {
  const t = useT();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => setError(null), [change?.page]);
  return <>
    <button type="button" disabled={!change || busy} data-motion-action={action}
      className={`${button} w-full border border-[var(--studio-accent)] text-[var(--studio-accent-active)]`}
      onClick={async () => {
        if (!change || busy) return;
        setBusy(true);
        try { setError(await save(change)); } catch { setError(t(key('failed'))); } finally { setBusy(false); }
      }}>
      {action === 'insert' && <Plus size={14} />}{t(key(busy ? 'saving' : action))}
    </button>
    {(!change || error) && <p role="alert" className="mt-1 text-[11px] text-[var(--state-warning)]">{error ?? t(key('invalid'))}</p>}
  </>;
}

export function MotionInspector({ projectId, clip, ...host }: Host & { projectId: string; clip: Clip }) {
  const t = useT();
  const [source, setSource] = React.useState<Source | null | undefined>();
  const id = clip.attrs?.['data-framino-motion'];
  const version = clip.attrs?.['data-framino-motion-version'];
  React.useEffect(() => {
    let gone = false;
    const def = pages.find(p => p.id === id && p.version === version);
    if (!def || !/^scenes\/[\w-]+\.html$/.test(clip.src)) { setSource(null); return; }
    api.readPage(projectId, clip.src).then(({ text, rev }) => {
      if (!gone) setSource({ scene: readMotion(def, clip, text), clip, rev });
    }).catch(() => { if (!gone) setSource(null); });
    return () => { gone = true; };
  }, [projectId, clip.src, id, version]);
  return <Section id="framino-motion" title={t(key('tab'))}>
    {source ? <Parameters {...host} source={{ ...source, clip }} /> : <p className="text-[11px] text-[var(--text-muted)]">{t(key(source === null ? 'unsupported' : 'loading'))}</p>}
  </Section>;
}

function Parameters({ source, folder, save }: Host & { source: Source }) {
  const t = useT();
  const [scene, setScene] = React.useState<Scene>(source.scene);
  const [length, setLength] = React.useState(lengthOf(source));
  const def = pages.find(p => p.id === scene.id)!;
  const update = (name: string, value: string | number | boolean) => setScene({ ...scene, props: { ...scene.props, [name]: value } });
  let change: Change | null = null;
  try { change = motionChange(def, scene, length, source); } catch { /* incomplete field */ }
  const row = 'grid grid-cols-[minmax(64px,32%)_minmax(0,1fr)] items-center gap-2 text-[11px] text-[var(--text-muted)]';
  const select = `${INPUT} w-full rounded-sm bg-[var(--bg-field)] px-1 focus:ring-1 focus:ring-[var(--accent)]`;
  const replacing = scene.id !== source.scene.id;
  return <>
    <label className={row}>{t(key('component'))}<select className={select} value={def.id} onChange={e => {
      const next = pages.find(p => p.id === e.target.value)!;
      if (next.id === source.scene.id) { setScene(source.scene); return; }
      const { title, subtitle, accentColor, background } = scene.props;
      setScene({ id: next.id, version: next.version, aspectRatio: scene.aspectRatio, duration: next.duration, props: { ...next.props, title, subtitle, accentColor, background } });
    }}>{pages.map(p => <option key={p.id} value={p.id}>{t(key(p.id))}</option>)}</select></label>
    {change && <Preview key={scene.id} change={change} folder={folder} />}
    <label className={row}>{t(key('duration'))}<span className={FIELD}><input type="number" className={`${INPUT} pl-2`} step="0.001" min={0.001} value={Number.isFinite(length) ? length : ''} onChange={e => setLength(e.target.valueAsNumber)} /></span></label>
    {Object.entries(def.schema).map(([name, spec]) => {
      const value = scene.props[name];
      const label = t(key(name));
      return <label key={name} className={row}>{label}
        {spec.type === 'boolean' ? <input type="checkbox" className="justify-self-start accent-[var(--accent)]" checked={Boolean(value)} onChange={e => update(name, e.target.checked)} />
          : spec.type === 'enum' ? <select className={select} value={String(value)} onChange={e => update(name, e.target.value)}>{spec.values?.map(v => <option key={v} value={v}>{t(key(v))}</option>)}</select>
          : <span className={FIELD}>
            {spec.type === 'color' && <input type="color" aria-label={label} className="ml-1 h-5 w-6" value={String(value)} onChange={e => update(name, e.target.value)} />}
            <input className={`${INPUT} pl-2`} aria-label={label} type={spec.type === 'number' ? 'number' : 'text'} name={name}
              min={spec.min} max={spec.max} step={spec.integer ? 1 : 'any'} minLength={spec.minLength} maxLength={spec.maxLength}
              placeholder={spec.type === 'asset' ? 'assets/…' : undefined} value={Number.isNaN(value) ? '' : String(value)}
              onChange={e => update(name, spec.type === 'number' ? e.target.valueAsNumber : e.target.value)} />
          </span>}
      </label>;
    })}
    <div className="flex items-center gap-2">
      <button type="button" className={button} title={t(key('reset'))} aria-label={t(key('reset'))} onClick={() => { setScene(source.scene); setLength(lengthOf(source)); }}><RotateCcw size={14} /></button>
      <div className="flex-1"><Save change={change} action={replacing ? 'replace' : 'apply'} save={save} /></div>
    </div>
  </>;
}
