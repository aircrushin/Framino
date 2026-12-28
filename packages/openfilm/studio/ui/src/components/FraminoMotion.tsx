import React from 'react';
import { ArrowDown, ArrowUp, Play, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import free from 'virtual:framino-motion';
import { api, type Clip } from '@/api';
import { useT } from '@/i18n';
import {
  applyBrandToScene, BRAND_FONT_IDS, BRAND_FONTS, brandEqual, brandFontOfClip, brandValid, DEFAULT_BRAND,
  fieldValid, hasStrictMotionCsp, lengthOf, listSettings, mergeMotionKit, motionChange, previewPage,
  readMotion, replaceScene,
  type BrandConfig, type BrandFont, type Change, type Field, type MotionDefinition, type MotionKit,
  type Scene, type Source, type Value, type Values,
} from '@/lib/framino-motion';
import { FIELD, INPUT, Section } from './inspector-fields';

const button = 'flex min-h-7 items-center justify-center gap-1.5 rounded-[var(--studio-radius)] px-2 text-[11px] font-medium hover:bg-[var(--bg-hover)] disabled:opacity-50';
type Host = { save: (change: Change) => Promise<string | null>; folder: string };
const key = (name: string) => `motionKit.${name}`;

export type BrandSaveResult = {
  ok: boolean;
  error?: string | null;
  synced?: number;
  skippedCustom?: number;
  skippedLocked?: number;
  pendingClip?: boolean;
};

let pending: Promise<MotionKit> | undefined;
function useMotionKit() {
  const [kit, setKit] = React.useState<MotionKit>();
  React.useEffect(() => {
    let gone = false;
    pending ??= api.motionKit().then(response => mergeMotionKit(free, response), () => mergeMotionKit(free))
      .finally(() => { pending = undefined; });
    pending.then(result => { if (!gone) setKit(result); });
    return () => { gone = true; };
  }, []);
  return kit ?? { status: 'loading' as const, pages: free };
}

function Preview({ change, folder, fontStack = 'default' }: { change: Change; folder: string; fontStack?: BrandFont }) {
  const t = useT();
  const [play, replay] = React.useReducer(n => n + 1, 0);
  const { scene, source, length } = change;
  const trimmed = source && length === lengthOf(source) && source.scene.id === scene.id;
  const start = trimmed ? source.clip.time?.[0] ?? 0 : 0;
  const speed = source?.clip.speed ?? 1;
  // Only verified strict-CSP official pages with finite timing values enter the sandboxed srcdoc.
  if (!hasStrictMotionCsp(change.page) || ![start, speed, length].every(Number.isFinite)) return null;
  const fontCss = BRAND_FONTS[fontStack] ?? '';
  const applyFont = fontCss ? `document.body.style.setProperty('font-family', ${JSON.stringify(fontCss)}, 'important');` : '';
  const driver = `<script>${applyFont}const draw = s => window.film.frame(${start} + s * ${speed});
    if (${play}) { const begin = performance.now(); function tick(now) {
      const s = Math.max(0, (now - begin) / 1000); draw(Math.min(s, ${length}));
      if (s < ${length}) requestAnimationFrame(tick);
    } requestAnimationFrame(tick); } else draw(${length * 0.65});</script>`;
  const html = previewPage(change.page, folder);
  return <div className="relative grid place-items-center overflow-hidden rounded-[var(--studio-radius)] bg-[var(--bg-viewer)]">
    <iframe key={play} title={t(key('preview'))} sandbox="allow-scripts" tabIndex={-1} referrerPolicy="no-referrer"
      srcDoc={html.replace('</body>', () => driver + '</body>')}
      className="pointer-events-none border-0" style={scene.aspectRatio === '9:16' ? { height: 196, width: 110.25 } : { width: '100%', height: 'auto', aspectRatio: '16/9' }} />
    <button type="button" title={t(key('play'))} aria-label={t(key('play'))} onClick={replay}
      className="absolute bottom-1.5 left-1.5 grid size-7 place-items-center rounded-sm bg-[var(--studio-panel)] text-[var(--studio-text-primary)] hover:text-[var(--accent)]"><Play size={14} /></button>
  </div>;
}

export function MotionBrowser({ portrait, brand = DEFAULT_BRAND, ...host }: Host & { portrait: boolean; brand?: BrandConfig }) {
  const t = useT();
  const { pages, status } = useMotionKit();
  const [selected, choose] = React.useState(free[0].id);
  const [search, setSearch] = React.useState('');
  const query = search.trim().toLowerCase();
  const matches = pages.filter(p => `${t(key(p.id))} ${p.id} ${p.category} ${p.access}`.toLowerCase().includes(query));
  const def = matches.find(p => p.id === selected) ?? matches[0];
  const change = React.useMemo(() => {
    if (!def) return null;
    const base: Scene = { id: def.id, version: def.version, duration: def.duration, props: def.props, aspectRatio: portrait ? '9:16' : '16:9' };
    const styled = brandValid(brand) ? applyBrandToScene(def, base, brand) : base;
    return motionChange(def, styled, def.duration);
  }, [def, portrait, brand]);
  return <div data-motion-browser="" className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-y-auto p-3 pb-[calc(var(--drawer-under,0px)+12px)] text-[11px]">
    <div className="flex shrink-0 items-center gap-2">
      <span className={FIELD}><input type="search" className={`${INPUT} pl-2`} aria-label={t(key('search'))} placeholder={t(key('search'))}
        value={search} onChange={e => setSearch(e.target.value)} /></span>
      <span role="status" className="text-[var(--text-muted)]">{t(key(status))}</span>
    </div>
    {change ? <>
      <div className="shrink-0"><Preview key={def.id} change={change} folder={host.folder} fontStack={brand.fontStack} /></div>
      <Save change={change} save={host.save} action="insert" />
      <div className="flex min-h-24 flex-1 flex-col gap-0.5 overflow-y-auto">
        {matches.map(item => <button key={item.id} type="button" aria-pressed={item === def} onClick={() => choose(item.id)}
          className={`${button} shrink-0 justify-between text-left aria-pressed:bg-[var(--studio-selection)]`}>
          <span>{t(key(item.id))}</span><span className="font-mono text-[var(--text-muted)]">{item.duration.toFixed(1)}s</span>
        </button>)}
      </div>
    </> : <p className="text-[var(--text-muted)]">{t('media.noMatch')}</p>}
  </div>;
}

export function BrandControls({
  brand,
  motionCount,
  hasClips,
  onSave,
}: {
  brand: BrandConfig;
  motionCount: number;
  hasClips: boolean;
  onSave: (next: BrandConfig, syncMotion: boolean, pages: readonly MotionDefinition[]) => Promise<BrandSaveResult>;
}) {
  const t = useT();
  const { pages } = useMotionKit();
  const [draft, setDraft] = React.useState<BrandConfig>(brand);
  const [busy, setBusy] = React.useState<'save' | 'apply' | null>(null);
  const [notice, setNotice] = React.useState<{ kind: 'status' | 'error'; text: string } | null>(null);
  const brandKey = JSON.stringify(brand);
  React.useEffect(() => {
    setDraft(brand);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brandKey]);
  const valid = brandValid(draft);
  const dirty = !brandEqual(draft, brand);
  const commit = async (syncMotion: boolean) => {
    if (!valid || busy) return;
    setBusy(syncMotion ? 'apply' : 'save');
    setNotice(null);
    try {
      const result = await onSave(draft, syncMotion, pages);
      if (!result.ok) {
        setNotice({ kind: 'error', text: result.error ?? t(key('brandFailed')) });
      } else if (result.pendingClip) {
        setNotice({ kind: 'status', text: t(key('brandPendingClip')) });
      } else if (syncMotion) {
        const skipped = (result.skippedCustom ?? 0) + (result.skippedLocked ?? 0);
        const text = skipped > 0
          ? t(key('brandAppliedSkipped')).replace('{n}', String(result.synced ?? 0)).replace('{skipped}', String(skipped))
          : t(key('brandApplied')).replace('{n}', String(result.synced ?? 0));
        setNotice({ kind: 'status', text });
      } else {
        setNotice({ kind: 'status', text: t(key('brandSaved')) });
      }
    } catch {
      setNotice({ kind: 'error', text: t(key('brandFailed')) });
    } finally {
      setBusy(null);
    }
  };
  const isBusy = Boolean(busy);
  const clearColor = (field: 'accentColor' | 'background') => {
    if (isBusy) return;
    setNotice(null);
    setDraft(prev => ({ ...prev, [field]: '' }));
  };
  const colorRow = (field: 'accentColor' | 'background', name: string, labelKey: string, fallback: string) => {
    const val = draft[field];
    const ok = val === '' || /^#[0-9a-f]{6}$/i.test(val);
    return <label className={row}>{t(key(labelKey))}
      <span className={FIELD}>
        <input type="color" aria-label={t(key(labelKey))} className="ml-1 h-5 w-6" disabled={isBusy}
          value={/^#[0-9a-f]{6}$/i.test(val) ? val : fallback}
          onChange={e => { setNotice(null); setDraft(prev => ({ ...prev, [field]: e.target.value })); }} />
        <input className={`${INPUT} pl-2`} aria-label={t(key(labelKey))} type="text" name={name} disabled={isBusy}
          placeholder={fallback} aria-invalid={!ok} value={val}
          onChange={e => { setNotice(null); setDraft(prev => ({ ...prev, [field]: e.target.value })); }} />
        {val ? <button type="button" disabled={isBusy} aria-label={t(key('brandClear'))} title={t(key('brandClear'))}
          className="mr-1 flex size-5 shrink-0 items-center justify-center rounded-sm text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text)] disabled:opacity-50"
          onClick={e => { e.preventDefault(); clearColor(field); }}><X size={11} /></button> : null}
      </span>
    </label>;
  };
  return <Section id="framino-brand" title={t(key('brandTab'))}>
    <label className={row}>{t(key('brandName'))}
      <span className={FIELD}>
        <input className={`${INPUT} pl-2`} type="text" name="brandName" maxLength={36} disabled={isBusy} placeholder={t(key('brandNamePlaceholder'))}
          value={draft.name} onChange={e => { setNotice(null); setDraft(prev => ({ ...prev, name: e.target.value })); }} />
      </span>
    </label>
    <label className={row}>{t(key('initials'))}
      <span className={FIELD}>
        <input className={`${INPUT} pl-2`} type="text" name="brandInitials" maxLength={4} disabled={isBusy} placeholder="FR"
          value={draft.initials} onChange={e => { setNotice(null); setDraft(prev => ({ ...prev, initials: e.target.value })); }} />
      </span>
    </label>
    {colorRow('accentColor', 'brandAccent', 'accentColor', '#64836D')}
    {colorRow('background', 'brandBackground', 'background', '#F5F7F1')}
    <label className={row}>{t(key('brandFont'))}
      <select name="brandFont" className={select} disabled={isBusy} value={draft.fontStack}
        onChange={e => { setNotice(null); setDraft(prev => ({ ...prev, fontStack: e.target.value as BrandFont })); }}>
        {BRAND_FONT_IDS.map(id => <option key={id} value={id}>{t(key(`font.${id}`))}</option>)}
      </select>
    </label>
    <div className="flex items-center gap-1.5 pt-0.5">
      <button type="button" className={button} disabled={!dirty || Boolean(busy)} title={t(key('reset'))} aria-label={t(key('reset'))}
        onClick={() => { setDraft(brand); setNotice(null); }}><RotateCcw size={14} /></button>
      <button type="button" data-brand-action="save" disabled={!valid || Boolean(busy)}
        className={`${button} flex-1 border border-[var(--border)] text-[var(--text)]`}
        onClick={() => void commit(false)}>
        {t(key(busy === 'save' ? 'saving' : 'brandSave'))}
      </button>
    </div>
    {motionCount > 0 ? <button type="button" data-brand-action="apply" disabled={!valid || Boolean(busy)}
      className={`${button} w-full border border-[var(--studio-accent)] text-[var(--studio-accent-active)]`}
      onClick={() => void commit(true)}>
      {t(key(busy === 'apply' ? 'saving' : 'brandApplyAll'))}
    </button> : null}
    {!valid ? <p role="alert" className="text-[10.5px] text-[var(--state-warning)]">{t(key('brandInvalid'))}</p>
      : notice ? <p role={notice.kind === 'error' ? 'alert' : 'status'} data-brand-status=""
        className={`text-[10.5px] leading-[15px] ${notice.kind === 'error' ? 'text-[var(--state-warning)]' : 'text-[var(--text-muted)]'}`}>{notice.text}</p>
      : !hasClips ? <p className="text-[10.5px] leading-[15px] text-[var(--text-faint)]">{t(key('brandEmptyHint'))}</p>
      : <p className="text-[10.5px] leading-[15px] text-[var(--text-faint)]">{t(key('brandHint'))}</p>}
  </Section>;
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
  const { pages, status } = useMotionKit();
  const def = pages.find(p => p.id === id && p.version === version);
  React.useEffect(() => {
    let gone = false;
    if (!def || !/^scenes\/[\w-]+\.html$/.test(clip.src)) { setSource(null); return; }
    setSource(undefined);
    api.readPage(projectId, clip.src).then(({ text, rev }) => {
      if (!gone) setSource({ scene: readMotion(def, clip, text), clip, rev });
    }).catch(() => { if (!gone) setSource(null); });
    return () => { gone = true; };
  }, [projectId, clip.src, def]);
  const message = !def && status !== 'installed' ? (status === 'loading' ? 'loading' : 'unavailable')
    : source === null ? 'unsupported' : 'loading';
  return <Section id="framino-motion" title={t(key('tab'))}>
    {source && def && source.scene.id === def.id && source.clip.src === clip.src
      ? <Parameters {...host} pages={pages} source={{ ...source, clip }} />
      : <p className="text-[11px] text-[var(--text-muted)]">{t(key(message))}</p>}
  </Section>;
}

const row = 'grid grid-cols-[minmax(64px,32%)_minmax(0,1fr)] items-center gap-2 text-[11px] text-[var(--text-muted)]';
const select = `${INPUT} w-full rounded-sm bg-[var(--bg-field)] px-1 focus:ring-1 focus:ring-[var(--accent)]`;

function Parameters({ source, folder, save, pages }: Host & { source: Source; pages: readonly MotionDefinition[] }) {
  const t = useT();
  const [scene, setScene] = React.useState<Scene>(source.scene);
  const [length, setLength] = React.useState(lengthOf(source));
  const def = pages.find(p => p.id === scene.id)!;
  let change: Change | null = null;
  try { change = motionChange(def, scene, length, source); } catch { /* incomplete field */ }
  const replacing = scene.id !== source.scene.id;
  return <>
    <label className={row}>{t(key('component'))}<select className={select} value={def.id} onChange={e => {
      const next = pages.find(p => p.id === e.target.value)!;
      if (next.id === source.scene.id) { setScene(source.scene); return; }
      setScene(replaceScene(scene, next));
    }}>{pages.map(p => <option key={p.id} value={p.id}>{t(key(p.id))}</option>)}</select></label>
    {change && <Preview key={scene.id} change={change} folder={folder} fontStack={brandFontOfClip(source.clip)} />}
    <label className={row}>{t(key('duration'))}<span className={FIELD}><input type="number" className={`${INPUT} pl-2`} step="0.001" min={0.001} value={Number.isFinite(length) ? length : ''} onChange={e => setLength(e.target.valueAsNumber)} /></span></label>
    {Object.entries(def.schema).map(([name, spec]) => <Property key={name} name={name} path={name} spec={spec}
      value={scene.props[name]} update={value => setScene({ ...scene, props: { ...scene.props, [name]: value } })} />)}
    <div className="flex items-center gap-2">
      <button type="button" className={button} title={t(key('reset'))} aria-label={t(key('reset'))} onClick={() => { setScene(source.scene); setLength(lengthOf(source)); }}><RotateCcw size={14} /></button>
      <div className="flex-1"><Save change={change} action={replacing ? 'replace' : 'apply'} save={save} /></div>
    </div>
  </>;
}


type PropertyProps = { name: string; path: string; spec: Field; value: Value; update: (value: Value) => void };

function Property({ name, path, spec, value, update }: PropertyProps) {
  const t = useT();
  const label = t(key(name));
  const lastColor = React.useRef('#181a19');
  if (Array.isArray(value)) return <ListEditor {...{ label, path, spec, value, update }} />;
  const transparent = spec.type === 'color' && spec.allowTransparent && value === 'transparent';
  return <>
    <label className={row}>{label}
      {spec.type === 'boolean' ? <input name={path} type="checkbox" className="justify-self-start accent-[var(--accent)]" checked={Boolean(value)} onChange={e => update(e.target.checked)} />
        : spec.type === 'enum' ? <select name={path} className={select} value={String(value)} onChange={e => update(e.target.value)}>
          {spec.values?.map(v => <option key={v} value={v}>{t(key(v))}</option>)}
        </select> : <span className={FIELD}>
          {spec.type === 'color' && <input type="color" aria-label={label} className="ml-1 h-5 w-6"
            value={/^#[0-9a-f]{6}$/i.test(String(value)) ? String(value) : '#181a19'} onChange={e => update(e.target.value)} />}
          <input className={`${INPUT} pl-2`} aria-label={label} type={spec.type === 'number' ? 'number' : 'text'} name={path}
            min={spec.min} max={spec.max} step={spec.integer ? 1 : 'any'} minLength={spec.minLength} maxLength={spec.maxLength}
            aria-invalid={!fieldValid(name, value, spec)} placeholder={spec.type === 'asset' ? 'assets/…' : undefined}
            value={Number.isNaN(value) ? '' : String(value)} onChange={e => update(spec.type === 'number' ? e.target.valueAsNumber : e.target.value)} />
        </span>}
    </label>
    {spec.allowTransparent && <label className="flex items-center justify-end gap-2 text-[11px] text-[var(--text-muted)]">
      <input type="checkbox" checked={!!transparent} className="accent-[var(--accent)]" onChange={e => {
        if (e.target.checked && /^#[0-9a-f]{6}$/i.test(String(value))) lastColor.current = String(value);
        update(e.target.checked ? 'transparent' : lastColor.current);
      }} />
      {t(key('transparent'))}
    </label>}
  </>;
}

function ListEditor({ label, path, spec, value, update }: Pick<PropertyProps, 'path' | 'spec' | 'update'> & {
  label: string; value: (string | Values)[];
}) {
  const t = useT();
  const { min, max, fields, create } = listSettings(spec);
  function move(index: number, by: number) {
    const next = value.slice();
    next.splice(index + by, 0, ...next.splice(index, 1));
    update(next);
  }
  return <fieldset className="min-w-0 text-[11px]">
    <legend className="font-medium">{label} ({value.length}/{max})</legend>
    {value.map((item, i) => {
      const itemPath = `${path}[${i}]`;
      const title = `${t(key('item'))} ${i + 1}`;
      const set = (entry: string | Values) => update(value.map((v, j) => j === i ? entry : v));
      return <div key={i} role="group" aria-label={title} className="mt-1 flex flex-col gap-1 border-t border-[var(--border)] pt-1">
        <div className="flex items-center">
          <span className="mr-auto text-[var(--text-muted)]">{title}</span>
          <button type="button" className={button} aria-label={t(key('moveUp'))} disabled={!i} onClick={() => move(i, -1)}><ArrowUp size={13} /></button>
          <button type="button" className={button} aria-label={t(key('moveDown'))} disabled={i === value.length - 1} onClick={() => move(i, 1)}><ArrowDown size={13} /></button>
          {min !== max && <button type="button" className={button} aria-label={t(key('removeItem'))} disabled={value.length <= min}
            onClick={() => update(value.filter((_, j) => j !== i))}><Trash2 size={13} /></button>}
        </div>
        {typeof item === 'string' ? <span className={FIELD}>
          <input className={`${INPUT} pl-2`} name={itemPath} aria-label={title} minLength={1} maxLength={spec.itemMaxLength ?? 80}
            value={item} aria-invalid={!item.length} onChange={e => set(e.target.value)} />
        </span> : Object.entries(fields ?? {}).map(([name, child]) => <Property key={name} name={name} path={`${itemPath}.${name}`}
          spec={child} value={item[name] ?? child.default ?? (child.type === 'boolean' ? false : '')}
          update={v => set({ ...item, [name]: v })} />)}
      </div>;
    })}
    {min !== max && <button type="button" className={`${button} mt-1`} disabled={value.length >= max} onClick={() => update([...value, create()])}>
      <Plus size={13} />{t(key('addItem'))}
    </button>}
    {!fieldValid(path, value, spec) && <p role="alert" className="text-[var(--state-warning)]">{t(key('invalidList'))}</p>}
  </fieldset>;
}
