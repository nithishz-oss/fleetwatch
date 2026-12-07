import { appDbPasswordFromEnv, assertOwnerPassword, ensureAppRole } from '../appRole.js';
import { createPool, databaseUrlFromEnv } from '../pool.js';
import { runMigrations } from '../migrate.js';

const databaseUrl = databaseUrlFromEnv();
assertOwnerPassword(databaseUrl);
const appDbPassword = appDbPasswordFromEnv();
const db = createPool(databaseUrl, 2);
try {
  const applied = await runMigrations(db);
  await ensureAppRole(db, { password: appDbPassword });
  console.log(applied.length ? `applied ${applied.length} migration(s)` : 'database is up to date');
} finally {
  await db.end();
}
