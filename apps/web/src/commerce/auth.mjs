// @ts-check
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

/**
 * @typedef {import('../config.mjs').WebConfig} WebConfig
 * @typedef {import('./store.mjs').CommerceStoreAdapter} CommerceStoreAdapter
 * @typedef {import('./email-adapter.mjs').EmailSender} EmailSender
 */

export const SESSION_COOKIE_NAME = 'framino_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CHALLENGE_TTL_MS = 10 * 60 * 1000;
const MAX_CHALLENGES_PER_EMAIL = 5;
const MAX_CHALLENGES_PER_IP = 20;

/** @param {string} value */
export function normalizeEmail(value) {
  const email = String(value ?? '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    throw new TypeError('Please provide a valid email address.');
  }
  return email;
}

/** @param {string} raw */
function sha256Hex(raw) {
  return createHash('sha256').update(raw, 'utf8').digest('hex');
}

/** @param {string} token @param {string} secret */
function signToken(token, secret) {
  const mac = createHmac('sha256', secret).update(token, 'utf8').digest('hex');
  return `${token}.${mac}`;
}

/** @param {string} cookieValue @param {string} secret */
function verifySignedToken(cookieValue, secret) {
  const dot = cookieValue.indexOf('.');
  if (dot <= 0) return null;
  const token = cookieValue.slice(0, dot);
  const mac = cookieValue.slice(dot + 1);
  const expected = createHmac('sha256', secret).update(token, 'utf8').digest('hex');
  if (mac.length !== expected.length) return null;
  try {
    if (!timingSafeEqual(Buffer.from(mac, 'hex'), Buffer.from(expected, 'hex'))) return null;
  } catch {
    return null;
  }
  return token;
}

/**
 * Parse Cookie header safely.
 * @param {string | undefined} header
 * @returns {Record<string, string>}
 */
export function parseCookies(header) {
  /** @type {Record<string, string>} */
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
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
 * Start a passwordless verification challenge for email login.
 * Dispatches the 6-digit code through the configured EmailSender (Resend, Postmark, webhook, or memory).
 * In non-live modes with FRAMINO_EXPOSE_DEV_AUTH_CODE=true, also returns devPreviewCode for local QA.
 * In live mode, never exposes the code in HTTP output or logs.
 * @param {CommerceStoreAdapter} store
 * @param {string} rawEmail
 * @param {WebConfig} config
 * @param {string} [clientIp]
 * @param {EmailSender} [emailSender]
 */
export async function createEmailChallenge(store, rawEmail, config, clientIp = '', emailSender) {
  const email = normalizeEmail(rawEmail);
  const ip = String(clientIp ?? '').trim().slice(0, 64);
  const id = `chl_${randomBytes(12).toString('hex')}`;
  const code = String(randomInt(100000, 1000000));
  const now = Date.now();
  const expiresInSeconds = Math.floor(CHALLENGE_TTL_MS / 1000);
  const challengeRecord = {
    id,
    email,
    codeHash: sha256Hex(`${id}:${code}:${config.sessionSecret}`),
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + CHALLENGE_TTL_MS).toISOString(),
    used: false,
    attempts: 0,
    clientIp: ip,
  };
  if (store.createAuthChallengeWithLimits) {
    await store.createAuthChallengeWithLimits(challengeRecord, {
      maxGlobal: 500,
      maxPerEmail: MAX_CHALLENGES_PER_EMAIL,
      maxPerIp: MAX_CHALLENGES_PER_IP,
      windowMs: CHALLENGE_TTL_MS,
    });
  } else {
    if ((await store.countRecentAuthChallenges(email)) >= MAX_CHALLENGES_PER_EMAIL) {
      throw new TypeError('Too many verification codes were requested. Wait for the current code to expire.');
    }
    if (ip && (await store.countRecentAuthChallengesByIp(ip)) >= MAX_CHALLENGES_PER_IP) {
      throw new TypeError('Too many verification codes were requested from this network. Wait a few minutes and try again.');
    }
    await store.saveAuthChallenge(challengeRecord);
  }

  let deliveryProvider = emailSender?.provider ?? 'memory';
  if (emailSender) {
    try {
      const delivery = await emailSender.sendAuthCode({
        to: email,
        code,
        challengeId: id,
        expiresInSeconds,
        publicUrl: config.publicUrl,
      });
      deliveryProvider = delivery.provider;
    } catch (err) {
      // Burn the undelivered challenge so an unused code cannot sit active if mail fails.
      await store.markAuthChallengeUsed(id);
      throw err;
    }
  }

  await store.recordAudit('auth.challenge_created', { email, challengeId: id, emailProvider: deliveryProvider });
  return {
    challengeId: id,
    email,
    expiresInSeconds,
    deliveryProvider,
    ...(config.exposeDevAuthCode ? { devPreviewCode: code } : {}),
  };
}

