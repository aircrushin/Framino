// @ts-check
import { createReadStream, existsSync, statSync } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { extname, join, resolve, sep } from 'node:path';
import { randomBytes } from 'node:crypto';
import { APP_ROOT, loadConfig } from './config.mjs';
import { renderComponentPreview } from './catalog/protocol-consumer.mjs';
import { getCatalogEntry, getCatalogStats, queryCatalog, SKILL_PACKAGES } from './catalog/skills-catalog.mjs';
import { getShowcaseSummary } from './catalog/showcase.mjs';
import { DEFERRED_ROADMAP, PRODUCTS } from './commerce/catalog.mjs';
import {
  authenticateRequest,
  clearSessionCookie,
  createEmailChallenge,
  verifyEmailChallenge,
} from './commerce/auth.mjs';
import {
  ArtifactStorageError,
  createArtifactStorage,
} from './commerce/artifact-storage.mjs';
import {
  createSignedDownloadGrant,
  DistributionError,
  fulfillSignedDownload,
} from './commerce/distribution.mjs';
import { createEmailSender, EmailDeliveryError } from './commerce/email-adapter.mjs';
import { handlePaymentWebhook, startCheckout } from './commerce/entitlements.mjs';
import { PaymentError, signStripeWebhook } from './commerce/payment-adapter.mjs';
import { PostgresCommerceStore } from './commerce/postgres-store.mjs';
import { CommerceStore } from './commerce/store.mjs';
import { FunnelAnalytics } from './growth/analytics.mjs';
import { buildUtmUrl, LAUNCH_CHANNEL_ASSETS } from './growth/launch-kit-assets.mjs';
import { buildSeoMeta, renderOgCardSvg, renderRobotsTxt, renderSitemapXml } from './growth/seo.mjs';
import { buildLocaleCookie, getMessages, resolveRequestLocale } from './i18n/index.mjs';
import { esc, renderLayout } from './web/layout.mjs';
import { renderHomePage } from './web/pages/home.mjs';
import { renderSkillsPage } from './web/pages/skills.mjs';
import { renderSkillDetailPage } from './web/pages/skill-detail.mjs';
import { renderShowcasePage } from './web/pages/showcase.mjs';
import { renderPricingPage } from './web/pages/pricing.mjs';
import { renderDocsPage } from './web/pages/docs.mjs';
import { renderAccountPage, renderLaunchHubPage, renderTestCheckoutPage } from './web/pages/account-and-checkout.mjs';

/**
 * @typedef {import('node:http').IncomingMessage} IncomingMessage
 * @typedef {import('node:http').ServerResponse} ServerResponse
 * @typedef {import('./config.mjs').WebConfig} WebConfig
 */

const PUBLIC_DIR = resolve(APP_ROOT, 'public');
const MAX_BODY_BYTES = 256 * 1024;

/** @type {Readonly<Record<string, string>>} */
const MIME_TYPES = Object.freeze({
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.mp4': 'video/mp4',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
});

/** @param {ServerResponse} res @param {{ allowSameOriginFrame?: boolean, noStore?: boolean }} [opts] */
function applySecurityHeaders(res, opts = {}) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('X-Frame-Options', opts.allowSameOriginFrame ? 'SAMEORIGIN' : 'DENY');
  if (opts.noStore) {
    res.setHeader('Cache-Control', 'no-store, private');
  }
}

/** @param {ServerResponse} res @param {string} cookie */
function appendSetCookie(res, cookie) {
  const existing = res.getHeader('Set-Cookie');
  if (!existing) {
    res.setHeader('Set-Cookie', cookie);
    return;
  }
  const list = Array.isArray(existing) ? existing.map(String) : [String(existing)];
  res.setHeader('Set-Cookie', [...list, cookie]);
}

/** @param {ServerResponse} res @param {number} status @param {string} html @param {{ noStore?: boolean, csp?: string, allowSameOriginFrame?: boolean, varyLocale?: boolean, setCookie?: string | null }} [opts] */
function sendHtml(res, status, html, opts = {}) {
  applySecurityHeaders(res, { allowSameOriginFrame: opts.allowSameOriginFrame, noStore: opts.noStore });
  if (opts.varyLocale !== false) {
    res.setHeader('Vary', 'Accept-Language, Cookie');
    if (!opts.noStore) {
      res.setHeader('Cache-Control', 'private, no-cache');
    }
  }
  if (opts.setCookie) {
    appendSetCookie(res, opts.setCookie);
  }
  res.setHeader(
    'Content-Security-Policy',
    opts.csp ??
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self'; font-src 'self'; frame-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
  );
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(html);
}

