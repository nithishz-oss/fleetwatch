import { backoffDelayMs, buildTooManyEmailsNotice } from '@fleet/core';
import { LIMITS } from '@fleet/contracts';
import { type Db, type DbClient, withTransaction } from '@fleet/db';
import { logger } from '../../shared/logger';
import type { NotificationChannel } from '../../shared/notificationChannel';

const BATCH_SIZE = 50;

interface OutboxRow {
  id: number;
  alert_id: string | null;
  rule_id: string | null;
  recipient: string;
  kind: string;
  subject: string;
  body_text: string;
  body_html: string;
  attempts: number;
}

export interface EmailSenderOptions {
  db: Db;
  channel: NotificationChannel;
  appBaseUrl: string;
  capPerAddressPerHour: number;
  capGlobalPerHour: number;
  isAllowedRecipient: (email: string) => boolean;
}

async function countSentLastHour(client: DbClient, recipient?: string): Promise<number> {
  const { rows } = recipient
    ? await client.query("SELECT count(*) AS count FROM notifications WHERE status = 'SENT' AND recipient = $1 AND sent_at > now() - interval '1 hour'", [recipient])
    : await client.query("SELECT count(*) AS count FROM notifications WHERE status = 'SENT' AND sent_at > now() - interval '1 hour'");
  return rows[0].count;
}

async function markCancelled(client: DbClient, id: number, reason: string) {
  await client.query("UPDATE notifications SET status = 'CANCELLED', last_error = $2 WHERE id = $1", [id, reason]);
}

/** Over the per-address cap: skip this email and send one "you're getting a lot of alerts" notice per hour. */
async function handleAddressOverCap(client: DbClient, row: OutboxRow, appBaseUrl: string) {
  await markCancelled(client, row.id, 'Not needed (too many emails to this address this hour)');
  const { rows } = await client.query(
    "SELECT 1 FROM notifications WHERE recipient = $1 AND kind = 'NOTICE' AND created_at > now() - interval '1 hour'",
    [row.recipient],
  );
  if (rows.length > 0) return;
  const notice = buildTooManyEmailsNotice(appBaseUrl);
  await client.query(
    "INSERT INTO notifications (recipient, kind, subject, body_text, body_html) VALUES ($1, 'NOTICE', $2, $3, $4)",
    [row.recipient, notice.subject, notice.text, notice.html],
  );
}

async function recordAlertEvent(client: DbClient, row: OutboxRow, kind: 'NOTIFIED' | 'NOTIFY_FAILED', error?: string) {
  if (!row.alert_id) return;
  const { rows } = await client.query('SELECT name FROM alert_rules WHERE id = $1', [row.rule_id]);
  await client.query('INSERT INTO alert_events (alert_id, kind, data) VALUES ($1, $2, $3)', [
    row.alert_id,
    kind,
    { recipient: row.recipient, emailKind: row.kind, ruleName: rows[0]?.name ?? null, error: error ?? null },
  ]);
}

async function deliver(client: DbClient, row: OutboxRow, options: EmailSenderOptions) {
  try {
    await options.channel.send({ to: row.recipient, subject: row.subject, text: row.body_text, html: row.body_html });
    await client.query("UPDATE notifications SET status = 'SENT', sent_at = now(), attempts = attempts + 1, last_error = NULL WHERE id = $1", [row.id]);
    await recordAlertEvent(client, row, 'NOTIFIED');
  } catch (error) {
    const attempts = row.attempts + 1;
    const message = error instanceof Error ? error.message.slice(0, 300) : 'unknown error';
    const hasGivenUp = attempts >= LIMITS.emailMaxAttempts;
    await client.query(
      'UPDATE notifications SET status = $2, attempts = $3, last_error = $4, next_attempt_at = now() + make_interval(secs => $5) WHERE id = $1',
      [row.id, hasGivenUp ? 'FAILED' : 'RETRYING', attempts, message, backoffDelayMs(attempts) / 1000],
    );
    if (hasGivenUp) await recordAlertEvent(client, row, 'NOTIFY_FAILED', message);
    logger.warn({ notificationId: row.id, attempts, err: message }, 'email send failed');
  }
}

async function processRow(client: DbClient, row: OutboxRow, options: EmailSenderOptions) {
  if (!options.isAllowedRecipient(row.recipient)) {
    await client.query("UPDATE notifications SET status = 'FAILED', last_error = 'Address is not on an allowed company domain' WHERE id = $1", [row.id]);
    return;
  }
  if ((await countSentLastHour(client)) >= options.capGlobalPerHour) {
    await client.query("UPDATE notifications SET next_attempt_at = date_trunc('hour', now()) + interval '1 hour' WHERE id = $1", [row.id]);
    return;
  }
  const isNotice = row.kind === 'NOTICE';
  if (!isNotice && (await countSentLastHour(client, row.recipient)) >= options.capPerAddressPerHour) {
    await handleAddressOverCap(client, row, options.appBaseUrl);
    return;
  }
  await deliver(client, row, options);
}

/** Delivers due emails from the outbox with retries (1, 2, 4, 8 min; gives up after 5 tries). */
export function createEmailSender(options: EmailSenderOptions) {
  return {
    async sendDueEmails(): Promise<void> {
      await withTransaction(options.db, async (client) => {
        const { rows } = await client.query<OutboxRow>(
          `SELECT id, alert_id, rule_id, recipient, kind, subject, body_text, body_html, attempts FROM notifications
           WHERE status IN ('PENDING', 'RETRYING') AND next_attempt_at <= now()
           ORDER BY next_attempt_at LIMIT $1 FOR UPDATE SKIP LOCKED`,
          [BATCH_SIZE],
        );
        for (const row of rows) await processRow(client, row, options);
        if (rows.length > 0) await client.query("SELECT pg_notify('alert_changed', '{}')");
      });
    },
  };
}
