// Framino Launch Kit public component & template catalog contract.
// Declares versioned metadata, typed schemas, defaults, and usage examples for all 30 components and 5 templates.
// Contains NO paid motion rendering or paid template implementation source code.

import { defineComponent, ASPECT_RATIOS, KIT_VERSION, SCHEMA_VERSION } from './schema.mjs';

const baseFields = (overrides = {}) => ({
  title: {
    type: 'string',
    label: 'Title',
    description: 'Primary headline displayed in the scene.',
    maxLength: 160,
    group: 'content',
    default: overrides.title ?? 'Introducing Framino',
  },
  subtitle: {
    type: 'string',
    label: 'Subtitle',
    description: 'Supporting copy displayed beneath or beside the headline.',
    maxLength: 160,
    group: 'content',
    default: overrides.subtitle ?? 'From idea to film.',
  },
  background: {
    type: 'color',
    label: 'Background',
    description: 'Stage background hex color (#RRGGBB).',
    allowTransparent: Boolean(overrides.allowTransparent),
    group: 'brand',
    default: overrides.background ?? '#F5F7F1',
  },
  accentColor: {
    type: 'color',
    label: 'Accent Color',
    description: 'Primary brand accent hex color (#RRGGBB).',
    group: 'brand',
    default: overrides.accentColor ?? '#64836D',
  },
});