/**
 * Create an authenticated session cookie for an email address.
 * @param {CommerceStoreAdapter} store
 * @param {string} rawEmail
 * @param {WebConfig} config
 */
export async function issueSession(store, rawEmail, config) {
  const email = normalizeEmail(rawEmail);
  const rawToken = randomBytes(24).toString('hex');
  const now = Date.now();
  const expiresAt = new Date(now + SESSION_TTL_MS).toISOString();
  await store.saveSession({
    tokenHash: sha256Hex(rawToken),
    email,
    createdAt: new Date(now).toISOString(),
    expiresAt,
  });
  const signed = signToken(rawToken, config.sessionSecret);
  const isHttps = config.publicUrl.startsWith('https://');
  const cookie = `${SESSION_COOKIE_NAME}=${encodeURIComponent(signed)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}${isHttps ? '; Secure' : ''}`;
  await store.recordAudit('auth.session_issued', { email });
  return { email, expiresAt, cookie, signedToken: signed };
}

/**
 * Verify an email challenge and mint a session.
 * @param {CommerceStoreAdapter} store
 * @param {string} challengeId
 * @param {string} code
 * @param {WebConfig} config
 */
export async function verifyEmailChallenge(store, challengeId, code, config) {
  const challenge = await store.getAuthChallenge(String(challengeId ?? '').trim());
  if (!challenge || challenge.used) {
    return null;
  }
  if (Date.parse(challenge.expiresAt) <= Date.now()) {
    return null;
  }
  const expectedHash = sha256Hex(`${challenge.id}:${String(code ?? '').trim()}:${config.sessionSecret}`);
  if (expectedHash.length !== challenge.codeHash.length) return null;
  const valid = timingSafeEqual(Buffer.from(expectedHash, 'hex'), Buffer.from(challenge.codeHash, 'hex'));
  if (!valid) {
    await store.recordAuthChallengeFailure(challenge.id);
    return null;
  }
  const consumed = store.consumeAuthChallenge
    ? await store.consumeAuthChallenge(challenge.id, 5)
    : (await store.markAuthChallengeUsed(challenge.id), true);
  if (!consumed) {
    return null;
  }
  try {
    return await issueSession(store, challenge.email, config);
  } catch (err) {
    const current = await store.getAuthChallenge(challenge.id);
    if (current) {
      current.used = false;
      await store.saveAuthChallenge(current);
    }
    throw err;
  }
}

/**
 * Resolve authenticated user from either HttpOnly session cookie or Authorization: Bearer token.
 * @param {{ headers: Record<string, string | string[] | undefined> }} req
 * @param {CommerceStoreAdapter} store
 * @param {WebConfig} config
 * @returns {Promise<{ email: string, tokenHash: string } | null>}
 */
export async function authenticateRequest(req, store, config) {
  const cookieHeader = Array.isArray(req.headers.cookie) ? req.headers.cookie[0] : req.headers.cookie;
  const authHeader = Array.isArray(req.headers.authorization) ? req.headers.authorization[0] : req.headers.authorization;
  let candidate = '';
  if (authHeader && authHeader.startsWith('Bearer ')) {
    candidate = authHeader.slice('Bearer '.length).trim();
  } else {
    const cookies = parseCookies(cookieHeader);
    candidate = cookies[SESSION_COOKIE_NAME] ?? '';
  }
  if (!candidate) return null;
  const rawToken = verifySignedToken(candidate, config.sessionSecret);
  if (!rawToken) return null;
  const tokenHash = sha256Hex(rawToken);
  const session = await store.getSession(tokenHash);
  if (!session) return null;
  return { email: session.email, tokenHash };
}

/** @param {WebConfig} config */
export function clearSessionCookie(config) {
  const isHttps = config.publicUrl.startsWith('https://');
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${isHttps ? '; Secure' : ''}`;
}
