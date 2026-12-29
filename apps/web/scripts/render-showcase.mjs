// @ts-check
/**
 * Reproducible local 1080p H.264 showcase renderer for Framino 2.0 (Issue #6 / Gate 8).
 *
 * Builds genuine editable OpenFilm projects using only the free MIT Launch Kit motion components
 * (`skills/framino-launch/motion.mjs`) and `packages/framino-production/src/film.mjs`, renders each
 * project locally via `openfilm render --fps 24`, extracts a real poster JPEG via ffmpeg, and verifies
 * every output MP4 with ffprobe + SHA-256.
 *
 * Usage:
 *   node apps/web/scripts/render-showcase.mjs [--slots 3,4,5,7,8,9,10]
 *     [--livedrop-img <path>] [--sera-img <path>] [--promptminder-img <path>]
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { APP_ROOT, REPO_ROOT } from '../src/config.mjs';
import { normalizeScene, renderPage, VIEWPORTS } from '../../../skills/framino-launch/motion.mjs';
import { assertStable, filmHtml, readFilmFile } from '../../../packages/framino-production/src/film.mjs';

const OPENFILM_BIN = resolve(REPO_ROOT, 'packages', 'openfilm', 'bin', 'openfilm.mjs');
const MEDIA_DIR = resolve(APP_ROOT, 'public', 'media');
const FPS = 24;

const { values } = parseArgs({
  options: {
    slots: { type: 'string' },
    'livedrop-img': { type: 'string' },
    'sera-img': { type: 'string' },
    'promptminder-img': { type: 'string' },
    'crop-livedrop-top': { type: 'boolean', default: false },
  },
  strict: true,
});

const STUDIO_HERO = join(MEDIA_DIR, 'studio-hero.webp');
const STUDIO_AGENT = join(MEDIA_DIR, 'studio-agent.webp');
const STUDIO_TIMELINE = join(MEDIA_DIR, 'studio-timeline.webp');

/**
 * @typedef {object} ShowcaseSpec
 * @property {number} slot
 * @property {string} id
 * @property {'16:9' | '9:16'} aspectRatio
 * @property {string | null} screenshotPath
 * @property {string} [uiMockupHtml]
 * @property {boolean} [cropTopViewport]
 * @property {number} posterSec
 * @property {Array<{ id: string, duration: number, props: Record<string, any> }>} scenes
 */

