// @ts-check
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

export const ALLOWED_EVENTS = Object.freeze([
  'page_view',
  'utm_landing',
  'video_play',
  'skill_preview',
  'free_install_copy',
  'pricing_view',
  'checkout_start',
  'checkout_complete',
  'account_download',
  'launch_asset_copy',
]);

export const PUBLIC_EVENTS = Object.freeze(ALLOWED_EVENTS.filter((event) => event !== 'checkout_complete'));

/**
 * @typedef {object} UtmParams
 * @property {string} [utm_source]
 * @property {string} [utm_medium]
 * @property {string} [utm_campaign]
 * @property {string} [utm_content]
 * @property {string} [utm_term]
 * @property {string} [ref]
 *
 * @typedef {object} FunnelEvent
 * @property {string} id
 * @property {string} at
 * @property {string} event
 * @property {string} path
 * @property {string} sessionId
 * @property {string} label
 * @property {UtmParams} utm
 *
 * @typedef {object} AnalyticsState
 * @property {number} schemaVersion
 * @property {Record<string, number>} counts
 * @property {Record<string, number>} byPath
 * @property {Record<string, number>} byUtmSource
 * @property {Record<string, number>} byUtmCampaign
 * @property {FunnelEvent[]} recent
 */

/** @param {unknown} value @param {number} [maxLen] */
function cleanToken(value, maxLen = 80) {
  if (typeof value !== 'string') return '';
  const cleaned = value.trim().replace(/[^\w./:?&=-]/g, '').slice(0, maxLen);
  return cleaned === '__proto__' || cleaned === 'constructor' || cleaned === 'prototype' ? '' : cleaned;
}

/** @param {unknown} value */
function plainCounters(value) {
  /** @type {Record<string, number>} */
  const out = Object.create(null);
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const [key, count] of Object.entries(value)) {
    const safeKey = cleanToken(key, 120);
    if (safeKey && Number.isInteger(count) && count >= 0) out[safeKey] = count;
  }
  return out;
}

