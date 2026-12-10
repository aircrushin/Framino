// @ts-check
import { describeComponentProps, getMotionProtocol } from './protocol-consumer.mjs';

/**
 * @typedef {object} CatalogEntry
 * @property {string} slug
 * @property {string} name
 * @property {string} category
 * @property {string} categoryLabel
 * @property {'free' | 'paid'} access
 * @property {'live' | 'private-release'} availability
 * @property {string} sku
 * @property {string} version
 * @property {number} duration
 * @property {readonly string[]} aspectRatios
 * @property {string} engine
 * @property {boolean} editable
 * @property {string} description
 * @property {string} summary
 * @property {string[]} tags
 * @property {Array<{ name: string, type: string, defaultValue: string | number, constraints: string, description: string }>} propSpecs
 * @property {Record<string, string | number>} defaultProps
 * @property {string} installCommand
 * @property {string} previewCommand
 * @property {string} agentPromptExample
 */

export const CATEGORY_LABELS = Object.freeze({
  typography: 'Typography',
  product: 'Product UI',
  data: 'Data & Metrics',
  transitions: 'Transitions',
  branding: 'Branding',
  cta: 'Call to Action',
});

/** @param {string} id */
function toTitle(id) {
  return id
    .split('-')
    .map((part) => {
      if (part === 'cta') return 'CTA';
      if (part === 'ui') return 'UI';
      if (part === 'cli') return 'CLI';
      if (part === 'api') return 'API';
      return part.charAt(0).toUpperCase() + part.slice(1);
    })
    .join(' ');
}

/**
 * Paid Launch Kit v1.0 catalog metadata (25 paid components + 5 free = 30 total per docs/FRAMINO_2_LAUNCH.md).
 * Paid component source code is NEVER committed to this public repository; it is delivered exclusively
 * through the authenticated private distribution endpoint when packaged in FRAMINO_PRIVATE_ARTIFACTS_DIR.
 * @type {readonly (readonly [string, string, number, string, readonly string[], { title: string, subtitle: string }])[]}
 */
