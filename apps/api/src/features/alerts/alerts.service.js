import { ALL_ALERT_TYPES, LIMITS, SEVERITY_FOR_ALERT_TYPE, roleCan } from '@fleet/contracts';
import { canApplyAlertAction } from '@fleet/core';
import { withTransaction } from '@fleet/db';
import { ConflictError, LimitReachedError, NotFoundError } from '../../shared/errors.js';
import { publishChange } from '../../shared/notify.js';
import { toPaged, totalFor } from '../../shared/pagination.js';
import { assertCan } from '../../shared/rbac.js';
import { iso } from '../../shared/time.js';
import { createAlertsRepo } from './alerts.repo.js';

const NOTES_SHOWN = 20;

/**
 * Timeline entries are visible to every role. Older "email failed" entries may still carry the raw
 * delivery error (mail server names and replies), which only admins may see (as in Email History).
 */
function timelineDataFor(actor, data) {
  if (!data || typeof data !== 'object' || !('error' in data) || roleCan(actor.role, 'administer')) return data;
  return Object.fromEntries(Object.entries(data).filter(([key]) => key !== 'error'));
}

function summariseEmails(row) {
  const base = { sentCount: row.sent_count, waitingUntil: iso(row.waiting_until), nextReminderAt: null };
  const remindersStopped = row.acknowledged_at !== null && row.sent_count > 0;
  if (row.sent_count > 0) return { ...base, state: 'SENT', remindersStopped };
  if (row.retrying_count > 0) return { ...base, state: 'TRYING', remindersStopped };
  if (row.waiting_until) return { ...base, state: 'WAITING', remindersStopped };
  if (row.failed_count > 0) return { ...base, state: 'FAILED', remindersStopped };
  if (row.cancelled_count > 0) return { ...base, state: 'NOT_NEEDED', remindersStopped };
  return { ...base, state: 'NONE', remindersStopped };
}

export function toAlertListItem(row) {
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
    acknowledgedBy: row.acknowledged_by
      ? { id: row.acknowledged_by, name: row.acknowledged_by_name ?? 'Someone' }
      : null,
    resolvedAt: iso(row.resolved_at),
    email: summariseEmails(row),
  };
}

export function createAlertsService(deps) {
  const repo = createAlertsRepo(deps.db);

  async function lockOrThrow(alertId, client) {
    const alert = await repo.lockAlert(alertId, client);
    if (!alert) throw new NotFoundError('alert');
    return alert;
  }

  return {
    async listAlerts(query) {
      const rows = await repo.listPage(query);
      return toPaged(rows.map(toAlertListItem), await totalFor(rows, query, () => repo.countMatching(query)), query);
    },

    async countAlerts(state, vesselId) {
      const rows = await repo.countByType(state, vesselId);
      const byType = Object.fromEntries(ALL_ALERT_TYPES.map((type) => [type, 0]));
      for (const row of rows) byType[row.type] = row.count;
      return { open: rows.reduce((sum, row) => sum + row.count, 0), byType };
    },

    async getAlert(actor, alertId) {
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
          kind: entry.kind,
          at: entry.created_at.toISOString(),
          actorName: entry.actor_name,
          data: timelineDataFor(actor, entry.data),
        })),
        notes: notes.map((note) => ({
          id: String(note.id),
          userName: note.user_name,
          body: note.body,
          createdAt: note.created_at.toISOString(),
        })),
        myNoteCount: noteCounts.mine,
        totalNoteCount: noteCounts.total,
      };
    },

    /** "I'm on it": moves OPEN → ACKNOWLEDGED and stops reminder emails. */
    async acknowledgeAlert(actor, alertId) {
      assertCan(actor, 'acknowledgeAlerts');
      await withTransaction(deps.db, async (client) => {
        const alert = await lockOrThrow(alertId, client);
        if (!canApplyAlertAction(alert.state, 'ACKNOWLEDGE')) {
          throw new ConflictError(
            alert.state === 'RESOLVED' ? 'This alert is already closed.' : 'Someone is already on it.',
          );
        }
        await repo.markAcknowledged(alertId, actor.id, client);
        await repo.insertEvent(alertId, 'ACKNOWLEDGED', actor.id, {}, client);
        await repo.cancelWaitingReminders(alertId, client);
      });
      await publishChange(deps.db, 'alert_changed', { alertId });
      return this.getAlert(actor, alertId);
    },

    async addNoteToAlert(actor, alertId, body) {
      assertCan(actor, 'addNotes');
      await withTransaction(deps.db, async (client) => {
        await lockOrThrow(alertId, client);
        const counts = await repo.countNotes(alertId, actor.id, client);
        if (counts.mine >= LIMITS.notesPerPersonPerAlert) {
          throw new LimitReachedError(`You can add up to ${LIMITS.notesPerPersonPerAlert} notes to one alert.`);
        }
        if (counts.total >= LIMITS.notesPerAlert)
          throw new LimitReachedError(`This alert already has ${LIMITS.notesPerAlert} notes.`);
        await repo.insertNote(alertId, actor.id, body, client);
        await repo.insertEvent(alertId, 'NOTE', actor.id, {}, client);
      });
      await publishChange(deps.db, 'alert_changed', { alertId });
      return this.getAlert(actor, alertId);
    },

    /** Closes a system alert (one with no vessel). Vessel alerts close by themselves when the vessel recovers. */
    async dismissAlert(actor, alertId) {
      assertCan(actor, 'acknowledgeAlerts');
      await withTransaction(deps.db, async (client) => {
        const alert = await lockOrThrow(alertId, client);
        if (alert.vessel_id)
          throw new ConflictError('Vessel alerts close by themselves when the vessel is back to normal.');
        if (alert.state === 'RESOLVED') throw new ConflictError('This alert is already closed.');
        await repo.markResolved(alertId, client);
        await repo.insertEvent(alertId, 'RESOLVED', actor.id, { reason: 'dismissed' }, client);
      });
      await publishChange(deps.db, 'alert_changed', { alertId });
      return this.getAlert(actor, alertId);
    },

    /** Opens the "new quality rule" alert inside the caller's transaction; the caller publishes alert_changed after commit. */
    async openQualityRuleAddedAlert(actor, rule, client) {
      const summary = `New quality rule "${rule.name}" added by ${actor.name}`;
      const alertId = await repo.insertSystemAlert(
        'QUALITY_RULE_ADDED',
        SEVERITY_FOR_ALERT_TYPE.QUALITY_RULE_ADDED,
        summary,
        client,
      );
      await repo.insertEvent(alertId, 'OPENED', actor.id, { qualityRuleId: rule.id, ruleName: rule.name }, client);
      return alertId;
    },

    async listActiveForVessel(vesselId) {
      return (await repo.listActiveForVessel(vesselId)).map(toAlertListItem);
    },

    async closeAlertsForRetiredVessel(vesselId, client) {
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
