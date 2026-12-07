import { createPool, databaseUrlFromEnv } from '../pool.js';
import { runMigrations } from '../migrate.js';

const db = createPool(databaseUrlFromEnv(), 2);
try {
  const applied = await runMigrations(db);
  console.log(applied.length ? `applied ${applied.length} migration(s)` : 'database is up to date');
} finally {
  await db.end();
}