export const COMPONENT_CATALOG = Object.freeze([
  // =========================================================================
  // 1. TYPOGRAPHY (6 components: 1 free, 5 paid)
  // =========================================================================
  defineComponent({
    id: 'title-reveal',
    category: 'typography',
    access: 'free',
    duration: 5,
    description: 'Editorial masked headline with architectural rule, eyebrow badge, and smooth baseline settle.',
    schema: {
      ...baseFields(),
      eyebrow: {
        type: 'string', label: 'Eyebrow', description: 'Optional uppercase kicker label above the headline.',
        maxLength: 48, group: 'content', default: '',
      },
      align: {
        type: 'enum', label: 'Alignment', description: 'Horizontal alignment of the editorial composition.',
        values: ['left', 'center'], group: 'layout', default: 'left',
      },
      showGrid: {
        type: 'boolean', label: 'Architectural Grid', description: 'Show subtle structural grid lines behind the canvas.',
        group: 'layout', default: true,
      },
    },
    examples: [
      { aspectRatio: '16:9', duration: 5, props: { eyebrow: 'Release 2.0', title: 'From idea to film.', subtitle: 'Keep every scene editable in native OpenFilm Studio.', background: '#F5F7F1', accentColor: '#64836D' } },
      { aspectRatio: '9:16', duration: 4.5, props: { eyebrow: 'New Workflow', title: 'Ship launch films faster.', subtitle: 'Deterministic motion built for founders.', background: '#111412', accentColor: '#8BA58E', align: 'center' } },
    ],
  }),

  defineComponent({
    id: 'kinetic-statement',
    category: 'typography',
    access: 'paid',
    duration: 4,
    description: 'High-tempo word-by-word kinetic keynote statement with accent highlight sweep.',
    schema: {
      ...baseFields({ title: 'Build videos like code.', subtitle: 'Fast. Deterministic. Yours to edit.', background: '#0E1110', accentColor: '#8BA58E' }),
      highlightWord: {
        type: 'string', label: 'Highlight Word', description: 'Word inside the title highlighted with the accent sweep.',
        maxLength: 32, group: 'content', default: 'code.',
      },
      kicker: {
        type: 'string', label: 'Kicker', description: 'Small technical label at top of canvas.',
        maxLength: 48, group: 'content', default: 'ANNOUNCEMENT',
      },
    },
    examples: [
      { aspectRatio: '16:9', duration: 4, props: { kicker: 'INTRODUCING', title: 'Build videos like code.', highlightWord: 'code.', subtitle: 'Zero model wait. Complete creative control.', background: '#0E1110', accentColor: '#8BA58E' } },
      { aspectRatio: '9:16', duration: 3.5, props: { kicker: 'LAUNCH', title: 'Design moves faster here.', highlightWord: 'faster', subtitle: 'Crafted for vertical feeds.', background: '#F5F7F1', accentColor: '#34483A' } },
    ],
  }),

  defineComponent({
    id: 'split-headline',
    category: 'typography',
    access: 'paid',
    duration: 5,
    description: 'Asymmetric Swiss grid split pairing a monumental statement with a supporting thesis column.',
    schema: {
      ...baseFields({ title: 'Craft over noise.', subtitle: 'Every frame is calculated from clean timing curves and real layout geometry.', background: '#F5F7F1', accentColor: '#64836D' }),
      tag: {
        type: 'string', label: 'Metadata Tag', description: 'Short index or section label in the margin.',
        maxLength: 40, group: 'content', default: 'ARCHITECTURE',
      },
      footnote: {
        type: 'string', label: 'Footnote', description: 'Monospace footer caption under the thesis column.',
        maxLength: 80, group: 'content', default: '1080P · DETERMINISTIC · EDITABLE',
      },
    },
    examples: [
      { aspectRatio: '16:9', duration: 5, props: { tag: 'PRINCIPLES', title: 'Craft over noise.', subtitle: 'Restrained typography, clear hierarchy, and real timeline control.', footnote: 'NATIVE OPENFILM FORMAT' } },
      { aspectRatio: '9:16', duration: 4.5, props: { tag: 'DESIGN', title: 'Built to hold up.', subtitle: 'Looks sharp on big screens and vertical feeds alike.', background: '#111412', accentColor: '#8BA58E' } },
    ],
  }),

  defineComponent({
    id: 'editorial-quote',
    category: 'typography',
    access: 'paid',
    duration: 5,
    description: 'Customer or founder pull-quote with masked line reveal, attribution badge, and accent rule.',
    schema: {
      ...baseFields({ title: 'We shipped our launch film in an afternoon instead of waiting three weeks for an agency.', subtitle: 'Product Launch Review', background: '#F5F7F1', accentColor: '#64836D' }),
      author: {
        type: 'string', label: 'Author Name', description: 'Speaker or customer name.',
        maxLength: 64, group: 'content', default: 'Alex Chen',
      },
      role: {
        type: 'string', label: 'Role / Company', description: 'Author title and organization.',
        maxLength: 80, group: 'content', default: 'Founder, Lattice Labs',
      },
    },
    examples: [
      { aspectRatio: '16:9', duration: 5, props: { title: 'Every launch clip stayed editable right up until release hour.', author: 'Maya Patel', role: 'Head of Product, Northstar' } },
      { aspectRatio: '9:16', duration: 5, props: { title: 'The first toolkit that feels like a real studio.', author: 'Jordan Park', role: 'Independent Founder', background: '#111412', accentColor: '#8BA58E' } },
    ],
  }),

  defineComponent({
    id: 'chapter-opener',
    category: 'typography',
    access: 'paid',
    duration: 3.5,
    description: 'Numbered editorial chapter slate with tabular chapter index and full-bleed hairline draw.',
    schema: {
      ...baseFields({ title: 'The new workflow', subtitle: 'From draft copy to finished film in minutes.', background: '#0E1110', accentColor: '#8BA58E' }),
      chapterNumber: {
        type: 'string', label: 'Chapter Number', description: 'Two-character chapter index such as 01 or 02.',
        maxLength: 8, group: 'content', default: '01',
      },
      sectionLabel: {
        type: 'string', label: 'Section Label', description: 'Short chapter kicker label.',
        maxLength: 40, group: 'content', default: 'CHAPTER',
      },
    },
    examples: [
      { aspectRatio: '16:9', duration: 3.5, props: { chapterNumber: '01', sectionLabel: 'ACT ONE', title: 'The shift', subtitle: 'Why teams moved beyond static mockups.' } },
      { aspectRatio: '9:16', duration: 3.5, props: { chapterNumber: '02', sectionLabel: 'ACT TWO', title: 'In motion', subtitle: 'Real product frames on your timeline.', background: '#F5F7F1', accentColor: '#64836D' } },
    ],
  }),

  defineComponent({
    id: 'feature-headline-stack',
    category: 'typography',
    access: 'paid',
    duration: 4.5,
    description: 'Three-beat sequential statement stack with active-line spotlight focus and vertical accent rail.',
    schema: {
      ...baseFields({ title: 'Built for modern launches', subtitle: 'Three principles behind every scene.', background: '#0E1110', accentColor: '#8BA58E' }),
      lines: {
        type: 'stringList', label: 'Statement Lines', description: 'Two to four concise punchy lines revealed sequentially.',
        minItems: 2, maxItems: 4, itemMaxLength: 42, group: 'content',
        default: ['Design once.', 'Render locally.', 'Edit everything.'],
      },
    },
    examples: [
      { aspectRatio: '16:9', duration: 4.5, props: { title: 'Why founders switch', lines: ['Zero render queue.', 'Editable timelines.', 'Commercial ready.'] } },
      { aspectRatio: '9:16', duration: 4.5, props: { title: 'Built for speed', lines: ['Write.', 'Preview.', 'Publish.'], background: '#F5F7F1', accentColor: '#34483A' } },
    ],
  }),

  // =========================================================================
  // 2. PRODUCT UI (8 components: 1 free, 7 paid)
  // =========================================================================
  defineComponent({
    id: 'product-browser-reveal',
    category: 'product',
    access: 'free',
    duration: 8,
    description: 'Elevated desktop browser showcase with window chrome, optional local product screenshot, and slow push-in.',
    schema: {
      ...baseFields({ title: 'Your workflow, in one place.', subtitle: 'Inspect every frame with precision.' }),
      screenshot: {
        type: 'asset', label: 'Screenshot Asset', description: 'Optional project-relative PNG, JPEG, or WebP screenshot under assets/.',
        group: 'content', default: '',
      },
      label: {
        type: 'string', label: 'Window Label', description: 'Browser tab or workspace label.',
        maxLength: 80, group: 'content', default: 'Your product',
      },
      url: {
        type: 'string', label: 'Display URL', description: 'Clean domain string shown in the browser address bar.',
        maxLength: 80, group: 'content', default: 'app.framino.dev/studio',
      },
      eyebrow: {
        type: 'string', label: 'Eyebrow', description: 'Optional small kicker label.',
        maxLength: 48, group: 'content', default: 'PRODUCT TOUR',
      },
    },
    examples: [
      { aspectRatio: '16:9', duration: 8, props: { eyebrow: 'WORKSPACE', title: 'Your workflow, in one place.', subtitle: 'Arrange scenes, refine copy, and export 1080p locally.', label: 'Framino Studio', url: 'app.framino.dev/launch' } },
      { aspectRatio: '9:16', duration: 7, props: { eyebrow: 'PREVIEW', title: 'Built for clarity.', subtitle: 'Clean browser framing for vertical reels.', label: 'Launch Kit', background: '#111412', accentColor: '#8BA58E' } },
    ],
  }),

  defineComponent({
    id: 'mobile-device-showcase',
    category: 'product',
    access: 'paid',
    duration: 6,
    description: 'Precision hardware smartphone bezel with Dynamic Island, screen sweep, and editorial feature callout.',
    schema: {
      ...baseFields({ title: 'Designed for the hand.', subtitle: 'Fluid interactions, crisp hierarchy, and instant response.', background: '#F5F7F1', accentColor: '#64836D' }),
      screenshot: {
        type: 'asset', label: 'Mobile Screenshot', description: 'Optional local mobile screenshot under assets/.',
        group: 'content', default: '',
      },
      appName: {
        type: 'string', label: 'App Name', description: 'Application title inside fallback UI preview.',
        maxLength: 48, group: 'content', default: 'Framino Mobile',
      },
      badge: {
        type: 'string', label: 'Platform Badge', description: 'Small platform label above headline.',
        maxLength: 40, group: 'content', default: 'IOS & ANDROID',
      },
      highlights: {
        type: 'stringList', label: 'Feature Bullets', description: 'Up to three concise highlights shown beside the device.',
        minItems: 1, maxItems: 3, itemMaxLength: 56, group: 'content',
        default: ['Instant offline sync', 'Touch-first timeline review', 'One-tap vertical export'],
      },
    },
    examples: [
      { aspectRatio: '16:9', duration: 6, props: { badge: 'MOBILE APP', title: 'Your studio in your pocket.', subtitle: 'Review cuts and approve takes from anywhere.', appName: 'Framino' } },
      { aspectRatio: '9:16', duration: 6, props: { badge: 'NOW ON IOS', title: 'Tap. Review. Ship.', subtitle: 'Built for vertical product storytelling.', background: '#0E1110', accentColor: '#8BA58E' } },
    ],
  }),

  defineComponent({
    id: 'ui-spotlight-zoom',
    category: 'product',
    access: 'paid',
    duration: 5.5,
    description: 'Cinematic camera pan and zoom into a focal region of a product frame with an annotated callout pill.',
    schema: {
      ...baseFields({ title: 'Every detail inspected.', subtitle: 'Guide attention directly to the feature that matters.', background: '#0E1110', accentColor: '#8BA58E' }),
      screenshot: {
        type: 'asset', label: 'Screenshot Asset', description: 'Optional local product screenshot under assets/.',
        group: 'content', default: '',
      },
      calloutTitle: {
        type: 'string', label: 'Callout Title', description: 'Annotation heading anchored to the focus zone.',
        maxLength: 48, group: 'content', default: 'Live Parameter Inspector',
      },
      calloutBody: {
        type: 'string', label: 'Callout Detail', description: 'Short caption inside the floating annotation.',
        maxLength: 80, group: 'content', default: 'Adjust copy, timing, and brand tokens without touching code.',
      },
      focusX: {
        type: 'number', label: 'Focus X (%)', description: 'Horizontal focal point percentage (15-85).',
        min: 15, max: 85, group: 'motion', default: 62,
      },
      focusY: {
        type: 'number', label: 'Focus Y (%)', description: 'Vertical focal point percentage (15-85).',
        min: 15, max: 85, group: 'motion', default: 42,
      },
      zoomScale: {
        type: 'number', label: 'Zoom Scale', description: 'Target magnification factor (1.2-2.4).',
        min: 1.2, max: 2.4, group: 'motion', default: 1.65,
      },
    },
    examples: [
      { aspectRatio: '16:9', duration: 5.5, props: { title: 'Precision zoom', calloutTitle: 'Instant Brand Sync', focusX: 65, focusY: 40, zoomScale: 1.7 } },
      { aspectRatio: '9:16', duration: 5.5, props: { title: 'Focus where it counts', calloutTitle: 'Timeline Controls', focusX: 52, focusY: 46, zoomScale: 1.55, background: '#F5F7F1', accentColor: '#34483A' } },
    ],
  }),

  defineComponent({
    id: 'feature-card-grid',
    category: 'product',
    access: 'paid',
    duration: 5.5,
    description: 'Architectural 3-card bento feature showcase with geometric SVG glyphs and sequential highlight sweep.',
    schema: {
      ...baseFields({ title: 'Built for real shipping teams.', subtitle: 'Everything needed to go from draft to published film.', background: '#F5F7F1', accentColor: '#64836D' }),
      eyebrow: {
        type: 'string', label: 'Eyebrow', description: 'Section kicker above headline.',
        maxLength: 48, group: 'content', default: 'CAPABILITIES',
      },
      cards: {
        type: 'items', label: 'Feature Cards', description: 'Three to four structured capability cards.',
        minItems: 3, maxItems: 4, group: 'content',
        itemSchema: {
          badge: { type: 'string', maxLength: 24, default: '01' },
          heading: { type: 'string', maxLength: 44, default: 'Feature' },
          body: { type: 'string', maxLength: 100, default: 'Concise capability summary.' },
        },
        default: [
          { badge: '01', heading: 'Deterministic Frames', body: 'Every timestamp renders identically across scrub, preview, and 1080p export.' },
          { badge: '02', heading: 'Dual Aspect Ratios', body: 'Dedicated 16:9 widescreen and 9:16 vertical layouts without squished crops.' },
          { badge: '03', heading: 'Editable in Studio', body: 'Tweak headlines, colors, and clip timing directly inside film.html.' },
        ],
      },
    },
    examples: [
      { aspectRatio: '16:9', duration: 5.5, props: { eyebrow: 'CORE SYSTEM', title: 'Designed as one system.' } },
      { aspectRatio: '9:16', duration: 5.5, props: { eyebrow: 'HIGHLIGHTS', title: 'Three pillars.', background: '#0E1110', accentColor: '#8BA58E' } },
    ],
  }),

  defineComponent({
    id: 'command-palette-demo',
    category: 'product',
    access: 'paid',
    duration: 5.5,
    description: 'Interactive command palette animation with deterministic typing, row selection, shortcut pills, and confirmation state.',
    schema: {
      ...baseFields({ title: 'One command away.', subtitle: 'Trigger entire production workflows straight from the keyboard.', background: '#0E1110', accentColor: '#8BA58E' }),
      query: {
        type: 'string', label: 'Typed Query', description: 'Command typed character-by-character into the palette.',
        maxLength: 48, group: 'content', default: 'create launch film --ratio 16:9',
      },
      shortcut: {
        type: 'string', label: 'Shortcut Hint', description: 'Keycap badge displayed in the palette header.',
        maxLength: 12, group: 'content', default: 'CMD K',
      },
      actions: {
        type: 'items', label: 'Palette Actions', description: 'Two to four command entries shown in the results list.',
        minItems: 2, maxItems: 4, group: 'content',
        itemSchema: {
          name: { type: 'string', maxLength: 48, default: 'Run action' },
          category: { type: 'string', maxLength: 24, default: 'Command' },
          keys: { type: 'string', maxLength: 12, default: 'ENTER' },
        },
        default: [
          { name: 'Generate SaaS Launch Film', category: 'Template', keys: 'ENTER' },
          { name: 'Preview Motion Registry', category: 'Library', keys: 'CMD P' },
          { name: 'Render 1080p Local MP4', category: 'Export', keys: 'CMD E' },
        ],
      },
      statusText: {
        type: 'string', label: 'Confirmation Toast', description: 'Success status displayed once the command executes.',
        maxLength: 64, group: 'content', default: 'Project assembled · 6 scenes · 0 external calls',
      },
    },
    examples: [
      { aspectRatio: '16:9', duration: 5.5, props: { title: 'Command-first creation', query: 'launch create ./demo' } },
      { aspectRatio: '9:16', duration: 5.5, props: { title: 'Zero friction.', query: 'render --1080p', background: '#F5F7F1', accentColor: '#34483A' } },
    ],
  }),

  defineComponent({
    id: 'code-snippet-reveal',
    category: 'product',
    access: 'paid',
    duration: 5.5,
    description: 'Minimal developer editor window with line numbers, staged line reveal, active focus bar, and build output pill.',
    schema: {
      ...baseFields({ title: 'Clean, inspectable output.', subtitle: 'Standard web files with zero proprietary lock-in.', background: '#0E1110', accentColor: '#8BA58E' }),
      filename: {
        type: 'string', label: 'Filename', description: 'Tab title shown in the code window header.',
        maxLength: 48, group: 'content', default: 'launch.mjs',
      },
      lines: {
        type: 'stringList', label: 'Code Lines', description: 'Three to eight lines of code or CLI commands.',
        minItems: 3, maxItems: 8, itemMaxLength: 72, group: 'content',
        default: [
          'import { createTemplateProject } from "./launch.mjs";',
          '',
          'await createTemplateProject("./acme-launch", {',
          '  template: "feature-announcement",',
          '  product: "Acme Cloud",',
          '  aspectRatio: "16:9",',
          '});',
        ].map((line) => line || ' '),
      },
      outputBadge: {
        type: 'string', label: 'Terminal Output', description: 'Execution status bar displayed beneath the code.',
        maxLength: 72, group: 'content', default: 'OK  Assembled film.html (28.0s · 1920x1080 · 0 errors)',
      },
    },
    examples: [
      { aspectRatio: '16:9', duration: 5.5, props: { filename: 'cli.sh', title: 'One command to assemble.' } },
      { aspectRatio: '9:16', duration: 5.5, props: { filename: 'film.mjs', title: 'Developer native.', background: '#111412', accentColor: '#64836D' } },
    ],
  }),

  defineComponent({
    id: 'notification-toast-stack',
    category: 'product',
    access: 'paid',
    duration: 4.5,
    description: 'Real-time product event stack where crisp status notifications enter and physically displace prior rows.',
    schema: {
      ...baseFields({ title: 'Every signal, right on cue.', subtitle: 'Keep momentum visible across your entire launch.', background: '#F5F7F1', accentColor: '#64836D' }),
      eyebrow: {
        type: 'string', label: 'Eyebrow', description: 'Small status kicker label.',
        maxLength: 40, group: 'content', default: 'LIVE ACTIVITY',
      },
      events: {
        type: 'items', label: 'Notification Events', description: 'Two to four sequential activity cards.',
        minItems: 2, maxItems: 4, group: 'content',
        itemSchema: {
          title: { type: 'string', maxLength: 48, default: 'Event completed' },
          detail: { type: 'string', maxLength: 72, default: 'Verified cleanly.' },
          time: { type: 'string', maxLength: 16, default: 'now' },
          tag: { type: 'string', maxLength: 16, default: 'DONE' },
        },
        default: [
          { title: 'Scene timeline verified', detail: '30 deterministic frames passed zero-diff check', time: '00:01', tag: 'PASS' },
          { title: 'Studio edits preserved', detail: 'Custom headline overrides merged safely', time: '00:02', tag: 'SYNC' },
          { title: '1080p MP4 exported', detail: 'Local Chromium + FFmpeg render complete', time: '00:03', tag: 'READY' },
        ],
      },
    },
    examples: [
      { aspectRatio: '16:9', duration: 4.5, props: { eyebrow: 'SHIPPED', title: 'Momentum in real time.' } },
      { aspectRatio: '9:16', duration: 4.5, props: { eyebrow: 'UPDATES', title: 'Always in sync.', background: '#0E1110', accentColor: '#8BA58E' } },
    ],
  }),

  defineComponent({
    id: 'before-after-split',
    category: 'product',
    access: 'paid',
    duration: 5,
    description: 'Precision vertical wipe divider sweeping cleanly between Before and After product states or screenshots.',
    schema: {
      ...baseFields({ title: 'See the difference immediately.', subtitle: 'Replace fragile timelines with repeatable craft.', background: '#F5F7F1', accentColor: '#64836D' }),
      beforeLabel: {
        type: 'string', label: 'Before Label', description: 'Badge on the left/before side.',
        maxLength: 32, group: 'content', default: 'BEFORE',
      },
      afterLabel: {
        type: 'string', label: 'After Label', description: 'Badge on the right/after side.',
        maxLength: 32, group: 'content', default: 'AFTER',
      },
      beforeMetric: {
        type: 'string', label: 'Before Summary', description: 'Short callout on the before panel.',
        maxLength: 64, group: 'content', default: '3 weeks · Manual keyframing · Locked files',
      },
      afterMetric: {
        type: 'string', label: 'After Summary', description: 'Short callout on the after panel.',
        maxLength: 64, group: 'content', default: '15 minutes · Native components · Editable timeline',
      },
      beforeImage: {
        type: 'asset', label: 'Before Image', description: 'Optional local image for before state.',
        group: 'content', default: '',
      },
      afterImage: {
        type: 'asset', label: 'After Image', description: 'Optional local image for after state.',
        group: 'content', default: '',
      },
    },
    examples: [
      { aspectRatio: '16:9', duration: 5, props: { title: 'Built for clarity.', beforeLabel: 'MANUAL', afterLabel: 'FRAMINO' } },
      { aspectRatio: '9:16', duration: 5, props: { title: 'Before & after.', background: '#0E1110', accentColor: '#8BA58E' } },
    ],
  }),

  // =========================================================================
  // 3. DATA VISUALIZATION (5 components: 1 free, 4 paid)
  // =========================================================================
  defineComponent({
    id: 'metric-count',
    category: 'data',
    access: 'free',
    duration: 5,
    description: 'Hero tabular-numeral counter with calibrated segmented gauge, tick marks, and benchmark delta pill.',
    schema: {
      ...baseFields({ title: 'Made for creative control.', subtitle: 'Demo metric: replace with your verified data.' }),
      value: {
        type: 'number', label: 'Target Value', description: 'Numeric value animated smoothly from zero.',
        min: -1e9, max: 1e9, group: 'data', default: 100,
      },
      unit: {
        type: 'string', label: 'Unit / Suffix', description: 'Unit displayed beside the hero number (e.g. %, ms, x).',
        maxLength: 24, group: 'data', default: '%',
      },
      prefix: {
        type: 'string', label: 'Prefix', description: 'Optional prefix before the number (e.g. $, +).',
        maxLength: 12, group: 'data', default: '',
      },
      decimals: {
        type: 'number', label: 'Decimal Places', description: 'Fixed decimal places (0-3).',
        min: 0, max: 3, integer: true, group: 'data', default: 0,
      },
      eyebrow: {
        type: 'string', label: 'Eyebrow', description: 'Short context label above the metric.',
        maxLength: 48, group: 'content', default: 'VERIFIED METRIC',
      },
      delta: {
        type: 'string', label: 'Benchmark Pill', description: 'Optional comparison note displayed beside the gauge.',
        maxLength: 48, group: 'data', default: 'Local render · 0 cloud queue',
      },
    },
    examples: [
      { aspectRatio: '16:9', duration: 5, props: { eyebrow: 'PERFORMANCE', title: 'Zero render bottleneck.', subtitle: 'Demo metric: replace with measured latency.', value: 100, unit: '%', delta: 'Deterministic frames' } },
      { aspectRatio: '9:16', duration: 4.5, props: { eyebrow: 'SPEED', title: 'Faster turnarounds.', value: 4.2, decimals: 1, unit: 'x', background: '#0E1110', accentColor: '#8BA58E' } },
    ],
  }),

  defineComponent({
    id: 'bar-chart-race',
    category: 'data',
    access: 'paid',
    duration: 4.5,
    description: 'Precision horizontal comparative bar chart with staggered extrusion, gridlines, and tabular tip readouts.',
    schema: {
      ...baseFields({ title: 'Measurably faster delivery.', subtitle: 'Demo benchmark: replace with your verified measurements.', background: '#0E1110', accentColor: '#8BA58E' }),
      eyebrow: {
        type: 'string', label: 'Eyebrow', description: 'Chart category label.',
        maxLength: 40, group: 'content', default: 'BENCHMARK',
      },
      unit: {
        type: 'string', label: 'Value Unit', description: 'Suffix appended to each bar value.',
        maxLength: 16, group: 'data', default: 's',
      },
      bars: {
        type: 'series', label: 'Series Bars', description: 'Two to six horizontal bars to compare.',
        minItems: 2, maxItems: 6, group: 'data',
        default: [
          { label: 'Framino Launch Kit', value: 94, display: '94 pts', accent: true },
          { label: 'Manual NLE Build', value: 61, display: '61 pts' },
          { label: 'Slide Export', value: 44, display: '44 pts' },
          { label: 'Raw Screen Capture', value: 29, display: '29 pts' },
        ],
      },
    },
    examples: [
      { aspectRatio: '16:9', duration: 4.5, props: { eyebrow: 'COMPARISON', title: 'Consistent frame quality.' } },
      { aspectRatio: '9:16', duration: 4.5, props: { eyebrow: 'BENCHMARK', title: 'Clear advantage.', background: '#F5F7F1', accentColor: '#34483A' } },
    ],
  }),

  defineComponent({
    id: 'line-trend-chart',
    category: 'data',
    access: 'paid',
    duration: 5,
    description: 'Editorial SVG trajectory curve drawn via deterministic stroke-dashoffset with calibrated axes and peak callout.',
    schema: {
      ...baseFields({ title: 'Compounding momentum.', subtitle: 'Demo curve: replace with your verified product metrics.', background: '#F5F7F1', accentColor: '#64836D' }),
      eyebrow: {
        type: 'string', label: 'Eyebrow', description: 'Chart heading tag.',
        maxLength: 40, group: 'content', default: 'TRAJECTORY',
      },
      peakLabel: {
        type: 'string', label: 'Peak Callout', description: 'Badge shown at the terminal point of the trend line.',
        maxLength: 32, group: 'data', default: '+240% velocity',
      },
      points: {
        type: 'series', label: 'Data Points', description: 'Four to eight ordered timeline data points.',
        minItems: 4, maxItems: 8, group: 'data',
        default: [
          { label: 'W1', value: 18 },
          { label: 'W2', value: 31 },
          { label: 'W3', value: 44 },
          { label: 'W4', value: 62 },
          { label: 'W5', value: 79 },
          { label: 'W6', value: 96 },
        ],
      },
    },
    examples: [
      { aspectRatio: '16:9', duration: 5, props: { eyebrow: 'GROWTH', title: 'Consistent adoption week over week.', peakLabel: '+3.4x output' } },
      { aspectRatio: '9:16', duration: 5, props: { eyebrow: 'MOMENTUM', title: 'Built to scale.', background: '#0E1110', accentColor: '#8BA58E' } },
    ],
  }),

  defineComponent({
    id: 'kpi-bento-grid',
    category: 'data',
    access: 'paid',
    duration: 4.5,
    description: 'Three-tile executive KPI strip with independent animated counters, hairline accent bars, and contextual notes.',
    schema: {
      ...baseFields({ title: 'Proof at a glance.', subtitle: 'Demo indicators: replace with verified numbers before release.', background: '#F5F7F1', accentColor: '#64836D' }),
      eyebrow: {
        type: 'string', label: 'Eyebrow', description: 'Section kicker.',
        maxLength: 40, group: 'content', default: 'KEY METRICS',
      },
      metrics: {
        type: 'items', label: 'Metric Tiles', description: 'Three KPI cards rendered across the strip.',
        minItems: 3, maxItems: 3, group: 'data',
        itemSchema: {
          label: { type: 'string', maxLength: 32, default: 'Metric' },
          value: { type: 'number', min: -1e9, max: 1e9, default: 100 },
          prefix: { type: 'string', maxLength: 8, default: '' },
          suffix: { type: 'string', maxLength: 12, default: '%' },
          decimals: { type: 'number', min: 0, max: 2, integer: true, default: 0 },
          note: { type: 'string', maxLength: 40, default: 'Verified locally' },
        },
        default: [
          { label: 'REUSABLE MODULES', value: 30, prefix: '', suffix: '', decimals: 0, note: 'Six motion categories' },
          { label: 'EXPORT RESOLUTION', value: 1080, prefix: '', suffix: 'p', decimals: 0, note: '16:9 and 9:16 native' },
          { label: 'API COST REQUIRED', value: 0, prefix: '$', suffix: '', decimals: 0, note: 'Runs 100% locally' },
        ],
      },
    },
    examples: [
      { aspectRatio: '16:9', duration: 4.5, props: { eyebrow: 'SNAPSHOT', title: 'Numbers that matter.' } },
      { aspectRatio: '9:16', duration: 4.5, props: { eyebrow: 'PROOF', title: 'Built to perform.', background: '#0E1110', accentColor: '#8BA58E' } },
    ],
  }),

  defineComponent({
    id: 'donut-breakdown',
    category: 'data',
    access: 'paid',
    duration: 4.5,
    description: 'Precision radial ring breakdown chart with deterministic arc sweeps, hero center stat, and tabular legend.',
    schema: {
      ...baseFields({ title: 'Where your time actually goes.', subtitle: 'Demo breakdown: customize slices with your real distribution.', background: '#0E1110', accentColor: '#8BA58E' }),
      centerLabel: {
        type: 'string', label: 'Center Caption', description: 'Short label beneath the primary ring percentage.',
        maxLength: 28, group: 'content', default: 'CREATIVE FOCUS',
      },
      segments: {
        type: 'series', positive: true, label: 'Ring Segments', description: 'Two to five positive breakdown slices.',
        minItems: 2, maxItems: 5, group: 'data',
        default: [
          { label: 'Story & Craft', value: 64, accent: true },
          { label: 'Review & Polish', value: 22 },
          { label: 'Export & Delivery', value: 14 },
        ],
      },
    },
    examples: [
      { aspectRatio: '16:9', duration: 4.5, props: { title: 'Focused on craft.', centerLabel: 'ON MESSAGE' } },
      { aspectRatio: '9:16', duration: 4.5, props: { title: 'Balanced pipeline.', background: '#F5F7F1', accentColor: '#34483A' } },
    ],
  }),

  // =========================================================================
  // 4. TRANSITIONS (4 components: 0 free, 4 paid — overlay & standalone capable)
  // =========================================================================
  defineComponent({
    id: 'curtain-wipe',
    category: 'transitions',
    access: 'paid',
    duration: 1,
    description: 'Architectural multi-panel curtain sweep with leading accent edge for seamless scene bridges.',
    composable: { overlay: true, transition: true, transparentCapable: true, trackRole: 'overlay' },
    schema: {
      ...baseFields({ title: '', subtitle: '', background: 'transparent', accentColor: '#64836D', allowTransparent: true }),
      panelColor: {
        type: 'color', label: 'Panel Color', description: 'Primary curtain panel hex color.',
        group: 'brand', default: '#141816',
      },
      direction: {
        type: 'enum', label: 'Sweep Direction', description: 'Direction of the curtain travel.',
        values: ['left', 'right', 'up', 'split'], group: 'motion', default: 'left',
      },
      label: {
        type: 'string', label: 'Micro Stamp', description: 'Subtle monogram or wordmark flashed at curtain peak.',
        maxLength: 24, group: 'content', default: 'FRAMINO',
      },
    },
    examples: [
      { aspectRatio: '16:9', duration: 1, props: { direction: 'left', panelColor: '#141816', accentColor: '#8BA58E', label: 'NEXT' } },
      { aspectRatio: '9:16', duration: 0.9, props: { direction: 'up', panelColor: '#141816', accentColor: '#64836D', label: '02' } },
    ],
  }),

  defineComponent({
    id: 'iris-aperture',
    category: 'transitions',
    access: 'paid',
    duration: 1,
    description: 'Optical geometric aperture wipe with concentric precision ring that masks hard cuts cleanly at midpoint.',
    composable: { overlay: true, transition: true, transparentCapable: true, trackRole: 'overlay' },
    schema: {
      ...baseFields({ title: '', subtitle: '', background: 'transparent', accentColor: '#8BA58E', allowTransparent: true }),
      panelColor: {
        type: 'color', label: 'Aperture Fill', description: 'Iris shutter fill color.',
        group: 'brand', default: '#101311',
      },
      shape: {
        type: 'enum', label: 'Aperture Shape', description: 'Geometric aperture profile.',
        values: ['circle', 'rounded'], group: 'layout', default: 'circle',
      },
    },
    examples: [
      { aspectRatio: '16:9', duration: 1, props: { shape: 'circle', panelColor: '#101311', accentColor: '#8BA58E' } },
      { aspectRatio: '9:16', duration: 1, props: { shape: 'rounded', panelColor: '#101311', accentColor: '#64836D' } },
    ],
  }),

  defineComponent({
    id: 'kinetic-title-bridge',
    category: 'transitions',
    access: 'paid',
    duration: 1.2,
    description: 'High-energy full-bleed typographic interstitial band sweeping cleanly between acts.',
    composable: { overlay: true, transition: true, transparentCapable: true, trackRole: 'overlay' },
    schema: {
      ...baseFields({ title: 'NEXT', subtitle: '', background: 'transparent', accentColor: '#64836D', allowTransparent: true }),
      panelColor: {
        type: 'color', label: 'Band Color', description: 'Solid editorial band background color.',
        group: 'brand', default: '#141816',
      },
    },
    examples: [
      { aspectRatio: '16:9', duration: 1.2, props: { title: 'LIVE DEMO', panelColor: '#141816', accentColor: '#8BA58E' } },
      { aspectRatio: '9:16', duration: 1.2, props: { title: 'FAST', panelColor: '#141816', accentColor: '#64836D' } },
    ],
  }),

  defineComponent({
    id: 'shutter-blinds',
    category: 'transitions',
    access: 'paid',
    duration: 1,
    description: 'Staggered architectural shutter slats closing and opening with precision easeInOutQuart cadence.',
    composable: { overlay: true, transition: true, transparentCapable: true, trackRole: 'overlay' },
    schema: {
      ...baseFields({ title: '', subtitle: '', background: 'transparent', accentColor: '#8BA58E', allowTransparent: true }),
      panelColor: {
        type: 'color', label: 'Slat Color', description: 'Shutter bar fill color.',
        group: 'brand', default: '#141816',
      },
      slats: {
        type: 'number', label: 'Slat Count', description: 'Number of staggered shutter slats (4-8).',
        min: 4, max: 8, integer: true, group: 'layout', default: 6,
      },
      orientation: {
        type: 'enum', label: 'Orientation', description: 'Vertical or horizontal shutter bands.',
        values: ['vertical', 'horizontal'], group: 'layout', default: 'vertical',
      },
    },
    examples: [
      { aspectRatio: '16:9', duration: 1, props: { slats: 6, orientation: 'vertical', panelColor: '#141816', accentColor: '#8BA58E' } },
      { aspectRatio: '9:16', duration: 1, props: { slats: 5, orientation: 'horizontal', panelColor: '#141816', accentColor: '#64836D' } },
    ],
  }),

  // =========================================================================
  // 5. BRANDING (4 components: 1 free, 3 paid)
  // =========================================================================
  defineComponent({
    id: 'brand-reveal',
    category: 'branding',
    access: 'free',
    duration: 5,
    description: 'Architectural monogram emblem reveal with precision registration frame, wordmark, and tagline.',
    schema: {
      ...baseFields({ title: 'Framino', subtitle: 'Meet a better way to create.' }),
      initials: {
        type: 'string', label: 'Monogram Initials', description: 'One to four characters displayed inside the geometric brand mark.',
        minLength: 1, maxLength: 4, group: 'brand', default: 'F',
      },
      eyebrow: {
        type: 'string', label: 'Release Kicker', description: 'Optional subtle eyebrow above the wordmark.',
        maxLength: 48, group: 'content', default: 'INTRODUCING',
      },
    },
    examples: [
      { aspectRatio: '16:9', duration: 4, props: { initials: 'FR', eyebrow: 'LAUNCH KIT', title: 'Framino', subtitle: 'The agent-native video creation toolkit.' } },
      { aspectRatio: '9:16', duration: 4, props: { initials: 'FR', title: 'Framino', subtitle: 'Make more. Create freely.', background: '#0E1110', accentColor: '#8BA58E' } },
    ],
  }),

  defineComponent({
    id: 'logo-wall-marquee',
    category: 'branding',
    access: 'paid',
    duration: 4.5,
    description: 'Clean architectural partner or ecosystem wordmark wall with smooth deterministic drift and edge fade.',
    schema: {
      ...baseFields({ title: 'Built to fit your stack.', subtitle: 'Works seamlessly alongside modern engineering tools.', background: '#F5F7F1', accentColor: '#64836D' }),
      eyebrow: {
        type: 'string', label: 'Eyebrow', description: 'Small trust header.',
        maxLength: 48, group: 'content', default: 'ECOSYSTEM',
      },
      brands: {
        type: 'stringList', label: 'Brand Wordmarks', description: 'Four to eight crisp partner or integration names.',
        minItems: 4, maxItems: 8, itemMaxLength: 28, group: 'content',
        default: ['OpenFilm', 'Claude Code', 'Codex', 'FFmpeg', 'Chromium', 'TypeScript'],
      },
    },
    examples: [
      { aspectRatio: '16:9', duration: 4.5, props: { eyebrow: 'INTEGRATIONS', title: 'Works where you already ship.' } },
      { aspectRatio: '9:16', duration: 4.5, props: { eyebrow: 'STACK', title: 'Native to your tools.', background: '#0E1110', accentColor: '#8BA58E' } },
    ],
  }),

  defineComponent({
    id: 'brand-manifesto',
    category: 'branding',
    access: 'paid',
    duration: 4.5,
    description: 'Poster-grade brand manifesto frame with architectural corner marks, version stamp, and staged thesis reveal.',
    schema: {
      ...baseFields({ title: 'Software deserves cinema-grade storytelling.', subtitle: 'Without outsourcing your creative control.', background: '#0E1110', accentColor: '#8BA58E' }),
      brandName: {
        type: 'string', label: 'Brand Name', description: 'Brand wordmark stamped at top left.',
        maxLength: 36, group: 'brand', default: 'FRAMINO',
      },
      edition: {
        type: 'string', label: 'Edition Stamp', description: 'Monospace release stamp at top right.',
        maxLength: 32, group: 'content', default: 'EDITION 2.0 · 2026',
      },
      footerNote: {
        type: 'string', label: 'Footer Note', description: 'Quiet brand signature line along the bottom rail.',
        maxLength: 72, group: 'content', default: 'MAKE MORE · CREATE FREELY',
      },
    },
    examples: [
      { aspectRatio: '16:9', duration: 4.5, props: { brandName: 'FRAMINO', edition: 'LAUNCH FILM', title: 'Software deserves cinema-grade storytelling.' } },
      { aspectRatio: '9:16', duration: 4.5, props: { brandName: 'FRAMINO', title: 'Crafted for independent builders.', background: '#F5F7F1', accentColor: '#34483A' } },
    ],
  }),

  defineComponent({
    id: 'product-badge-lockup',
    category: 'branding',
    access: 'paid',
    duration: 3.5,
    description: 'Clean keynote release badge and geometric mark lockup for crisp launch openings or product bumpers.',
    schema: {
      ...baseFields({ title: 'Launch Kit 2.0', subtitle: 'Now available for local studio workflows.', background: '#0E1110', accentColor: '#8BA58E' }),
      badgeText: {
        type: 'string', label: 'Release Pill', description: 'Short announcement badge above the product title.',
        maxLength: 36, group: 'content', default: 'NOW AVAILABLE',
      },
      initials: {
        type: 'string', label: 'Emblem Initials', description: 'One to four character geometric badge glyph.',
        minLength: 1, maxLength: 4, group: 'brand', default: 'FK',
      },
      meta: {
        type: 'string', label: 'Meta Line', description: 'Secondary technical spec strip beneath the subtitle.',
        maxLength: 64, group: 'content', default: '30 COMPONENTS · 5 TEMPLATES · 16:9 & 9:16',
      },
    },
    examples: [
      { aspectRatio: '16:9', duration: 3.5, props: { badgeText: 'INTRODUCING', initials: 'FK', title: 'Framino Launch Kit', subtitle: 'Ship founder-grade launch videos locally.' } },
      { aspectRatio: '9:16', duration: 3.5, props: { badgeText: 'NEW RELEASE', initials: 'FK', title: 'Launch Kit', background: '#F5F7F1', accentColor: '#64836D' } },
    ],
  }),

  // =========================================================================
  // 6. CTA (3 components: 1 free, 2 paid)
  // =========================================================================
  defineComponent({
    id: 'cta-card',
    category: 'cta',
    access: 'free',
    duration: 5,
    description: 'Authoritative closing headline with tactile CTA pill, light sheen sweep, arrow micro-motion, and clean URL.',
    schema: {
      ...baseFields({ title: 'Get started with Framino', subtitle: 'Make something worth sharing.' }),
      action: {
        type: 'string', label: 'Button Label', description: 'Primary call-to-action button copy.',
        minLength: 1, maxLength: 64, group: 'content', default: 'Get started',
      },
      eyebrow: {
        type: 'string', label: 'Eyebrow', description: 'Optional closing kicker.',
        maxLength: 48, group: 'content', default: 'READY TO SHIP',
      },
      url: {
        type: 'string', label: 'Display URL', description: 'Clean domain or install line displayed below the CTA.',
        maxLength: 80, group: 'content', default: 'framino.dev',
      },
    },
    examples: [
      { aspectRatio: '16:9', duration: 4, props: { eyebrow: 'START FREE', title: 'Get started with Framino', subtitle: 'Five free components, local Studio, and 1080p export.', action: 'Explore the toolkit', url: 'framino.dev/launch' } },
      { aspectRatio: '9:16', duration: 4, props: { eyebrow: 'TRY TODAY', title: 'Ship your launch film.', action: 'Download Free', url: 'framino.dev', background: '#0E1110', accentColor: '#8BA58E' } },
    ],
  }),

  defineComponent({
    id: 'pricing-tier-reveal',
    category: 'cta',
    access: 'paid',
    duration: 5,
    description: 'Minimal two-tier offer comparison highlighting perpetual one-time pricing with crisp feature rows.',
    schema: {
      ...baseFields({ title: 'Simple, one-time pricing.', subtitle: 'Start free locally. Upgrade once when you need the full kit.', background: '#F5F7F1', accentColor: '#64836D' }),
      eyebrow: {
        type: 'string', label: 'Eyebrow', description: 'Section header label.',
        maxLength: 40, group: 'content', default: 'PRICING',
      },
      tiers: {
        type: 'items', label: 'Pricing Tiers', description: 'Two concise tier cards for side-by-side comparison.',
        minItems: 2, maxItems: 2, group: 'content',
        itemSchema: {
          name: { type: 'string', maxLength: 32, default: 'Tier' },
          price: { type: 'string', maxLength: 16, default: '$0' },
          cadence: { type: 'string', maxLength: 24, default: 'forever' },
          summary: { type: 'string', maxLength: 72, default: 'Core components and local Studio.' },
          highlight: { type: 'boolean', default: false },
          bullet1: { type: 'string', maxLength: 48, default: 'Included item one' },
          bullet2: { type: 'string', maxLength: 48, default: 'Included item two' },
          bullet3: { type: 'string', maxLength: 48, default: 'Included item three' },
        },
        default: [
          { name: 'Free Tier', price: '$0', cadence: 'open source', summary: 'Try native motion workflows locally.', highlight: false, bullet1: '5 free motion components', bullet2: '1 full SaaS launch template', bullet3: 'Native Studio & 1080p export' },
          { name: 'Launch Kit', price: '$29', cadence: 'one-time', summary: 'The complete commercial motion toolkit.', highlight: true, bullet1: 'All 30 original motion components', bullet2: '5 full commercial templates', bullet3: 'Perpetual offline use rights' },
        ],
      },
    },
    examples: [
      { aspectRatio: '16:9', duration: 5, props: { eyebrow: 'TRANSPARENT OFFER', title: 'Own your toolkit.' } },
      { aspectRatio: '9:16', duration: 5, props: { eyebrow: 'LAUNCH OFFER', title: 'Start free. Upgrade once.', background: '#0E1110', accentColor: '#8BA58E' } },
    ],
  }),

  defineComponent({
    id: 'qr-download-outro',
    category: 'cta',
    access: 'paid',
    duration: 4.5,
    description: 'Clean end-card with a deterministic scannable SVG QR matrix, display URL, and CLI install pill.',
    schema: {
      ...baseFields({ title: 'Try it in minutes.', subtitle: 'Scan to open the docs or run locally right away.', background: '#0E1110', accentColor: '#8BA58E' }),
      url: {
        type: 'string', label: 'Target URL', description: 'URL encoded deterministically into the scannable QR code.',
        minLength: 4, maxLength: 64, group: 'content', default: 'https://framino.dev/launch',
      },
      command: {
        type: 'string', label: 'Install Command', description: 'Optional monospace command pill shown beside the QR.',
        maxLength: 64, group: 'content', default: 'npx openfilm open ./launch',
      },
      badge: {
        type: 'string', label: 'Badge', description: 'Top kicker pill.',
        maxLength: 36, group: 'content', default: 'GET STARTED',
      },
    },
    examples: [
      { aspectRatio: '16:9', duration: 4.5, props: { title: 'Launch your next release.', url: 'https://framino.dev/launch', command: 'npx openfilm open ./my-launch' } },
      { aspectRatio: '9:16', duration: 4.5, props: { title: 'Scan to explore.', url: 'https://framino.dev', command: 'framino.dev/launch', background: '#F5F7F1', accentColor: '#34483A' } },
    ],
  }),
]);

