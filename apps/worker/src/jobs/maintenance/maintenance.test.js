import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFreshTestDatabase } from '@fleet/db';
import { applyRetention, ensurePartitions, refreshUptime } from './maintenance.js';

/** Set TEST_DATABASE_URL to run this integration test against a real Postgres. */
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

describe.skipIf(!TEST_DATABASE_URL)('maintenance jobs as the limited app database user (integration)', () => {
  let db;

  beforeAll(async () => {
    db = await createFreshTestDatabase(TEST_DATABASE_URL, 'fleetwatch_test_maintenance');
  });
  afterAll(async () => {
    await db?.end();
  });

  it('creates the coming days’ reading partitions, applies retention and refreshes uptime', async () => {
    await ensurePartitions(db);
    const partitions = await db.query(
      `SELECT count(*)::int AS n FROM pg_inherits i JOIN pg_class p ON p.oid = i.inhparent WHERE p.relname = 'metrics_raw'`,
    );
    expect(partitions.rows[0].n).toBeGreaterThanOrEqual(3);
    await expect(applyRetention(db)).resolves.toBeUndefined();
    await expect(refreshUptime(db)).resolves.toBeUndefined();
  });
});
