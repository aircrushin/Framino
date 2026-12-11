// @ts-check
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { createWebApp } from '../src/app.mjs';

/** @type {ReturnType<typeof createWebApp> | null} */
let cachedApp = null;

function getApp() {
  if (cachedApp) return cachedApp;
  const env = { ...process.env };
  // A data directory is not a shared store: CommerceStore keeps one in-memory snapshot per instance.
  // loadConfig() forces payments off and the auth routes refuse sign-in while this flag is set.
  if (env.VERCEL) {
    env.FRAMINO_STATELESS_RUNTIME = 'true';
    if (!env.FRAMINO_DATA_DIR) {
      env.FRAMINO_DATA_DIR = join(tmpdir(), 'framino-web-data');
    }
  }
  if (env.VERCEL_URL && !env.FRAMINO_PUBLIC_URL) {
    env.FRAMINO_PUBLIC_URL = `https://${env.VERCEL_URL}`;
  }
  const config = loadConfig(env);
  cachedApp = createWebApp({ config });
  return cachedApp;
}

/**
 * Vercel Serverless Function entrypoint.
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 */
export default async function handler(req, res) {
  const app = getApp();
  return app.handler(req, res);
}
