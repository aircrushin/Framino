// @ts-check
/**
 * Internationalization (i18n) runtime for @framino/web.
 * Supports: English ('en', default), Simplified Chinese ('zh-CN'), Japanese ('ja').
 *
 * Locale resolution priority:
 *  1. Query string `?lang=...` (accepts aliases like zh -> zh-CN, jp -> ja; invalid falls through)
 *  2. Persistent cookie `framino_lang`
 *  3. HTTP `Accept-Language` header (weighted q-value negotiation)
 *  4. Default fallback `'en'`
 */

import { MESSAGES_EN } from './messages-en.mjs';
import { MESSAGES_ZH_CN } from './messages-zh-CN.mjs';
import { MESSAGES_JA } from './messages-ja.mjs';
import {
  CATEGORY_COPY,
  COMPONENT_COPY,
  localizePropConstraints,
  localizePropDescription,
  SKILL_PACKAGE_COPY,
  TEMPLATE_COPY,
} from './catalog-copy.mjs';
import { SHOWCASE_COPY } from './showcase-copy.mjs';

/**
 * @typedef {'en' | 'zh-CN' | 'ja'} Locale
 * @typedef {typeof MESSAGES_EN} Messages
 */

/** @type {readonly Locale[]} */
export const SUPPORTED_LOCALES = Object.freeze(['en', 'zh-CN', 'ja']);

/** @type {Locale} */
export const DEFAULT_LOCALE = 'en';

export const LANG_COOKIE_NAME = 'framino_lang';
export const LANG_COOKIE_MAX_AGE = 31536000; // 1 year

/** @type {Readonly<Record<Locale, { short: string, label: string, ogLocale: string }>>} */
export const LOCALE_META = Object.freeze({
  en: { short: 'EN', label: 'English', ogLocale: 'en_US' },
  'zh-CN': { short: '中文', label: '简体中文', ogLocale: 'zh_CN' },
  ja: { short: '日本語', label: '日本語', ogLocale: 'ja_JP' },
});

/** @type {Readonly<Record<Locale, Messages>>} */
export const ALL_MESSAGES = Object.freeze({
  en: MESSAGES_EN,
  'zh-CN': /** @type {Messages} */ (/** @type {unknown} */ (MESSAGES_ZH_CN)),
  ja: /** @type {Messages} */ (/** @type {unknown} */ (MESSAGES_JA)),
});

/**
 * Normalize a locale code or alias into a supported canonical locale, or return null if unsupported.
 * Accepts standard BCP-47 tags and common aliases (`zh`, `zh-hans`, `cn`, `jp`, `ja-jp`, `en-us`).
 * @param {string | null | undefined} raw
 * @returns {Locale | null}
 */
export function normalizeLocale(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/_/g, '-').toLowerCase();
  if (!cleaned) return null;
  if (cleaned === 'en' || cleaned.startsWith('en-')) return 'en';
  if (cleaned === 'zh' || cleaned === 'cn' || cleaned.startsWith('zh-')) return 'zh-CN';
  if (cleaned === 'ja' || cleaned === 'jp' || cleaned.startsWith('ja-')) return 'ja';
  return null;
}

/**
 * Safely parse a Cookie header without throwing on malformed percent-encoding.
 * @param {string | string[] | undefined} header
 * @returns {Record<string, string>}
 */
