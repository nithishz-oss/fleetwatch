/** Drops everything, then migrates, seeds and backfills 30 days of history. Development only. */
import { appDbPasswordFromEnv, assertOwnerPassword, ensureAppRole } from '../appRole.js';
import { createPool, databaseUrlFromEnv } from '../pool.js';
import { runMigrations } from '../migrate.js';
import { demoPasswordFromEnv, seedDemoData } from '../seed/seed.js';
import { backfillHistory } from '../seed/backfill.js';

// Every value is checked before anything is wiped.
const password = demoPasswordFromEnv();
const databaseUrl = databaseUrlFromEnv();
assertOwnerPassword(databaseUrl);
const appDbPassword = appDbPasswordFromEnv();
const db = createPool(databaseUrl, 2);
try {
  await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  console.log('database wiped');
  await runMigrations(db);
  await ensureAppRole(db, { password: appDbPassword });
  await seedDemoData(db, { password });
  await backfillHistory(db, { appBaseUrl: process.env.APP_BASE_URL });
} finally {
  await db.end();
}
