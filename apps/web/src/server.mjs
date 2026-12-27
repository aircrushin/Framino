// @ts-check
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { APP_ROOT, loadConfig } from './config.mjs';
import { createWebApp } from './app.mjs';
import { getShowcaseSummary } from './catalog/showcase.mjs';

/**
 * Load optional local .env.local or .env without overriding already-set process environment variables.
 * @param {string} filename
 */
function loadDotEnvIfPresent(filename) {
  const full = join(APP_ROOT, filename);
  if (!existsSync(full)) return;
  const lines = readFileSync(full, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (!key || Object.hasOwn(process.env, key)) continue;
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    process.env[key] = val;
  }
}

loadDotEnvIfPresent('.env.local');
loadDotEnvIfPresent('.env');

const config = loadConfig(process.env);
const app = createWebApp({ config });
const server = createServer((req, res) => {
  app.handler(req, res).catch((err) => {
    console.error('[framino/web] unhandled request error:', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'Internal server error.' }));
      return;
    }
    res.destroy();
  });
});

server.listen(config.port, config.host, () => {
  const showcase = getShowcaseSummary();
  console.log(
    `[framino/web] listening on http://${config.host}:${config.port} ` +
    `(public=${config.publicUrl}, paymentMode=${config.paymentMode}, provider=${config.paymentProvider}, ` +
    `store=${app.store.adapterName}, email=${app.emailSender.provider}, storage=${app.artifactStorage.mode}, ` +
    `showcase=${showcase.publishedCount}/${showcase.totalSlots}, key=${config.licenseKeyFingerprint})`
  );
  if (config.ephemeralSecrets) {
    console.log('[framino/web] using ephemeral local development secrets (do not use for live commerce).');
  }
});

/** @param {string} signal */
function shutdown(signal) {
  console.log(`[framino/web] received ${signal}, shutting down...`);
  server.close(async () => {
    try {
      await app.store.close?.();
    } finally {
      process.exit(0);
    }
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