const PAID_LAUNCH_KIT_SPECS = Object.freeze([
  // Typography (5 paid + 1 free = 6)
  ['kicker-headline-split', 'typography', 4, 'Two-beat editorial opener pairing a crisp category cue with a kinetic display headline.', ['opener', 'launch', 'editorial'], { title: 'Built for coding agents', subtitle: 'Ship editable launch films from your repo.' }],
  ['kinetic-chapter-card', 'typography', 3.5, 'Chapter divider card with progressive underline rule and clean exit cut.', ['chapter', 'section', 'pacing'], { title: 'Chapter 02: Studio review', subtitle: 'Adjust timing without regenerating footage.' }],
  ['quote-callout-stage', 'typography', 5, 'Editorial pull-quote frame for verified customer or founder statements.', ['quote', 'statement', 'founder'], { title: 'Editable by default.', subtitle: 'Keep source, assets, and final cut in one folder.' }],
  ['word-by-word-caption', 'typography', 4, 'Timed kinetic caption overlay synced to deterministic frame timestamps.', ['captions', 'subtitles', 'social'], { title: 'From idea to film.', subtitle: 'Without the friction.' }],
  ['changelog-release-title', 'typography', 4.5, 'Versioned release title card with semver tag and ship date rail.', ['release', 'semver', 'changelog'], { title: 'Framino 2.0 Launch Kit', subtitle: 'Deterministic native motion for product launches.' }],

  // Product UI (7 paid + 1 free = 8)
  ['terminal-command-demo', 'product', 7, 'Deterministic terminal typing sequence showing real CLI commands and structured output.', ['cli', 'codex', 'claude-code', 'terminal'], { title: 'Run one local command', subtitle: 'openfilm render --fps 24' }],
  ['split-screen-before-after', 'product', 6, 'Side-by-side comparison wipe contrasting manual workflow and agent-native assembly.', ['comparison', 'before-after', 'product'], { title: 'Editable project vs locked MP4', subtitle: 'Inspect every clip in Studio.' }],
  ['mobile-device-showcase', 'product', 7, 'Minimal vertical device frame built for 9:16 and 16:9 app walkthroughs.', ['mobile', 'ios', 'app-preview'], { title: 'Native vertical framing', subtitle: 'Export crisp 1080x1920 social cuts.' }],
  ['feature-spotlight-zoom', 'product', 6, 'Focused UI crop with calm pan-and-highlight callout over a real product screenshot.', ['spotlight', 'zoom', 'screenshot'], { title: 'Timeline precision', subtitle: 'Re-time or replace a single shot anytime.' }],
  ['code-diff-walkthrough', 'product', 6, 'Syntax-clean code block transition highlighting real config or SDK usage.', ['code', 'developer', 'sdk'], { title: 'One file is the timeline', subtitle: 'film.html stays readable and versioned.' }],
  ['notification-stack-beat', 'product', 5, 'Staggered status cards demonstrating real workflow milestones without clutter.', ['workflow', 'status', 'ui'], { title: 'Approval before spend', subtitle: 'Every paid call stays gated by your budget.' }],
  ['workspace-panel-tour', 'product', 8, 'Guided multi-region callout moving across media library, monitor, and timeline.', ['studio', 'tour', 'walkthrough'], { title: 'Agent and editor in sync', subtitle: 'One project folder on your machine.' }],

  // Data & Metrics (4 paid + 1 free = 5)
  ['comparison-bar-chart', 'data', 5, 'Animated horizontal bar comparison for verified latency, cost, or output benchmarks.', ['chart', 'benchmark', 'data'], { title: 'Zero model API cost for motion scenes', subtitle: 'Replace placeholder figures with verified data.' }],
  ['cost-breakdown-ledger', 'data', 5.5, 'Itemized per-shot production budget card matching Framino router cents accounting.', ['budget', 'pricing', 'ledger'], { title: 'Transparent per-shot budget', subtitle: 'Native motion stays free to re-render.' }],
  ['timeline-milestone-rail', 'data', 6, 'Sequential release progression strip animating across launch phases.', ['roadmap', 'timeline', 'milestones'], { title: 'Brief to export in minutes', subtitle: 'Plan, render, refine, ship.' }],
  ['kpi-trio-row', 'data', 5, 'Three-column verified metrics stage with tabular alignment and calm reveal.', ['metrics', 'kpi', 'launch'], { title: 'Measured locally with ffprobe', subtitle: 'Resolution, frame rate, and duration verified.' }],

  // Transitions (4 paid + 0 free = 4)
  ['sage-wipe-cut', 'transitions', 1.2, 'Directional matte wipe calibrated to Framino Sage and Forest brand surfaces.', ['wipe', 'transition', 'cut'], { title: 'Clean scene transition', subtitle: 'Deterministic frame-accurate cut.' }],
  ['editorial-iris-mask', 'transitions', 1.5, 'Geometric mask reveal moving smoothly between full-bleed product footage and titles.', ['mask', 'reveal', 'transition'], { title: 'Focused visual bridge', subtitle: 'Zero flicker across 24 or 30 fps renders.' }],
  ['frame-slide-push', 'transitions', 1.2, 'Expo-eased lateral frame push keeping spatial continuity across UI shots.', ['slide', 'push', 'transition'], { title: 'Continuous UI pacing', subtitle: 'Built with CSS transforms only.' }],
  ['film-flash-dissolve', 'transitions', 1.4, 'Subtle tonal cross-dissolve tailored for dark Studio footage into light brand cards.', ['dissolve', 'bridge', 'transition'], { title: 'Studio dark to cream brand bridge', subtitle: 'Tuned for mixed light and dark shots.' }],

  // Branding (3 paid + 1 free = 4)
  ['logo-lockup-grid', 'branding', 5, 'Clean mark-and-wordmark lockup with hairline registration ticks.', ['logo', 'identity', 'brand'], { title: 'Framino', subtitle: 'The Agent-Native Video Creation Toolkit.' }],
  ['brand-palette-ribbon', 'branding', 4.5, 'Architectural four-tone ribbon opener establishing visual palette in the first 4 seconds.', ['palette', 'opener', 'brand'], { title: 'Signature visual identity', subtitle: 'Customize accent and ground hex tokens.' }],
  ['outro-endplate-credits', 'branding', 5, 'Minimal closing endplate with URL, license badge, and clean silence hold.', ['outro', 'endplate', 'credits'], { title: 'Make more. Create freely.', subtitle: 'framino.dev' }],

  // Call to Action (2 paid + 1 free = 3)
  ['install-command-outro', 'cta', 5, 'Closing frame highlighting a copyable CLI or npm command with URL.', ['cli', 'install', 'outro'], { title: 'Start locally today', subtitle: 'npx -y openfilm@latest open my-launch' }],
  ['launch-offer-closing', 'cta', 5, 'Product launch closing card pairing headline, offer summary, and single action.', ['launch', 'offer', 'closing'], { title: 'Ship your launch film', subtitle: 'Editable native OpenFilm project.' }],
]);

