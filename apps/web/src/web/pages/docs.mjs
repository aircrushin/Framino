// @ts-check
import { buildBreadcrumbJsonLd, buildSeoMeta } from '../../growth/seo.mjs';
import { DEFAULT_LOCALE, fmt, getMessages } from '../../i18n/index.mjs';
import { esc, renderLayout } from '../layout.mjs';

/**
 * @typedef {import('../../config.mjs').WebConfig} WebConfig
 * @typedef {import('../../i18n/index.mjs').Locale} Locale
 */

/** @param {string} title @param {string} code @param {string} copyLabel @param {string} [trackLabel] */
function codeBlock(title, code, copyLabel, trackLabel = '') {
  const trackAttrs = trackLabel ? ` data-track="free_install_copy" data-track-label="${esc(trackLabel)}"` : '';
  return `
  <div class="code-panel">
    <div class="code-panel-head">
      <span class="code-panel-label"><span class="code-dot" aria-hidden="true"></span>${esc(title)}</span>
      <button type="button" class="btn btn-outline-dark btn-sm" data-copy-text="${esc(code)}"${trackAttrs}>${esc(copyLabel)}</button>
    </div>
    <pre><code>${esc(code)}</code></pre>
  </div>`;
}

/** @param {{ config: WebConfig, signedInEmail?: string | null, locale?: Locale, searchParams?: URLSearchParams | null }} params */
export function renderDocsPage({ config, signedInEmail = null, locale = DEFAULT_LOCALE, searchParams = null }) {
  const m = getMessages(locale);
  const copyLabel = m.common.copy;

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
      <nav class="breadcrumbs" aria-label="${esc(m.common.breadcrumbAria)}">
        <a href="/">${esc(m.nav.home)}</a> <span>/</span> <span aria-current="page">${esc(m.nav.docs)}</span>
      </nav>
      <h1>${esc(m.docs.heading)}</h1>
      <p>
        ${esc(m.docs.lead)}
      </p>
      <div class="docs-agent-cards" aria-label="${esc(m.docs.agentQuickTitle)}">
        <a class="docs-agent-card" href="#codex">
          <div class="docs-agent-card-top">
            <span class="pill pill-live">Codex</span>
            <span class="docs-agent-jump">${esc(m.docs.jumpToGuide)} &#8594;</span>
          </div>
          <p>${esc(m.docs.codexCardSub)}</p>
        </a>
        <a class="docs-agent-card" href="#claude-code">
          <div class="docs-agent-card-top">
            <span class="pill pill-paid">Claude Code</span>
            <span class="docs-agent-jump">${esc(m.docs.jumpToGuide)} &#8594;</span>
          </div>
          <p>${esc(m.docs.claudeCardSub)}</p>
        </a>
      </div>
    </div>
  </section>

  <section class="band">
    <div class="container docs-layout">
      <aside class="docs-toc" aria-label="${esc(m.docs.tocAria)}">
        <a href="#quickstart">${esc(m.docs.toc1)}</a>
        <a href="#codex">${esc(m.docs.toc2)}</a>
        <a href="#claude-code">${esc(m.docs.toc3)}</a>
        <a href="#studio-render">${esc(m.docs.toc4)}</a>
        <a href="#offline-install">${esc(m.docs.toc5)}</a>
        <a href="#byok-budget">${esc(m.docs.toc6)}</a>
      </aside>

      <div class="docs-article">
        <section class="docs-section" id="quickstart">
          <h2>${esc(m.docs.s1Heading)}</h2>
          <p>
            ${esc(m.docs.s1Lead)}
          </p>
          <ul>
            <li><strong>${esc(m.docs.s1Item1Label)}</strong> ${esc(m.docs.s1Item1Body)}</li>
            <li><strong>${esc(m.docs.s1Item2Label)}</strong> ${esc(m.docs.s1Item2Body)}</li>
          </ul>
          ${codeBlock(m.docs.s1CodeTitle, quickstartCmd, copyLabel, 'docs-quickstart')}
        </section>

        <section class="docs-section" id="codex">
          <h2>${esc(m.docs.s2Heading)}</h2>
          <p>
            ${esc(m.docs.s2LeadBefore)}<code>skills/framino-launch/SKILL.md</code>${esc(m.docs.s2LeadAfter)}
          </p>
          <ol>
            <li>${esc(m.docs.s2Step1)}</li>
            <li>${esc(m.docs.s2Step2Before)}<code>node skills/framino-launch/launch.mjs list</code>${esc(m.docs.s2Step2After)}</li>
            <li>${esc(m.docs.s2Step3)}</li>
          </ol>
          ${codeBlock(m.docs.s2CodeInstallTitle, codexInstallCmd, copyLabel, 'docs-codex-install')}
          ${codeBlock(m.docs.s2CodePromptTitle, codexPrompt, copyLabel)}
        </section>

        <section class="docs-section" id="claude-code">
          <h2>${esc(m.docs.s3Heading)}</h2>
          <p>
            ${esc(m.docs.s3Lead)}
          </p>
          <ul>
            <li>${esc(m.docs.s3Item1Before)}<code>./video/launch-16x9</code>${esc(m.docs.s3Item1After)}</li>
            <li>${esc(m.docs.s3Item2Before)}<code>openfilm look</code>${esc(m.docs.s3Item2After)}</li>
            <li>${esc(m.docs.s3Item3Before)}<code>film.html</code>${esc(m.docs.s3Item3After)}</li>
          </ul>
          ${codeBlock(m.docs.s3CodePromptTitle, claudeCodePrompt, copyLabel)}
          <figure class="studio-frame">
            <img src="/media/studio-agent.webp" alt="${esc(m.docs.s3ImgAlt)}" width="1280" height="800" loading="lazy">
            <figcaption class="studio-caption">
              <span>${esc(m.docs.s3CaptionLeft)}</span>
              <span class="mono">${esc(m.docs.s3CaptionRight)}</span>
            </figcaption>
          </figure>
        </section>

        <section class="docs-section" id="studio-render">
          <h2>${esc(m.docs.s4Heading)}</h2>
          <p>
            ${esc(m.docs.s4LeadBefore)}<code>window.film.frame(t)</code>${esc(m.docs.s4LeadAfter)}
          </p>
          ${codeBlock(m.docs.s4CodeTitle, studioCmd, copyLabel, 'docs-studio-render')}
          <figure class="studio-frame">
            <img src="/media/studio-timeline.webp" alt="${esc(m.docs.s4ImgAlt)}" width="1280" height="420" loading="lazy">
            <figcaption class="studio-caption">
              <span>${esc(m.docs.s4CaptionLeft)}</span>
              <span class="mono">${esc(m.docs.s4CaptionRight)}</span>
            </figcaption>
          </figure>
        </section>

        <section class="docs-section" id="offline-install">
          <h2>${esc(m.docs.s5Heading)}</h2>
          <p>
            ${esc(m.docs.s5LeadBefore)}<a href="/account" style="text-decoration: underline;">/account</a>${esc(m.docs.s5LeadAfter)}
          </p>
          <ul>
            <li><strong>${esc(m.docs.s5Item1Label)}</strong> ${esc(fmt(m.docs.s5Item1Body, { seconds: config.downloadTtlSeconds }))}</li>
            <li><strong>${esc(m.docs.s5Item2Label)}</strong> ${esc(m.docs.s5Item2Before)}<code>CHECKSUMS.sha256</code>${esc(m.docs.s5Item2After)}</li>
            <li><strong>${esc(m.docs.s5Item3Label)}</strong> ${esc(m.docs.s5Item3Before)}<code>framino-license.json</code>${esc(m.docs.s5Item3Middle)}<code>${esc(config.licenseKeyFingerprint)}</code>${esc(m.docs.s5Item3After)}</li>
            <li><strong>${esc(m.docs.s5Item4Label)}</strong> ${esc(m.docs.s5Item4Before)}<code>FRAMINO_KIT_DIR</code>${esc(m.docs.s5Item4After)}</li>
          </ul>
          ${codeBlock(m.docs.s5CodeTitle, offlineInstallCmd, copyLabel, 'docs-offline-install')}
        </section>

        <section class="docs-section" id="byok-budget">
          <h2>${esc(m.docs.s6Heading)}</h2>
          <p>
            ${esc(m.docs.s6Para1)}
          </p>
          <p>
            ${esc(m.docs.s6Para2)}
          </p>
          ${codeBlock(m.docs.s6CodeTitle, routerCmd, copyLabel)}
        </section>
      </div>
    </div>
  </section>
  `;

  const seo = buildSeoMeta({
    publicUrl: config.publicUrl,
    path: '/docs',
    locale,
    title: m.docs.seoTitle,
    description: m.docs.seoDescription,
    ogImageSlug: 'docs',
    jsonLd: [
      buildBreadcrumbJsonLd(config.publicUrl, [
        { name: m.nav.home, path: '/' },
        { name: m.nav.docs, path: '/docs' },
      ]),
      {
        '@context': 'https://schema.org',
        '@type': 'HowTo',
        name: m.docs.howToName,
        step: [
          { '@type': 'HowToStep', name: m.docs.howToStep1Name, text: m.docs.howToStep1Text },
          { '@type': 'HowToStep', name: m.docs.howToStep2Name, text: m.docs.howToStep2Text },
          { '@type': 'HowToStep', name: m.docs.howToStep3Name, text: m.docs.howToStep3Text },
        ],
      },
    ],
  });

  return renderLayout({ config, seo, currentPath: '/docs', bodyHtml, signedInEmail, locale, searchParams });
}
