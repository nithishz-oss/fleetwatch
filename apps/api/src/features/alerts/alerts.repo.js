const ALERT_SELECT = `
  SELECT a.*, v.name AS vessel_name, u.name AS acknowledged_by_name,
         coalesce(e.sent_count, 0) AS sent_count, e.waiting_until,
         coalesce(e.retrying_count, 0) AS retrying_count, coalesce(e.failed_count, 0) AS failed_count,
         coalesce(e.cancelled_count, 0) AS cancelled_count
  FROM alerts a
  LEFT JOIN vessels v ON v.id = a.vessel_id
  LEFT JOIN users u ON u.id = a.acknowledged_by
  LEFT JOIN LATERAL (
    SELECT count(DISTINCT recipient) FILTER (WHERE status = 'SENT') AS sent_count,
           min(next_attempt_at) FILTER (WHERE status = 'PENDING') AS waiting_until,
           count(*) FILTER (WHERE status = 'RETRYING') AS retrying_count,
           count(*) FILTER (WHERE status = 'FAILED') AS failed_count,
           count(*) FILTER (WHERE status = 'CANCELLED') AS cancelled_count
    FROM notifications n WHERE n.alert_id = a.id AND n.kind = 'OPENED'
  ) e ON true`;

const CLOSED_WINDOW = "a.state = 'RESOLVED' AND a.resolved_at > now() - interval '30 days'";
const OPEN_FILTER = "a.state <> 'RESOLVED'";

function buildAlertFilters(query) {
  const clauses = [query.state === 'open' ? OPEN_FILTER : CLOSED_WINDOW];
  const params = [];
  if (query.type) {
    params.push(query.type);
    clauses.push(`a.type = $${params.length}`);
  }
  if (query.vesselId) {
    params.push(query.vesselId);
    clauses.push(`a.vessel_id = $${params.length}`);
  }
  return { where: `WHERE ${clauses.join(' AND ')}`, params };
}

export function createAlertsRepo(db) {
  return {
    async listPage(query) {
      const { where, params } = buildAlertFilters(query);
      const order =
        query.state === 'open'
          ? "CASE a.severity WHEN 'CRITICAL' THEN 0 WHEN 'WARNING' THEN 1 ELSE 2 END, a.opened_at ASC"
          : 'a.resolved_at DESC';
      const { rows } = await db.query(
        `SELECT *, count(*) OVER () AS total FROM (${ALERT_SELECT} ${where}) a
         ORDER BY ${order} LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, query.pageSize, (query.page - 1) * query.pageSize],
      );
      return rows;
    },

    async countMatching(query) {
      const { where, params } = buildAlertFilters(query);
      const { rows } = await db.query(`SELECT count(*) AS count FROM alerts a ${where}`, params);
      return rows[0].count;
    },

    async countByType(state, vesselId) {
      const { where, params } = buildAlertFilters({ state, vesselId });
      const { rows } = await db.query(
        `SELECT a.type, count(*) AS count FROM alerts a ${where} GROUP BY a.type`,
        params,
      );
      return rows;
    },

    async countActiveBySeverity() {
      const { rows } = await db.query(
        `SELECT count(*) FILTER (WHERE a.severity = 'CRITICAL') AS critical, count(*) FILTER (WHERE a.severity = 'WARNING') AS warning
         FROM alerts a JOIN vessels v ON v.id = a.vessel_id AND v.decommissioned_at IS NULL WHERE ${OPEN_FILTER}`,
      );
      return rows[0];
    },

    async findById(id, client = db) {
      const { rows } = await client.query(`${ALERT_SELECT} WHERE a.id = $1`, [id]);
      return rows[0] ?? null;
    },

    async listActiveForVessel(vesselId) {
      const { rows } = await db.query(`${ALERT_SELECT} WHERE a.vessel_id = $1 AND ${OPEN_FILTER}`, [vesselId]);
      return rows;
    },

    async lockAlert(id, client) {
      const { rows } = await client.query('SELECT state, vessel_id FROM alerts WHERE id = $1 FOR UPDATE', [id]);
      return rows[0] ?? null;
    },

    async markAcknowledged(id, userId, client) {
      await client.query(
        "UPDATE alerts SET state = 'ACKNOWLEDGED', acknowledged_at = now(), acknowledged_by = $2 WHERE id = $1",
        [id, userId],
      );
    },

    /** An alert that is not about one vessel. No emails are queued for it. */
    async insertSystemAlert(type, severity, summary, client) {
      const { rows } = await client.query(
        'INSERT INTO alerts (vessel_id, type, severity, summary) VALUES (NULL, $1, $2, $3) RETURNING id',
        [type, severity, summary],
      );
      return rows[0].id;
    },

    async markResolved(id, client) {
      await client.query("UPDATE alerts SET state = 'RESOLVED', resolved_at = now() WHERE id = $1", [id]);
    },

    async insertEvent(alertId, kind, actorId, data, client) {
      await client.query('INSERT INTO alert_events (alert_id, kind, actor_user_id, data) VALUES ($1, $2, $3, $4)', [
        alertId,
        kind,
        actorId,
        data,
      ]);
    },

    async cancelWaitingReminders(alertId, client) {
      await client.query(
        `UPDATE notifications SET status = 'CANCELLED', last_error = 'Someone is on it'
         WHERE alert_id = $1 AND kind = 'REMINDER' AND status IN ('PENDING', 'RETRYING')`,
        [alertId],
      );
    },

    async listTimeline(alertId) {
      const { rows } = await db.query(
        `SELECT e.id, e.kind, e.created_at, e.data, u.name AS actor_name
         FROM alert_events e LEFT JOIN users u ON u.id = e.actor_user_id
         WHERE e.alert_id = $1 AND e.kind <> 'NOTE' ORDER BY e.created_at ASC, e.id ASC LIMIT 200`,
        [alertId],
      );
      return rows;
    },

    async listNotes(alertId, limit) {
      const { rows } = await db.query(
        `SELECT n.id, n.user_id, u.name AS user_name, n.body, n.created_at
         FROM alert_notes n JOIN users u ON u.id = n.user_id
         WHERE n.alert_id = $1 ORDER BY n.created_at DESC LIMIT $2`,
        [alertId, limit],
      );
      return rows;
    },

    async countNotes(alertId, userId, client = db) {
      const { rows } = await client.query(
        'SELECT count(*) FILTER (WHERE user_id = $2) AS mine, count(*) AS total FROM alert_notes WHERE alert_id = $1',
        [alertId, userId],
      );
      return rows[0];
    },

    async insertNote(alertId, userId, body, client) {
      await client.query('INSERT INTO alert_notes (alert_id, user_id, body) VALUES ($1, $2, $3)', [
        alertId,
        userId,
        body,
      ]);
    },

    async resolveOpenAlertsForVessel(vesselId, client) {
      const { rows } = await client.query(
        `UPDATE alerts SET state = 'RESOLVED', resolved_at = now() WHERE vessel_id = $1 AND state <> 'RESOLVED' RETURNING id`,
        [vesselId],
      );
      return rows.map((row) => row.id);
    },

    async cancelWaitingEmailsForAlerts(alertIds, reason, client) {
      await client.query(
        `UPDATE notifications SET status = 'CANCELLED', last_error = $2 WHERE alert_id = ANY($1) AND status IN ('PENDING', 'RETRYING')`,
        [alertIds, reason],
      );
    },
  };
}
