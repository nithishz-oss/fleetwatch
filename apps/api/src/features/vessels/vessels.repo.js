const SORT_SQL = {
  problems_first:
    "CASE vs.status WHEN 'OFFLINE' THEN 0 WHEN 'DEGRADED' THEN 1 WHEN 'UNKNOWN' THEN 2 ELSE 3 END, vs.since ASC, v.name",
  name: 'v.name ASC',
  '-name': 'v.name DESC',
  imo: 'v.imo ASC',
  lastSeen: 'last_seen_at ASC NULLS FIRST, v.name',
  '-lastSeen': 'last_seen_at DESC NULLS LAST, v.name',
  uptime: 'vs.uptime_24h ASC NULLS FIRST, v.name',
  '-uptime': 'vs.uptime_24h DESC NULLS LAST, v.name',
};

const escapeLike = (text) => text.replace(/[%_\\]/g, '\\$&');

/** Builds WHERE clauses with numbered parameters (never string-built values). */
function buildVesselFilters(query) {
  const clauses = [];
  const params = [];
  const add = (sql, value) => {
    params.push(value);
    clauses.push(sql(`$${params.length}`));
  };
  if (!query.includeDecommissioned) clauses.push('v.decommissioned_at IS NULL');
  if (query.search) add((p) => `(v.name ILIKE ${p} OR v.imo LIKE ${p})`, `%${escapeLike(query.search)}%`);
  if (query.status) add((p) => `vs.status = ${p}`, query.status);
  if (query.onBackup) clauses.push('vs.on_backup');
  if (query.type) add((p) => `v.vessel_type = ${p}`, query.type);
  if (query.provider)
    add(
      (p) => `EXISTS (SELECT 1 FROM links fl WHERE fl.vessel_id = v.id AND fl.is_active AND fl.provider = ${p})`,
      query.provider,
    );
  if (query.technology)
    add(
      (p) => `EXISTS (SELECT 1 FROM links fl WHERE fl.vessel_id = v.id AND fl.is_active AND fl.technology = ${p})`,
      query.technology,
    );
  return { where: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', params };
}

export function createVesselsRepo(db) {
  return {
    async listPage(query) {
      const { where, params } = buildVesselFilters(query);
      const limit = params.length + 1;
      const { rows } = await db.query(
        `SELECT v.id, v.name, v.imo, v.vessel_type, v.decommissioned_at,
                coalesce(vs.status, 'UNKNOWN') AS status, coalesce(vs.cause, 'NONE') AS cause,
                coalesce(vs.on_backup, false) AS on_backup, vs.since AS status_since, vs.uptime_24h,
                al.id AS active_link_id, al.provider AS active_provider, al.technology AS active_technology, al.role AS active_role,
                als.latest_latency_ms, als.latest_download_mbps, als.latest_upload_mbps, als.latest_packet_loss_pct, als.breaches,
                (SELECT max(ls.last_seen_at) FROM links l JOIN link_status ls ON ls.link_id = l.id
                  WHERE l.vessel_id = v.id AND l.is_active) AS last_seen_at,
                count(*) OVER () AS total
         FROM vessels v
         LEFT JOIN vessel_status vs ON vs.vessel_id = v.id
         LEFT JOIN links al ON al.id = vs.active_link_id
         LEFT JOIN link_status als ON als.link_id = al.id
         ${where}
         ORDER BY ${SORT_SQL[query.sort]}
         LIMIT $${limit} OFFSET $${limit + 1}`,
        [...params, query.pageSize, (query.page - 1) * query.pageSize],
      );
      return rows;
    },

    async countMatching(query) {
      const { where, params } = buildVesselFilters(query);
      const { rows } = await db.query(
        `SELECT count(*) AS count FROM vessels v LEFT JOIN vessel_status vs ON vs.vessel_id = v.id ${where}`,
        params,
      );
      return rows[0].count;
    },

    async suggest(text) {
      const { rows } = await db.query(
        `SELECT v.id, v.name, v.imo, coalesce(vs.status, 'UNKNOWN') AS status
         FROM vessels v LEFT JOIN vessel_status vs ON vs.vessel_id = v.id
         WHERE v.decommissioned_at IS NULL AND (v.name ILIKE $1 OR ($2 <> '' AND v.imo LIKE $2 || '%'))
         ORDER BY (v.name ILIKE $3) DESC, v.name LIMIT 6`,
        [`%${escapeLike(text)}%`, text.replace(/\D/g, ''), `${escapeLike(text)}%`],
      );
      return rows;
    },

    async findVessel(id, client = db) {
      const { rows } = await client.query(
        `SELECT v.*, coalesce(vs.status, 'UNKNOWN') AS status, coalesce(vs.cause, 'NONE') AS cause,
                coalesce(vs.on_backup, false) AS on_backup, vs.since, vs.active_link_id
         FROM vessels v LEFT JOIN vessel_status vs ON vs.vessel_id = v.id WHERE v.id = $1`,
        [id],
      );
      return rows[0] ?? null;
    },

    async findActiveLinks(vesselId, client = db) {
      const { rows } = await client.query(
        `SELECT l.*, ls.status, ls.since, ls.last_seen_at, ls.latest_latency_ms, ls.latest_download_mbps,
                ls.latest_upload_mbps, ls.latest_packet_loss_pct, ls.breaches
         FROM links l LEFT JOIN link_status ls ON ls.link_id = l.id
         WHERE l.vessel_id = $1 AND l.is_active ORDER BY l.role DESC, l.created_at`,
        [vesselId],
      );
      return rows;
    },

    async findByImo(imo, client = db) {
      const { rows } = await client.query('SELECT id, name FROM vessels WHERE imo = $1', [imo]);
      return rows[0] ?? null;
    },

    async countActive() {
      const { rows } = await db.query(
        'SELECT count(*) FILTER (WHERE decommissioned_at IS NULL) AS active, count(*) FILTER (WHERE decommissioned_at IS NOT NULL) AS retired FROM vessels',
      );
      return rows[0];
    },

    async insertVessel(values, actorId, client) {
      const { rows } = await client.query(
        `INSERT INTO vessels (name, imo, vessel_type, flag, home_port, missed_reports_override, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $7) RETURNING id`,
        [
          values.name,
          values.imo,
          values.vesselType,
          values.flag,
          values.homePort,
          values.missedReportsOverride,
          actorId,
        ],
      );
      await client.query('INSERT INTO vessel_status (vessel_id) VALUES ($1)', [rows[0].id]);
      return rows[0].id;
    },

    async updateVessel(id, values, actorId, client) {
      await client.query(
        `UPDATE vessels SET name = coalesce($2, name), imo = coalesce($3, imo), vessel_type = coalesce($4, vessel_type),
           flag = coalesce($5, flag), home_port = coalesce($6, home_port),
           missed_reports_override = CASE WHEN $7::boolean THEN $8 ELSE missed_reports_override END,
           updated_by = $9, updated_at = now()
         WHERE id = $1`,
        [
          id,
          values.name ?? null,
          values.imo ?? null,
          values.vesselType ?? null,
          values.flag ?? null,
          values.homePort ?? null,
          values.missedReportsOverride !== undefined,
          values.missedReportsOverride ?? null,
          actorId,
        ],
      );
    },

    async insertLink(vesselId, link, client) {
      const { rows } = await client.query(
        `INSERT INTO links (vessel_id, provider, technology, role, expected_report_interval_sec, health_profile_id)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [vesselId, link.provider, link.technology, link.role, link.expectedReportIntervalSec, link.healthProfileId],
      );
      await client.query('INSERT INTO link_status (link_id) VALUES ($1)', [rows[0].id]);
    },

    async updateLink(linkId, link, client) {
      await client.query(
        `UPDATE links SET provider = $2, technology = $3, role = $4, expected_report_interval_sec = $5,
           health_profile_id = $6, updated_at = now() WHERE id = $1`,
        [linkId, link.provider, link.technology, link.role, link.expectedReportIntervalSec, link.healthProfileId],
      );
    },

    async deactivateLinks(linkIds, client) {
      if (linkIds.length === 0) return;
      await client.query('UPDATE links SET is_active = false, updated_at = now() WHERE id = ANY($1)', [linkIds]);
      await client.query('UPDATE vessel_status SET active_link_id = NULL WHERE active_link_id = ANY($1)', [linkIds]);
    },

    /** Temporarily demote primaries so the "one primary per vessel" index allows swapping main and backup. */
    async demotePrimaries(vesselId, client) {
      await client.query("UPDATE links SET role = 'BACKUP' WHERE vessel_id = $1 AND is_active AND role = 'PRIMARY'", [
        vesselId,
      ]);
    },

    async retireVessel(id, actorId, client) {
      await client.query(
        'UPDATE vessels SET decommissioned_at = now(), updated_by = $2, updated_at = now() WHERE id = $1',
        [id, actorId],
      );
    },

    async qualityRuleExists(id, client) {
      const { rows } = await client.query('SELECT 1 FROM health_profiles WHERE id = $1', [id]);
      return rows.length > 0;
    },
  };
}
