// @ts-check
/**
 * Pluggable transactional email delivery adapter for passwordless buyer login codes.
 *
 * Supports:
 *  - `memory` (default in disabled/test mode): safe in-memory outbox for local QA and automated tests.
 *  - `resend`: Resend HTTPS API (RESEND_API_KEY + FRAMINO_EMAIL_FROM).
 *  - `postmark`: Postmark HTTPS API (POSTMARK_SERVER_TOKEN + FRAMINO_EMAIL_FROM).
 *  - `webhook`: Custom SMTP-HTTP bridge (FRAMINO_EMAIL_WEBHOOK_URL + optional HMAC secret or Bearer token).
 *
 * Never logs API keys, bearer tokens, or raw verification codes.
 */
import { createHmac } from 'node:crypto';

const EMAIL_FETCH_TIMEOUT_MS = 15_000;

/**
 * Send an outbound transactional email POST with redirect protection, timeout,
 * and fail-closed mapping of transport/timeout/redirect rejections to EmailDeliveryError (502).
 * @param {typeof fetch} fetchImpl
 * @param {string} providerLabel
 * @param {string} endpoint
 * @param {RequestInit} init
 */
async function postEmail(fetchImpl, providerLabel, endpoint, init) {
  try {
    return await fetchImpl(endpoint, {
      ...init,
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(EMAIL_FETCH_TIMEOUT_MS),
    });
  } catch (err) {
    const detail = err instanceof Error && err.name === 'TimeoutError' ? 'timed out' : 'network or redirect error';
    throw new EmailDeliveryError(
      `${providerLabel} email delivery failed (${detail}).`,
      502,
      'email_delivery_failed'
    );
  }
}

/**
 * @typedef {'memory' | 'resend' | 'postmark' | 'webhook'} EmailProvider
 *
 * @typedef {object} AuthCodeEmailPayload
 * @property {string} to
 * @property {string} code
 * @property {string} challengeId
 * @property {number} expiresInSeconds
 * @property {string} publicUrl
 *
 * @typedef {object} EmailDeliveryResult
 * @property {boolean} delivered
 * @property {EmailProvider} provider
 * @property {string} messageId
 *
 * @typedef {object} EmailSender
 * @property {EmailProvider} provider
 * @property {(payload: AuthCodeEmailPayload) => Promise<EmailDeliveryResult>} sendAuthCode
 * @property {Array<{ to: string, code: string, challengeId: string, subject: string, sentAt: string }>} [outbox]
 */

