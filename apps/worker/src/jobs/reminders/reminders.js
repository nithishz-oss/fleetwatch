import { withTransaction } from '@fleet/db';
import { queueReminderEmails } from '../../shared/alertEmails.js';

/**
 * While an alert is OPEN and nobody is on it, rules with reminders email again every N minutes
 * after their last email. Saying "I'm on it" stops them. Only addresses still on the rule get reminders.
 */
export function createReminderChecker(deps) {
  return {
    async queueDueReminders() {
      const { rows } = await deps.db.query(`
        SELECT n.alert_id, n.rule_id,
               array_agg(DISTINCT n.recipient) FILTER (WHERE n.kind = 'OPENED' AND n.recipient = ANY(r.recipients))
                 AS recipients
        FROM notifications n
        JOIN alerts a ON a.id = n.alert_id AND a.state = 'OPEN'
        JOIN alert_rules r ON r.id = n.rule_id AND r.enabled AND r.reminder_minutes IS NOT NULL
        WHERE n.kind IN ('OPENED', 'REMINDER') AND n.status = 'SENT'
        GROUP BY n.alert_id, n.rule_id, r.id
        HAVING max(n.sent_at) <= now() - make_interval(mins => r.reminder_minutes)
           AND NOT EXISTS (
             SELECT 1 FROM notifications p WHERE p.alert_id = n.alert_id AND p.rule_id = n.rule_id
               AND p.kind = 'REMINDER' AND p.status IN ('PENDING', 'RETRYING'))`);
      for (const row of rows) {
        if (!row.recipients?.length) continue;
        await withTransaction(deps.db, async (client) => {
          await queueReminderEmails(client, row.alert_id, row.rule_id, row.recipients, deps.appBaseUrl);
          await client.query(`INSERT INTO alert_events (alert_id, kind, data) VALUES ($1, 'REMINDER', $2)`, [
            row.alert_id,
            { recipients: row.recipients },
          ]);
        });
      }
    },
  };
}
