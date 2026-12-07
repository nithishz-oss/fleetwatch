import pg from 'pg';

// COUNT(*) and bigint ids come back as strings by default; our values fit safely in a JS number.
pg.types.setTypeParser(20, (value) => Number(value));

/** Anything that can run a query: the pool or a client inside a transaction. */

/** One shared connection pool per process. */
export function createPool(connectionString, max = 10) {
  return new pg.Pool({ connectionString, max });
}

/** Runs `work` inside BEGIN/COMMIT; rolls back on any error. */
export async function withTransaction(db, work) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

/** Reads DATABASE_URL or fails with a clear message. */
export function databaseUrlFromEnv() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set. Copy .env.example to .env or export DATABASE_URL.');
  return url;
}
