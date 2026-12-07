import { LIMITS } from '@fleet/contracts';
import { summariseHistory } from '@fleet/core';
import { logger } from '../../shared/logger.js';

const EVENT_RETENTION_DAYS = 90;
const EMAIL_RETENTION_DAYS = 30;
const DAY = 86_400_000;

/** Keeps daily reading partitions ready for today and the next 2 days. */
export async function ensurePartitions(db) {
  const { rows } = await db.query(
    "SELECT ensure_metrics_partitions((now() AT TIME ZONE 'UTC')::date, (now() AT TIME ZONE 'UTC')::date + 2) AS created",
  );
  if (rows[0].created > 0) logger.info({ created: rows[0].created }, 'reading partitions created');
}

/** Drops readings older than 30 days (whole partitions), old events/emails and expired sign-in sessions. */
export async function applyRetention(db) {
  const { rows } = await db.query(
    "SELECT drop_metrics_partitions_before((now() AT TIME ZONE 'UTC')::date - $1::int) AS dropped",
    [LIMITS.historyDays],
  );
  await db.query('DELETE FROM status_changes WHERE changed_at < now() - make_interval(days => $1)', [
    EVENT_RETENTION_DAYS,
  ]);
  await db.query("DELETE FROM alerts WHERE state = 'RESOLVED' AND resolved_at < now() - make_interval(days => $1)", [
    EVENT_RETENTION_DAYS,
  ]);
  await db.query('DELETE FROM notifications WHERE created_at < now() - make_interval(days => $1)', [
    EMAIL_RETENTION_DAYS,
  ]);
  await db.query("DELETE FROM sim_scenarios WHERE ends_at < now() - interval '1 day'");
  await db.query('DELETE FROM user_sessions WHERE expires_at < now()');
  logger.info({ droppedPartitions: rows[0].dropped }, 'retention applied');
}

/** Stores each vessel's "connected time, last 24h" so lists and the dashboard read it cheaply. */
export async function refreshUptime(db) {
  const now = new Date();
  const from = new Date(now.getTime() - DAY);
  const [{ rows: vessels }, { rows: before }, { rows: changes }] = await Promise.all([
    db.query('SELECT id, created_at FROM vessels WHERE decommissioned_at IS NULL'),
    db.query(
      `SELECT DISTINCT ON (subject_id) subject_id, to_status AS status, cause FROM status_changes
       WHERE subject_type = 'VESSEL' AND changed_at <= $1 ORDER BY subject_id, changed_at DESC, id DESC`,
      [from],
    ),
    db.query(
      `SELECT subject_id, changed_at, to_status, cause FROM status_changes
       WHERE subject_type = 'VESSEL' AND changed_at > $1 ORDER BY changed_at, id`,
      [from],
    ),
  ]);
  const stateBefore = new Map(before.map((row) => [row.subject_id, { status: row.status, cause: row.cause }]));
  const ids = [];
  const uptimes = [];
  for (const vessel of vessels) {
    const summary = summariseHistory({
      from,
      to: now,
      now,
      vesselCreatedAt: vessel.created_at,
      stateBeforeRange: stateBefore.get(vessel.id) ?? { status: 'ONLINE', cause: 'NONE' },
      changesInRange: changes
        .filter((c) => c.subject_id === vessel.id)
        .map((c) => ({ changedAt: c.changed_at, toStatus: c.to_status, cause: c.cause })),
    });
    ids.push(vessel.id);
    uptimes.push(summary.hadInternetPct);
  }
  await db.query(
    'UPDATE vessel_status vs SET uptime_24h = u.uptime FROM unnest($1::uuid[], $2::real[]) AS u(id, uptime) WHERE vs.vessel_id = u.id',
    [ids, uptimes],
  );
}
