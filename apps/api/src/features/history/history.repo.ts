import type { Cause, Status } from '@fleet/contracts';
import type { Queryable } from '@fleet/db';

export interface BucketRow {
  link_id: string;
  t: Date;
  latency_avg: number;
  latency_max: number;
  download_avg: number;
  download_min: number;
  upload_avg: number;
  upload_min: number;
  loss_avg: number;
  loss_max: number;
  readings: number;
}

export function createHistoryRepo(db: Queryable) {
  return {
    /** Groups raw readings on the fly with date_bin (no summary tables). */
    async groupReadings(linkIds: string[], from: Date, to: Date, bucketSeconds: number): Promise<BucketRow[]> {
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

    async findLinksForHistory(vesselId: string): Promise<{ id: string; role: 'PRIMARY' | 'BACKUP'; provider: string; technology: string; health_profile_id: string | null }[]> {
      // Includes switched-off links so older history still has its lines.
      const { rows } = await db.query(
        `SELECT id, role, provider, technology, health_profile_id FROM links WHERE vessel_id = $1 ORDER BY is_active DESC, role DESC, created_at`,
        [vesselId],
      );
      return rows;
    },

    async stateBefore(vesselId: string, at: Date): Promise<{ status: Status; cause: Cause } | null> {
      const { rows } = await db.query(
        `SELECT to_status AS status, cause FROM status_changes
         WHERE subject_id = $1 AND changed_at <= $2 ORDER BY changed_at DESC, id DESC LIMIT 1`,
        [vesselId, at],
      );
      return rows[0] ?? null;
    },

    async changesBetween(vesselId: string, from: Date, to: Date): Promise<{ changed_at: Date; to_status: Status; cause: Cause }[]> {
      const { rows } = await db.query(
        `SELECT changed_at, to_status, cause FROM status_changes
         WHERE subject_id = $1 AND changed_at > $2 AND changed_at <= $3 ORDER BY changed_at, id`,
        [vesselId, from, to],
      );
      return rows;
    },
  };
}
