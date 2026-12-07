import pg from 'pg';
import { ensureAppRole } from './appRole.js';
import { createPool } from './pool.js';
import { runMigrations } from './migrate.js';
import { seedDemoData } from './seed/seed.js';

/** Password of every demo user in test databases (tests only; real installs use DEMO_USER_PASSWORD). */
export const TEST_USER_PASSWORD = 'test-only-demo-password';

/** Password of each test database's limited app user (tests only; real installs use APP_DB_PASSWORD). */
export const TEST_APP_DB_PASSWORD = 'test-only-app-db-password-never-use-outside-vitest';

/**
 * Creates a brand-new database (dropping any old one with that name), migrates and seeds it as the owner,
 * then returns a pool signed in as that database's own limited app user, just like the API and worker
 * in a real install. Integration tests use this so they never touch demo data. Each test file passes its own name.
 */
export async function createFreshTestDatabase(baseUrl, databaseName) {
  const appRole = `${databaseName}_app`;
  const adminUrl = new URL(baseUrl);
  adminUrl.pathname = '/postgres';
  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${admin.escapeIdentifier(databaseName)} WITH (FORCE)`);
  await admin.query(`DROP ROLE IF EXISTS ${admin.escapeIdentifier(appRole)}`);
  await admin.query(`CREATE DATABASE ${admin.escapeIdentifier(databaseName)}`);
  await admin.end();
  const ownerUrl = new URL(baseUrl);
  ownerUrl.pathname = `/${databaseName}`;
  const owner = createPool(ownerUrl.toString(), 2);
  try {
    await runMigrations(owner, () => undefined);
    await ensureAppRole(owner, { role: appRole, password: TEST_APP_DB_PASSWORD });
    await seedDemoData(owner, { password: TEST_USER_PASSWORD, log: () => undefined });
  } finally {
    await owner.end();
  }
  const appUrl = new URL(ownerUrl);
  appUrl.username = appRole;
  appUrl.password = TEST_APP_DB_PASSWORD;
  return createPool(appUrl.toString(), 5);
}