export const SKILL_PACKAGES = Object.freeze([
  {
    id: 'framino-launch',
    name: 'Framino Launch Preview Skill',
    access: 'free',
    priceCents: 0,
    version: '0.1.0',
    status: 'live',
    componentCount: 5,
    templateCount: 1,
    installCommand: 'openfilm skill add https://github.com/aircrushin/Framino/tree/main/skills/framino-launch',
    localPath: 'skills/framino-launch',
    summary: 'Open-source preview kit with five native motion components, a 30-second six-scene template, and dry-run budget routing.',
  },
  {
    id: 'framino-production',
    name: 'Framino Production Workflow Skill',
    access: 'free',
    priceCents: 0,
    version: '0.2.0',
    status: 'live',
    componentCount: 0,
    templateCount: 1,
    installCommand: 'openfilm skill add https://github.com/aircrushin/Framino/tree/main/skills/framino-production',
    localPath: 'skills/framino-production',
    summary: 'End-to-end idea, script, storyboard, approval-gated BYOK video generation ledger, and Studio assembly workflow.',
  },
  {
    id: 'launch-kit',
    name: 'Framino Launch Kit',
    access: 'paid',
    priceCents: 2900,
    version: '1.0.0',
    status: 'private-release',
    componentCount: 30,
    templateCount: 5,
    installCommand: 'Download verified archive from /account after purchase, then run: openfilm skill add ./framino-launch-kit-1.0.0',
    localPath: 'private://launch-kit/1.0.0',
    summary: 'Complete $29 one-time founder launch toolkit: 30 motion components across 6 categories, 5 complete launch templates, commercial output rights, and perpetual offline rights for your purchased version.',
  },
]);

/**
 * Build the unified Skills & Motion Component catalog by reading the live shared protocol
 * plus the documented private Launch Kit catalog metadata.
 * @returns {CatalogEntry[]}
 */
