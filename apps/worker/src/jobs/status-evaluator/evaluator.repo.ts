import type { Breach, Cause, LinkRole, Provider, Status, Technology, VesselType } from '@fleet/contracts';
import type { QualityRule, Reading } from '@fleet/core';
import type { Queryable } from '@fleet/db';

export interface MonitoredLink {
  id: string;
  vesselId: string;
  vesselType: VesselType;
  missedReportsOverride: number | null;
  provider: Provider;
  technology: Technology;
  role: LinkRole;
  intervalSeconds: number;
  healthProfileId: string | null;
  createdAt: Date;
  status: Status;
  lastSeenAt: Date | null;
}

export interface StoredVesselState {
  vesselId: string;
  status: Status;
  cause: Cause;
  onBackup: boolean;
  activeLinkId: string | null;
}

export interface QualityRuleWithId extends QualityRule {
  id: string;
  defaultForTechnology: Technology | null;
}

export function createEvaluatorRepo(db: Queryable) {
  return {
    async loadQualityRules(): Promise<QualityRuleWithId[]> {
      const { rows } = await db.query('SELECT * FROM health_profiles');
      return rows.map((row) => ({
        id: row.id,
        defaultForTechnology: row.default_for_technology,
        latencyMaxMs: row.latency_max_ms,
        packetLossMaxPct: row.packet_loss_max_pct,
        downloadMinMbps: row.download_min_mbps,
        uploadMinMbps: row.upload_min_mbps,
        matchMode: row.match_mode,
        sustainSeconds: row.sustain_seconds,
        recoverySeconds: row.recovery_seconds,
      }));
    },

    async loadMonitoredLinks(): Promise<MonitoredLink[]> {
      const { rows } = await db.query(`
        SELECT l.id, l.vessel_id, v.vessel_type, v.missed_reports_override, l.provider, l.technology, l.role,
               l.expected_report_interval_sec, l.health_profile_id, l.created_at,
               coalesce(ls.status, 'UNKNOWN') AS status, ls.last_seen_at
        FROM links l
        JOIN vessels v ON v.id = l.vessel_id AND v.decommissioned_at IS NULL
        LEFT JOIN link_status ls ON ls.link_id = l.id
        WHERE l.is_active`);
      return rows.map((row) => ({
        id: row.id,
        vesselId: row.vessel_id,
        vesselType: row.vessel_type,
        missedReportsOverride: row.missed_reports_override,
        provider: row.provider,
        technology: row.technology,
        role: row.role,
        intervalSeconds: row.expected_report_interval_sec,
        healthProfileId: row.health_profile_id,
        createdAt: row.created_at,
        status: row.status,
        lastSeenAt: row.last_seen_at,
      }));
    },

    async loadVesselStates(): Promise<StoredVesselState[]> {
      const { rows } = await db.query(`
        SELECT v.id AS vessel_id, coalesce(vs.status, 'UNKNOWN') AS status, coalesce(vs.cause, 'NONE') AS cause,
               coalesce(vs.on_backup, false) AS on_backup, vs.active_link_id
        FROM vessels v LEFT JOIN vessel_status vs ON vs.vessel_id = v.id WHERE v.decommissioned_at IS NULL`);
      return rows.map((row) => ({ vesselId: row.vessel_id, status: row.status, cause: row.cause, onBackup: row.on_backup, activeLinkId: row.active_link_id }));
    },

    /** Recent readings for all links in one query, oldest first, grouped by link. */
    async loadRecentReadings(linkIds: string[], since: Date): Promise<Map<string, Reading[]>> {
      const { rows } = await db.query(
        `SELECT link_id, recorded_at, latency_ms, download_mbps, upload_mbps, packet_loss_pct
         FROM metrics_raw WHERE link_id = ANY($1) AND recorded_at > $2 ORDER BY recorded_at`,
        [linkIds, since],
      );
      const byLink = new Map<string, Reading[]>();
      for (const row of rows) {
        const list = byLink.get(row.link_id) ?? [];
        list.push({ recordedAt: row.recorded_at, latencyMs: row.latency_ms, downloadMbps: row.download_mbps, uploadMbps: row.upload_mbps, packetLossPct: row.packet_loss_pct });
        byLink.set(row.link_id, list);
      }
      return byLink;
    },

    async saveLinkStatuses(results: { linkId: string; status: Status; breaches: Breach[]; changed: boolean }[], now: Date): Promise<void> {
      if (results.length === 0) return;
      await db.query(
        `UPDATE link_status ls SET status = r.status,
           since = CASE WHEN ls.status IS DISTINCT FROM r.status THEN $4 ELSE ls.since END,
           breaches = r.breaches, evaluated_at = $4
         FROM unnest($1::uuid[], $2::text[], $3::jsonb[]) AS r(link_id, status, breaches)
         WHERE ls.link_id = r.link_id`,
        [results.map((r) => r.linkId), results.map((r) => r.status), results.map((r) => JSON.stringify(r.breaches)), now],
      );
    },

    async insertLinkStatusChanges(changes: { linkId: string; from: Status; to: Status }[], now: Date): Promise<void> {
      if (changes.length === 0) return;
      await db.query(
        `INSERT INTO status_changes (subject_type, subject_id, from_status, to_status, changed_at)
         SELECT 'LINK', * , $4::timestamptz FROM unnest($1::uuid[], $2::text[], $3::text[])`,
        [changes.map((c) => c.linkId), changes.map((c) => c.from), changes.map((c) => c.to), now],
      );
    },

    async touchVesselEvaluations(now: Date): Promise<void> {
      await db.query('UPDATE vessel_status SET evaluated_at = $1', [now]);
    },

    async writeHeartbeat(now: Date, dataFeedStalled = false): Promise<void> {
      await db.query(
        `INSERT INTO settings (key, value) VALUES ('worker_heartbeat', $1)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = now()`,
        [JSON.stringify({ lastEvaluationAt: now.toISOString(), dataFeedStalled })],
      );
    },

    /** When the newest reading from ANY ship arrived (null if none in the last hour). */
    async findLastReadingReceivedAt(now: Date): Promise<Date | null> {
      const { rows } = await db.query(
        "SELECT max(received_at) AS last FROM metrics_raw WHERE recorded_at > $1::timestamptz - interval '1 hour'",
        [now],
      );
      return rows[0].last;
    },
  };
}
