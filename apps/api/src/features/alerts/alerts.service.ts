import {
  ALERT_TYPES,
  LIMITS,
  type AlertCounts,
  type AlertDetail,
  type AlertListItem,
  type AlertsQuery,
  type EmailSummary,
  type Paged,
} from '@fleet/contracts';
import { canApplyAlertAction } from '@fleet/core';
import { type Db, type DbClient, withTransaction } from '@fleet/db';
import { ConflictError, LimitReachedError, NotFoundError } from '../../shared/errors';
import type { Actor } from '../../shared/http';
import { publishChange } from '../../shared/notify';
import { toPaged, totalFor } from '../../shared/pagination';
import { assertCan } from '../../shared/rbac';
import { iso } from '../../shared/time';
import { createAlertsRepo, type AlertRow } from './alerts.repo';

const NOTES_SHOWN = 20;

function summariseEmails(row: AlertRow): EmailSummary {
  const base = { sentCount: row.sent_count, waitingUntil: iso(row.waiting_until), nextReminderAt: null };
  const remindersStopped = row.acknowledged_at !== null && row.sent_count > 0;
  if (row.sent_count > 0) return { ...base, state: 'SENT', remindersStopped };
  if (row.retrying_count > 0) return { ...base, state: 'TRYING', remindersStopped };
  if (row.waiting_until) return { ...base, state: 'WAITING', remindersStopped };
  if (row.failed_count > 0) return { ...base, state: 'FAILED', remindersStopped };
  if (row.cancelled_count > 0) return { ...base, state: 'NOT_NEEDED', remindersStopped };
  return { ...base, state: 'NONE', remindersStopped };
}

export function toAlertListItem(row: AlertRow): AlertListItem {
  return {
    id: row.id,
    vesselId: row.vessel_id,
    vesselName: row.vessel_name,
    type: row.type,
    severity: row.severity,
    state: row.state,
    summary: row.summary,
    openedAt: row.opened_at.toISOString(),
    acknowledgedAt: iso(row.acknowledged_at),
    acknowledgedBy: row.acknowledged_by ? { id: row.acknowledged_by, name: row.acknowledged_by_name ?? 'Someone' } : null,
    resolvedAt: iso(row.resolved_at),
    email: summariseEmails(row),
  };
}

export interface AlertsReader {
  listActiveForVessel(vesselId: string): Promise<AlertListItem[]>;
  closeAlertsForRetiredVessel(vesselId: string, client: DbClient): Promise<void>;
}

export function createAlertsService(deps: { db: Db }) {
  const repo = createAlertsRepo(deps.db);

  async function lockOrThrow(alertId: string, client: DbClient) {
    const alert = await repo.lockAlert(alertId, client);
    if (!alert) throw new NotFoundError('alert');
    return alert;
  }

  return {
    async listAlerts(query: AlertsQuery): Promise<Paged<AlertListItem>> {
      const rows = await repo.listPage(query);
      return toPaged(rows.map(toAlertListItem), await totalFor(rows, query, () => repo.countMatching(query)), query);
    },

    async countAlerts(state: 'open' | 'closed', vesselId?: string): Promise<AlertCounts> {
      const rows = await repo.countByType(state, vesselId);
      const byType = Object.fromEntries(ALERT_TYPES.map((type) => [type, 0])) as AlertCounts['byType'];
      for (const row of rows) byType[row.type] = row.count;
      return { open: rows.reduce((sum, row) => sum + row.count, 0), byType };
    },

    async getAlert(actor: Actor, alertId: string): Promise<AlertDetail> {
      const row = await repo.findById(alertId);
      if (!row) throw new NotFoundError('alert');
      const [timeline, notes, noteCounts] = await Promise.all([
        repo.listTimeline(alertId),
        repo.listNotes(alertId, NOTES_SHOWN),
        repo.countNotes(alertId, actor.id),
      ]);
      return {
        ...toAlertListItem(row),
        timeline: timeline.map((entry) => ({
          id: String(entry.id),
          kind: entry.kind as AlertDetail['timeline'][number]['kind'],
          at: entry.created_at.toISOString(),
          actorName: entry.actor_name,
          data: entry.data,
        })),
        notes: notes.map((note) => ({ id: String(note.id), userName: note.user_name, body: note.body, createdAt: note.created_at.toISOString() })),
        myNoteCount: noteCounts.mine,
        totalNoteCount: noteCounts.total,
      };
    },

    /** "I'm on it": moves OPEN → ACKNOWLEDGED and stops reminder emails. */
    async acknowledgeAlert(actor: Actor, alertId: string): Promise<AlertDetail> {
      assertCan(actor, 'acknowledgeAlerts');
      await withTransaction(deps.db, async (client) => {
        const alert = await lockOrThrow(alertId, client);
        if (!canApplyAlertAction(alert.state, 'ACKNOWLEDGE')) {
          throw new ConflictError(alert.state === 'RESOLVED' ? 'This alert is already closed.' : 'Someone is already on it.');
        }
        await repo.markAcknowledged(alertId, actor.id, client);
        await repo.insertEvent(alertId, 'ACKNOWLEDGED', actor.id, {}, client);
        await repo.cancelWaitingReminders(alertId, client);
      });
      await publishChange(deps.db, 'alert_changed', { alertId });
      return this.getAlert(actor, alertId);
    },

    async addNoteToAlert(actor: Actor, alertId: string, body: string): Promise<AlertDetail> {
      assertCan(actor, 'addNotes');
      await withTransaction(deps.db, async (client) => {
        await lockOrThrow(alertId, client);
        const counts = await repo.countNotes(alertId, actor.id, client);
        if (counts.mine >= LIMITS.notesPerPersonPerAlert) {
          throw new LimitReachedError(`You can add up to ${LIMITS.notesPerPersonPerAlert} notes to one alert.`);
        }
        if (counts.total >= LIMITS.notesPerAlert) throw new LimitReachedError(`This alert already has ${LIMITS.notesPerAlert} notes.`);
        await repo.insertNote(alertId, actor.id, body, client);
        await repo.insertEvent(alertId, 'NOTE', actor.id, {}, client);
      });
      await publishChange(deps.db, 'alert_changed', { alertId });
      return this.getAlert(actor, alertId);
    },

    async listActiveForVessel(vesselId: string): Promise<AlertListItem[]> {
      return (await repo.listActiveForVessel(vesselId)).map(toAlertListItem);
    },

    async closeAlertsForRetiredVessel(vesselId: string, client: DbClient): Promise<void> {
      const alertIds = await repo.resolveOpenAlertsForVessel(vesselId, client);
      if (alertIds.length === 0) return;
      await repo.cancelWaitingEmailsForAlerts(alertIds, 'Vessel was retired', client);
      for (const alertId of alertIds) await repo.insertEvent(alertId, 'RESOLVED', null, { reason: 'retired' }, client);
    },

    async countActiveBySeverity() {
      return repo.countActiveBySeverity();
    },
  };
}

export type AlertsService = ReturnType<typeof createAlertsService>;
