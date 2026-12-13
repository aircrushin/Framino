// @ts-check
import { buildBreadcrumbJsonLd, buildSeoMeta } from '../../growth/seo.mjs';
import { esc, renderLayout } from '../layout.mjs';

/**
 * @typedef {import('../../config.mjs').WebConfig} WebConfig
 */

/** @param {string} title @param {string} code @param {string} [trackLabel] */
function codeBlock(title, code, trackLabel = '') {
  const trackAttrs = trackLabel ? ` data-track="free_install_copy" data-track-label="${esc(trackLabel)}"` : '';
  return `
  <div class="code-panel">
    <div class="code-panel-head">
      <span>${esc(title)}</span>
      <button type="button" class="btn btn-outline-dark btn-sm" data-copy-text="${esc(code)}"${trackAttrs}>Copy</button>
    </div>
    <pre><code>${esc(code)}</code></pre>
  </div>`;
}

/** @param {{ config: WebConfig, signedInEmail?: string | null }} params */
export function renderDocsPage({ config, signedInEmail = null }) {
  const quickstartCmd = [
    'node skills/framino-launch/launch.mjs list',
    'node skills/framino-launch/launch.mjs create ./my-launch \\',
    '  --product "Your Product" --ratio 16:9',
    'cd ./my-launch && openfilm render --fps 24',
  ].join('\n');

  const codexInstallCmd = 'openfilm skill add https://github.com/aircrushin/Framino/tree/main/skills/framino-launch';
  const codexPrompt = [
    'Use the framino-launch skill in this workspace to create a 30-second 16:9 product launch video in ./launch-cut.',
    'Use ./screenshots/app-hero.png for the browser reveal scene, keep all motion scenes local ($0 API spend),',
    'inspect frames with `openfilm look`, and verify the rendered MP4 with ffprobe.',
  ].join('\n');

  const claudeCodePrompt = [
    'Read skills/framino-launch/SKILL.md and scaffold an editable OpenFilm launch video in ./claude-launch.',
    'Generate both 16:9 and 9:16 variants using accent #64836D. Run dry-run routing first so zero paid video API calls execute.',
  ].join('\n');

  const studioCmd = [
    'openfilm open ./my-launch',
    'openfilm look ./my-launch 0',
    'openfilm render ./my-launch --fps 24',
    'ffprobe -v error -select_streams v:0 \\',
    '  -show_entries stream=width,height,codec_name,r_frame_rate \\',
    '  -show_entries format=duration ./my-launch/my-launch.mp4',
  ].join('\n');

  const offlineInstallCmd = [
    '# From the source checkout, with the archive and trusted account PEM outside it:',
    'dest=$(mktemp -d)',
    'tar -xzf ../framino-launch-kit-1.0.0.tar.gz -C "$dest"',
    'node skills/framino-launch/install-kit.mjs "$dest/framino-launch-kit-1.0.0" --public-key ../issuer.pem',
    'node skills/framino-launch/launch.mjs templates',
  ].join('\n');

  const routerCmd = 'node skills/framino-launch/launch.mjs plan ./shots.json --budget-cents 0';

  const bodyHtml = `
  <section class="page-header">
    <div class="container">
      <nav class="breadcrumbs" aria-label="Breadcrumb">
        <a href="/">Home</a> <span>/</span> <span aria-current="page">Docs</span>
      </nav>
      <h1>Codex and Claude Code setup guide</h1>
      <p>
        Go from a local folder to an editable 1080p MP4 with your existing coding agent. Everything runs on your machine with Node 22.18+, Chromium, and ffmpeg.
      </p>
    </div>
  </section>

  <section class="band">
    <div class="container docs-layout">
      <aside class="docs-toc" aria-label="Documentation sections">
        <a href="#quickstart">1. Quickstart</a>
        <a href="#codex">2. Codex setup</a>
        <a href="#claude-code">3. Claude Code setup</a>
        <a href="#studio-render">4. Framino Studio &amp; render</a>
        <a href="#offline-install">5. Launch Kit offline install</a>
        <a href="#byok-budget">6. BYOK &amp; spending guard</a>
      </aside>

      <div class="docs-article">
        <section class="docs-section" id="quickstart">
          <h2>1. Quickstart (local, $0 model spend)</h2>
          <p>
            The open-source preview toolkit ships five deterministic motion components and a complete 30-second six-scene launch template in both 16:9 and 9:16. No API key or account is required.
          </p>
          <ul>
            <li><strong>Prerequisites:</strong> Node 22.18+, Chromium (or Chrome), ffmpeg / ffprobe, and the OpenFilm CLI.</li>
            <li><strong>Safety behavior:</strong> project creation refuses to overwrite an existing directory so manual edits stay protected.</li>
          </ul>
          ${codeBlock('Generate and render your first 16:9 launch project', quickstartCmd, 'docs-quickstart')}
        </section>

        <section class="docs-section" id="codex">
          <h2>2. Using Framino with Codex</h2>
          <p>
            Codex reads the local skill definition (<code>skills/framino-launch/SKILL.md</code>) and uses deterministic component parameters rather than writing fragile CSS from scratch.
          </p>
          <ol>
            <li>Install the open-source skill into your OpenFilm workspace or clone the Framino repository.</li>
            <li>Verify available components with <code>node skills/framino-launch/launch.mjs list</code>.</li>
            <li>Give Codex your product name, real screenshot path, and target ratio (16:9 or 9:16).</li>
          </ol>
          ${codeBlock('Install the open-source Launch skill', codexInstallCmd, 'docs-codex-install')}
          ${codeBlock('Example Codex prompt', codexPrompt)}
        </section>

        <section class="docs-section" id="claude-code">
          <h2>3. Using Framino with Claude Code</h2>
          <p>
            Claude Code works directly inside your product repository, referencing your real UI screenshots and copy without uploading assets to an external cloud editor.
          </p>
          <ul>
            <li>Keep your video project in a dedicated subfolder (for example <code>./video/launch-16x9</code>) alongside your product assets.</li>
            <li>Ask Claude Code to inspect rendered key frames with <code>openfilm look</code> before running the full MP4 export.</li>
            <li>When copy changes, edit a single prop or scene in <code>film.html</code> instead of regenerating the entire video.</li>
          </ul>
          ${codeBlock('Example Claude Code prompt', claudeCodePrompt)}
          <figure class="studio-frame" style="margin: 8px 0 0;">
            <img src="/media/studio-agent.webp" alt="AI coding agent collaborating with Framino Studio on an editable timeline" width="1280" height="800" loading="lazy">
            <figcaption class="studio-caption">
              <span>Agent-authored scenes stay directly inspectable inside Framino Studio</span>
              <span class="mono">Shared local folder</span>
            </figcaption>
          </figure>
        </section>

        <section class="docs-section" id="studio-render">
          <h2>4. Editing in Framino Studio and verifying 1080p MP4</h2>
          <p>
            Generated projects open directly in Framino Studio (desktop or browser). Every motion component implements deterministic <code>window.film.frame(t)</code>, so scrubbing backward or forward yields the exact same pixels.
          </p>
          ${codeBlock('Open in Studio, inspect frames, render, and verify with ffprobe', studioCmd, 'docs-studio-render')}
          <figure class="studio-frame" style="margin: 8px 0 0;">
            <img src="/media/studio-timeline.webp" alt="Framino Studio multi-track timeline showing video, motion page, and audio tracks" width="1280" height="420" loading="lazy">
            <figcaption class="studio-caption">
              <span>Timeline tracks keep motion pages, product captures, and captions editable</span>
              <span class="mono">film.html serializer</span>
            </figcaption>
          </figure>
        </section>

        <section class="docs-section" id="offline-install">
          <h2>5. Installing and updating paid Launch Kit offline</h2>
          <p>
            Paid Launch Kit source files are never published to the public GitHub repository. After a verified purchase, sign in at <a href="/account" style="text-decoration: underline;">/account</a> to download your versioned release archive.
          </p>
          <ul>
            <li><strong>Short-lived signed downloads:</strong> download URLs expire automatically after ${config.downloadTtlSeconds} seconds and re-verify server-side entitlement on every request.</li>
            <li><strong>Integrity checks:</strong> every archive includes <code>CHECKSUMS.sha256</code> for all release files and a detached signature. Save the public key from your account as issuer.pem, never from the archive. Reload Studio after installation.</li>
            <li><strong>Perpetual offline certificate:</strong> every archive bundles <code>framino-license.json</code> signed with Ed25519 (key fingerprint <code>${esc(config.licenseKeyFingerprint)}</code>). No runtime network check is required to build or render videos with your purchased version.</li>
            <li><strong>Updating:</strong> extract your new download to a fresh directory. Set <code>FRAMINO_KIT_DIR</code> to a new absolute destination outside the checkout, run the installer again and use that same setting when starting Studio and the CLI. Your old installation stays intact.</li>
          </ul>
          ${codeBlock('Unpack, verify SHA-256 checksums, and install Launch Kit locally', offlineInstallCmd, 'docs-offline-install')}
        </section>

        <section class="docs-section" id="byok-budget">
          <h2>6. BYOK video generation and spending guard</h2>
          <p>
            Framino routes every shot in strict priority order: validated existing local media first, explicit registered native motion second, and optional generative video only when explicitly requested with a known estimate, remaining budget, and user approval.
          </p>
          <p>
            Unknown inputs fail closed, and amounts are tracked in integer USD cents. You bring your own provider API key when generative clips are needed; no platform markup or forced credit bundle is required.
          </p>
          ${codeBlock('Inspect dry-run scene routing with zero spend', routerCmd)}
        </section>
      </div>
    </div>
  </section>
  `;

  const seo = buildSeoMeta({
    publicUrl: config.publicUrl,
    path: '/docs',
    title: 'Docs: Codex, Claude Code & Offline Install | Framino',
    description: 'Step-by-step setup guide for building editable 1080p launch videos with Codex, Claude Code, Framino Studio, and verified offline Launch Kit packages.',
    ogImageSlug: 'docs',
    jsonLd: [
      buildBreadcrumbJsonLd(config.publicUrl, [
        { name: 'Home', path: '/' },
        { name: 'Docs', path: '/docs' },
      ]),
      {
        '@context': 'https://schema.org',
        '@type': 'HowTo',
        name: 'Create an editable 1080p launch video locally with Framino and Codex or Claude Code',
        step: [
          { '@type': 'HowToStep', name: 'Scaffold launch project', text: 'Run node skills/framino-launch/launch.mjs create ./my-launch --product YourProduct --ratio 16:9' },
          { '@type': 'HowToStep', name: 'Edit in Framino Studio', text: 'Open ./my-launch in Framino Studio to inspect scenes, adjust pacing, or replace screenshots.' },
          { '@type': 'HowToStep', name: 'Render 1080p MP4 locally', text: 'Run openfilm render --fps 24 and verify resolution and duration with ffprobe.' },
        ],
      },
    ],
  });

  return renderLayout({ config, seo, currentPath: '/docs', bodyHtml, signedInEmail });
}
