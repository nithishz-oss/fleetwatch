import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appDbPasswordFromEnv, assertOwnerPassword } from './appRole.js';
import { createFreshTestDatabase } from './testing.js';

/** Set TEST_DATABASE_URL to run the database part against a real Postgres. */
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const LONG = 'a'.repeat(40);

describe('database passwords', () => {
  it('requires APP_DB_PASSWORD to be set, long and not a published example', () => {
    expect(() => appDbPasswordFromEnv({})).toThrow(/^APP_DB_PASSWORD is not set\. Set it in \.env/);
    expect(() => appDbPasswordFromEnv({ APP_DB_PASSWORD: 'short' })).toThrow(/shorter than 32 characters/);
    expect(appDbPasswordFromEnv({ APP_DB_PASSWORD: LONG })).toBe(LONG);
  });

  it('refuses the old built-in owner password, from the URL or from PGPASSWORD', () => {
    expect(() => assertOwnerPassword('postgres://vessel:vessel@db:5432/vessel', {})).toThrow(
      /^POSTGRES_PASSWORD is a published example value/,
    );
    expect(() => assertOwnerPassword('postgres://vessel@db:5432/vessel', {})).toThrow(/POSTGRES_PASSWORD is not set/);
    expect(() => assertOwnerPassword('postgres://vessel@db:5432/vessel', { PGPASSWORD: 'vessel' })).toThrow(
      /published example/,
    );
    expect(() => assertOwnerPassword('postgres://vessel@db:5432/vessel', { PGPASSWORD: LONG })).not.toThrow();
    expect(() => assertOwnerPassword(`postgres://vessel:${LONG}@db:5432/vessel`, {})).not.toThrow();
  });
});

describe.skipIf(!TEST_DATABASE_URL)('limited app database user (integration)', () => {
  let db;
  const today = "(now() AT TIME ZONE 'UTC')::date";

  /** The Postgres error message for a statement the app user must not be allowed to run. */
  async function refusal(sql) {
    try {
      await db.query(sql);
    } catch (error) {
      return error.message;
    }
    return 'allowed';
  }

  beforeAll(async () => {
    db = await createFreshTestDatabase(TEST_DATABASE_URL, 'fleetwatch_test_app_role');
  });
  afterAll(async () => {
    await db?.end();
  });

  it('signs in as its own user, which is not a superuser and cannot create users or databases', async () => {
    const { rows } = await db.query(
      'SELECT current_user AS name, rolsuper, rolcreaterole, rolcreatedb FROM pg_roles WHERE rolname = current_user',
    );
    expect(rows[0]).toEqual({
      name: 'fleetwatch_test_app_role_app',
      rolsuper: false,
      rolcreaterole: false,
      rolcreatedb: false,
    });
  });

  it('can read and write rows', async () => {
    expect((await db.query('SELECT count(*)::int AS n FROM users')).rows[0].n).toBeGreaterThan(0);
    await db.query("UPDATE settings SET value = value WHERE key = 'missed_updates_default'");
    await db.query("SELECT pg_notify('alert_changed', '{}')");
  });

  it('cannot create, change or drop tables, or touch the migration history', async () => {
    expect(await refusal('CREATE TABLE intruder (id int)')).toMatch(/permission denied for schema public/);
    expect(await refusal('CREATE TEMP TABLE intruder (id int)')).toMatch(/permission denied/);
    expect(await refusal('DROP TABLE users')).toMatch(/must be owner of table users/);
    expect(await refusal('ALTER TABLE users ADD COLUMN intruder int')).toMatch(/must be owner of table users/);
    expect(await refusal('TRUNCATE alerts')).toMatch(/permission denied for table alerts/);
    expect(await refusal('SELECT * FROM schema_migrations')).toMatch(/permission denied for table schema_migrations/);
    expect(await refusal("CREATE ROLE intruder LOGIN PASSWORD 'x'")).toMatch(/permission denied to create role/);
  });

  it('manages daily reading partitions only through the owner-rights functions, within their date limits', async () => {
    expect((await db.query(`SELECT ensure_metrics_partitions(${today}, ${today} + 2) AS created`)).rows[0]).toEqual({
      created: expect.any(Number),
    });
    expect(await refusal(`SELECT drop_metrics_partitions_before(${today} - 30)`)).toBe('allowed');
    expect(await refusal(`SELECT ensure_metrics_partitions(${today}, ${today} + 3650)`)).toMatch(
      /outside the allowed range/,
    );
    expect(await refusal(`SELECT drop_metrics_partitions_before(${today} + 1)`)).toMatch(
      /would drop readings from the last 30 days/,
    );
  });
});
