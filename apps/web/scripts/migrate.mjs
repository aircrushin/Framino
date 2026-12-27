// @ts-check
/**
 * Run PostgreSQL commerce schema migrations (`apps/web/migrations/001_commerce_schema.sql`).
 * Requires DATABASE_URL or FRAMINO_DATABASE_URL.
 */
import { PostgresCommerceStore } from '../src/commerce/postgres-store.mjs';

const databaseUrl = (process.env.FRAMINO_DATABASE_URL ?? process.env.DATABASE_URL ?? '').trim();
if (!databaseUrl) {
  console.error('[framino/web migrate] DATABASE_URL (or FRAMINO_DATABASE_URL) is required.');
  process.exit(1);
}

const store = new PostgresCommerceStore({
  databaseUrl,
  sslMode: (process.env.FRAMINO_PG_SSL_MODE ?? '').trim() || undefined,
  autoMigrate: false,
});

try {
  await store.migrate();
  console.log('[framino/web migrate] OK: applied 001_commerce_schema.');
} finally {
  await store.close();
}
