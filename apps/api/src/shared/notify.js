/** Tells listeners (live updates, worker caches) that something changed. */
export async function publishChange(db, channel, payload = {}) {
  await db.query('SELECT pg_notify($1, $2)', [channel, JSON.stringify(payload)]);
}
