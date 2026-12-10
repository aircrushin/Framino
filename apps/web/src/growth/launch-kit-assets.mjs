// @ts-check
/**
 * Channel-ready launch copy and UTM campaign builders for Framino 2.0.
 * Strictly grounded in verified capabilities: zero fabricated metrics, zero fake user quotes,
 * and zero model-count marketing.
 */

/**
 * @typedef {object} LaunchChannelAsset
 * @property {string} id
 * @property {string} channel
 * @property {string} utmSource
 * @property {string} utmMedium
 * @property {string} utmCampaign
 * @property {string} landingPath
 * @property {string} title
 * @property {string} tagline
 * @property {string} body
 * @property {string[]} checklist
 */

/** @param {string} publicUrl @param {LaunchChannelAsset} asset */
export function buildUtmUrl(publicUrl, asset) {
  const url = new URL(asset.landingPath, publicUrl);
  url.searchParams.set('utm_source', asset.utmSource);
  url.searchParams.set('utm_medium', asset.utmMedium);
  url.searchParams.set('utm_campaign', asset.utmCampaign);
  return url.toString();
}

/** @type {readonly LaunchChannelAsset[]} */
export const LAUNCH_CHANNEL_ASSETS = Object.freeze([
  {
    id: 'product-hunt',
    channel: 'Product Hunt',
    utmSource: 'producthunt',
    utmMedium: 'launch',
    utmCampaign: 'framino-2-launch-kit',
    landingPath: '/',
    title: 'Framino 2.0',
    tagline: 'From idea to film. Without the friction.',
    body: [
      'Framino is an agent-native video creation toolkit built for founders and developers who already work in Codex or Claude Code.',
      '',
      'Instead of trapping your launch video inside a locked cloud generator, your AI agent writes structured scenes into an editable local project folder (film.html), pairs real product screenshots with deterministic motion components, and renders a 1080p MP4 locally with zero model API cost for motion scenes.',
      '',
      'Need to tweak pacing, swap a screenshot, or fix a caption? Open the exact same folder in Framino Studio and re-export without regenerating.',
      '',
      'What ships in Free ($0, MIT): 5 native motion components, 1 complete 30-second six-scene template (16:9 and 9:16), local Studio editor, and local 1080p MP4 rendering.',
      'What ships in Launch Kit ($29 one-time): 30 motion components across 6 categories, 5 launch templates, commercial output rights, and perpetual offline use of your purchased version.',
    ].join('\n'),
    checklist: [
      'Attach real 1920x1080 rendered MP4 from /showcase (Slot 1) as gallery video',
      'Attach real Framino Studio timeline screenshot (studio-hero.webp, studio-timeline.webp)',
      'Post maker comment linking directly to /docs quickstart and open-source repo',
      'Verify all 10 release gates in docs/FRAMINO_2_LAUNCH.md before enabling live checkout',
    ],
  },
  {
    id: 'hacker-news',
    channel: 'Hacker News (Show HN)',
    utmSource: 'hackernews',
    utmMedium: 'showhn',
    utmCampaign: 'framino-2-launch-kit',
    landingPath: '/docs',
    title: 'Show HN: Framino 2.0 - Agent-native local video toolkit for Codex and Claude Code',
    tagline: 'Editable HTML/timeline projects, deterministic motion components, local 1080p MP4 rendering.',
    body: [
      'We built Framino so coding agents like Codex and Claude Code can produce real, editable product launch videos directly in a local folder.',
      '',
      'Most AI video workflows output a flat MP4 that you cannot edit when a headline changes or a shot runs two seconds long. Framino uses OpenFilm (a plain film.html timeline plus deterministic frame(t) motion pages). An agent scaffolds the project, you can open it in the local Studio desktop/browser editor to adjust timing or assets, and `openfilm render` produces a local 1080p H.264 MP4.',
      '',
      'Pure motion and UI product demos cost $0 in model API calls. If you want generated video shots, BYOK generation stays strictly behind a budget-and-plan approval gate.',
      '',
      'Free tier is MIT-licensed with 5 native components and 1 six-scene template. We are also preparing a $29 one-time Launch Kit (30 components, 5 templates, perpetual offline version license, no subscription). Happy to answer questions on deterministic frame rendering or the Studio architecture.',
    ].join('\n'),
    checklist: [
      'Link to /docs or GitHub README with reproducible 3-command local run',
      'Include exact ffprobe specs of the rendered 30s 1080p launch video',
      'Avoid marketing superlatives; keep tone technical and direct',
    ],
  },
  {
    id: 'x-launch-thread',
    channel: 'X (Twitter)',
    utmSource: 'x',
    utmMedium: 'social',
    utmCampaign: 'framino-2-launch-kit',
    landingPath: '/showcase',
    title: 'From idea to film. Without the friction.',
    tagline: 'Your coding agent can already ship your app. Now it can build an editable 1080p launch video locally.',
    body: [
      '1/ Your coding agent can ship your app, write tests, and open PRs. Why are launch videos still trapped in locked cloud timelines?',
      '',
      'Meet Framino 2.0: the agent-native video creation toolkit for Codex and Claude Code.',
      'Watch the 30s 1080p cut below (rendered locally, $0 model API spend).',
      '',
      '2/ Everything lives in one local folder:',
      '- Agent generates typed scenes into film.html',
      '- Open in Framino Studio to adjust timing, copy, or screenshots',
      '- Render 16:9 or 9:16 H.264 MP4 locally with ffmpeg + Chromium',
      '',
      '3/ Start free with 5 open-source motion components + 1 six-scene template (MIT).',
      'Launch Kit ($29 one-time, perpetual offline license): 30 components + 5 full launch templates.',
    ].join('\n'),
    checklist: [
      'Upload native 16:9 MP4 (framino-launch-16x9.mp4) directly to Tweet 1',
      'Upload native 9:16 vertical MP4 (framino-vertical-9x16.mp4) as a follow-up clip',
      'Put UTM link in reply so native video autoplay stays unthrottled',
    ],
  },
  {
    id: 'reddit-builders',
    channel: 'Reddit (r/SideProject, r/ClaudeAI, r/webdev)',
    utmSource: 'reddit',
    utmMedium: 'community',
    utmCampaign: 'framino-2-launch-kit',
    landingPath: '/skills',
    title: 'I built an agent-native local video toolkit so Claude Code and Codex can make editable launch videos',
    tagline: 'Local-first OpenFilm timeline, deterministic motion components, $0 model spend for UI launch films.',
    body: [
      'When shipping indie projects, recording and editing a clean 30-second product launch video always ended up taking a full weekend.',
      '',
      'With Framino, Claude Code or Codex uses a local skill to build an editable project folder (`film.html` + deterministic `window.film.frame(t)` scenes) from your product name, copy, and real screenshots. You can tweak every clip in Framino Studio and render 1920x1080 or 1080x1920 MP4 locally.',
      '',
      'The core runtime, Studio, 5 motion components, and 1 full 30-second template are open source (MIT). We are also building a $29 one-time Launch Kit with 30 components and 5 templates that runs completely offline once purchased.',
      '',
      'Would love feedback from anyone using coding agents to ship solo products.',
    ].join('\n'),
    checklist: [
      'Share a real rendered clip and reproducible CLI command',
      'Disclose clearly what is free (MIT) vs paid ($29 Launch Kit)',
      'Follow each subreddit self-promotion rule and respond transparently to technical questions',
    ],
  },
]);
