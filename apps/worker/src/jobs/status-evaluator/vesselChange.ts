import type { Breach } from '@fleet/contracts';
import { SEVERITY_FOR_ALERT_TYPE } from '@fleet/contracts';
import { alertTypeFor, describeAlertIssue, type VesselState } from '@fleet/core';
import type { DbClient } from '@fleet/db';
import { handleClosedAlertEmails, queueOpenedEmails } from '../../shared/alertEmails';
import type { MonitoredLink, StoredVesselState } from './evaluator.repo';

export interface VesselChange {
  vesselId: string;
  previous: StoredVesselState;
  next: VesselState;
  links: MonitoredLink[];
  primaryBreaches: Breach[];
  now: Date;
}

export const hasStatusChanged = (change: Pick<VesselChange, 'previous' | 'next'>) =>
  change.previous.status !== change.next.status || change.previous.cause !== change.next.cause;

async function saveVesselState(client: DbClient, change: VesselChange): Promise<void> {
  await client.query(
    `INSERT INTO vessel_status (vessel_id, status, cause, on_backup, active_link_id, since, evaluated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $6)
     ON CONFLICT (vessel_id) DO UPDATE SET status = excluded.status, cause = excluded.cause, on_backup = excluded.on_backup,
       active_link_id = excluded.active_link_id, evaluated_at = excluded.evaluated_at,
       since = CASE WHEN $7 THEN excluded.since ELSE vessel_status.since END`,
    [change.vesselId, change.next.status, change.next.cause, change.next.onBackup, change.next.activeLinkId, change.now, hasStatusChanged(change)],
  );
  if (!hasStatusChanged(change)) return;
  await client.query(
    `INSERT INTO status_changes (subject_type, subject_id, from_status, to_status, cause, changed_at) VALUES ('VESSEL', $1, $2, $3, $4, $5)`,
    [change.vesselId, change.previous.status, change.next.status, change.next.cause, change.now],
  );
}

async function closeOpenAlert(client: DbClient, change: VesselChange, appBaseUrl: string): Promise<boolean> {
  const { rows } = await client.query(
    `UPDATE alerts SET state = 'RESOLVED', resolved_at = $2 WHERE vessel_id = $1 AND state <> 'RESOLVED' RETURNING id`,
    [change.vesselId, change.now],
  );
  // Say why it closed: back to normal, or replaced by a different problem (e.g. backup → Offline).
  const nextType = alertTypeFor(change.next);
  const reason = nextType ? { reason: 'changed', nextType } : { reason: 'back_to_normal' };
  for (const row of rows) {
    await client.query(`INSERT INTO alert_events (alert_id, kind, data, created_at) VALUES ($1, 'RESOLVED', $2, $3)`, [row.id, reason, change.now]);
    await handleClosedAlertEmails(client, row.id, change.next.cause === 'NONE', appBaseUrl);
  }
  return rows.length > 0;
}

async function openAlert(client: DbClient, change: VesselChange, appBaseUrl: string): Promise<boolean> {
  const type = alertTypeFor(change.next);
  if (!type) return false;
  const primary = change.links.find((link) => link.role === 'PRIMARY');
  const backup = change.links.find((link) => link.id === change.next.activeLinkId && link.role === 'BACKUP');
  const summary = describeAlertIssue({
    type,
    primaryProvider: primary?.provider ?? null,
    backupProvider: backup?.provider ?? null,
    breaches: change.primaryBreaches,
  });
  const { rows } = await client.query(
    `INSERT INTO alerts (vessel_id, type, severity, summary, opened_at) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [change.vesselId, type, SEVERITY_FOR_ALERT_TYPE[type], summary, change.now],
  );
  await client.query(`INSERT INTO alert_events (alert_id, kind, created_at) VALUES ($1, 'OPENED', $2)`, [rows[0].id, change.now]);
  await queueOpenedEmails(client, rows[0].id, appBaseUrl);
  return true;
}

/**
 * Applies one vessel's change in a single transaction: status, history row, alert open/close and emails.
 * Returns true when an alert was opened or closed.
 */
export async function applyVesselChange(client: DbClient, change: VesselChange, appBaseUrl: string): Promise<boolean> {
  await saveVesselState(client, change);
  const alertTypeChanged = alertTypeFor(change.previous) !== alertTypeFor(change.next);
  if (!alertTypeChanged) return false;
  const closed = await closeOpenAlert(client, change, appBaseUrl);
  const opened = await openAlert(client, change, appBaseUrl);
  await client.query("SELECT pg_notify('alert_changed', $1)", [JSON.stringify({ vesselId: change.vesselId })]);
  return closed || opened;
}
