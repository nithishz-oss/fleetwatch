/**
 * Migrates, then seeds demo data + 30-day history only when the database is empty.
 * The demo users' password comes from DEMO_USER_PASSWORD (required for that first seed).
 * Then creates or updates the limited database user the API and worker sign in as (APP_DB_PASSWORD).
 * Safe to run on every start (docker compose runs it before the other services).
 */
import { appDbPasswordFromEnv, assertOwnerPassword, ensureAppRole } from '../appRole.js';
import { createPool, databaseUrlFromEnv } from '../pool.js';
import { runMigrations } from '../migrate.js';
import { demoPasswordFromEnv, isDatabaseEmpty, seedDemoData } from '../seed/seed.js';
import { backfillHistory } from '../seed/backfill.js';

const databaseUrl = databaseUrlFromEnv();
assertOwnerPassword(databaseUrl);
const appDbPassword = appDbPasswordFromEnv();
const db = createPool(databaseUrl, 2);
try {
  await runMigrations(db);
  await ensureAppRole(db, { password: appDbPassword });
  if (await isDatabaseEmpty(db)) {
    await seedDemoData(db, { password: demoPasswordFromEnv() });
    await backfillHistory(db, { appBaseUrl: process.env.APP_BASE_URL });
  } else {
    console.log('database already has data: skipping seed');
  }
} finally {
  await db.end();
}
