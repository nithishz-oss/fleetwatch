import type { Queryable } from '@fleet/db';

export type ChangeChannel = 'vessel_status_changed' | 'alert_changed' | 'settings_changed';

/** Tells listeners (live updates, worker caches) that something changed. */
export async function publishChange(db: Queryable, channel: ChangeChannel, payload: Record<string, unknown> = {}): Promise<void> {
  await db.query('SELECT pg_notify($1, $2)', [channel, JSON.stringify(payload)]);
}
