/** Drops everything, then migrates, seeds and backfills 30 days of history. Development only. */
import { createPool, databaseUrlFromEnv } from '../pool.js';
import { runMigrations } from '../migrate.js';
import { seedDemoData } from '../seed/seed.js';
import { backfillHistory } from '../seed/backfill.js';

const db = createPool(databaseUrlFromEnv(), 2);
try {
  await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  console.log('database wiped');
  await runMigrations(db);
  await seedDemoData(db);
  await backfillHistory(db, { appBaseUrl: process.env.APP_BASE_URL });
} finally {
  await db.end();
}
