// @ts-check
import { describeComponentProps, getFullComponentCatalog, getMotionProtocol } from './protocol-consumer.mjs';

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
 * @property {Record<string, any>} defaultProps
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
      if (part === 'kpi') return 'KPI';
      if (part === 'qr') return 'QR';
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
 * Build the unified Skills & Motion Component catalog directly from the canonical
 * `skills/framino-launch/catalog.mjs` metadata contract (5 free live + 25 paid private-release).
 * Contains zero paid rendering source code.
 * @returns {CatalogEntry[]}
 */
export function getAllCatalogEntries() {
  const protocol = getMotionProtocol();
  const liveIds = new Set(protocol.components.map((/** @type {{ id: string }} */ c) => c.id));
  const fullCatalog = getFullComponentCatalog();
  /** @type {CatalogEntry[]} */
  const entries = [];

  for (const def of fullCatalog) {
    const isLiveFree = def.access === 'free' && liveIds.has(def.id);
    const categoryLabel = /** @type {Record<string, string>} */ (CATEGORY_LABELS)[def.category] ?? def.category;
    const idWords = def.id.split('-').filter((w) => w.length > 1);
    entries.push({
      slug: def.id,
      name: toTitle(def.id),
      category: def.category,
      categoryLabel,
      access: def.access,
      availability: isLiveFree ? 'live' : 'private-release',
      sku: def.access === 'paid' ? 'launch-kit' : 'free',
      version: isLiveFree ? def.version : '1.0.0',
      duration: def.duration,
      aspectRatios: def.aspectRatios,
      engine: def.engine,
      editable: def.editable,
      description: def.description,
      summary: def.description,
      tags: [def.category, def.access, isLiveFree ? 'native-motion' : 'launch-kit', ...def.aspectRatios, ...idWords],
      propSpecs: describeComponentProps(def),
      defaultProps: { ...def.props },
      installCommand: isLiveFree
        ? 'node skills/framino-launch/launch.mjs create ./my-launch --product "Your Product" --ratio 16:9'
        : 'openfilm skill add ./framino-launch-kit-1.0.0',
      previewCommand: isLiveFree
        ? `node skills/framino-launch/launch.mjs preview ${def.id}`
        : `Included in private Launch Kit archive (v1.0.0): component "${def.id}"`,
      agentPromptExample: isLiveFree
        ? `Create a ${def.duration}s ${def.aspectRatios[0]} Framino scene using component "${def.id}" (v${def.version}) with my brand color #64836D and open it in Studio.`
        : `Using the installed Framino Launch Kit (v1.0.0), add a ${def.duration}s "${def.id}" scene to film.html in 16:9 and verify frames with openfilm look.`,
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
