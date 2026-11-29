/**
 * Migrates, then seeds demo data + 30-day history only when the database is empty.
 * Safe to run on every start (docker compose runs it before the other services).
 */
import { createPool, databaseUrlFromEnv } from '../pool';
import { runMigrations } from '../migrate';
import { isDatabaseEmpty, seedDemoData } from '../seed/seed';
import { backfillHistory } from '../seed/backfill';

const db = createPool(databaseUrlFromEnv(), 2);
try {
  await runMigrations(db);
  if (await isDatabaseEmpty(db)) {
    await seedDemoData(db);
    await backfillHistory(db, { appBaseUrl: process.env.APP_BASE_URL });
  } else {
    console.log('database already has data: skipping seed');
  }
} finally {
  await db.end();
}
