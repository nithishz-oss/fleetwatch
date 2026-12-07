export function toQualityRuleDto(row) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    latencyMaxMs: row.latency_max_ms,
    packetLossMaxPct: row.packet_loss_max_pct,
    downloadMinMbps: row.download_min_mbps,
    uploadMinMbps: row.upload_min_mbps,
    matchMode: row.match_mode,
    sustainSeconds: row.sustain_seconds,
    recoverySeconds: row.recovery_seconds,
    defaultForTechnology: row.default_for_technology,
    usedByLinks: row.used_by_links ?? 0,
    usedByVessels: row.used_by_vessels ?? 0,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

// A link uses a rule when it is assigned directly, or when it has none and the rule is its internet type's standard.
const USAGE_SQL = `
  SELECT hp.*,
    (SELECT count(*) FROM links l JOIN vessels v ON v.id = l.vessel_id AND v.decommissioned_at IS NULL
      WHERE l.is_active AND (l.health_profile_id = hp.id
        OR (l.health_profile_id IS NULL AND l.technology = hp.default_for_technology))) AS used_by_links,
    (SELECT count(DISTINCT l.vessel_id) FROM links l JOIN vessels v ON v.id = l.vessel_id AND v.decommissioned_at IS NULL
      WHERE l.is_active AND (l.health_profile_id = hp.id
        OR (l.health_profile_id IS NULL AND l.technology = hp.default_for_technology))) AS used_by_vessels
  FROM health_profiles hp`;

const valuesOf = (rule) => [
  rule.name,
  rule.description,
  rule.latencyMaxMs,
  rule.packetLossMaxPct,
  rule.downloadMinMbps,
  rule.uploadMinMbps,
  rule.matchMode,
  rule.sustainSeconds,
  rule.recoverySeconds,
  rule.defaultForTechnology,
];

export function createQualityRulesRepo(db) {
  return {
    async listAll() {
      const { rows } = await db.query('SELECT * FROM health_profiles ORDER BY default_for_technology NULLS LAST, name');
      return rows;
    },
    async listWithUsage(limit, offset) {
      const { rows } = await db.query(
        `${USAGE_SQL} ORDER BY hp.default_for_technology NULLS LAST, hp.name LIMIT $1 OFFSET $2`,
        [limit, offset],
      );
      const { rows: count } = await db.query('SELECT count(*) AS count FROM health_profiles');
      return { rows, total: count[0].count };
    },
    async findWithUsage(id, client = db) {
      const { rows } = await client.query(`${USAGE_SQL} WHERE hp.id = $1`, [id]);
      return rows[0] ?? null;
    },
    async findByName(name, client = db) {
      const { rows } = await client.query('SELECT * FROM health_profiles WHERE lower(name) = lower($1)', [name]);
      return rows[0] ?? null;
    },
    async count() {
      const { rows } = await db.query('SELECT count(*) AS count FROM health_profiles');
      return rows[0].count;
    },
    async clearDefaultFor(technology, exceptId, client) {
      await client.query(
        'UPDATE health_profiles SET default_for_technology = NULL, updated_at = now() WHERE default_for_technology = $1 AND id IS DISTINCT FROM $2',
        [technology, exceptId],
      );
    },
    async insert(rule, client) {
      const { rows } = await client.query(
        `INSERT INTO health_profiles (name, description, latency_max_ms, packet_loss_max_pct, download_min_mbps,
           upload_min_mbps, match_mode, sustain_seconds, recovery_seconds, default_for_technology)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
        valuesOf(rule),
      );
      return rows[0].id;
    },
    async update(id, rule, client) {
      await client.query(
        `UPDATE health_profiles SET name = $1, description = $2, latency_max_ms = $3, packet_loss_max_pct = $4,
           download_min_mbps = $5, upload_min_mbps = $6, match_mode = $7, sustain_seconds = $8,
           recovery_seconds = $9, default_for_technology = $10, updated_at = now()
         WHERE id = $11`,
        [...valuesOf(rule), id],
      );
    },
    /**
     * Switched-off links and links of retired ships may still point at a rule nobody uses any more.
     * They fall back to their internet type's standard rule so the rule can be deleted.
     */
    async detachFromInactiveLinks(id, client) {
      await client.query('UPDATE links SET health_profile_id = NULL, updated_at = now() WHERE health_profile_id = $1', [
        id,
      ]);
    },
    async remove(id, client = db) {
      await client.query('DELETE FROM health_profiles WHERE id = $1', [id]);
    },
  };
}
