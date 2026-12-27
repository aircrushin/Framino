// @ts-check
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes } from 'node:crypto';
import { resolve, sep } from 'node:path';

/**
 * @typedef {'disabled' | 'test' | 'live'} PaymentMode
 * @typedef {'sandbox' | 'stripe' | 'lemonsqueezy'} PaymentProvider
 * @typedef {'json' | 'postgres'} StoreAdapterKind
 * @typedef {'memory' | 'resend' | 'postmark' | 'webhook'} EmailProviderKind
 * @typedef {'local' | 's3'} ArtifactsStorageKind
 *
 * @typedef {object} WebConfig
 * @property {number} port
 * @property {string} host
 * @property {string} publicUrl
 * @property {PaymentMode} paymentMode
 * @property {PaymentProvider} paymentProvider
 * @property {boolean} allowLivePayments
 * @property {string} stripeSecretKey
 * @property {string} stripeWebhookSecret
 * @property {string} stripeLaunchKitPriceId
 * @property {string} lemonSqueezyApiKey
 * @property {string} lemonSqueezyStoreId
 * @property {string} lemonSqueezyVariantId
 * @property {string} lemonSqueezyWebhookSecret
 * @property {string} testWebhookSecret
 * @property {string} sessionSecret
 * @property {string} licensePrivateKeyPem
 * @property {string} licensePublicKeyPem
 * @property {string} licenseKeyFingerprint
 * @property {StoreAdapterKind} storeAdapter
 * @property {string} databaseUrl
 * @property {string} pgSslMode
 * @property {boolean} pgAutoMigrate
 * @property {EmailProviderKind} emailProvider
 * @property {string} emailFrom
 * @property {string} emailApiUrl
 * @property {string} resendApiKey
 * @property {string} postmarkServerToken
 * @property {string} emailWebhookUrl
 * @property {string} emailWebhookSecret
 * @property {string} emailWebhookBearerToken
 * @property {ArtifactsStorageKind} artifactsStorage
 * @property {string} artifactsS3Bucket
 * @property {string} artifactsS3Region
 * @property {string} artifactsS3Endpoint
 * @property {string} artifactsS3Prefix
 * @property {string} artifactsS3AccessKeyId
 * @property {string} artifactsS3SecretAccessKey
 * @property {boolean} artifactsS3ForcePathStyle
 * @property {string} artifactsManifestPublicKeyPem
 * @property {string} dataDir
 * @property {string} privateArtifactsDir
 * @property {number} downloadTtlSeconds
 * @property {boolean} ephemeralSecrets
 * @property {boolean} exposeDevAuthCode
 * @property {boolean} statelessRuntime
 * @property {readonly string[]} trustedProxies
 */

const APP_ROOT = resolve(import.meta.dirname, '..');
const REPO_ROOT = resolve(APP_ROOT, '..', '..');

/** @param {string | undefined} raw @returns {string} */
function decodePemB64(raw) {
  if (!raw || !raw.trim()) return '';
  const text = Buffer.from(raw.trim(), 'base64').toString('utf8');
  if (!text.includes('-----BEGIN ')) {
    throw new Error('Invalid base64 PEM key in environment configuration');
  }
  return text;
}

/** @param {string} publicKeyPem */
export function keyFingerprint(publicKeyPem) {
  return createHash('sha256').update(publicKeyPem).digest('hex').slice(0, 16);
}

/** @param {string} raw @param {string} name */
function validateHttpUrl(raw, name) {
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new TypeError(`Invalid ${name}: ${raw}`);
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new TypeError(`${name} must use http or https.`);
  }
  return parsed;
}

/**
 * Load and validate runtime configuration with strict fail-closed live payment guards.
 * @param {Record<string, string | undefined>} [env]
 * @returns {WebConfig}
 */
