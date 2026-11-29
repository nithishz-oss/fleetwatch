import pg from 'pg';
import { createPool, type Db } from './pool';
import { runMigrations } from './migrate';
import { seedDemoData } from './seed/seed';

/**
 * Creates a brand-new database (dropping any old one with that name), migrates and seeds it.
 * Integration tests use this so they never touch demo data. Each test file passes its own name.
 */
export async function createFreshTestDatabase(baseUrl: string, databaseName: string): Promise<Db> {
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