/** @param {ServerResponse} res @param {number} status @param {unknown} payload @param {{ noStore?: boolean }} [opts] */
function sendJson(res, status, payload, opts = {}) {
  applySecurityHeaders(res, { noStore: opts.noStore ?? true });
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

/** @param {ServerResponse} res @param {number} status @param {string} contentType @param {string | Buffer} body @param {string} [cacheControl] */
function sendRaw(res, status, contentType, body, cacheControl) {
  applySecurityHeaders(res);
  if (cacheControl) res.setHeader('Cache-Control', cacheControl);
  res.statusCode = status;
  res.setHeader('Content-Type', contentType);
  res.end(body);
}

/** @param {IncomingMessage} req @returns {Promise<string>} */
async function readRawBody(req) {
  /** @type {Buffer[]} */
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      throw new PaymentError('Request payload exceeds limit.', 413, 'payload_too_large');
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** @param {IncomingMessage} req @returns {Promise<Record<string, any>>} */
async function readJsonBody(req) {
  const raw = await readRawBody(req);
  if (!raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new TypeError('JSON body must be an object.');
    }
    return /** @type {Record<string, any>} */ (parsed);
  } catch (err) {
    if (err instanceof PaymentError) throw err;
    throw new PaymentError('Invalid JSON request body.', 400, 'invalid_json');
  }
}

/**
 * Serve files from apps/web/public with path-traversal guards and HTTP byte-range support for MP4s.
 * @param {IncomingMessage} req
 * @param {ServerResponse} res
 * @param {string} pathname
 * @returns {boolean}
 */
function tryServeStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  if (pathname === '/' || pathname.startsWith('/api/') || pathname.startsWith('/.')) return false;

  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return false;
  }
  if (decoded.includes('\0') || decoded.includes('..')) return false;

  const rel = decoded.replace(/^\/+/, '');
  if (!rel || rel.split('/').some((seg) => seg.startsWith('.'))) return false;

  const filePath = resolve(PUBLIC_DIR, rel);
  if (!filePath.startsWith(PUBLIC_DIR + sep)) return false;
  if (!existsSync(filePath)) return false;
  const st = statSync(filePath);
  if (!st.isFile()) return false;

  const ext = extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
  const cacheControl = pathname.startsWith('/fonts/')
    ? 'public, max-age=31536000, immutable'
    : pathname.startsWith('/media/')
      ? 'public, max-age=86400'
      : 'public, max-age=300';

  applySecurityHeaders(res);
  res.setHeader('Content-Type', contentType);
  res.setHeader('Cache-Control', cacheControl);
  res.setHeader('Accept-Ranges', 'bytes');

  const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : '';
  if (rangeHeader && rangeHeader.startsWith('bytes=')) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
    if (!match) {
      res.statusCode = 416;
      res.setHeader('Content-Range', `bytes */${st.size}`);
      res.end();
      return true;
    }
    let start = match[1] ? Number(match[1]) : 0;
    let end = match[2] ? Math.min(Number(match[2]), st.size - 1) : st.size - 1;
    if (match[1] === '') {
      const suffix = Number(match[2]);
      if (!Number.isInteger(suffix) || suffix <= 0) {
        res.statusCode = 416;
        res.setHeader('Content-Range', `bytes */${st.size}`);
        res.end();
        return true;
      }
      start = Math.max(0, st.size - suffix);
      end = st.size - 1;
    }
    if (!Number.isInteger(start) || !Number.isInteger(end) || start > end || start >= st.size) {
      res.statusCode = 416;
      res.setHeader('Content-Range', `bytes */${st.size}`);
      res.end();
      return true;
    }
    const chunkSize = end - start + 1;
    res.statusCode = 206;
    res.setHeader('Content-Range', `bytes ${start}-${end}/${st.size}`);
    res.setHeader('Content-Length', String(chunkSize));
    if (req.method === 'HEAD') {
      res.end();
      return true;
    }
    pipeline(createReadStream(filePath, { start, end }), res).catch(() => {
      if (!res.headersSent) res.statusCode = 500;
      res.destroy();
    });
    return true;
  }

  res.statusCode = 200;
  res.setHeader('Content-Length', String(st.size));
  if (req.method === 'HEAD') {
    res.end();
    return true;
  }
  pipeline(createReadStream(filePath), res).catch(() => {
    if (!res.headersSent) res.statusCode = 500;
    res.destroy();
  });
  return true;
}

/** @param {WebConfig} config @param {string} pathname @param {string | null} signedInEmail @param {import('./i18n/index.mjs').Locale} locale @param {URLSearchParams} searchParams */
function renderNotFoundPage(config, pathname, signedInEmail, locale, searchParams) {
  const m = getMessages(locale);
  const seo = buildSeoMeta({
    publicUrl: config.publicUrl,
    path: pathname,
    locale,
    title: m.notFound.seoTitle,
    description: m.notFound.seoDescription,
    robots: 'noindex,nofollow',
    ogImageSlug: 'home',
  });
  const bodyHtml = `
  <section class="band not-found-band">
    <div class="container">
      <div class="surface-card not-found-card">
        <span class="pill pill-neutral mono">404</span>
        <h1>${esc(m.notFound.heading)}</h1>
        <p>${esc(m.notFound.leadPrefix)} <code>${esc(pathname)}</code>.</p>
        <div class="hero-actions">
          <a class="btn btn-primary" href="/">${esc(m.notFound.backHome)}</a>
          <a class="btn btn-secondary" href="/skills">${esc(m.notFound.browseSkills)}</a>
          <a class="btn btn-secondary" href="/docs">${esc(m.notFound.readDocs)}</a>
        </div>
      </div>
    </div>
  </section>`;
  return renderLayout({ config, seo, currentPath: pathname, bodyHtml, signedInEmail, locale, searchParams });
}

