export function createHistoryRepo(db) {
  return {
    /** Groups raw readings on the fly with date_bin (no summary tables). */
    async groupReadings(linkIds, from, to, bucketSeconds) {
      const { rows } = await db.query(
        `SELECT link_id, date_bin(make_interval(secs => $4), recorded_at, $2::timestamptz) AS t,
                avg(latency_ms) AS latency_avg, max(latency_ms) AS latency_max,
                avg(download_mbps) AS download_avg, min(download_mbps) AS download_min,
                avg(upload_mbps) AS upload_avg, min(upload_mbps) AS upload_min,
                avg(packet_loss_pct) AS loss_avg, max(packet_loss_pct) AS loss_max,
                count(*) AS readings
         FROM metrics_raw
         WHERE link_id = ANY($1) AND recorded_at >= $2 AND recorded_at < $3
         GROUP BY link_id, t ORDER BY t`,
        [linkIds, from, to, bucketSeconds],
      );
      return rows;
    },

    async findLinksForHistory(vesselId) {
      // Includes switched-off links so older history still has its lines.
      const { rows } = await db.query(
        `SELECT id, role, provider, technology, health_profile_id FROM links WHERE vessel_id = $1 ORDER BY is_active DESC, role DESC, created_at`,
        [vesselId],
      );
      return rows;
    },

    async stateBefore(vesselId, at) {
      const { rows } = await db.query(
        `SELECT to_status AS status, cause FROM status_changes
         WHERE subject_id = $1 AND changed_at <= $2 ORDER BY changed_at DESC, id DESC LIMIT 1`,
        [vesselId, at],
      );
      return rows[0] ?? null;
    },

    async changesBetween(vesselId, from, to) {
      const { rows } = await db.query(
        `SELECT changed_at, to_status, cause FROM status_changes
         WHERE subject_id = $1 AND changed_at > $2 AND changed_at <= $3 ORDER BY changed_at, id`,
        [vesselId, from, to],
      );
      return rows;
    },
  };
}