/** @param {URLSearchParams | Record<string, string | undefined>} source @returns {UtmParams} */
export function extractUtmParams(source) {
  /** @param {string} key */
  const read = (key) => {
    if (source instanceof URLSearchParams) return source.get(key) ?? '';
    return source[key] ?? '';
  };
  /** @type {UtmParams} */
  const utm = {};
  for (const key of /** @type {const} */ (['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'ref'])) {
    const val = cleanToken(read(key), 64);
    if (val) utm[key] = val;
  }
  return utm;
}

/** @returns {AnalyticsState} */
function emptyAnalyticsState() {
  return {
    schemaVersion: 1,
    counts: Object.create(null),
    byPath: Object.create(null),
    byUtmSource: Object.create(null),
    byUtmCampaign: Object.create(null),
    recent: [],
  };
}

/**
 * Privacy-first, zero-PII first-party product analytics and UTM funnel tracker.
 * Tracks aggregate counts and anonymous session funnel steps without storing IPs or personal data.
 */
export class FunnelAnalytics {
  /** @param {{ dataDir?: string, memoryOnly?: boolean }} [options] */
  constructor(options = {}) {
    this.memoryOnly = options.memoryOnly === true;
    this.dataDir = options.dataDir ?? '';
    this.filePath = this.memoryOnly || !this.dataDir ? '' : join(this.dataDir, 'funnel-analytics.json');
    /** @type {AnalyticsState} */
    this.state = this.#load();
  }

  /** @returns {AnalyticsState} */
  #load() {
    if (this.memoryOnly || !this.filePath || !existsSync(this.filePath)) {
      return emptyAnalyticsState();
    }
    try {
      const parsed = JSON.parse(readFileSync(this.filePath, 'utf8'));
      const base = emptyAnalyticsState();
      return {
        ...base,
        ...parsed,
        counts: plainCounters(parsed.counts),
        byPath: plainCounters(parsed.byPath),
        byUtmSource: plainCounters(parsed.byUtmSource),
        byUtmCampaign: plainCounters(parsed.byUtmCampaign),
        recent: Array.isArray(parsed.recent) ? parsed.recent : [],
      };
    } catch {
      return emptyAnalyticsState();
    }
  }

  #persist() {
    if (this.memoryOnly || !this.filePath) return;
    mkdirSync(this.dataDir, { recursive: true });
    const tmp = `${this.filePath}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.state, null, 2) + '\n', { mode: 0o600 });
    renameSync(tmp, this.filePath);
  }

  /**
   * Record a validated funnel event.
   * @param {{ event: string, path?: string, sessionId?: string, label?: string, utm?: Record<string, string | undefined>, trusted?: boolean }} input
   */
  track(input) {
    const event = cleanToken(input.event, 40);
    const accepted = input.trusted ? ALLOWED_EVENTS : PUBLIC_EVENTS;
    if (!accepted.includes(/** @type {any} */ (event))) {
      throw new TypeError(`Unsupported analytics event: ${event}`);
    }
    const rawPath = typeof input.path === 'string' ? input.path.trim() : '/';
    const safePath = rawPath.startsWith('/') ? rawPath.split('?')[0].slice(0, 120) : '/';
    const sessionId = cleanToken(input.sessionId ?? '', 48) || `anon_${randomBytes(6).toString('hex')}`;
    const label = cleanToken(input.label ?? '', 80);
    const utm = extractUtmParams(input.utm ?? {});

    /** @type {FunnelEvent} */
    const entry = {
      id: `evt_${randomBytes(6).toString('hex')}`,
      at: new Date().toISOString(),
      event,
      path: safePath,
      sessionId,
      label,
      utm,
    };

    this.state.counts[event] = (this.state.counts[event] ?? 0) + 1;
    if (event === 'page_view') {
      this.state.byPath[safePath] = (this.state.byPath[safePath] ?? 0) + 1;
    }
    if (utm.utm_source) {
      this.state.byUtmSource[utm.utm_source] = (this.state.byUtmSource[utm.utm_source] ?? 0) + 1;
    }
    if (utm.utm_campaign) {
      this.state.byUtmCampaign[utm.utm_campaign] = (this.state.byUtmCampaign[utm.utm_campaign] ?? 0) + 1;
    }
    this.state.recent.push(entry);
    if (this.state.recent.length > 500) {
      this.state.recent.splice(0, this.state.recent.length - 500);
    }
    this.#persist();
    return entry;
  }

  getSummary() {
    const c = this.state.counts;
    const visitors = c.page_view ?? 0;
    const freeInstallIntent = c.free_install_copy ?? 0;
    const pricingViews = c.pricing_view ?? 0;
    const checkoutStarts = c.checkout_start ?? 0;
    const checkoutCompletes = c.checkout_complete ?? 0;
    const downloads = c.account_download ?? 0;
    /** @param {number} num @param {number} den */
    const rate = (num, den) => (den > 0 ? Number(((num / den) * 100).toFixed(1)) : 0);

    return {
      totalEvents: Object.values(c).reduce((acc, n) => acc + n, 0),
      counts: { ...c },
      funnels: {
        freeInstall: {
          pageViews: visitors,
          installCommandCopies: freeInstallIntent,
          conversionPct: rate(freeInstallIntent, visitors),
        },
        launchKitPurchase: {
          pricingViews,
          checkoutStarts,
          checkoutCompletes,
          privateDownloads: downloads,
          pricingToCheckoutPct: rate(checkoutStarts, pricingViews),
          checkoutToPaidPct: rate(checkoutCompletes, checkoutStarts),
        },
      },
      byPath: { ...this.state.byPath },
      utm: {
        bySource: { ...this.state.byUtmSource },
        byCampaign: { ...this.state.byUtmCampaign },
      },
      recentCount: this.state.recent.length,
    };
  }
}