export const TEMPLATE_CATALOG = Object.freeze([
  Object.freeze({
    id: 'saas-product-launch',
    name: 'SaaS Product Launch',
    version: KIT_VERSION,
    schemaVersion: SCHEMA_VERSION,
    access: 'free',
    duration: 30,
    aspectRatios: ASPECT_RATIOS,
    sceneCount: 6,
    overlayCount: 0,
    description: 'Six-act 30-second SaaS product launch film built entirely with the five free motion components.',
    componentIds: Object.freeze(['brand-reveal', 'title-reveal', 'product-browser-reveal', 'metric-count', 'cta-card']),
  }),
  Object.freeze({
    id: 'website-showcase',
    name: 'Website Showcase',
    version: KIT_VERSION,
    schemaVersion: SCHEMA_VERSION,
    access: 'paid',
    duration: 34,
    aspectRatios: ASPECT_RATIOS,
    sceneCount: 7,
    overlayCount: 1,
    description: 'High-craft web product & landing page walkthrough with browser reveal, focal zoom, bento capabilities, before/after comparison, ecosystem strip, and curtain transition.',
    componentIds: Object.freeze(['product-badge-lockup', 'curtain-wipe', 'product-browser-reveal', 'ui-spotlight-zoom', 'feature-card-grid', 'before-after-split', 'logo-wall-marquee', 'cta-card']),
  }),
  Object.freeze({
    id: 'feature-announcement',
    name: 'Feature Announcement',
    version: KIT_VERSION,
    schemaVersion: SCHEMA_VERSION,
    access: 'paid',
    duration: 28,
    aspectRatios: ASPECT_RATIOS,
    sceneCount: 6,
    overlayCount: 1,
    description: 'Punchy release drop film featuring kinetic typography, interactive command palette, staged code reveal, benchmark bars, live notifications, and typographic bridge.',
    componentIds: Object.freeze(['kinetic-statement', 'kinetic-title-bridge', 'command-palette-demo', 'code-snippet-reveal', 'bar-chart-race', 'notification-toast-stack', 'cta-card']),
  }),
  Object.freeze({
    id: 'app-introduction',
    name: 'App Introduction',
    version: KIT_VERSION,
    schemaVersion: SCHEMA_VERSION,
    access: 'paid',
    duration: 32,
    aspectRatios: ASPECT_RATIOS,
    sceneCount: 7,
    overlayCount: 1,
    description: 'Cross-platform mobile app launch story with iris aperture transition, three-beat stack, hardware phone frame, live notifications, KPI strip, pull-quote, and scannable QR outro.',
    componentIds: Object.freeze(['brand-reveal', 'iris-aperture', 'feature-headline-stack', 'mobile-device-showcase', 'notification-toast-stack', 'kpi-bento-grid', 'editorial-quote', 'qr-download-outro']),
  }),
  Object.freeze({
    id: 'brand-launch-film',
    name: 'Brand Launch Film',
    version: KIT_VERSION,
    schemaVersion: SCHEMA_VERSION,
    access: 'paid',
    duration: 36,
    aspectRatios: ASPECT_RATIOS,
    sceneCount: 8,
    overlayCount: 1,
    description: 'Keynote-grade brand anthem opening with a manifesto poster, chapter slate, Swiss split thesis, shutter transition, trend curve, radial breakdown, flagship browser, pricing reveal, and CTA.',
    componentIds: Object.freeze(['brand-manifesto', 'chapter-opener', 'split-headline', 'shutter-blinds', 'line-trend-chart', 'donut-breakdown', 'product-browser-reveal', 'pricing-tier-reveal', 'cta-card']),
  }),
]);

export const CATEGORY_COUNTS = Object.freeze(
  COMPONENT_CATALOG.reduce((acc, item) => {
    acc[item.category] = (acc[item.category] ?? 0) + 1;
    return acc;
  }, {}),
);

export function getComponentMeta(id) {
  const found = COMPONENT_CATALOG.find((item) => item.id === id);
  if (!found) throw new Error('Unknown motion component: ' + id);
  return found;
}

export function getTemplateMeta(id) {
  const found = TEMPLATE_CATALOG.find((item) => item.id === id);
  if (!found) throw new Error('Unknown launch template: ' + id);
  return found;
}

export function listCatalog({ category, access } = {}) {
  return COMPONENT_CATALOG.filter((item) => {
    if (category && item.category !== category) return false;
    if (access && item.access !== access) return false;
    return true;
  });
}
