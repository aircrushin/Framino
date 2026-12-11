// @ts-check
/**
 * Commercial SKU catalog for Framino 2.0 (Issue #6).
 * Scope strictly ships Free ($0) and Launch Kit ($29 one-time).
 * Deferred products remain explicitly marked non-purchasable.
 */

/**
 * @typedef {object} ProductSku
 * @property {string} id
 * @property {string} name
 * @property {string} tagline
 * @property {number} priceCents
 * @property {'usd'} currency
 * @property {'free' | 'one_time' | 'deferred'} billingType
 * @property {boolean} purchasable
 * @property {string} currentVersion
 * @property {boolean} offlinePerpetual
 * @property {string[]} highlights
 * @property {string} rightsSummary
 */

/** @type {Readonly<Record<string, ProductSku>>} */
export const PRODUCTS = Object.freeze({
  free: Object.freeze({
    id: 'free',
    name: 'Framino Free',
    tagline: 'Open-source local video creation toolkit for Codex and Claude Code.',
    priceCents: 0,
    currency: 'usd',
    billingType: 'free',
    purchasable: false,
    currentVersion: '0.1.0',
    offlinePerpetual: true,
    highlights: [
      '5 native editable motion components (v0.1.0)',
      '1 complete 30-second six-scene launch template (16:9 and 9:16)',
      'Framino Studio desktop and browser editor plus local 1080p MP4 render',
      'BYOK video generation workflow with approval-gated task ledger',
      'MIT licensed core runtime, no account required',
    ],
    rightsSummary: 'MIT licensed open-source core. Runs completely offline on your machine.',
  }),
  'launch-kit': Object.freeze({
    id: 'launch-kit',
    name: 'Framino Launch Kit',
    tagline: 'Repeatable launch film production kit for founders and independent developers.',
    priceCents: 2900,
    currency: 'usd',
    billingType: 'one_time',
    purchasable: true,
    currentVersion: '1.0.0',
    offlinePerpetual: true,
    highlights: [
      '30 original editable motion components across 6 production categories',
      '5 complete launch video templates in 16:9 and 9:16',
      'Private versioned Skills package with SHA-256 checksum verification',
      'Signed Ed25519 offline license certificate for your purchased version',
      'Commercial output rights for client and product launch films',
    ],
    rightsSummary: 'One-time purchase. Perpetual offline use of the version you purchase, with zero runtime phone-home.',
  }),
});

export const DEFERRED_ROADMAP = Object.freeze([
  {
    id: 'creator-kit',
    name: 'Creator Kit',
    plannedPrice: '$39 one-time (planned)',
    status: 'deferred',
    note: 'Deferred until Launch Kit release gates and first paying users are verified.',
  },
  {
    id: 'ads-kit',
    name: 'Ads Kit',
    plannedPrice: '$49 one-time (planned)',
    status: 'deferred',
    note: 'Deferred. Focus remains on founder product launch workflows first.',
  },
  {
    id: 'all-access',
    name: 'All Access',
    plannedPrice: '$79/year (planned)',
    status: 'deferred',
    note: 'Deferred. Not an active offer.',
  },
  {
    id: 'credits-and-cloud',
    name: 'AI Credits Gateway & Cloud Render',
    plannedPrice: 'Deferred',
    status: 'deferred',
    note: 'Framino remains local-first and BYOK. Cloud rendering and third-party marketplace are out of scope for 2.0.',
  },
]);

/** @param {string} skuId */
export function getPurchasableSku(skuId) {
  const sku = PRODUCTS[skuId];
  if (!sku || !sku.purchasable) return null;
  return sku;
}

/** @param {number} cents */
export function formatUsd(cents) {
  const dollars = cents / 100;
  return Number.isInteger(dollars) ? `$${dollars}` : `$${dollars.toFixed(2)}`;
}
