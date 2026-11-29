import type { AlertRuleDto, AlertRuleInput } from '@fleet/contracts';
import type { Queryable } from '@fleet/db';

export interface AlertRuleRow {
  id: string;
  name: string;
  events: AlertRuleDto['events'];
  notify_on_recovery: boolean;
  scope: AlertRuleDto['scope'];
  vessel_ids: string[];
  vessel_types: AlertRuleDto['vesselTypes'];
  min_duration_minutes: number;
  recipients: string[];
  reminder_minutes: number | null;
  enabled: boolean;
  created_at: Date;
  updated_at: Date;
}

export function toAlertRuleDto(row: AlertRuleRow): AlertRuleDto {
  return {
    id: row.id,
    name: row.name,
    events: row.events,
    notifyOnRecovery: row.notify_on_recovery,
    scope: row.scope,
    vesselIds: row.vessel_ids,
    vesselTypes: row.vessel_types,
    minDurationMinutes: row.min_duration_minutes,
    recipients: row.recipients,
    reminderMinutes: row.reminder_minutes,
    enabled: row.enabled,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

const valuesOf = (rule: AlertRuleInput) => [
  rule.name,
  rule.events,
  rule.notifyOnRecovery,
  rule.scope,
  rule.scope === 'VESSELS' ? rule.vesselIds : [],
  rule.scope === 'VESSEL_TYPES' ? rule.vesselTypes : [],
  rule.minDurationMinutes,
  rule.recipients,
  rule.reminderMinutes,
  rule.enabled,
];

export function createAlertRulesRepo(db: Queryable) {
  return {
    async listPage(limit: number, offset: number): Promise<{ rows: AlertRuleRow[]; total: number }> {
      const { rows } = await db.query('SELECT *, count(*) OVER () AS total FROM alert_rules ORDER BY created_at LIMIT $1 OFFSET $2', [limit, offset]);
      return { rows, total: rows[0]?.total ?? (offset > 0 ? await this.count() : 0) };
    },
    async findById(id: string, client: Queryable = db): Promise<AlertRuleRow | null> {
      const { rows } = await client.query('SELECT * FROM alert_rules WHERE id = $1', [id]);
      return rows[0] ?? null;
    },
    async findByName(name: string, client: Queryable = db): Promise<{ id: string } | null> {
      const { rows } = await client.query('SELECT id FROM alert_rules WHERE lower(name) = lower($1)', [name]);
      return rows[0] ?? null;
    },
    async count(): Promise<number> {
      const { rows } = await db.query('SELECT count(*) AS count FROM alert_rules');
      return rows[0].count;
    },
    async insert(rule: AlertRuleInput, actorId: string, client: Queryable): Promise<string> {
      const { rows } = await client.query(
        `INSERT INTO alert_rules (name, events, notify_on_recovery, scope, vessel_ids, vessel_types, min_duration_minutes,
                                  recipients, reminder_minutes, enabled, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $11) RETURNING id`,
        [...valuesOf(rule), actorId],
      );
      return rows[0].id;
    },
    async update(id: string, rule: AlertRuleInput, actorId: string, client: Queryable): Promise<void> {
      await client.query(
        `UPDATE alert_rules SET name = $1, events = $2, notify_on_recovery = $3, scope = $4, vessel_ids = $5,
           vessel_types = $6, min_duration_minutes = $7, recipients = $8, reminder_minutes = $9, enabled = $10,
           updated_by = $11, updated_at = now()
         WHERE id = $12`,
        [...valuesOf(rule), actorId, id],
      );
    },
    async remove(id: string, client: Queryable): Promise<void> {
      await client.query('DELETE FROM alert_rules WHERE id = $1', [id]);
    },
    /** Turning a rule off or deleting it cancels its waiting emails ("Not needed"). */
    async cancelWaitingEmailsForRule(ruleId: string, reason: string, client: Queryable): Promise<void> {
      await client.query(
        `UPDATE notifications SET status = 'CANCELLED', last_error = $2 WHERE rule_id = $1 AND status IN ('PENDING', 'RETRYING')`,
        [ruleId, reason],
      );
    },
    async insertTestEmail(ruleId: string, recipient: string, message: { subject: string; text: string; html: string }): Promise<void> {
      await db.query(
        `INSERT INTO notifications (rule_id, recipient, kind, subject, body_text, body_html) VALUES ($1, $2, 'TEST', $3, $4, $5)`,
        [ruleId, recipient, message.subject, message.text, message.html],
      );
    },
  };
}
