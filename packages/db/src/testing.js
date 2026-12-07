import pg from 'pg';
import { createPool } from './pool.js';
import { runMigrations } from './migrate.js';
import { seedDemoData } from './seed/seed.js';

/**
 * Creates a brand-new database (dropping any old one with that name), migrates and seeds it.
 * Integration tests use this so they never touch demo data. Each test file passes its own name.
 */
export async function createFreshTestDatabase(baseUrl, databaseName) {
  const adminUrl = new URL(baseUrl);
  adminUrl.pathname = '/postgres';
  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
  await admin.query(`CREATE DATABASE "${databaseName}"`);
  await admin.end();
  const testUrl = new URL(baseUrl);
  testUrl.pathname = `/${databaseName}`;
  const db = createPool(testUrl.toString(), 5);
  await runMigrations(db, () => undefined);
  await seedDemoData(db, () => undefined);
  return db;
}
