// @ts-check
import { describeComponentProps, getMotionProtocol } from './protocol-consumer.mjs';

/**
 * @typedef {import('./protocol-consumer.mjs').ComponentPropSpec} ComponentPropSpec
 * @typedef {import('./protocol-consumer.mjs').MotionTemplateDefinition} MotionTemplateDefinition
 *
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
 * @property {boolean} overlayCapable
 * @property {string} description
 * @property {string} summary
 * @property {string[]} tags
 * @property {ComponentPropSpec[]} propSpecs
 * @property {Record<string, any>} defaultProps
 * @property {string} coverPath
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

const ACRONYMS = Object.freeze({
  cta: 'CTA',
  ui: 'UI',
  cli: 'CLI',
  api: 'API',
  kpi: 'KPI',
  qr: 'QR',
});

/** @param {string} id */
function toTitle(id) {
  return id
    .split('-')
    .map((part) => {
      const acronym = /** @type {Record<string, string>} */ (ACRONYMS)[part];
      if (acronym) return acronym;
      return part.charAt(0).toUpperCase() + part.slice(1);
    })
    .join(' ');
}

export const SKILL_PACKAGES = Object.freeze([
  {
    id: 'framino-launch',
    name: 'Framino Launch Preview Skill',
    access: 'free',
    priceCents: 0,
    version: '0.2.0',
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
    installCommand: 'tar -xzf framino-launch-kit-1.0.0.tar.gz -C <empty-dir> && node skills/framino-launch/install-kit.mjs <empty-dir>/framino-launch-kit-1.0.0 --public-key <trusted-issuer.pem>',
    localPath: 'private://launch-kit/1.0.0',
    summary: 'Complete $29 one-time founder launch toolkit: 30 motion components across 6 categories, 5 complete launch templates, commercial output rights, and perpetual offline rights for your purchased version.',
  },
]);

/**
 * Build the unified Skills & Motion Component catalog directly from the authoritative
 * public catalog contract (`skills/framino-launch/catalog.mjs`, consumed read-only via
 * `skills/framino-launch/motion.mjs`). Paid component source code never enters this repo.
 * @returns {CatalogEntry[]}
 */
export function getAllCatalogEntries() {
  const protocol = getMotionProtocol();
  const liveIds = new Set(protocol.components.map((def) => def.id));
  /** @type {CatalogEntry[]} */
  const entries = [];

  for (const def of protocol.catalog) {
    const isLive = def.access === 'free' && liveIds.has(def.id);
    const categoryLabel = /** @type {Record<string, string>} */ (CATEGORY_LABELS)[def.category] ?? def.category;
    const overlayCapable = Boolean(def.composable?.overlay);
    const slugTokens = def.id.split('-').filter((/** @type {string} */ tok) => tok.length > 1);
    const rawTags = [
      def.category,
      def.access,
      'native-motion',
      ...(def.access === 'paid' ? ['launch-kit'] : []),
      ...(overlayCapable ? ['overlay'] : []),
      ...def.aspectRatios,
      ...slugTokens,
    ];
    const tags = [...new Set(rawTags)];

    entries.push({
      slug: def.id,
      name: toTitle(def.id),
      category: def.category,
      categoryLabel,
      access: def.access,
      availability: isLive ? 'live' : 'private-release',
      sku: def.access === 'paid' ? 'launch-kit' : 'free',
      version: def.version,
      duration: def.duration,
      aspectRatios: def.aspectRatios,
      engine: def.engine,
      editable: def.editable,
      overlayCapable,
      description: def.description,
      summary: def.description,
      tags,
      propSpecs: describeComponentProps(def),
      defaultProps: { ...def.props },
      coverPath: getSkillCoverPath(def.id),
      installCommand: isLive
        ? 'node skills/framino-launch/launch.mjs create ./my-launch --product "Your Product" --ratio 16:9'
        : 'node skills/framino-launch/install-kit.mjs <extracted-dir>/framino-launch-kit-1.0.0 --public-key <trusted-issuer.pem>',
      previewCommand: isLive
        ? `node skills/framino-launch/launch.mjs preview ${def.id}`
        : `Included in verified private Launch Kit archive (v1.0.0): component "${def.id}"`,
      agentPromptExample: isLive
        ? `Create a ${def.duration}s ${def.aspectRatios[0]} Framino scene using component "${def.id}" (v${def.version}) with my brand color #64836D and open it in Studio.`
        : `Using the installed Framino Launch Kit (v1.0.0), add a ${def.duration}s "${def.id}" scene to film.html in ${def.aspectRatios[0]} and verify frames with openfilm look.`,
    });
  }

  return entries;
}

/**
 * Public URL path for a component's rendered 16:9 keyframe cover image.
 * @param {string} slug
 */
export function getSkillCoverPath(slug) {
  return `/media/skill-covers/${encodeURIComponent(slug)}.webp`;
}

/**
 * Public URL path for a launch template's rendered 16:9 storyboard cover image.
 * @param {string} id
 */
export function getTemplateCoverPath(id) {
  return `/media/template-covers/${encodeURIComponent(id)}.webp`;
}

/**
 * Read-only list of all five authoritative Launch Kit video templates.
 * @returns {readonly MotionTemplateDefinition[]}
 */
export function getTemplateCatalogEntries() {
  return getMotionProtocol().templates;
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