function parseCookieMap(header) {
  /** @type {Record<string, string>} */
  const out = {};
  const raw = Array.isArray(header) ? header.join('; ') : header;
  if (!raw) return out;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

/**
 * Negotiate a supported locale from an HTTP `Accept-Language` header, honoring quality weights (`q=`).
 * @param {string | string[] | undefined} header
 * @returns {Locale | null}
 */
export function parseAcceptLanguage(header) {
  const raw = Array.isArray(header) ? header.join(',') : header;
  if (!raw || !raw.trim()) return null;

  /** @type {Array<{ tag: string, q: number, order: number }>} */
  const candidates = [];
  const parts = raw.split(',');
  for (let i = 0; i < parts.length; i += 1) {
    const segment = parts[i].trim();
    if (!segment) continue;
    const [rawTag, ...params] = segment.split(';');
    const tag = (rawTag ?? '').trim();
    if (!tag || tag === '*') continue;
    let q = 1;
    for (const param of params) {
      const m = /^q\s*=\s*([0-9]+(?:\.[0-9]+)?)$/i.exec(param.trim());
      if (m) {
        const parsed = Number(m[1]);
        if (Number.isFinite(parsed)) q = Math.max(0, Math.min(1, parsed));
      }
    }
    if (q <= 0) continue;
    candidates.push({ tag, q, order: i });
  }

  candidates.sort((a, b) => (b.q !== a.q ? b.q - a.q : a.order - b.order));
  for (const item of candidates) {
    const matched = normalizeLocale(item.tag);
    if (matched) return matched;
  }
  return null;
}

/**
 * Resolve the effective locale for an incoming HTTP request.
 * Priority: `?lang=` -> `framino_lang` cookie -> `Accept-Language` -> `'en'`.
 * @param {{ headers: Record<string, string | string[] | undefined> }} req
 * @param {URL} url
 * @returns {{ locale: Locale, source: 'query' | 'cookie' | 'header' | 'default', shouldSetCookie: boolean }}
 */
export function resolveRequestLocale(req, url) {
  const queryLang = url.searchParams.get('lang');
  const fromQuery = normalizeLocale(queryLang);
  if (fromQuery) {
    return { locale: fromQuery, source: 'query', shouldSetCookie: true };
  }

  const cookies = parseCookieMap(req.headers?.cookie);
  const fromCookie = normalizeLocale(cookies[LANG_COOKIE_NAME]);
  if (fromCookie) {
    return { locale: fromCookie, source: 'cookie', shouldSetCookie: false };
  }

  const fromHeader = parseAcceptLanguage(req.headers?.['accept-language']);
  if (fromHeader) {
    return { locale: fromHeader, source: 'header', shouldSetCookie: false };
  }

  return { locale: DEFAULT_LOCALE, source: 'default', shouldSetCookie: false };
}

/**
 * Build the persistent `Set-Cookie` header value for the chosen locale.
 * Readable by client JS (non-HttpOnly) so client switcher stays synced.
 * @param {Locale} locale
 * @param {{ secure?: boolean }} [opts]
 */
export function buildLocaleCookie(locale, opts = {}) {
  const secure = opts.secure ? '; Secure' : '';
  return `${LANG_COOKIE_NAME}=${encodeURIComponent(locale)}; Path=/; SameSite=Lax; Max-Age=${LANG_COOKIE_MAX_AGE}${secure}`;
}

/**
 * Build a relative URL for switching to `targetLocale` while preserving current path and all other query params.
 * @param {string} currentPath
 * @param {URLSearchParams | null | undefined} searchParams
 * @param {Locale} targetLocale
 */
export function buildLocaleUrl(currentPath, searchParams, targetLocale) {
  const cleanPath = currentPath.startsWith('/') ? currentPath : `/${currentPath}`;
  const next = new URLSearchParams();
  if (searchParams) {
    for (const [key, value] of searchParams.entries()) {
      if (key === 'lang') continue;
      next.append(key, value);
    }
  }
  next.set('lang', targetLocale);
  const qs = next.toString();
  return qs ? `${cleanPath}?${qs}` : cleanPath;
}

/**
 * Interpolate `{key}` placeholders in a localized string template.
 * @param {string} template
 * @param {Record<string, string | number>} [params]
 */
export function fmt(template, params) {
  if (!params) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, key) =>
    Object.hasOwn(params, key) ? String(params[key]) : `{${key}}`
  );
}

/**
 * Get the message dictionary for a locale (defaults cleanly to English).
 * @param {Locale} [locale]
 * @returns {Messages}
 */
export function getMessages(locale = DEFAULT_LOCALE) {
  return ALL_MESSAGES[locale] ?? MESSAGES_EN;
}

/**
 * Get the localized category label.
 * @param {string} category
 * @param {Locale} [locale]
 */
export function getCategoryLabel(category, locale = DEFAULT_LOCALE) {
  return CATEGORY_COPY[category]?.[locale] ?? CATEGORY_COPY[category]?.en ?? category;
}

/**
 * Get localized skill package copy.
 * @param {string} packageId
 * @param {Locale} [locale]
 */
export function getSkillPackageCopy(packageId, locale = DEFAULT_LOCALE) {
  const entry = SKILL_PACKAGE_COPY[packageId];
  return entry?.[locale] ?? entry?.en ?? null;
}

/**
 * Get localized title & description for a motion component slug.
 * @param {string} slug
 * @param {Locale} [locale]
 */
export function getComponentCopy(slug, locale = DEFAULT_LOCALE) {
  const entry = COMPONENT_COPY[slug];
  return entry?.[locale] ?? entry?.en ?? null;
}

/**
 * Get localized title & description for a template ID.
 * @param {string} templateId
 * @param {Locale} [locale]
 */
export function getTemplateCopy(templateId, locale = DEFAULT_LOCALE) {
  const entry = TEMPLATE_COPY[templateId];
  return entry?.[locale] ?? entry?.en ?? null;
}

/**
 * Get localized copy for a showcase slot ID.
 * @param {string} showcaseId
 * @param {Locale} [locale]
 */
export function getShowcaseCopy(showcaseId, locale = DEFAULT_LOCALE) {
  const entry = SHOWCASE_COPY[showcaseId];
  return entry?.[locale] ?? entry?.en ?? null;
}

export {
  CATEGORY_COPY,
  COMPONENT_COPY,
  localizePropConstraints,
  localizePropDescription,
  SHOWCASE_COPY,
  SKILL_PACKAGE_COPY,
  TEMPLATE_COPY,
};