/** @param {string | string[] | undefined} value */
function headerValue(value) {
  const raw = Array.isArray(value) ? value[0] : value;
  return typeof raw === 'string' ? raw.trim() : '';
}

/** @param {string} value */
function normalizeIp(value) {
  const ip = value.trim().toLowerCase().replace(/%.*/, '');
  return ip.startsWith('::ffff:') ? ip.slice('::ffff:'.length) : ip;
}

/** @param {string} ip */
function ipv4ToInt(ip) {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  const nums = parts.map((part) => Number(part));
  if (nums.some((num) => !Number.isInteger(num) || num < 0 || num > 255)) return null;
  return (((nums[0] << 24) >>> 0) + (nums[1] << 16) + (nums[2] << 8) + nums[3]) >>> 0;
}

/** @param {string} ip @param {readonly string[]} trustedProxies */
function isTrustedProxy(ip, trustedProxies) {
  const normalized = normalizeIp(ip);
  for (const entry of trustedProxies) {
    const slash = entry.indexOf('/');
    if (slash === -1) {
      if (normalizeIp(entry) === normalized) return true;
      continue;
    }
    const base = ipv4ToInt(entry.slice(0, slash));
    const bits = Number(entry.slice(slash + 1));
    const value = ipv4ToInt(normalized);
    if (base == null || value == null || !Number.isInteger(bits) || bits < 0 || bits > 32) continue;
    const mask = bits === 0 ? 0 : ((0xffffffff << (32 - bits)) >>> 0);
    if ((value & mask) === (base & mask)) return true;
  }
  return false;
}

/**
 * Rate-limit key for sign-in requests. X-Forwarded-For is used only when the TCP peer is listed in
 * FRAMINO_TRUSTED_PROXIES. Otherwise every visitor behind one proxy would share that proxy's limit,
 * and a direct client could forge the header.
 * @param {IncomingMessage} req
 * @param {readonly string[]} trustedProxies
 */
function clientAddress(req, trustedProxies) {
  const peer = normalizeIp(req.socket?.remoteAddress ?? '');
  if (!peer || !isTrustedProxy(peer, trustedProxies)) return peer.slice(0, 64);
  const forwarded = headerValue(req.headers['x-forwarded-for'])
    .split(',')
    .map((part) => normalizeIp(part))
    .filter(Boolean);
  for (let index = forwarded.length - 1; index >= 0; index -= 1) {
    if (!isTrustedProxy(forwarded[index], trustedProxies)) return forwarded[index].slice(0, 64);
  }
  return peer.slice(0, 64);
}

const SAFE_HOST_RE = /^(?:[a-z0-9-]+(?:\.[a-z0-9-]+)*|\[[0-9a-f:]+\])(?::\d{1,5})?$/i;

/**
 * Resolve the public origin for a request. Explicit env configuration (FRAMINO_PUBLIC_URL,
 * VERCEL_PROJECT_PRODUCTION_URL, or VERCEL_URL) always wins; only when none is set do we fall
 * back to a validated Host header (e.g., local dev on localhost vs 127.0.0.1).
 * @param {IncomingMessage} req
 * @param {WebConfig} config
 */
function resolveRequestPublicUrl(req, config) {
  if (config.publicUrlConfigured) return config.publicUrl;
  const hostHeader = headerValue(req.headers.host);
  if (!hostHeader || !SAFE_HOST_RE.test(hostHeader)) return config.publicUrl;
  const peer = normalizeIp(req.socket?.remoteAddress ?? '');
  const forwardedProto = peer && isTrustedProxy(peer, config.trustedProxies)
    ? headerValue(req.headers['x-forwarded-proto']).split(',')[0]?.trim().toLowerCase()
    : '';
  const proto = forwardedProto === 'https' ? 'https' : 'http';
  return `${proto}://${hostHeader}`;
}

/** @param {string} value */
function safeDecode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

