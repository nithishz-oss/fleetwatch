import { PROVIDER_LABEL } from '@fleet/contracts';
import { buildAlertEmail, planRecipients, ruleMatchesAlert } from '@fleet/core';

const MINUTE = 60_000;

/** Everything an alert email shows, read fresh from the database. */
export async function loadAlertEmailContext(db, alertId) {
  const { rows } = await db.query(
    `SELECT a.id, a.type, a.severity, a.summary, a.opened_at, a.resolved_at,
            v.id AS vessel_id, v.name, v.imo, v.vessel_type,
            l.provider, l.role, ls.latest_latency_ms, ls.latest_download_mbps, ls.latest_upload_mbps, ls.latest_packet_loss_pct
     FROM alerts a JOIN vessels v ON v.id = a.vessel_id
     LEFT JOIN vessel_status vs ON vs.vessel_id = v.id
     LEFT JOIN links l ON l.id = vs.active_link_id
     LEFT JOIN link_status ls ON ls.link_id = l.id
     WHERE a.id = $1`,
    [alertId],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    alert: {
      id: row.id,
      type: row.type,
      severity: row.severity,
      summary: row.summary,
      openedAt: row.opened_at,
      resolvedAt: row.resolved_at,
    },
    vessel: { id: row.vessel_id, name: row.name, imo: row.imo.trim(), vesselType: row.vessel_type },
    activeLinkLabel: row.provider
      ? `${PROVIDER_LABEL[row.provider]} (${row.role === 'PRIMARY' ? 'main' : 'backup'})`
      : null,
    latest: row.provider
      ? {
          latencyMs: row.latest_latency_ms,
          downloadMbps: row.latest_download_mbps == null ? null : Number(row.latest_download_mbps.toFixed(2)),
          uploadMbps: row.latest_upload_mbps == null ? null : Number(row.latest_upload_mbps.toFixed(2)),
          packetLossPct: row.latest_packet_loss_pct == null ? null : Number(row.latest_packet_loss_pct.toFixed(2)),
        }
      : null,
  };
}

async function loadEnabledRules(db) {
  const { rows } = await db.query('SELECT * FROM alert_rules WHERE enabled');
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    enabled: row.enabled,
    events: row.events,
    scope: row.scope,
    vesselIds: row.vessel_ids,
    vesselTypes: row.vessel_types,
    recipients: row.recipients,
    minDurationMinutes: row.min_duration_minutes,
    notifyOnRecovery: row.notify_on_recovery,
  }));
}

async function queueEmail(db, email) {
  const message = buildAlertEmail({ kind: email.kind, appBaseUrl: email.appBaseUrl, ...email.context });
  await db.query(
    `INSERT INTO notifications (alert_id, rule_id, recipient, kind, subject, body_text, body_html, next_attempt_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      email.alertId,
      email.ruleId,
      email.recipient,
      email.kind,
      message.subject,
      message.text,
      message.html,
      email.sendAt,
    ],
  );
}

/**
 * Alert opened: one waiting email per matching rule recipient, sent after the rule's wait time.
 * Saved in the same transaction as the alert (transactional outbox), so emails are never lost.
 */
export async function queueOpenedEmails(db, alertId, appBaseUrl) {
  const context = await loadAlertEmailContext(db, alertId);
  if (!context) return 0;
  const matching = (await loadEnabledRules(db)).filter((rule) => ruleMatchesAlert(rule, context.alert, context.vessel));
  const planned = planRecipients(matching);
  for (const { recipient, rule } of planned) {
    const sendAt = new Date(context.alert.openedAt.getTime() + rule.minDurationMinutes * MINUTE);
    await queueEmail(db, { alertId, ruleId: rule.id, recipient, kind: 'OPENED', sendAt, context, appBaseUrl });
  }
  return planned.length;
}

/**
 * Alert closed: emails still waiting are no longer needed. When the vessel is back to normal,
 * rules with "also email when the problem is over" tell everyone who actually got the first email
 * and is still on the rule.
 */
export async function handleClosedAlertEmails(db, alertId, isBackToNormal, appBaseUrl) {
  await db.query(
    `UPDATE notifications SET status = 'CANCELLED', last_error = 'Problem was fixed before the wait time ended'
     WHERE alert_id = $1 AND kind IN ('OPENED', 'REMINDER') AND status IN ('PENDING', 'RETRYING')`,
    [alertId],
  );
  if (!isBackToNormal) return;
  const { rows } = await db.query(
    `SELECT DISTINCT n.recipient, n.rule_id FROM notifications n JOIN alert_rules r ON r.id = n.rule_id
     WHERE n.alert_id = $1 AND n.kind = 'OPENED' AND n.status = 'SENT' AND r.enabled AND r.notify_on_recovery
       AND n.recipient = ANY(r.recipients)`,
    [alertId],
  );
  if (rows.length === 0) return;
  const context = await loadAlertEmailContext(db, alertId);
  if (!context) return;
  for (const row of rows) {
    await queueEmail(db, {
      alertId,
      ruleId: row.rule_id,
      recipient: row.recipient,
      kind: 'RESOLVED',
      sendAt: new Date(),
      context,
      appBaseUrl,
    });
  }
}

/** Reminder for one rule's recipients while nobody is on the alert. */
export async function queueReminderEmails(db, alertId, ruleId, recipients, appBaseUrl) {
  const context = await loadAlertEmailContext(db, alertId);
  if (!context) return;
  for (const recipient of recipients) {
    await queueEmail(db, { alertId, ruleId, recipient, kind: 'REMINDER', sendAt: new Date(), context, appBaseUrl });
  }
}
