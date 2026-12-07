import { secretErrorMessage, secretProblem } from '@fleet/core';

/**
 * The database user the API and worker sign in as. It can read and write rows, but it cannot create, change
 * or drop tables, create users or databases, or touch the migration history. Only the migrate step signs in
 * as the owner (the Postgres bootstrap user), and only to change the schema.
 */
export const APP_DB_ROLE = 'fleetwatch_app';

const ROLE_NAME = /^[a-z_][a-z0-9_]{0,62}$/;

/** APP_DB_PASSWORD from the environment, or an error saying how to set it. */
export function appDbPasswordFromEnv(env = process.env) {
  const password = env.APP_DB_PASSWORD;
  const problem = secretProblem(password);
  if (problem) throw new Error(secretErrorMessage('APP_DB_PASSWORD', problem));
  return password;
}

/**
 * Creates the app's database user (or updates its password to match .env) and grants exactly what it needs.
 * Run as the owner after migrations; safe to run on every start.
 */
export async function ensureAppRole(db, { password, role = APP_DB_ROLE }) {
  if (!ROLE_NAME.test(role)) throw new Error(`Invalid database role name: ${role}`);
  const client = await db.connect();
  try {
    const name = client.escapeIdentifier(role);
    const { rows } = await client.query('SELECT current_database() AS database');
    const database = client.escapeIdentifier(rows[0].database);
    await client.query('BEGIN');
    const exists = (await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [role])).rowCount > 0;
    // Passwords can't be sent as query parameters in CREATE/ALTER ROLE, so the value is escaped as a literal.
    await client.query(
      `${exists ? 'ALTER' : 'CREATE'} ROLE ${name} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
       PASSWORD ${client.escapeLiteral(password)}`,
    );
    // Only listed users may connect; no temporary tables for the app.
    await client.query(`REVOKE ALL ON DATABASE ${database} FROM PUBLIC`);
    await client.query(`GRANT CONNECT ON DATABASE ${database} TO ${name}`);
    await client.query(`GRANT USAGE ON SCHEMA public TO ${name}`);
    await client.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${name}`);
    await client.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${name}`);
    // Tables added by later migrations get the same rights automatically.
    await client.query(
      `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${name}`,
    );
    await client.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO ${name}`);
    await client.query(`REVOKE ALL ON TABLE schema_migrations FROM ${name}`);
    // The worker manages daily reading partitions through these two owner-rights functions (migration 006).
    await client.query(`GRANT EXECUTE ON FUNCTION ensure_metrics_partitions(date, date) TO ${name}`);
    await client.query(`GRANT EXECUTE ON FUNCTION drop_metrics_partitions_before(date) TO ${name}`);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Refuses a missing, short or published owner password (POSTGRES_PASSWORD, passed to the migrate step as
 * PGPASSWORD or inside DATABASE_URL), so the database never runs with a password anyone could know.
 */
export function assertOwnerPassword(databaseUrl, env = process.env) {
  const fromUrl = decodeURIComponent(new URL(databaseUrl).password);
  const problem = secretProblem(fromUrl || env.PGPASSWORD);
  if (problem) throw new Error(secretErrorMessage('POSTGRES_PASSWORD', problem));
}