export class EmailDeliveryError extends Error {
  /** @param {string} message @param {number} [statusCode] @param {string} [code] */
  constructor(message, statusCode = 502, code = 'email_delivery_failed') {
    super(message);
    this.name = 'EmailDeliveryError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

/** @param {AuthCodeEmailPayload} payload */
function renderAuthCodeEmail(payload) {
  const minutes = Math.max(1, Math.round(payload.expiresInSeconds / 60));
  const subject = `Your Framino sign-in code: ${payload.code}`;
  const text = [
    'Framino Buyer Portal Sign-In',
    '',
    `Your one-time verification code is: ${payload.code}`,
    '',
    `This code expires in ${minutes} minutes and can only be used once.`,
    `Portal: ${payload.publicUrl}/account`,
    '',
    'If you did not request this code, you can safely ignore this message.',
  ].join('\n');
  const html = [
    '<div style="font-family: -apple-system, BlinkMacSystemFont, sans-serif; color: #1E2B22; max-width: 520px;">',
    '  <p style="font-size: 13px; letter-spacing: 0.08em; color: #64836D; text-transform: uppercase;">Framino Buyer Portal</p>',
    '  <h1 style="font-size: 22px; margin: 0 0 12px;">Your one-time sign-in code</h1>',
    `  <p style="font-size: 32px; font-weight: 700; letter-spacing: 0.16em; font-family: monospace; background: #F5F7F1; border: 1px solid #DCE9DD; padding: 14px 18px; display: inline-block; margin: 8px 0 16px;">${payload.code}</p>`,
    `  <p style="font-size: 14px; color: #45584B;">This code expires in ${minutes} minutes and can be used once to inspect entitlements, Ed25519 offline licenses, and private Launch Kit downloads.</p>`,
    '</div>',
  ].join('\n');
  return { subject, text, html };
}

/**
 * Safe non-production email sender that stores deliveries in memory without external calls.
 */
export class MemoryEmailSender {
  constructor() {
    /** @type {'memory'} */
    this.provider = 'memory';
    /** @type {Array<{ to: string, code: string, challengeId: string, subject: string, sentAt: string }>} */
    this.outbox = [];
  }

  /** @param {AuthCodeEmailPayload} payload @returns {Promise<EmailDeliveryResult>} */
  async sendAuthCode(payload) {
    const rendered = renderAuthCodeEmail(payload);
    this.outbox.push({
      to: payload.to,
      code: payload.code,
      challengeId: payload.challengeId,
      subject: rendered.subject,
      sentAt: new Date().toISOString(),
    });
    if (this.outbox.length > 200) {
      this.outbox.splice(0, this.outbox.length - 200);
    }
    return {
      delivered: true,
      provider: 'memory',
      messageId: `mem_${payload.challengeId}`,
    };
  }
}

/**
 * Create the configured transactional email sender.
 * @param {import('../config.mjs').WebConfig} config
 * @param {{ fetchImpl?: typeof fetch }} [options]
 * @returns {EmailSender}
 */
export function createEmailSender(config, options = {}) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const provider = config.emailProvider;

  if (provider === 'memory') {
    return new MemoryEmailSender();
  }

  if (provider === 'resend') {
    return {
      provider: 'resend',
      async sendAuthCode(payload) {
        if (!config.resendApiKey || !config.emailFrom) {
          throw new EmailDeliveryError('Resend email adapter is missing credentials or sender address.', 503, 'email_not_configured');
        }
        const rendered = renderAuthCodeEmail(payload);
        const endpoint = config.emailApiUrl || 'https://api.resend.com/emails';
        const response = await postEmail(fetchImpl, 'Resend', endpoint, {
          headers: {
            Authorization: `Bearer ${config.resendApiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: config.emailFrom,
            to: [payload.to],
            subject: rendered.subject,
            text: rendered.text,
            html: rendered.html,
          }),
        });
        const json = /** @type {any} */ (await response.json().catch(() => null));
        if (!response.ok) {
          throw new EmailDeliveryError(
            `Resend email delivery failed (HTTP ${response.status}).`,
            502,
            'email_delivery_failed'
          );
        }
        return {
          delivered: true,
          provider: 'resend',
          messageId: String(json?.id ?? `resend_${payload.challengeId}`),
        };
      },
    };
  }

  if (provider === 'postmark') {
    return {
      provider: 'postmark',
      async sendAuthCode(payload) {
        if (!config.postmarkServerToken || !config.emailFrom) {
          throw new EmailDeliveryError('Postmark email adapter is missing token or sender address.', 503, 'email_not_configured');
        }
        const rendered = renderAuthCodeEmail(payload);
        const endpoint = config.emailApiUrl || 'https://api.postmarkapp.com/email';
        const response = await postEmail(fetchImpl, 'Postmark', endpoint, {
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'X-Postmark-Server-Token': config.postmarkServerToken,
          },
          body: JSON.stringify({
            From: config.emailFrom,
            To: payload.to,
            Subject: rendered.subject,
            TextBody: rendered.text,
            HtmlBody: rendered.html,
            MessageStream: 'outbound',
          }),
        });
        const json = /** @type {any} */ (await response.json().catch(() => null));
        if (!response.ok) {
          throw new EmailDeliveryError(
            `Postmark email delivery failed (HTTP ${response.status}).`,
            502,
            'email_delivery_failed'
          );
        }
        return {
          delivered: true,
          provider: 'postmark',
          messageId: String(json?.MessageID ?? `pm_${payload.challengeId}`),
        };
      },
    };
  }

  if (provider === 'webhook') {
    return {
      provider: 'webhook',
      async sendAuthCode(payload) {
        if (!config.emailWebhookUrl || !config.emailFrom) {
          throw new EmailDeliveryError('Custom email webhook adapter is missing URL or sender address.', 503, 'email_not_configured');
        }
        const rendered = renderAuthCodeEmail(payload);
        const body = JSON.stringify({
          event: 'auth.login_code',
          from: config.emailFrom,
          to: payload.to,
          subject: rendered.subject,
          text: rendered.text,
          html: rendered.html,
          challengeId: payload.challengeId,
          expiresInSeconds: payload.expiresInSeconds,
        });
        /** @type {Record<string, string>} */
        const headers = { 'Content-Type': 'application/json' };
        if (config.emailWebhookBearerToken) {
          headers.Authorization = `Bearer ${config.emailWebhookBearerToken}`;
        }
        if (config.emailWebhookSecret) {
          const ts = Math.floor(Date.now() / 1000);
          const sig = createHmac('sha256', config.emailWebhookSecret).update(`${ts}.${body}`, 'utf8').digest('hex');
          headers['X-Framino-Email-Signature'] = `t=${ts},v1=${sig}`;
        }
        const response = await postEmail(fetchImpl, 'SMTP-HTTP webhook', config.emailWebhookUrl, {
          headers,
          body,
        });
        const json = /** @type {any} */ (await response.json().catch(() => null));
        if (!response.ok) {
          throw new EmailDeliveryError(
            `SMTP-HTTP webhook email delivery failed (HTTP ${response.status}).`,
            502,
            'email_delivery_failed'
          );
        }
        return {
          delivered: true,
          provider: 'webhook',
          messageId: String(json?.id ?? json?.messageId ?? `wh_${payload.challengeId}`),
        };
      },
    };
  }

  throw new EmailDeliveryError(`Unsupported email provider: ${String(provider)}`, 500, 'unsupported_email_provider');
}