export function getAllCatalogEntries() {
  const protocol = getMotionProtocol();
  const liveIds = new Set();
  /** @type {CatalogEntry[]} */
  const entries = [];

  for (const def of protocol.components) {
    liveIds.add(def.id);
    const categoryLabel = /** @type {Record<string, string>} */ (CATEGORY_LABELS)[def.category] ?? def.category;
    entries.push({
      slug: def.id,
      name: toTitle(def.id),
      category: def.category,
      categoryLabel,
      access: def.access,
      availability: 'live',
      sku: def.access === 'paid' ? 'launch-kit' : 'free',
      version: def.version,
      duration: def.duration,
      aspectRatios: def.aspectRatios,
      engine: def.engine,
      editable: def.editable,
      description: def.description,
      summary: def.description,
      tags: [def.category, def.access, 'native-motion', ...def.aspectRatios],
      propSpecs: describeComponentProps(def),
      defaultProps: { ...def.props },
      installCommand: 'node skills/framino-launch/launch.mjs create ./my-launch --product "Your Product" --ratio 16:9',
      previewCommand: `node skills/framino-launch/launch.mjs preview ${def.id}`,
      agentPromptExample: `Create a ${def.duration}s ${def.aspectRatios[0]} Framino scene using component "${def.id}" (v${def.version}) with my brand color #64836D and open it in Studio.`,
    });
  }

  for (const spec of PAID_LAUNCH_KIT_SPECS) {
    const [slug, category, duration, description, tags, sampleProps] = spec;
    if (liveIds.has(slug)) continue;
    const categoryLabel = /** @type {Record<string, string>} */ (CATEGORY_LABELS)[category] ?? category;
    const defaultProps = {
      title: sampleProps.title,
      subtitle: sampleProps.subtitle,
      background: '#F5F7F1',
      accentColor: '#64836D',
    };
    entries.push({
      slug,
      name: toTitle(slug),
      category,
      categoryLabel,
      access: 'paid',
      availability: 'private-release',
      sku: 'launch-kit',
      version: '1.0.0',
      duration,
      aspectRatios: ['16:9', '9:16'],
      engine: 'motion',
      editable: true,
      description,
      summary: description,
      tags: [category, 'paid', 'launch-kit', ...tags],
      propSpecs: [
        { name: 'title', type: 'text', defaultValue: defaultProps.title, constraints: 'String, max 160 chars, textContent only', description: 'Primary display headline.' },
        { name: 'subtitle', type: 'text', defaultValue: defaultProps.subtitle, constraints: 'String, max 160 chars, textContent only', description: 'Supporting line.' },
        { name: 'background', type: 'color', defaultValue: '#F5F7F1', constraints: '6-digit hex color (#RRGGBB)', description: 'Stage background color.' },
        { name: 'accentColor', type: 'color', defaultValue: '#64836D', constraints: '6-digit hex color (#RRGGBB)', description: 'Primary brand accent color.' },
      ],
      defaultProps,
      installCommand: 'openfilm skill add ./framino-launch-kit-1.0.0',
      previewCommand: `Included in private Launch Kit archive (v1.0.0): component "${slug}"`,
      agentPromptExample: `Using the installed Framino Launch Kit (v1.0.0), add a ${duration}s "${slug}" scene to film.html in 16:9 and verify frames with openfilm look.`,
    });
  }

  return entries;
}

/**
 * Filter catalog entries by category, access tier, and search query.
 * @param {{ category?: string, access?: string, q?: string }} [filters]
 */
export function queryCatalog(filters = {}) {
  const all = getAllCatalogEntries();
  const category = (filters.category ?? '').trim().toLowerCase();
  const access = (filters.access ?? '').trim().toLowerCase();
  const q = (filters.q ?? '').trim().toLowerCase();

  return all.filter((entry) => {
    if (category && category !== 'all' && entry.category !== category) return false;
    if (access && access !== 'all' && entry.access !== access) return false;
    if (q) {
      const haystack = `${entry.slug} ${entry.name} ${entry.categoryLabel} ${entry.description} ${entry.tags.join(' ')}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
}

/** @param {string} slug */
export function getCatalogEntry(slug) {
  const normalized = slug.trim().toLowerCase();
  return getAllCatalogEntries().find((entry) => entry.slug === normalized) ?? null;
}

export function getCatalogStats() {
  const all = getAllCatalogEntries();
  const protocol = getMotionProtocol();
  /** @type {Record<string, number>} */
  const byCategory = {};
  for (const cat of Object.keys(CATEGORY_LABELS)) byCategory[cat] = 0;
  for (const item of all) byCategory[item.category] = (byCategory[item.category] ?? 0) + 1;
  return {
    protocolVersion: protocol.protocolVersion,
    registryVersion: protocol.version,
    totalComponents: all.length,
    liveFreeCount: all.filter((e) => e.availability === 'live' && e.access === 'free').length,
    paidCatalogCount: all.filter((e) => e.access === 'paid').length,
    byCategory,
  };
}