/** @param {string} slug */
function resolveOgMeta(slug) {
  if (slug === 'skills') {
    return {
      title: 'Skills & Motion Catalog',
      subtitle: '30 original OpenFilm components across 6 production categories. 5 live free today.',
      kicker: 'SKILLS CATALOG · v0.1 / v1.0',
    };
  }
  if (slug === 'showcase') {
    return {
      title: 'Verified Local Renders',
      subtitle: 'Real 1080p MP4 showcase films built with Codex, Claude Code, and Framino Studio.',
      kicker: '10-SLOT SHOWCASE LEDGER',
    };
  }
  if (slug === 'pricing') {
    return {
      title: 'Free & $29 Launch Kit',
      subtitle: 'One-time purchase. 30 components, 5 templates, commercial rights, perpetual offline use.',
      kicker: 'PRICING & OFFLINE RIGHTS',
    };
  }
  if (slug === 'docs') {
    return {
      title: 'Codex & Claude Code Docs',
      subtitle: 'Scaffold film.html locally, edit in Framino Studio, and render 1080p MP4 at $0 model spend.',
      kicker: 'AGENT SETUP GUIDE',
    };
  }
  if (slug.startsWith('skill-')) {
    const entry = getCatalogEntry(slug.slice('skill-'.length));
    if (entry) {
      return {
        title: entry.name,
        subtitle: entry.description,
        kicker: `${entry.categoryLabel.toUpperCase()} · ${entry.access === 'free' ? 'FREE LIVE' : 'LAUNCH KIT $29'}`,
      };
    }
  }
  return {
    title: 'From idea to film.',
    subtitle: 'Without the friction. Agent-native local video creation for Codex and Claude Code.',
    kicker: 'FRAMINO 2.0 · LAUNCH KIT',
  };
}

/**
 * Build the complete Framino 2.0 web, commerce, distribution, and growth HTTP handler.
 * @param {{
 *   config?: WebConfig,
 *   store?: import('./commerce/store.mjs').CommerceStoreAdapter,
 *   emailSender?: import('./commerce/email-adapter.mjs').EmailSender,
 *   artifactStorage?: import('./commerce/artifact-storage.mjs').ArtifactStorageAdapter,
 *   analytics?: FunnelAnalytics,
 *   fetchImpl?: typeof fetch,
 * }} [options]
 */