/** Original self-contained HTML UI frame rendered locally via Chromium for Slot 06 (TraceGrid). */
const TRACEGRID_UI_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: 1600px; height: 960px; overflow: hidden;
    background: #0B1016; color: #E2E8F0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, system-ui, sans-serif;
    display: grid; grid-template-rows: 58px 1fr;
  }
  .mono { font-family: ui-monospace, "SFMono-Regular", "Cascadia Mono", Consolas, monospace; }
  .topbar {
    display: flex; align-items: center; justify-content: space-between;
    padding: 0 24px; background: #101720; border-bottom: 1px solid #1E293B;
  }
  .brand { display: flex; align-items: center; gap: 12px; font-weight: 700; font-size: 16px; letter-spacing: -0.02em; }
  .badge-mark {
    width: 28px; height: 28px; border-radius: 6px; background: #1D4ED8; color: #F8FAFC;
    display: grid; place-items: center; font-size: 12px; font-weight: 700;
  }
  .top-pills { display: flex; align-items: center; gap: 10px; font-size: 12px; }
  .pill {
    padding: 5px 11px; border-radius: 999px; border: 1px solid #263548;
    background: #141E2B; color: #94A3B8;
  }
  .pill.ok { border-color: #14532D; background: #0B2618; color: #4ADE80; }
  .pill.accent { border-color: #1E40AF; background: #112240; color: #38BDF8; }
  .workspace { display: grid; grid-template-columns: 270px 1fr; min-height: 0; }
  .sidebar {
    background: #0E141C; border-right: 1px solid #1E293B; padding: 18px 14px;
    display: flex; flex-direction: column; gap: 16px;
  }
  .side-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.12em; color: #64748B; padding: 0 8px; }
  .run-item {
    padding: 11px 12px; border-radius: 8px; border: 1px solid transparent;
    display: flex; flex-direction: column; gap: 4px; background: transparent;
  }
  .run-item.active { background: #141F2E; border-color: #2563EB; }
  .run-top { display: flex; justify-content: space-between; align-items: center; font-size: 13px; font-weight: 600; }
  .run-meta { font-size: 11.5px; color: #94A3B8; }
  .dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; margin-right: 6px; }
  .dot-pass { background: #34D399; }
  .dot-warn { background: #FBBF24; }
  .main { display: grid; grid-template-rows: auto 1fr 290px; padding: 20px 24px; gap: 18px; min-height: 0; }
  .kpi-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; }
  .kpi-card {
    background: #101720; border: 1px solid #1E293B; border-radius: 8px; padding: 14px 16px;
    display: flex; flex-direction: column; gap: 5px;
  }
  .kpi-label { font-size: 11.5px; color: #94A3B8; text-transform: uppercase; letter-spacing: 0.08em; }
  .kpi-val { font-size: 24px; font-weight: 700; letter-spacing: -0.03em; color: #F8FAFC; }
  .kpi-sub { font-size: 12px; color: #38BDF8; }
  .panel {
    background: #101720; border: 1px solid #1E293B; border-radius: 10px;
    display: flex; flex-direction: column; overflow: hidden;
  }
  .panel-head {
    display: flex; align-items: center; justify-content: space-between;
    padding: 11px 16px; background: #131C28; border-bottom: 1px solid #1E293B;
    font-size: 12.5px; font-weight: 600; color: #CBD5E1;
  }
  .timeline-body { padding: 16px 18px; display: flex; flex-direction: column; gap: 11px; flex: 1; justify-content: center; }
  .ruler { display: flex; justify-content: space-between; font-size: 11px; color: #64748B; padding-left: 196px; margin-bottom: 2px; }
  .span-row { display: grid; grid-template-columns: 188px 1fr 68px; align-items: center; gap: 12px; }
  .span-name { font-size: 13px; color: #E2E8F0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .span-track { position: relative; height: 24px; background: #0B1016; border: 1px solid #1E293B; border-radius: 5px; }
  .span-bar {
    position: absolute; top: 3px; bottom: 3px; border-radius: 3px;
    display: flex; align-items: center; padding-left: 8px; font-size: 11px; font-weight: 600; color: #0B1016;
  }
  .bar-blue { background: #38BDF8; }
  .bar-indigo { background: #818CF8; }
  .bar-green { background: #34D399; }
  .span-dur { font-size: 12px; color: #94A3B8; text-align: right; }
  .inspector { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; min-height: 0; }
  pre {
    padding: 14px 16px; font-size: 12.5px; line-height: 1.55; color: #CBD5E1;
    overflow: hidden; white-space: pre;
  }
  .k { color: #7DD3FC; } .s { color: #A7F3D0; } .n { color: #FDE68A; }
  .add { color: #4ADE80; background: rgba(34, 197, 94, 0.12); display: block; }
  .del { color: #F87171; background: rgba(239, 68, 68, 0.12); display: block; }
  .ctx { color: #94A3B8; display: block; }
</style>
</head>
<body>
  <div class="topbar">
    <div class="brand">
      <span class="badge-mark mono">TG</span>
      <span>TraceGrid Workbench</span>
      <span class="mono" style="color:#64748B;font-weight:500;font-size:13px;">runs / run-048</span>
    </div>
    <div class="top-pills mono">
      <span class="pill accent">Replay: 12 ms</span>
      <span class="pill ok">14 / 14 assertions passed</span>
      <span class="pill">100% local JSONL</span>
    </div>
  </div>
  <div class="workspace">
    <aside class="sidebar">
      <div class="side-label mono">Recent Local Runs</div>
      <div class="run-item active">
        <div class="run-top"><span><span class="dot dot-pass"></span>run-048</span><span class="mono" style="color:#38BDF8">856ms</span></div>
        <div class="run-meta mono">6 spans · +42 -8 · sha:8f4a2c</div>
      </div>
      <div class="run-item">
        <div class="run-top"><span><span class="dot dot-warn"></span>run-047</span><span class="mono" style="color:#94A3B8">1.14s</span></div>
        <div class="run-meta mono">8 spans · 1 retry · sha:3c91d0</div>
      </div>
      <div class="run-item">
        <div class="run-top"><span><span class="dot dot-pass"></span>run-046</span><span class="mono" style="color:#94A3B8">792ms</span></div>
        <div class="run-meta mono">5 spans · +19 -4 · sha:7b02e1</div>
      </div>
      <div class="run-item">
        <div class="run-top"><span><span class="dot dot-pass"></span>run-045</span><span class="mono" style="color:#94A3B8">910ms</span></div>
        <div class="run-meta mono">6 spans · +27 -11 · sha:1e64ab</div>
      </div>
      <div style="margin-top:auto;padding:12px;border-radius:8px;background:#111926;border:1px solid #1E293B;font-size:12px;color:#94A3B8;line-height:1.5;">
        <div class="mono" style="color:#38BDF8;margin-bottom:4px;">DETERMINISTIC REPLAY</div>
        Zero external telemetry. Every tool span hashes inputs and outputs locally.
      </div>
    </aside>
    <main class="main">
      <section class="kpi-row">
        <div class="kpi-card"><span class="kpi-label">Replay Latency</span><span class="kpi-val mono">12 ms</span><span class="kpi-sub mono">Indexed local JSONL</span></div>
        <div class="kpi-card"><span class="kpi-label">Tool Spans</span><span class="kpi-val mono">6 / 6</span><span class="kpi-sub mono">0 schema mismatches</span></div>
        <div class="kpi-card"><span class="kpi-label">Patch Scope</span><span class="kpi-val mono">+42 / -8</span><span class="kpi-sub mono">3 files verified</span></div>
        <div class="kpi-card"><span class="kpi-label">Cloud Upload</span><span class="kpi-val mono">0 B</span><span class="kpi-sub mono">Offline by default</span></div>
      </section>
      <section class="panel">
        <div class="panel-head">
          <span>Execution Timeline — run-048 (Deterministic Replay)</span>
          <span class="mono" style="color:#38BDF8">Frame 00:00.00 → 00:00.86</span>
        </div>
        <div class="timeline-body">
          <div class="ruler mono"><span>0 ms</span><span>200 ms</span><span>400 ms</span><span>600 ms</span><span>800 ms</span></div>
          <div class="span-row">
            <span class="span-name mono">01. read_workspace</span>
            <div class="span-track"><div class="span-bar bar-blue" style="left:1%;width:9%">read</div></div>
            <span class="span-dur mono">24 ms</span>
          </div>
          <div class="span-row">
            <span class="span-name mono">02. plan_patch</span>
            <div class="span-track"><div class="span-bar bar-indigo" style="left:10%;width:22%">plan</div></div>
            <span class="span-dur mono">188 ms</span>
          </div>
          <div class="span-row">
            <span class="span-name mono">03. apply_diff</span>
            <div class="span-track"><div class="span-bar bar-blue" style="left:32%;width:12%">write</div></div>
            <span class="span-dur mono">52 ms</span>
          </div>
          <div class="span-row">
            <span class="span-name mono">04. run_unit_suite</span>
            <div class="span-track"><div class="span-bar bar-green" style="left:44%;width:42%">14/14 tests passed</div></div>
            <span class="span-dur mono">540 ms</span>
          </div>
          <div class="span-row">
            <span class="span-name mono">05. verify_checksums</span>
            <div class="span-track"><div class="span-bar bar-green" style="left:86%;width:11%">sha256</div></div>
            <span class="span-dur mono">52 ms</span>
          </div>
        </div>
      </section>
      <section class="inspector">
        <div class="panel">
          <div class="panel-head"><span>Span Payload Inspector</span><span class="mono" style="color:#4ADE80">span_04 · ok</span></div>
          <pre class="mono">{
  <span class="k">"run_id"</span>: <span class="s">"run-048"</span>,
  <span class="k">"span_id"</span>: <span class="s">"span_04_run_unit_suite"</span>,
  <span class="k">"duration_ms"</span>: <span class="n">540</span>,
  <span class="k">"replay_ms"</span>: <span class="n">12</span>,
  <span class="k">"assertions_passed"</span>: <span class="n">14</span>,
  <span class="k">"drift_detected"</span>: <span class="n">false</span>,
  <span class="k">"snapshot_sha256"</span>: <span class="s">"8f4a2c91e0b7..."</span>
}</pre>
        </div>
        <div class="panel">
          <div class="panel-head"><span>Verified Patch Diff</span><span class="mono" style="color:#94A3B8">src/replay/engine.mjs</span></div>
          <pre class="mono"><span class="ctx">@@ -84,6 +84,9 @@ export function replayRun(ledger) {</span><span class="del">-  const index = scanLinear(ledger.events);</span><span class="add">+  const index = buildOffsetIndex(ledger.events);</span><span class="add">+  assertSpanChecksums(index, ledger.digest);</span><span class="ctx">   return {</span><span class="ctx">     spans: index.spans,</span><span class="add">+    replayMs: measureDeterministicMs(index),</span><span class="ctx">     verified: true,</span><span class="ctx">   };</span></pre>
        </div>
      </section>
    </main>
  </div>
</body>
</html>`;

/** @returns {ShowcaseSpec[]} */
function buildSpecs() {
  return [
    {
      slot: 3,
      id: 'livedrop-product-launch',
      aspectRatio: '16:9',
      screenshotPath: values['livedrop-img'] ? resolve(values['livedrop-img']) : null,
      cropTopViewport: Boolean(values['crop-livedrop-top']),
      posterSec: 11,
      scenes: [
        {
          id: 'brand-reveal',
          duration: 4,
          props: {
            eyebrow: 'EVENT PHOTO WALL',
            title: 'LiveDrop',
            subtitle: 'Real-time event photo sharing on every big screen.',
            initials: 'LD',
            background: '#111315',
            accentColor: '#D97706',
          },
        },
        {
          id: 'title-reveal',
          duration: 4,
          props: {
            eyebrow: 'ZERO-FRICTION ENTRY',
            title: 'Scan once. Snap live.',
            subtitle: 'Guests join from their mobile browser with no app download or sign-up wall.',
            align: 'left',
            background: '#F8F7F4',
            accentColor: '#B45309',
          },
        },
        {
          id: 'product-browser-reveal',
          duration: 7,
          props: {
            eyebrow: 'LIVE WALL & HOST CONTROLS',
            title: 'Instant projector photo wall.',
            subtitle: 'Photos stream live with host moderation, custom branding, and ZIP export.',
            label: 'LiveDrop',
            url: 'livedrop.app/live',
            background: '#111315',
            accentColor: '#D97706',
          },
        },
        {
          id: 'metric-count',
          duration: 5,
          props: {
            eyebrow: 'GUEST ONBOARDING',
            title: 'Zero app installs required.',
            subtitle: 'Attendees scan a QR code or enter an event code and upload straight from the browser.',
            value: 0,
            unit: 'apps',
            delta: '4 live display modes · PWA ready',
            background: '#F8F7F4',
            accentColor: '#B45309',
          },
        },
        {
          id: 'cta-card',
          duration: 4,
          props: {
            eyebrow: 'LAUNCH YOUR EVENT WALL',
            title: 'Built for conferences and meetups.',
            subtitle: 'Host dashboard, QR join flow, live moderation, and smart album exports in one place.',
            action: 'Open LiveDrop',
            url: 'livedrop.app',
            background: '#111315',
            accentColor: '#D97706',
          },
        },
      ],
    },
    {
      slot: 4,
      id: 'sera-product-walkthrough',
      aspectRatio: '16:9',
      screenshotPath: values['sera-img'] ? resolve(values['sera-img']) : null,
      posterSec: 11,
      scenes: [
        {
          id: 'brand-reveal',
          duration: 4,
          props: {
            eyebrow: 'ANONYMOUS HEALTH SUPPORT',
            title: 'Sera',
            subtitle: 'Calm, private sexual health guidance without sign-up pressure.',
            initials: 'SR',
            background: '#F6F7F5',
            accentColor: '#4F7B6C',
          },
        },
        {
          id: 'title-reveal',
          duration: 4,
          props: {
            eyebrow: 'SAFETY FIRST',
            title: 'Ask clearly. Practice safely.',
            subtitle: 'Non-judgmental STI education, anonymous AI Q&A, and clear clinical boundaries.',
            align: 'left',
            background: '#141918',
            accentColor: '#7CA899',
          },
        },
        {
          id: 'product-browser-reveal',
          duration: 7,
          props: {
            eyebrow: 'INTERACTIVE WALKTHROUGH',
            title: 'Rehearse hard conversations first.',
            subtitle: 'AI NPC scenarios help users practice boundaries and clinic visits with calm feedback.',
            label: 'Sera',
            url: 'sera.health/simulator',
            background: '#F6F7F5',
            accentColor: '#4F7B6C',
          },
        },
        {
          id: 'metric-count',
          duration: 5,
          props: {
            eyebrow: 'ONE PRIVATE JOURNEY',
            title: 'Three steps from question to care.',
            subtitle: 'Anonymous Q&A, conversation practice, and local STI testing, PrEP, and PEP finder.',
            value: 3,
            unit: 'steps',
            delta: 'No account required · Private by default',
            background: '#141918',
            accentColor: '#7CA899',
          },
        },
        {
          id: 'cta-card',
          duration: 4,
          props: {
            eyebrow: 'PRIVATE SUPPORT',
            title: 'From information to real care.',
            subtitle: 'Built so sensitive health questions can be asked calmly and safely.',
            action: 'Explore Sera',
            url: 'sera.health',
            background: '#F6F7F5',
            accentColor: '#4F7B6C',
          },
        },
      ],
    },
    {
      slot: 5,
      id: 'promptminder-changelog-reel',
      aspectRatio: '16:9',
      screenshotPath: values['promptminder-img'] ? resolve(values['promptminder-img']) : null,
      posterSec: 11,
      scenes: [
        {
          id: 'brand-reveal',
          duration: 4,
          props: {
            eyebrow: 'PROMPT WORKSPACE',
            title: 'PromptMinder',
            subtitle: 'Versioned AI prompt management built for disciplined daily workflows.',
            initials: 'PM',
            background: '#FAFAFA',
            accentColor: '#18181B',
          },
        },
        {
          id: 'title-reveal',
          duration: 4,
          props: {
            eyebrow: 'VERSION CONTROL',
            title: 'Diff, review, and ship prompts.',
            subtitle: 'Full revision history, side-by-side diffs, @mention review threads, and rollback.',
            align: 'left',
            background: '#0F1115',
            accentColor: '#94A3B8',
          },
        },
        {
          id: 'product-browser-reveal',
          duration: 7,
          props: {
            eyebrow: 'WORKSPACE & SKILLS',
            title: 'Prompts and Agent Skills together.',
            subtitle: 'Organize private libraries, run team approvals, and export local Skill ZIP packages.',
            label: 'PromptMinder',
            url: 'promptminder.app/prompts',
            background: '#FAFAFA',
            accentColor: '#18181B',
          },
        },
        {
          id: 'metric-count',
          duration: 5,
          props: {
            eyebrow: 'APPROVAL WORKFLOW',
            title: 'Four explicit review states.',
            subtitle: 'Team workspaces track submit, approve, reject, and withdraw with notification history.',
            value: 4,
            unit: 'states',
            delta: 'Side-by-side diff · Skill ZIP export',
            background: '#0F1115',
            accentColor: '#94A3B8',
          },
        },
        {
          id: 'cta-card',
          duration: 4,
          props: {
            eyebrow: 'OPEN SOURCE · NEXT.JS + NEON',
            title: 'Control your prompt library.',
            subtitle: 'Monochrome clarity, role-based team workspaces, and instant local export.',
            action: 'Open PromptMinder',
            url: 'github.com/aircrushin/promptMinder',
            background: '#FAFAFA',
            accentColor: '#18181B',
          },
        },
      ],
    },
    {
      slot: 6,
      id: 'tracegrid-agent-workflow',
      aspectRatio: '16:9',
      screenshotPath: null,
      uiMockupHtml: TRACEGRID_UI_HTML,
      posterSec: 11,
      scenes: [
        {
          id: 'brand-reveal',
          duration: 4,
          props: {
            eyebrow: 'AGENT TRACE DEBUGGER',
            title: 'TraceGrid',
            subtitle: 'Deterministic local trace replay for multi-step coding agents.',
            initials: 'TG',
            background: '#0E141B',
            accentColor: '#38BDF8',
          },
        },
        {
          id: 'title-reveal',
          duration: 4,
          props: {
            eyebrow: 'INSPECT EVERY TOOL CALL',
            title: 'Replay runs. Spot drift fast.',
            subtitle: 'Compare prompts, latency, and file diffs frame by frame without leaving your machine.',
            align: 'left',
            background: '#F4F7FA',
            accentColor: '#1D4ED8',
          },
        },
        {
          id: 'product-browser-reveal',
          duration: 7,
          props: {
            eyebrow: 'LOCAL TRACE WORKBENCH',
            title: 'Every agent turn on one timeline.',
            subtitle: 'Step backward through tool outputs, patch diffs, and test assertions in milliseconds.',
            label: 'TraceGrid Workbench',
            url: 'localhost:7420/runs/run-048',
            background: '#0E141B',
            accentColor: '#38BDF8',
          },
        },
        {
          id: 'metric-count',
          duration: 5,
          props: {
            eyebrow: 'REPLAY LATENCY',
            title: 'Local snapshots replay in 12 ms.',
            subtitle: 'Indexed JSONL event logs keep every tool call searchable offline with zero cloud upload.',
            value: 12,
            unit: 'ms',
            delta: '100% local JSONL · Zero cloud upload',
            background: '#F4F7FA',
            accentColor: '#1D4ED8',
          },
        },
        {
          id: 'cta-card',
          duration: 4,
          props: {
            eyebrow: 'FRAMINO ORIGINAL SHOWCASE',
            title: 'Ship agent tools with clarity.',
            subtitle: 'Original 1080p workflow launch film authored natively with five MIT components at $0 API spend.',
            action: 'Open Framino Showcase',
            url: 'framino · local launch kit',
            background: '#0E141B',
            accentColor: '#38BDF8',
          },
        },
      ],
    },
    {
      slot: 7,
      id: 'developer-cli-launch-spot',
      aspectRatio: '16:9',
      screenshotPath: STUDIO_AGENT,
      posterSec: 11,
      scenes: [
        {
          id: 'brand-reveal',
          duration: 4,
          props: {
            eyebrow: 'DEVELOPER CLI',
            title: 'Framino CLI',
            subtitle: 'Let Codex and Claude Code assemble editable film folders directly in your repo.',
            initials: 'FC',
            background: '#181A19',
            accentColor: '#8BA58E',
          },
        },
        {
          id: 'title-reveal',
          duration: 4,
          props: {
            eyebrow: 'LOCAL-FIRST COMMANDS',
            title: 'One folder. Zero cloud lock-in.',
            subtitle: 'Scaffold film.html with launch.mjs, inspect frames with openfilm look, render locally.',
            align: 'left',
            background: '#F5F7F1',
            accentColor: '#34483A',
          },
        },
        {
          id: 'product-browser-reveal',
          duration: 7,
          props: {
            eyebrow: 'AGENT + STUDIO SYNC',
            title: 'Generated by agent. Refined by you.',
            subtitle: 'Every CLI project writes deterministic motion pages and editable OpenFilm tracks.',
            label: 'Framino CLI + Studio',
            url: 'launch.mjs create ./demo --ratio 16:9',
            background: '#181A19',
            accentColor: '#8BA58E',
          },
        },
        {
          id: 'metric-count',
          duration: 5,
          props: {
            eyebrow: 'LOCAL RENDER COST',
            title: 'Zero model API spend required.',
            subtitle: 'Pure motion and product captures render locally via Chromium and ffmpeg at 1080p.',
            value: 0,
            prefix: '$',
            unit: 'API',
            delta: 'Dry-run router · Fail-closed budget',
            background: '#F5F7F1',
            accentColor: '#34483A',
          },
        },
        {
          id: 'cta-card',
          duration: 4,
          props: {
            eyebrow: 'MIT OPEN SOURCE',
            title: 'Run the CLI locally today.',
            subtitle: 'Install the open-source Launch skill and export your first 1080p MP4.',
            action: 'Read CLI Docs',
            url: 'framino.dev/docs',
            background: '#181A19',
            accentColor: '#8BA58E',
          },
        },
      ],
    },
    {
      slot: 8,
      id: 'mobile-vertical-onboarding',
      aspectRatio: '9:16',
      screenshotPath: STUDIO_TIMELINE,
      posterSec: 11,
      scenes: [
        {
          id: 'brand-reveal',
          duration: 4,
          props: {
            eyebrow: '9:16 VERTICAL CUT',
            title: 'Framino',
            subtitle: 'Built for Reels, Shorts, and X from one local brief.',
            initials: 'FR',
            background: '#181A19',
            accentColor: '#8BA58E',
          },
        },
        {
          id: 'title-reveal',
          duration: 4,
          props: {
            eyebrow: 'BRIEF TO VERTICAL FILM',
            title: 'Write once. Frame vertically.',
            subtitle: 'Responsive portrait layouts keep typography crisp on every phone screen.',
            align: 'center',
            background: '#F5F7F1',
            accentColor: '#34483A',
          },
        },
        {
          id: 'product-browser-reveal',
          duration: 7,
          props: {
            eyebrow: 'EDITABLE TIMELINE',
            title: 'Tweak every beat in Studio.',
            subtitle: 'Adjust timing, captions, and screenshots directly in film.html without re-prompting.',
            label: 'Framino Studio',
            url: 'openfilm render --fps 24',
            background: '#181A19',
            accentColor: '#8BA58E',
          },
        },
        {
          id: 'metric-count',
          duration: 5,
          props: {
            eyebrow: 'DUAL ORIENTATION',
            title: 'Two native aspect ratios.',
            subtitle: 'Export verified 1920x1080 widescreen and 1080x1920 vertical cuts locally.',
            value: 2,
            unit: 'ratios',
            delta: '16:9 & 9:16 · 1080p H.264',
            background: '#F5F7F1',
            accentColor: '#34483A',
          },
        },
        {
          id: 'cta-card',
          duration: 4,
          props: {
            eyebrow: 'START FREE LOCALLY',
            title: 'Ship vertical launches faster.',
            subtitle: 'Five MIT components live now. Thirty components in Launch Kit.',
            action: 'Explore Launch Kit',
            url: 'framino.dev/pricing',
            background: '#181A19',
            accentColor: '#8BA58E',
          },
        },
      ],
    },
    {
      slot: 9,
      id: 'metrics-milestone-update',
      aspectRatio: '16:9',
      screenshotPath: STUDIO_TIMELINE,
      posterSec: 16,
      scenes: [
        {
          id: 'brand-reveal',
          duration: 4,
          props: {
            eyebrow: 'ENGINEERING UPDATE',
            title: 'Framino 2.0',
            subtitle: 'Verified local architecture milestones across CLI, Studio, and Launch Kit.',
            initials: 'FR',
            background: '#F5F7F1',
            accentColor: '#34483A',
          },
        },
        {
          id: 'title-reveal',
          duration: 4,
          props: {
            eyebrow: 'VERIFIED ARCHITECTURE',
            title: 'Deterministic from brief to MP4.',
            subtitle: 'Every scene satisfies window.film.frame(t) and validates through film-doc.mjs.',
            align: 'left',
            background: '#181A19',
            accentColor: '#8BA58E',
          },
        },
        {
          id: 'product-browser-reveal',
          duration: 7,
          props: {
            eyebrow: 'STUDIO TIMELINE',
            title: 'Inspectable multi-track editing.',
            subtitle: 'Human edits merge safely over agent assembly with full history and local export.',
            label: 'OpenFilm Native Format',
            url: 'framino.dev/skills',
            background: '#F5F7F1',
            accentColor: '#34483A',
          },
        },
        {
          id: 'metric-count',
          duration: 5,
          props: {
            eyebrow: 'CATALOG CONTRACT',
            title: 'Thirty specified motion modules.',
            subtitle: 'Five MIT open-source components live today across six production categories.',
            value: 30,
            unit: 'modules',
            delta: '6 categories · 5 templates · 1080p',
            background: '#181A19',
            accentColor: '#8BA58E',
          },
        },
        {
          id: 'cta-card',
          duration: 4,
          props: {
            eyebrow: 'VERIFY LOCALLY',
            title: 'Inspect every line in Git.',
            subtitle: 'Run typecheck, unit tests, and local 1080p renders directly on your machine.',
            action: 'Browse Skills Catalog',
            url: 'framino.dev/skills',
            background: '#F5F7F1',
            accentColor: '#34483A',
          },
        },
      ],
    },
    {
      slot: 10,
      id: 'mixed-media-byok-commercial',
      aspectRatio: '16:9',
      screenshotPath: STUDIO_HERO,
      posterSec: 11,
      scenes: [
        {
          id: 'brand-reveal',
          duration: 4,
          props: {
            eyebrow: 'MIXED-MEDIA WORKFLOW DEMO',
            title: 'Studio + BYOK',
            subtitle: 'Combine $0 native motion scenes with optional approval-gated BYOK video shots.',
            initials: 'BK',
            background: '#181A19',
            accentColor: '#8BA58E',
          },
        },
        {
          id: 'title-reveal',
          duration: 4,
          props: {
            eyebrow: 'APPROVAL BEFORE SPEND',
            title: 'Never pay twice for a shot.',
            subtitle: 'Task ledger tracks every take, recovers crashes safely, and routes free motion first.',
            align: 'left',
            background: '#F5F7F1',
            accentColor: '#34483A',
          },
        },
        {
          id: 'product-browser-reveal',
          duration: 7,
          props: {
            eyebrow: 'HYBRID TIMELINE',
            title: 'Edit generated and native clips together.',
            subtitle: 'Arrange local footage, native motion pages, audio, and captions inside Framino Studio.',
            label: 'Framino Studio + BYOK',
            url: 'openfilm get video · approval-gated',
            background: '#181A19',
            accentColor: '#8BA58E',
          },
        },
        {
          id: 'metric-count',
          duration: 5,
          props: {
            eyebrow: 'FAIL-CLOSED BUDGET GUARD',
            title: 'Full plan-bound spend control.',
            subtitle: 'Zero external video API calls run until budget and storyboard plan hashes are approved.',
            value: 100,
            unit: '%',
            delta: 'Native workflow demo · $0 API spend',
            background: '#F5F7F1',
            accentColor: '#34483A',
          },
        },
        {
          id: 'cta-card',
          duration: 4,
          props: {
            eyebrow: 'YOUR KEYS · YOUR TIMELINE',
            title: 'Create freely with BYOK.',
            subtitle: 'Use your own provider credentials only when a scene truly needs generated footage.',
            action: 'Read BYOK Guide',
            url: 'framino.dev/docs#byok-budget',
            background: '#181A19',
            accentColor: '#8BA58E',
          },
        },
      ],
    },
  ];
}

/** @param {string} mp4Path */
function probeVideo(mp4Path) {
  const raw = execFileSync(
    'ffprobe',
    [
      '-v', 'error',
      '-select_streams', 'v:0',
      '-show_entries', 'stream=width,height,codec_name,r_frame_rate,pix_fmt',
      '-show_entries', 'format=duration,size',
      '-of', 'json',
      mp4Path,
    ],
    { encoding: 'utf8' },
  );
  const parsed = JSON.parse(raw);
  const stream = parsed.streams?.[0] ?? {};
  const format = parsed.format ?? {};
  const [num, den] = String(stream.r_frame_rate ?? '24/1').split('/').map(Number);
  const fps = den ? Math.round((num / den) * 100) / 100 : Number(num || 0);
  const st = statSync(mp4Path);
  const sha256 = createHash('sha256').update(readFileSync(mp4Path)).digest('hex');
  return {
    width: Number(stream.width),
    height: Number(stream.height),
    fps,
    durationSec: Math.round(Number(format.duration) * 1000) / 1000,
    codec: String(stream.codec_name ?? ''),
    pixFmt: String(stream.pix_fmt ?? ''),
    bytes: st.size,
    sha256,
  };
}

async function loadPlaywright() {
  const candidates = [
    resolve(REPO_ROOT, 'packages', 'openfilm', 'node_modules', 'playwright-core', 'index.mjs'),
    resolve(REPO_ROOT, 'packages', 'openfilm', 'node_modules', 'playwright-core', 'index.js'),
    resolve(REPO_ROOT, 'node_modules', 'playwright-core', 'index.mjs'),
  ];
  for (const p of candidates) {
    if (existsSync(p)) return import(pathToFileURL(p).href);
  }
  throw new Error('Could not locate playwright-core to render original UI capture.');
}

function findChromeExecutable() {
  const localAppData = process.env.LOCALAPPDATA ?? '';
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    localAppData ? join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe') : '',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean);
  for (const p of candidates) {
    if (p && existsSync(p)) return p;
  }
  return undefined;
}

/** @param {string} html @param {string} outPng */
async function renderUiMockupPng(html, outPng) {
  const playwright = await loadPlaywright();
  const executablePath = findChromeExecutable();
  const browser = await playwright.chromium.launch({
    headless: true,
    executablePath,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 960 }, deviceScaleFactor: 1 });
    await page.setContent(html, { waitUntil: 'load' });
    await page.screenshot({ path: outPng, type: 'png' });
  } finally {
    await browser.close();
  }
}

/** @param {ShowcaseSpec} spec @param {string} workRoot */
async function renderSpec(spec, workRoot) {
  const projectDir = join(workRoot, spec.id);
  const scenesDir = join(projectDir, 'scenes');
  const assetsDir = join(projectDir, 'assets');
  mkdirSync(scenesDir, { recursive: true });
  mkdirSync(assetsDir, { recursive: true });

  let relScreenshot = '';
  if (spec.uiMockupHtml) {
    relScreenshot = 'assets/product.png';
    await renderUiMockupPng(spec.uiMockupHtml, join(projectDir, relScreenshot));
  } else if (spec.screenshotPath) {
    if (!existsSync(spec.screenshotPath)) {
      throw new Error(`Missing screenshot for slot ${spec.slot} (${spec.id}): ${spec.screenshotPath}`);
    }
    const ext = extname(spec.screenshotPath).toLowerCase() || '.png';
    if (spec.cropTopViewport) {
      relScreenshot = 'assets/product.png';
      const cropRes = spawnSync(
        'ffmpeg',
        ['-y', '-i', spec.screenshotPath, '-vf', "crop=iw:'min(ih,900)':0:0", join(projectDir, relScreenshot)],
        { encoding: 'utf8' },
      );
      if (cropRes.status !== 0) {
        throw new Error(`ffmpeg crop failed for ${spec.id}: ${cropRes.stderr}`);
      }
    } else {
      relScreenshot = `assets/product${ext}`;
      copyFileSync(spec.screenshotPath, join(projectDir, relScreenshot));
    }
  }

  let cursor = 0;
  const clips = spec.scenes.map((rawScene, idx) => {
    const clipId = 'sh' + String(idx + 1).padStart(2, '0');
    const props = rawScene.id === 'product-browser-reveal' && relScreenshot
      ? { ...rawScene.props, screenshot: relScreenshot }
      : rawScene.props;
    const scene = normalizeScene({
      id: rawScene.id,
      aspectRatio: spec.aspectRatio,
      duration: rawScene.duration,
      props,
    });
    const html = renderPage(scene);
    writeFileSync(join(scenesDir, `${clipId}.html`), html, 'utf8');
    const clip = {
      src: `scenes/${clipId}.html`,
      id: clipId,
      at: cursor,
      time: [0, scene.duration],
      attrs: {
        'data-shot-id': clipId,
        'data-framino-motion': scene.id,
        'data-framino-motion-version': scene.version,
      },
    };
    cursor = Math.round((cursor + scene.duration) * 1000) / 1000;
    return clip;
  });

  const stage = VIEWPORTS[spec.aspectRatio];
  const film = filmHtml({
    stage,
    tracks: [{ attrs: { 'data-framino-track': 'video' }, clips }],
  });
  assertStable(readFilmFile(film).value, film, `Showcase ${spec.id}`);
  writeFileSync(join(projectDir, 'film.html'), film, 'utf8');

  const rawMp4 = join(projectDir, `${spec.id}-raw.mp4`);
  const outMp4 = join(MEDIA_DIR, `${spec.id}.mp4`);
  const outPoster = join(MEDIA_DIR, `${spec.id}-poster.jpg`);
  const tmpMp4 = join(MEDIA_DIR, `.${spec.id}.${process.pid}.tmp.mp4`);
  const tmpPoster = join(MEDIA_DIR, `.${spec.id}.${process.pid}.tmp-poster.jpg`);

  const renderRes = spawnSync(
    process.execPath,
    [OPENFILM_BIN, 'render', '--fps', String(FPS), '--out', rawMp4],
    { cwd: projectDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 300_000 },
  );
  if (renderRes.status !== 0) {
    throw new Error(`openfilm render failed for ${spec.id}:\n${renderRes.stdout}\n${renderRes.stderr}`);
  }

  try {
    // Web-stream optimization (+faststart, H.264 yuv420p CRF 24) into a staging file on the same filesystem.
    const optRes = spawnSync(
      'ffmpeg',
      ['-y', '-i', rawMp4, '-c:v', 'libx264', '-preset', 'medium', '-crf', '24', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', tmpMp4],
      { encoding: 'utf8' },
    );
    if (optRes.status !== 0) {
      throw new Error(`ffmpeg web optimization failed for ${spec.id}: ${optRes.stderr}`);
    }

    const posterRes = spawnSync(
      'ffmpeg',
      ['-y', '-ss', String(spec.posterSec), '-i', tmpMp4, '-vframes', '1', '-q:v', '3', tmpPoster],
      { encoding: 'utf8' },
    );
    if (posterRes.status !== 0) {
      throw new Error(`ffmpeg poster extraction failed for ${spec.id}: ${posterRes.stderr}`);
    }

    const verified = probeVideo(tmpMp4);
    const expectedW = spec.aspectRatio === '9:16' ? 1080 : 1920;
    const expectedH = spec.aspectRatio === '9:16' ? 1920 : 1080;
    if (verified.width !== expectedW || verified.height !== expectedH || verified.codec !== 'h264') {
      throw new Error(`ffprobe verification failed for ${spec.id}: ${JSON.stringify(verified)}`);
    }

    // Atomically publish verified MP4 and poster into MEDIA_DIR with backup & rollback on failure.
    publishMediaPairAtomically({ tmpMp4, tmpPoster, outMp4, outPoster });
    return { slot: spec.slot, id: spec.id, aspectRatio: spec.aspectRatio, mediaFile: `${spec.id}.mp4`, posterFile: `${spec.id}-poster.jpg`, verified };
  } catch (err) {
    rmSync(tmpMp4, { force: true });
    rmSync(tmpPoster, { force: true });
    throw err;
  }
}

/**
 * Publish a staged MP4 and poster pair together, backing up any existing files first and restoring
 * both backups if either rename fails so MEDIA_DIR never ends up with a mismatched MP4/poster pair.
 * @param {{
 *   tmpMp4: string,
 *   tmpPoster: string,
 *   outMp4: string,
 *   outPoster: string,
 *   fsOps?: { existsSync: typeof existsSync, renameSync: typeof renameSync, rmSync: typeof rmSync },
 * }} params
 */
export function publishMediaPairAtomically({ tmpMp4, tmpPoster, outMp4, outPoster, fsOps = { existsSync, renameSync, rmSync } }) {
  const backupMp4 = `${outMp4}.${process.pid}.bak`;
  const backupPoster = `${outPoster}.${process.pid}.bak`;
  let backedUpMp4 = false;
  let backedUpPoster = false;
  let movedMp4 = false;
  let movedPoster = false;
  try {
    if (fsOps.existsSync(outMp4)) {
      fsOps.renameSync(outMp4, backupMp4);
      backedUpMp4 = true;
    }
    if (fsOps.existsSync(outPoster)) {
      fsOps.renameSync(outPoster, backupPoster);
      backedUpPoster = true;
    }
    fsOps.renameSync(tmpMp4, outMp4);
    movedMp4 = true;
    fsOps.renameSync(tmpPoster, outPoster);
    movedPoster = true;
  } catch (err) {
    if (movedPoster) {
      try { fsOps.rmSync(outPoster, { force: true }); } catch { /* best-effort rollback */ }
    }
    if (movedMp4) {
      try { fsOps.rmSync(outMp4, { force: true }); } catch { /* best-effort rollback */ }
    }
    if (backedUpMp4 && fsOps.existsSync(backupMp4)) {
      try { fsOps.renameSync(backupMp4, outMp4); } catch { /* best-effort rollback */ }
    }
    if (backedUpPoster && fsOps.existsSync(backupPoster)) {
      try { fsOps.renameSync(backupPoster, outPoster); } catch { /* best-effort rollback */ }
    }
    try { fsOps.rmSync(tmpMp4, { force: true }); } catch { /* best-effort cleanup */ }
    try { fsOps.rmSync(tmpPoster, { force: true }); } catch { /* best-effort cleanup */ }
    throw err;
  }
  // Both published files are committed; clean up backups best-effort so cleanup failures never roll back or delete new outputs.
  if (backedUpMp4) {
    try { fsOps.rmSync(backupMp4, { force: true }); } catch { /* best-effort backup cleanup */ }
  }
  if (backedUpPoster) {
    try { fsOps.rmSync(backupPoster, { force: true }); } catch { /* best-effort backup cleanup */ }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const selectedSlots = values.slots
    ? new Set(values.slots.split(',').map((s) => Number(s.trim())).filter(Number.isInteger))
    : null;

  const specs = buildSpecs().filter((s) => !selectedSlots || selectedSlots.has(s.slot));
  const workRoot = mkdtempSync(join(tmpdir(), 'framino-showcase-render-'));

  try {
    const report = [];
    for (const spec of specs) {
      console.error(`[render-showcase] Rendering slot ${String(spec.slot).padStart(2, '0')} (${spec.id}, ${spec.aspectRatio})...`);
      const res = await renderSpec(spec, workRoot);
      console.error(`[render-showcase] Verified ${res.mediaFile}: ${res.verified.width}x${res.verified.height} ${res.verified.codec} ${res.verified.fps}fps ${res.verified.durationSec}s ${res.verified.bytes}B sha256=${res.verified.sha256.slice(0, 12)}`);
      report.push(res);
    }
    console.log(JSON.stringify(report, null, 2));
  } finally {
    try {
      rmSync(workRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 });
    } catch {
      // Ignore transient Windows handle lock on temp render directory.
    }
  }
}