export function loadConfig(env = process.env) {
  const port = Number(env.PORT ?? 4173);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new RangeError(`Invalid PORT: ${env.PORT}`);
  }
  const host = (env.HOST ?? '127.0.0.1').trim() || '127.0.0.1';
  const rawUrl = (env.FRAMINO_PUBLIC_URL ?? `http://${host}:${port || 4173}`).trim().replace(/\/+$/, '');
  validateHttpUrl(rawUrl, 'FRAMINO_PUBLIC_URL');

  // Persistence store selection: local JSON default, PostgreSQL when DATABASE_URL is configured.
  const databaseUrl = (env.FRAMINO_DATABASE_URL ?? env.DATABASE_URL ?? '').trim();
  const rawStoreAdapter = (env.FRAMINO_STORE_ADAPTER ?? 'auto').trim().toLowerCase();
  if (rawStoreAdapter !== 'auto' && rawStoreAdapter !== 'json' && rawStoreAdapter !== 'postgres') {
    throw new TypeError(`Unsupported FRAMINO_STORE_ADAPTER: ${rawStoreAdapter}`);
  }
  /** @type {StoreAdapterKind} */
  const storeAdapter = rawStoreAdapter === 'auto'
    ? (databaseUrl ? 'postgres' : 'json')
    : rawStoreAdapter;
  if (storeAdapter === 'postgres') {
    if (!databaseUrl) {
      throw new Error('FRAMINO_STORE_ADAPTER=postgres requires DATABASE_URL or FRAMINO_DATABASE_URL.');
    }
    let parsedDb;
    try {
      parsedDb = new URL(databaseUrl);
    } catch {
      throw new TypeError('Invalid DATABASE_URL format.');
    }
    if (parsedDb.protocol !== 'postgres:' && parsedDb.protocol !== 'postgresql:') {
      throw new TypeError('DATABASE_URL must use postgres:// or postgresql:// protocol.');
    }
  }
  const pgSslMode = (env.FRAMINO_PG_SSL_MODE ?? '').trim().toLowerCase();
  if (pgSslMode && !['disable', 'prefer', 'require', 'verify-ca', 'verify-full'].includes(pgSslMode)) {
    throw new TypeError(`Unsupported FRAMINO_PG_SSL_MODE: ${pgSslMode}`);
  }
  const pgAutoMigrate = env.FRAMINO_PG_AUTO_MIGRATE === 'true';

  // Serverless / multi-instance deployments stay disabled unless backed by a shared DB adapter.
  const isVercel = env.VERCEL === '1' || env.VERCEL === 'true';
  const explicitStateless = env.FRAMINO_STATELESS_RUNTIME === 'true';
  const statelessRuntime = (isVercel || explicitStateless) && storeAdapter !== 'postgres';

  const rawMode = statelessRuntime
    ? 'disabled'
    : (env.FRAMINO_PAYMENT_MODE ?? 'disabled').trim().toLowerCase();
  if (rawMode !== 'disabled' && rawMode !== 'test' && rawMode !== 'live') {
    throw new TypeError(`Unsupported FRAMINO_PAYMENT_MODE: ${rawMode}`);
  }
  /** @type {PaymentMode} */
  const paymentMode = rawMode;

  const allowLivePayments = env.FRAMINO_ALLOW_LIVE_PAYMENTS === 'true';
  const defaultProvider = paymentMode === 'live' ? 'stripe' : 'sandbox';
  const rawProvider = (env.FRAMINO_PAYMENT_PROVIDER ?? defaultProvider).trim().toLowerCase();
  if (rawProvider !== 'sandbox' && rawProvider !== 'stripe' && rawProvider !== 'lemonsqueezy') {
    throw new TypeError(`Unsupported FRAMINO_PAYMENT_PROVIDER: ${rawProvider}`);
  }
  /** @type {PaymentProvider} */
  const paymentProvider = rawProvider;

  const stripeSecretKey = (env.STRIPE_SECRET_KEY ?? '').trim();
  const stripeWebhookSecret = (env.STRIPE_WEBHOOK_SECRET ?? '').trim();
  const stripeLaunchKitPriceId = (env.STRIPE_LAUNCH_KIT_PRICE_ID ?? '').trim();
  const lemonSqueezyApiKey = (env.LEMONSQUEEZY_API_KEY ?? '').trim();
  const lemonSqueezyStoreId = (env.LEMONSQUEEZY_STORE_ID ?? '').trim();
  const lemonSqueezyVariantId = (env.LEMONSQUEEZY_VARIANT_ID ?? '').trim();
  const lemonSqueezyWebhookSecret = (env.LEMONSQUEEZY_WEBHOOK_SECRET ?? '').trim();

  // Transactional email delivery configuration.
  const resendApiKey = (env.RESEND_API_KEY ?? '').trim();
  const postmarkServerToken = (env.POSTMARK_SERVER_TOKEN ?? '').trim();
  const emailWebhookUrl = (env.FRAMINO_EMAIL_WEBHOOK_URL ?? '').trim();
  const emailWebhookSecret = (env.FRAMINO_EMAIL_WEBHOOK_SECRET ?? '').trim();
  const emailWebhookBearerToken = (env.FRAMINO_EMAIL_WEBHOOK_BEARER_TOKEN ?? '').trim();
  const emailApiUrl = (env.FRAMINO_EMAIL_API_URL ?? '').trim();
  const emailFrom = (env.FRAMINO_EMAIL_FROM ?? 'Framino <noreply@framino.dev>').trim();
  const rawEmailProvider = (env.FRAMINO_EMAIL_PROVIDER ?? 'auto').trim().toLowerCase();
  if (!['auto', 'memory', 'resend', 'postmark', 'webhook'].includes(rawEmailProvider)) {
    throw new TypeError(`Unsupported FRAMINO_EMAIL_PROVIDER: ${rawEmailProvider}`);
  }
  /** @type {EmailProviderKind} */
  const emailProvider = rawEmailProvider === 'auto'
    ? (resendApiKey ? 'resend' : postmarkServerToken ? 'postmark' : emailWebhookUrl ? 'webhook' : 'memory')
    : /** @type {EmailProviderKind} */ (rawEmailProvider);
  if (emailWebhookUrl) validateHttpUrl(emailWebhookUrl, 'FRAMINO_EMAIL_WEBHOOK_URL');
  if (emailApiUrl) validateHttpUrl(emailApiUrl, 'FRAMINO_EMAIL_API_URL');

  // Remote private artifact storage (S3 / R2 / MinIO) vs controlled local directory.
  const artifactsS3Bucket = (env.FRAMINO_ARTIFACTS_S3_BUCKET ?? '').trim();
  const artifactsS3Region = (env.FRAMINO_ARTIFACTS_S3_REGION ?? 'auto').trim() || 'auto';
  const artifactsS3Endpoint = (env.FRAMINO_ARTIFACTS_S3_ENDPOINT ?? '').trim();
  const artifactsS3Prefix = (env.FRAMINO_ARTIFACTS_S3_PREFIX ?? 'releases').trim();
  const artifactsS3AccessKeyId = (env.FRAMINO_ARTIFACTS_S3_ACCESS_KEY_ID ?? '').trim();
  const artifactsS3SecretAccessKey = (env.FRAMINO_ARTIFACTS_S3_SECRET_ACCESS_KEY ?? '').trim();
  const artifactsS3ForcePathStyle = (env.FRAMINO_ARTIFACTS_S3_FORCE_PATH_STYLE ?? 'true').trim().toLowerCase() !== 'false';
  const artifactsManifestPublicKeyPem = decodePemB64(env.FRAMINO_ARTIFACTS_MANIFEST_PUBLIC_KEY_B64);
  if (artifactsS3Endpoint) validateHttpUrl(artifactsS3Endpoint, 'FRAMINO_ARTIFACTS_S3_ENDPOINT');

  const rawArtifactsStorage = (env.FRAMINO_ARTIFACTS_STORAGE ?? 'auto').trim().toLowerCase();
  if (!['auto', 'local', 's3'].includes(rawArtifactsStorage)) {
    throw new TypeError(`Unsupported FRAMINO_ARTIFACTS_STORAGE: ${rawArtifactsStorage}`);
  }
  /** @type {ArtifactsStorageKind} */
  const artifactsStorage = rawArtifactsStorage === 'auto'
    ? (artifactsS3Bucket ? 's3' : 'local')
    : /** @type {ArtifactsStorageKind} */ (rawArtifactsStorage);

  if (artifactsStorage === 's3') {
    if (!artifactsS3Bucket || !artifactsS3AccessKeyId || !artifactsS3SecretAccessKey) {
      throw new Error('FRAMINO_ARTIFACTS_STORAGE=s3 requires FRAMINO_ARTIFACTS_S3_BUCKET, FRAMINO_ARTIFACTS_S3_ACCESS_KEY_ID, and FRAMINO_ARTIFACTS_S3_SECRET_ACCESS_KEY.');
    }
  }

  // Strict safety guard: never accidentally enable live charging.
  if (paymentMode === 'live') {
    if (!allowLivePayments) {
      throw new Error('Refusing live payment mode: FRAMINO_ALLOW_LIVE_PAYMENTS must be explicitly set to "true" after all release gates pass.');
    }
    if (paymentProvider === 'sandbox') {
      throw new Error('Sandbox payment provider cannot be used in live payment mode.');
    }
    if (paymentProvider === 'stripe') {
      if (!stripeSecretKey.startsWith('sk_' + 'live_')) {
        throw new Error('Live Stripe mode requires a live secret key.');
      }
      if (!stripeWebhookSecret) {
        throw new Error('Live Stripe mode requires STRIPE_WEBHOOK_SECRET.');
      }
    }
    if (paymentProvider === 'lemonsqueezy') {
      if (!lemonSqueezyApiKey || !lemonSqueezyStoreId || !lemonSqueezyVariantId || !lemonSqueezyWebhookSecret) {
        throw new Error('Live Lemon Squeezy mode requires API key, store ID, variant ID, and webhook secret.');
      }
    }
    if (!env.FRAMINO_SESSION_SECRET || env.FRAMINO_SESSION_SECRET.trim().length < 32) {
      throw new Error('Live mode requires FRAMINO_SESSION_SECRET (minimum 32 characters).');
    }
    if (!env.FRAMINO_LICENSE_PRIVATE_KEY_B64?.trim() || !env.FRAMINO_LICENSE_PUBLIC_KEY_B64?.trim()) {
      throw new Error('Live mode requires persistent Ed25519 license keys.');
    }
    if (artifactsStorage === 'local' && !env.FRAMINO_PRIVATE_ARTIFACTS_DIR?.trim()) {
      throw new Error('Live mode requires FRAMINO_PRIVATE_ARTIFACTS_DIR or S3/R2 private artifact storage.');
    }
    if (emailProvider === 'memory') {
      throw new Error('Live mode requires a transactional email provider (resend, postmark, or webhook) for buyer login codes.');
    }
    if (emailProvider === 'resend' && !resendApiKey) {
      throw new Error('Live resend email delivery requires RESEND_API_KEY.');
    }
    if (emailProvider === 'postmark' && !postmarkServerToken) {
      throw new Error('Live postmark email delivery requires POSTMARK_SERVER_TOKEN.');
    }
    if (emailProvider === 'webhook' && !emailWebhookUrl) {
      throw new Error('Live webhook email delivery requires FRAMINO_EMAIL_WEBHOOK_URL.');
    }
  }

  // Guard against using a live Stripe key inside test mode.
  if (paymentMode === 'test' && paymentProvider === 'stripe' && stripeSecretKey.startsWith('sk_' + 'live_')) {
    throw new Error('Refusing live Stripe key while FRAMINO_PAYMENT_MODE=test.');
  }

  let ephemeralSecrets = false;
  const sessionSecret = (env.FRAMINO_SESSION_SECRET ?? '').trim() || (() => {
    ephemeralSecrets = true;
    return randomBytes(32).toString('hex');
  })();

  const testWebhookSecret = (env.FRAMINO_TEST_WEBHOOK_SECRET ?? '').trim() || (() => {
    ephemeralSecrets = true;
    return `test_wh_${randomBytes(24).toString('hex')}`;
  })();

  let licensePrivateKeyPem = decodePemB64(env.FRAMINO_LICENSE_PRIVATE_KEY_B64);
  let licensePublicKeyPem = decodePemB64(env.FRAMINO_LICENSE_PUBLIC_KEY_B64);
  if ((licensePrivateKeyPem && !licensePublicKeyPem) || (!licensePrivateKeyPem && licensePublicKeyPem)) {
    throw new Error('License key configuration must include both the Ed25519 private key and its matching public key.');
  }
  if (!licensePrivateKeyPem || !licensePublicKeyPem) {
    if (paymentMode === 'live') {
      throw new Error('Live mode requires persistent Ed25519 license keys.');
    }
    ephemeralSecrets = true;
    const pair = generateKeyPairSync('ed25519', {
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    licensePrivateKeyPem = pair.privateKey;
    licensePublicKeyPem = pair.publicKey;
  } else {
    const derived = createPublicKey(createPrivateKey(licensePrivateKeyPem)).export({ type: 'spki', format: 'pem' });
    if (derived !== licensePublicKeyPem) {
      throw new Error('FRAMINO_LICENSE_PUBLIC_KEY_B64 does not match FRAMINO_LICENSE_PRIVATE_KEY_B64.');
    }
  }
  const exposeDevAuthCode = env.FRAMINO_EXPOSE_DEV_AUTH_CODE === 'true' && paymentMode !== 'live';

  const dataDir = resolve(APP_ROOT, (env.FRAMINO_DATA_DIR ?? '.data').trim() || '.data');
  const privateArtifactsDir = (env.FRAMINO_PRIVATE_ARTIFACTS_DIR ?? '').trim()
    ? resolve(APP_ROOT, (env.FRAMINO_PRIVATE_ARTIFACTS_DIR ?? '').trim())
    : '';
  if (privateArtifactsDir) {
    const publicDir = resolve(APP_ROOT, 'public');
    const distDir = resolve(APP_ROOT, 'dist');
    if (
      privateArtifactsDir === publicDir ||
      privateArtifactsDir.startsWith(publicDir + sep) ||
      privateArtifactsDir === distDir ||
      privateArtifactsDir.startsWith(distDir + sep)
    ) {
      throw new Error('FRAMINO_PRIVATE_ARTIFACTS_DIR must not point inside apps/web/public or apps/web/dist.');
    }
  }

  const trustedProxies = Object.freeze((env.FRAMINO_TRUSTED_PROXIES ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean));
  for (const entry of trustedProxies) {
    const [base, bits, extra] = entry.split('/');
    const ipv4 = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(base ?? '')
      && (base ?? '').split('.').every((part) => Number(part) <= 255);
    const ipv6 = !entry.includes('/') && /^[0-9a-fA-F:]+$/.test(entry) && entry.includes(':');
    const cidrOk = extra === undefined && bits !== undefined && /^\d{1,2}$/.test(bits) && Number(bits) <= 32 && ipv4;
    if (entry.includes('/') ? !cidrOk : !(ipv4 || ipv6)) {
      throw new TypeError(`Invalid FRAMINO_TRUSTED_PROXIES entry: ${entry}`);
    }
  }

  const downloadTtlSeconds = Number(env.FRAMINO_DOWNLOAD_TTL_SECONDS ?? 300);
  if (!Number.isInteger(downloadTtlSeconds) || downloadTtlSeconds < 30 || downloadTtlSeconds > 3600) {
    throw new RangeError('FRAMINO_DOWNLOAD_TTL_SECONDS must be between 30 and 3600');
  }

  return Object.freeze({
    port,
    host,
    publicUrl: rawUrl,
    paymentMode,
    paymentProvider,
    allowLivePayments,
    stripeSecretKey,
    stripeWebhookSecret,
    stripeLaunchKitPriceId,
    lemonSqueezyApiKey,
    lemonSqueezyStoreId,
    lemonSqueezyVariantId,
    lemonSqueezyWebhookSecret,
    testWebhookSecret,
    sessionSecret,
    licensePrivateKeyPem,
    licensePublicKeyPem,
    licenseKeyFingerprint: keyFingerprint(licensePublicKeyPem),
    storeAdapter,
    databaseUrl,
    pgSslMode,
    pgAutoMigrate,
    emailProvider,
    emailFrom,
    emailApiUrl,
    resendApiKey,
    postmarkServerToken,
    emailWebhookUrl,
    emailWebhookSecret,
    emailWebhookBearerToken,
    artifactsStorage,
    artifactsS3Bucket,
    artifactsS3Region,
    artifactsS3Endpoint,
    artifactsS3Prefix,
    artifactsS3AccessKeyId,
    artifactsS3SecretAccessKey,
    artifactsS3ForcePathStyle,
    artifactsManifestPublicKeyPem,
    dataDir,
    privateArtifactsDir,
    downloadTtlSeconds,
    ephemeralSecrets,
    exposeDevAuthCode,
    statelessRuntime,
    trustedProxies,
  });
}

export { APP_ROOT, REPO_ROOT };
