import { LIMITS, emailHistoryQuerySchema, type EmailHistoryItem, type EmailHistoryStats, type Paged } from '@fleet/contracts';
import { ALERT_TYPE_LABEL } from '@fleet/contracts';
import type { Db } from '@fleet/db';
import type { z } from 'zod';
import { ConflictError, NotFoundError } from '../../shared/errors';
import type { Actor } from '../../shared/http';
import { toPaged, totalFor } from '../../shared/pagination';
import { assertCan } from '../../shared/rbac';
import { iso } from '../../shared/time';

type EmailHistoryQuery = z.infer<typeof emailHistoryQuerySchema>;

interface EmailRow {
  id: number;
  created_at: Date;
  sent_at: Date | null;
  recipient: string;
  kind: EmailHistoryItem['kind'];
  status: EmailHistoryItem['status'];
  attempts: number;
  next_attempt_at: Date;
  last_error: string | null;
  vessel_name: string | null;
  alert_type: keyof typeof ALERT_TYPE_LABEL | null;
  rule_name: string | null;
  total: number;
}

function toItem(row: EmailRow): EmailHistoryItem {
  return {
    id: String(row.id),
    createdAt: row.created_at.toISOString(),
    sentAt: iso(row.sent_at),
    recipient: row.recipient,
    alertLabel: row.vessel_name && row.alert_type ? `${row.vessel_name} · ${ALERT_TYPE_LABEL[row.alert_type]}` : null,
    kind: row.kind,
    status: row.status,
    attempts: row.attempts,
    maxAttempts: LIMITS.emailMaxAttempts,
    nextAttemptAt: row.next_attempt_at.toISOString(),
    lastError: row.last_error,
    ruleName: row.rule_name,
  };
}

export function createEmailHistoryService(deps: { db: Db }) {
  return {
    async listEmails(actor: Actor, query: EmailHistoryQuery): Promise<Paged<EmailHistoryItem>> {
      assertCan(actor, 'administer');
      const clauses: string[] = [];
      const params: unknown[] = [];
      if (query.status) clauses.push(`n.status = $${params.push(query.status)}`);
      if (query.kind) clauses.push(`n.kind = $${params.push(query.kind)}`);
      const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
      const countAll = async () => (await deps.db.query(`SELECT count(*) AS count FROM notifications n ${where}`, params)).rows[0].count;
      const { rows } = await deps.db.query(
        `SELECT n.id, n.created_at, n.sent_at, n.recipient, n.kind, n.status, n.attempts, n.next_attempt_at, n.last_error,
                v.name AS vessel_name, a.type AS alert_type, r.name AS rule_name, count(*) OVER () AS total
         FROM notifications n
         LEFT JOIN alerts a ON a.id = n.alert_id
         LEFT JOIN vessels v ON v.id = a.vessel_id
         LEFT JOIN alert_rules r ON r.id = n.rule_id
         ${where}
         ORDER BY coalesce(n.sent_at, n.next_attempt_at) DESC, n.id DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, query.pageSize, (query.page - 1) * query.pageSize],
      );
      return toPaged(rows.map(toItem), await totalFor(rows, query, countAll), query);
    },

    async getStats(actor: Actor): Promise<EmailHistoryStats> {
      assertCan(actor, 'administer');
      const { rows } = await deps.db.query(`
        SELECT count(*) FILTER (WHERE status = 'SENT' AND sent_at >= date_trunc('day', now())) AS sent_today,
               count(*) FILTER (WHERE status = 'RETRYING') AS retrying,
               count(*) FILTER (WHERE status = 'FAILED' AND created_at > now() - interval '7 days') AS failed,
               count(*) FILTER (WHERE status = 'CANCELLED' AND created_at >= date_trunc('day', now())) AS cancelled
        FROM notifications`);
      return { sentToday: rows[0].sent_today, retrying: rows[0].retrying, failed: rows[0].failed, cancelled: rows[0].cancelled };
    },

    /** "Retry now" on a failed email: back to Waiting with a fresh set of tries. */
    async retryEmail(actor: Actor, id: number): Promise<void> {
      assertCan(actor, 'administer');
      const { rows } = await deps.db.query('SELECT status FROM notifications WHERE id = $1', [id]);
      if (!rows[0]) throw new NotFoundError('email');
      if (!['FAILED', 'RETRYING'].includes(rows[0].status)) throw new ConflictError('Only failed emails can be retried.');
      await deps.db.query(
        "UPDATE notifications SET status = 'PENDING', attempts = 0, next_attempt_at = now(), last_error = NULL WHERE id = $1",
        [id],
      );
    },
  };
}