export function createWebApp(options = {}) {
  const config = options.config ?? loadConfig(process.env);
  const fetchImpl = options.fetchImpl ?? fetch;
  const store = options.store ?? (
    config.storeAdapter === 'postgres'
      ? new PostgresCommerceStore({
          databaseUrl: config.databaseUrl,
          sslMode: config.pgSslMode || undefined,
          autoMigrate: config.pgAutoMigrate,
        })
      : new CommerceStore({ dataDir: config.dataDir })
  );
  const emailSender = options.emailSender ?? createEmailSender(config, { fetchImpl });
  const artifactStorage = options.artifactStorage ?? createArtifactStorage(config, { fetchImpl });
  const analytics = options.analytics ?? new FunnelAnalytics({ dataDir: config.dataDir });

  /** @param {IncomingMessage} req @param {ServerResponse} res */
  async function handler(req, res) {
    const method = (req.method ?? 'GET').toUpperCase();
    const rawUrl = req.url ?? '/';
    try {
      const url = new URL(rawUrl, config.publicUrl);
      const pathname = url.pathname.length > 1 && url.pathname.endsWith('/')
        ? url.pathname.slice(0, -1)
        : url.pathname;

      // 1. Static files under apps/web/public
      if (tryServeStatic(req, res, pathname)) {
        return;
      }

      const requestPublicUrl = resolveRequestPublicUrl(req, config);
      const requestConfig = requestPublicUrl === config.publicUrl
        ? config
        : Object.freeze({ ...config, publicUrl: requestPublicUrl });

      // 2. SEO & dynamic Open Graph cards
      if (method === 'GET' && pathname === '/robots.txt') {
        sendRaw(res, 200, 'text/plain; charset=utf-8', renderRobotsTxt(requestPublicUrl), 'public, max-age=3600');
        return;
      }
      if (method === 'GET' && pathname === '/sitemap.xml') {
        sendRaw(res, 200, 'application/xml; charset=utf-8', renderSitemapXml(requestPublicUrl), 'public, max-age=3600');
        return;
      }
      if (method === 'GET' && pathname.startsWith('/og/') && pathname.endsWith('.svg')) {
        const slug = safeDecode(pathname.slice('/og/'.length, -'.svg'.length));
        if (slug == null) {
          sendJson(res, 400, { error: 'Malformed request path.' });
          return;
        }
        const svg = renderOgCardSvg({ ...resolveOgMeta(slug), publicUrl: requestPublicUrl });
        sendRaw(res, 200, 'image/svg+xml; charset=utf-8', svg, 'public, max-age=3600');
        return;
      }

      // 3. API routes
      if (pathname.startsWith('/api/')) {
        if (method === 'GET' && pathname === '/api/health') {
          sendJson(res, 200, {
            ok: true,
            service: '@framino/web',
            version: '0.1.0',
            paymentMode: config.paymentMode,
            paymentProvider: config.paymentProvider,
            storeAdapter: store.adapterName,
            emailProvider: emailSender.provider,
            privateArtifactsStorage: artifactStorage.mode,
            time: new Date().toISOString(),
          });
          return;
        }

        if (method === 'GET' && pathname === '/api/commerce/status') {
          const releaseCheck = await artifactStorage.checkAvailability('launch-kit', PRODUCTS['launch-kit'].currentVersion).catch((err) => ({
            available: false,
            reason: err instanceof Error ? err.message : 'Private release storage unavailable.',
            fileCount: 0,
            storage: artifactStorage.mode,
          }));
          const showcase = getShowcaseSummary();
          sendJson(res, 200, {
            paymentMode: config.paymentMode,
            paymentProvider: config.paymentProvider,
            allowLivePayments: config.allowLivePayments,
            ephemeralSecrets: config.ephemeralSecrets,
            storeAdapter: store.adapterName,
            storeShared: store.isShared,
            emailProvider: emailSender.provider,
            licenseKeyFingerprint: config.licenseKeyFingerprint,
            privateArtifactsStorage: artifactStorage.mode,
            privateArtifactsConfigured: artifactStorage.configured,
            privateReleaseAvailable: releaseCheck.available,
            privateReleaseNote: releaseCheck.available ? 'ready' : releaseCheck.reason,
            products: {
              free: PRODUCTS.free,
              'launch-kit': PRODUCTS['launch-kit'],
            },
            deferred: DEFERRED_ROADMAP,
            catalog: getCatalogStats(),
            showcase: {
              totalSlots: showcase.totalSlots,
              publishedCount: showcase.publishedCount,
              pendingCount: showcase.pendingCount,
            },
          });
          return;
        }

        if (method === 'GET' && pathname === '/api/license/public-key') {
          sendJson(res, 200, {
            algorithm: 'Ed25519',
            keyFingerprint: config.licenseKeyFingerprint,
            publicKeyPem: config.licensePublicKeyPem,
          }, { noStore: false });
          return;
        }

        if (method === 'GET' && pathname === '/api/skills') {
          const items = queryCatalog({
            category: url.searchParams.get('category') ?? undefined,
            access: url.searchParams.get('access') ?? undefined,
            q: url.searchParams.get('q') ?? undefined,
          });
          sendJson(res, 200, {
            stats: getCatalogStats(),
            packages: SKILL_PACKAGES,
            items,
          }, { noStore: false });
          return;
        }

        if (method === 'GET' && pathname.startsWith('/api/skills/')) {
          const rest = pathname.slice('/api/skills/'.length);
          if (rest.endsWith('/preview')) {
            const slug = safeDecode(rest.slice(0, -'/preview'.length));
            if (slug == null) {
              sendJson(res, 400, { error: 'Malformed request path.' });
              return;
            }
            const entry = getCatalogEntry(slug);
            if (!entry) {
              sendJson(res, 404, { error: `Unknown motion component: ${slug}` });
              return;
            }
            if (entry.access !== 'free' || entry.availability !== 'live') {
              sendJson(res, 403, {
                error: 'Paid Launch Kit component source is private and cannot be served publicly. Purchase Launch Kit and download from /account.',
                code: 'paid_component_private',
              });
              return;
            }
            const ratio = url.searchParams.get('ratio') === '9:16' ? '9:16' : '16:9';
            const rawDuration = url.searchParams.get('duration');
            const parsedDuration = rawDuration ? Number(rawDuration) : entry.duration;
            const duration = Number.isFinite(parsedDuration) && parsedDuration > 0 && parsedDuration <= 30
              ? parsedDuration
              : entry.duration;
            /** @type {Record<string, string | number>} */
            const props = {};
            for (const [k, v] of url.searchParams.entries()) {
              if (k.startsWith('prop_')) {
                props[k.slice('prop_'.length)] = v;
              }
            }
            try {
              const rendered = renderComponentPreview(entry.slug, { aspectRatio: ratio, duration, props });
              sendHtml(res, 200, rendered.html, {
                allowSameOriginFrame: true,
                varyLocale: false,
                csp: "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'self'",
              });
            } catch (err) {
              sendJson(res, 400, { error: err instanceof Error ? err.message : 'Invalid preview parameters.' });
            }
            return;
          }

          const slug = safeDecode(rest);
          if (slug == null) {
            sendJson(res, 400, { error: 'Malformed request path.' });
            return;
          }
          const entry = getCatalogEntry(slug);
          if (!entry) {
            sendJson(res, 404, { error: `Unknown motion component: ${slug}` });
            return;
          }
          sendJson(res, 200, entry, { noStore: false });
          return;
        }

        if (method === 'GET' && pathname === '/api/showcase') {
          sendJson(res, 200, getShowcaseSummary(), { noStore: false });
          return;
        }

        if (method === 'GET' && pathname === '/api/launch/assets') {
          sendJson(res, 200, {
            assets: LAUNCH_CHANNEL_ASSETS.map((asset) => ({
              ...asset,
              utmUrl: buildUtmUrl(requestPublicUrl, asset),
            })),
          }, { noStore: false });
          return;
        }

        if (method === 'POST' && pathname === '/api/analytics/event') {
          const body = await readJsonBody(req);
          try {
            const recorded = analytics.track({
              event: String(body.event ?? ''),
              path: typeof body.path === 'string' ? body.path : '/',
              sessionId: typeof body.sessionId === 'string' ? body.sessionId : '',
              label: typeof body.label === 'string' ? body.label : '',
              utm: body.utm && typeof body.utm === 'object' ? body.utm : {},
            });
            sendJson(res, 202, { ok: true, id: recorded.id });
          } catch (err) {
            sendJson(res, 400, { error: err instanceof Error ? err.message : 'Invalid analytics payload.' });
          }
          return;
        }

        if (method === 'GET' && pathname === '/api/analytics/summary') {
          sendJson(res, 200, analytics.getSummary());
          return;
        }

        // Auth routes
        if (method === 'POST' && pathname === '/api/auth/request-code') {
          if (config.statelessRuntime) {
            sendJson(res, 503, {
              error: 'Sign-in is unavailable until commerce state is shared across instances.',
              code: 'auth_unavailable',
            });
            return;
          }
          const body = await readJsonBody(req);
          try {
            const challenge = await createEmailChallenge(
              store,
              String(body.email ?? ''),
              config,
              clientAddress(req, config.trustedProxies),
              emailSender,
            );
            sendJson(res, 200, challenge);
          } catch (err) {
            if (err instanceof EmailDeliveryError) {
              sendJson(res, err.statusCode, { error: err.message, code: err.code });
              return;
            }
            sendJson(res, 400, { error: err instanceof Error ? err.message : 'Invalid email address.' });
          }
          return;
        }

        if (method === 'POST' && pathname === '/api/auth/verify-code') {
          if (config.statelessRuntime) {
            sendJson(res, 503, {
              error: 'Sign-in is unavailable until commerce state is shared across instances.',
              code: 'auth_unavailable',
            });
            return;
          }
          const body = await readJsonBody(req);
          const session = await verifyEmailChallenge(store, String(body.challengeId ?? ''), String(body.code ?? ''), config);
          if (!session) {
            sendJson(res, 401, { error: 'Invalid or expired verification code.' });
            return;
          }
          res.setHeader('Set-Cookie', session.cookie);
          sendJson(res, 200, {
            ok: true,
            email: session.email,
            expiresAt: session.expiresAt,
            ...(body.client === 'cli' ? { accessToken: session.signedToken } : {}),
          });
          return;
        }

        if (method === 'POST' && pathname === '/api/auth/logout') {
          const auth = await authenticateRequest(req, store, config);
          if (auth) await store.deleteSession(auth.tokenHash);
          res.setHeader('Set-Cookie', clearSessionCookie(config));
          sendJson(res, 200, { ok: true });
          return;
        }

        if (method === 'GET' && pathname === '/api/account/me') {
          const auth = await authenticateRequest(req, store, config);
          if (!auth) {
            sendJson(res, 401, { error: 'Authentication required.' });
            return;
          }
          sendJson(res, 200, {
            email: auth.email,
            orders: await store.listOrdersByEmail(auth.email),
            entitlements: await store.listEntitlementsByEmail(auth.email),
            licenseKeyFingerprint: config.licenseKeyFingerprint,
            licensePublicKeyPem: config.licensePublicKeyPem,
          });
          return;
        }

        if (method === 'GET' && pathname.startsWith('/api/account/licenses/')) {
          const auth = await authenticateRequest(req, store, config);
          if (!auth) {
            sendJson(res, 401, { error: 'Authentication required to download license certificates.' });
            return;
          }
          const licenseId = safeDecode(pathname.slice('/api/account/licenses/'.length));
          if (!licenseId) {
            sendJson(res, 400, { error: 'Malformed request path.' });
            return;
          }
          const cert = await store.getLicense(licenseId);
          if (!cert) {
            sendJson(res, 404, { error: 'License certificate not found.' });
            return;
          }
          if (cert.holderEmail !== auth.email) {
            sendJson(res, 403, { error: 'This license certificate belongs to a different account.' });
            return;
          }
          applySecurityHeaders(res, { noStore: true });
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Content-Disposition', `attachment; filename="framino-license-${cert.licenseId}.json"`);
          res.end(JSON.stringify(cert, null, 2) + '\n');
          return;
        }

        // Checkout routes
        if (method === 'POST' && pathname === '/api/checkout/sessions') {
          const body = await readJsonBody(req);
          const result = await startCheckout({
            store,
            config,
            skuId: String(body.sku ?? ''),
            buyerEmail: String(body.email ?? ''),
            idempotencyKey: typeof body.idempotencyKey === 'string' ? body.idempotencyKey : undefined,
            fetchImpl,
          });
          sendJson(res, result.reused ? 200 : 201, result);
          return;
        }

        if (method === 'POST' && pathname === '/api/checkout/test/simulate') {
          if (config.paymentMode !== 'test' || config.paymentProvider !== 'sandbox') {
            sendJson(res, 403, { error: 'Test checkout simulation is only enabled when FRAMINO_PAYMENT_MODE=test and FRAMINO_PAYMENT_PROVIDER=sandbox.' });
            return;
          }
          const body = await readJsonBody(req);
          const orderId = String(body.orderId ?? '').trim();
          const action = String(body.action ?? 'paid').trim();
          const order = await store.getOrder(orderId);
          if (!order) {
            sendJson(res, 404, { error: 'Order not found.' });
            return;
          }
          const eventId = `evt_sandbox_${action}_${randomBytes(8).toString('hex')}`;
          const payloadObj = action === 'refund'
            ? {
              id: eventId,
              type: 'charge.refunded',
              livemode: false,
              data: {
                object: {
                  id: order.providerSessionId,
                  payment_intent: order.providerPaymentId ?? `pi_sandbox_${order.id}`,
                  metadata: { order_id: order.id, sku: order.sku },
                },
              },
            }
            : {
              id: eventId,
              type: 'checkout.session.completed',
              livemode: false,
              data: {
                object: {
                  id: order.providerSessionId,
                  payment_status: 'paid',
                  payment_intent: `pi_sandbox_${randomBytes(6).toString('hex')}`,
                  amount_total: order.amountCents,
                  currency: order.currency,
                  customer_email: order.buyerEmail,
                  client_reference_id: order.id,
                  metadata: { order_id: order.id, sku: order.sku },
                },
              },
            };
          const rawBody = JSON.stringify(payloadObj);
          const sig = action === 'bad_signature'
            ? `t=${Math.floor(Date.now() / 1000)},v1=${'0'.repeat(64)}`
            : signStripeWebhook(rawBody, config.testWebhookSecret);
          const processed = await handlePaymentWebhook({
            store,
            config,
            provider: 'sandbox',
            rawBody,
            headers: { 'stripe-signature': sig },
            fetchImpl,
          });
          sendJson(res, 200, processed);
          return;
        }

        // Payment webhooks (Stripe, Lemon Squeezy, Sandbox)
        if (method === 'POST' && pathname.startsWith('/api/webhooks/')) {
          const provider = safeDecode(pathname.slice('/api/webhooks/'.length))?.toLowerCase() ?? '';
          if (!provider) {
            sendJson(res, 400, { error: 'Malformed request path.' });
            return;
          }
          if (config.statelessRuntime) {
            sendJson(res, 503, {
              error: 'Payment webhooks are unavailable until commerce state is shared across instances.',
              code: 'webhooks_unavailable',
            });
            return;
          }
          const rawBody = await readRawBody(req);
          const processed = await handlePaymentWebhook({
            store,
            config,
            provider,
            rawBody,
            headers: req.headers,
            fetchImpl,
          });
          if (!processed.duplicate && processed.action === 'paid' && provider !== 'sandbox') {
            try {
              analytics.track({
                event: 'checkout_complete',
                path: pathname,
                label: processed.order?.sku ?? 'launch-kit',
                trusted: true,
              });
            } catch {
              // Never fail webhook acknowledgement due to analytics.
            }
          }
          sendJson(res, 200, processed);
          return;
        }

        // Gated private Skills distribution routes
        if (method === 'GET' && pathname === '/api/distribution/releases') {
          const auth = await authenticateRequest(req, store, config);
          if (!auth) {
            sendJson(res, 401, { error: 'Authentication required.' });
            return;
          }
          const entitlements = await store.listEntitlementsByEmail(auth.email);
          const activeEntitlements = [];
          for (const e of entitlements) {
            if (e.status !== 'active') continue;
            const ord = await store.getOrder(e.orderId);
            if (ord?.mode === config.paymentMode) activeEntitlements.push(e);
          }
          const releases = await Promise.all(
            activeEntitlements.flatMap((ent) =>
              ent.entitledVersions.map(async (version) => {
                const inspected = await artifactStorage.checkAvailability(ent.sku, version).catch((err) => ({
                  available: false,
                  reason: err instanceof Error ? err.message : 'Private storage check failed.',
                  fileCount: 0,
                  storage: artifactStorage.mode,
                }));
                return {
                  sku: ent.sku,
                  version,
                  licenseId: ent.licenseId,
                  storage: inspected.storage,
                  available: inspected.available,
                  reason: inspected.reason || null,
                  fileCount: inspected.fileCount,
                  installCommand: `tar -xzf framino-${ent.sku}-${version}.tar.gz -C <empty-dir> && node skills/framino-launch/install-kit.mjs <empty-dir>/framino-${ent.sku}-${version} --public-key <trusted-issuer.pem>`,
                };
              })
            )
          );
          sendJson(res, 200, { email: auth.email, releases });
          return;
        }

        if (method === 'POST' && pathname === '/api/distribution/grants') {
          const auth = await authenticateRequest(req, store, config);
          if (!auth) {
            sendJson(res, 401, { error: 'Authentication required to request private release downloads.' });
            return;
          }
          const body = await readJsonBody(req);
          const sku = String(body.sku ?? 'launch-kit').trim();
          const version = String(body.version ?? PRODUCTS['launch-kit'].currentVersion).trim();
          const grant = await createSignedDownloadGrant({
            store,
            config,
            storage: artifactStorage,
            email: auth.email,
            sku,
            version,
            fetchImpl,
          });
          sendJson(res, 200, grant);
          return;
        }

        if (method === 'GET' && pathname === '/api/distribution/download') {
          const token = url.searchParams.get('token') ?? '';
          const bundle = await fulfillSignedDownload({ store, config, storage: artifactStorage, token, fetchImpl });
          applySecurityHeaders(res, { noStore: true });
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/gzip');
          res.setHeader('Content-Disposition', `attachment; filename="${bundle.filename}"`);
          res.setHeader('Content-Length', String(bundle.tarGz.length));
          res.setHeader('X-Content-SHA256', bundle.sha256);
          res.end(bundle.tarGz);
          return;
        }

        sendJson(res, 404, { error: `Unknown API route: ${method} ${pathname}` });
        return;
      }

      // 4. HTML page routes (GET / HEAD)
      if (method !== 'GET' && method !== 'HEAD') {
        sendJson(res, 405, { error: `Method ${method} not allowed.` });
        return;
      }

      const auth = await authenticateRequest(req, store, config);
      const signedInEmail = auth?.email ?? null;
      const resolvedLocale = resolveRequestLocale(req, url);
      const locale = resolvedLocale.locale;
      const langCookie = resolvedLocale.shouldSetCookie
        ? buildLocaleCookie(locale, { secure: requestConfig.publicUrl.startsWith('https://') })
        : null;
      const htmlOpts = { setCookie: langCookie };

      if (pathname === '/') {
        sendHtml(res, 200, renderHomePage({ config: requestConfig, signedInEmail, locale, searchParams: url.searchParams }), htmlOpts);
        return;
      }
      if (pathname === '/skills') {
        sendHtml(res, 200, renderSkillsPage({ config: requestConfig, searchParams: url.searchParams, signedInEmail, locale }), htmlOpts);
        return;
      }
      if (pathname.startsWith('/skills/')) {
        const slug = safeDecode(pathname.slice('/skills/'.length));
        if (slug == null) {
          sendHtml(res, 400, renderNotFoundPage(requestConfig, pathname, signedInEmail, locale, url.searchParams), htmlOpts);
          return;
        }
        const html = renderSkillDetailPage({ config: requestConfig, slug, signedInEmail, locale, searchParams: url.searchParams });
        if (!html) {
          sendHtml(res, 404, renderNotFoundPage(requestConfig, pathname, signedInEmail, locale, url.searchParams), htmlOpts);
          return;
        }
        sendHtml(res, 200, html, htmlOpts);
        return;
      }
      if (pathname === '/showcase') {
        sendHtml(res, 200, renderShowcasePage({ config: requestConfig, signedInEmail, locale, searchParams: url.searchParams }), htmlOpts);
        return;
      }
      if (pathname === '/pricing') {
        sendHtml(res, 200, renderPricingPage({ config: requestConfig, searchParams: url.searchParams, signedInEmail, locale }), htmlOpts);
        return;
      }
      if (pathname === '/docs') {
        sendHtml(res, 200, renderDocsPage({ config: requestConfig, signedInEmail, locale, searchParams: url.searchParams }), htmlOpts);
        return;
      }
      if (pathname === '/account') {
        const accountHtml = await renderAccountPage({ config: requestConfig, store, artifactStorage, searchParams: url.searchParams, signedInEmail, locale });
        sendHtml(res, 200, accountHtml, { ...htmlOpts, noStore: true });
        return;
      }
      if (pathname === '/launch') {
        sendHtml(res, 200, renderLaunchHubPage({ config: requestConfig, analytics, signedInEmail, locale, searchParams: url.searchParams }), htmlOpts);
        return;
      }
      if (pathname === '/checkout/test') {
        if (config.paymentMode !== 'test' || config.paymentProvider !== 'sandbox') {
          sendHtml(res, 404, renderNotFoundPage(requestConfig, pathname, signedInEmail, locale, url.searchParams), { ...htmlOpts, noStore: true });
          return;
        }
        const sessionId = url.searchParams.get('session_id') ?? '';
        const testCheckoutHtml = await renderTestCheckoutPage({ config: requestConfig, store, sessionId, signedInEmail, locale, searchParams: url.searchParams });
        sendHtml(res, 200, testCheckoutHtml, { ...htmlOpts, noStore: true });
        return;
      }

      sendHtml(res, 404, renderNotFoundPage(requestConfig, pathname, signedInEmail, locale, url.searchParams), htmlOpts);
    } catch (err) {
      if (err instanceof PaymentError || err instanceof DistributionError || err instanceof ArtifactStorageError || err instanceof EmailDeliveryError) {
        sendJson(res, err.statusCode, { error: err.message, code: err.code });
        return;
      }
      if (err instanceof SyntaxError) {
        sendJson(res, 400, { error: 'Malformed JSON payload.' });
        return;
      }
      if (err instanceof TypeError || err instanceof URIError) {
        sendJson(res, 400, { error: 'The request could not be processed.' });
        return;
      }
      console.error('[framino/web] unhandled request error:', err);
      sendJson(res, 500, { error: 'Internal server error.' });
    }
  }

  return { config, store, emailSender, artifactStorage, analytics, handler };
}
