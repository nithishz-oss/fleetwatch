import { LIMITS, metricReportSchema, type IngestLink, type IngestScenarios, type MetricReport } from '@fleet/contracts';
import { type Db, loadSimulatorState, withTransaction } from '@fleet/db';
import type { ZodError } from 'zod';

export interface IngestResult {
  accepted: number;
  duplicates: number;
  rejected: { index: number; reason: string }[];
}

const SECOND = 1000;

function checkTimeWindow(report: MetricReport, now: number): string | null {
  const recorded = report.recordedAt.getTime();
  if (recorded > now + LIMITS.ingestMaxFutureSeconds * SECOND) return 'recordedAt: the reading time is in the future.';
  if (recorded < now - LIMITS.ingestMaxPastHours * 3600 * SECOND) {
    return `recordedAt: readings older than ${LIMITS.ingestMaxPastHours} hours are not accepted.`;
  }
  return null;
}

/** "packetLossPct: Enter a number of 100 or less." — names the field so the sender can fix it. */
function describeProblem(error: ZodError): string {
  const issue = error.issues[0];
  if (!issue) return 'This report is not valid.';
  const field = issue.path.join('.');
  return field ? `${field}: ${issue.message}` : issue.message;
}

/** Validates each report on its own so one bad report doesn't reject the whole batch. */
function splitReports(reports: unknown[], activeLinkIds: Set<string>, now: number) {
  const valid: MetricReport[] = [];
  const rejected: IngestResult['rejected'] = [];
  reports.forEach((raw, index) => {
    const parsed = metricReportSchema.safeParse(raw);
    if (!parsed.success) return rejected.push({ index, reason: describeProblem(parsed.error) });
    if (!activeLinkIds.has(parsed.data.linkId)) {
      return rejected.push({ index, reason: 'linkId: this internet connection is unknown, switched off or on a retired vessel.' });
    }
    const timeProblem = checkTimeWindow(parsed.data, now);
    if (timeProblem) return rejected.push({ index, reason: timeProblem });
    valid.push(parsed.data);
  });
  return { valid, rejected };
}

export function createIngestService(deps: { db: Db }) {
  async function findActiveLinkIds(linkIds: string[]): Promise<Set<string>> {
    const { rows } = await deps.db.query(
      `SELECT l.id FROM links l JOIN vessels v ON v.id = l.vessel_id AND v.decommissioned_at IS NULL
       WHERE l.is_active AND l.id = ANY($1::uuid[])`,
      [linkIds],
    );
    return new Set(rows.map((row) => row.id));
  }

  return {
    /** Stores readings idempotently and moves "last seen" forward. Status is decided later by the worker. */
    async ingestReports(reports: unknown[]): Promise<IngestResult> {
      const candidateIds = [...new Set(reports.map((r) => (r as { linkId?: unknown })?.linkId).filter((id): id is string => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id)))];
      const { valid, rejected } = splitReports(reports, await findActiveLinkIds(candidateIds), Date.now());
      if (valid.length === 0) return { accepted: 0, duplicates: 0, rejected };
      const accepted = await withTransaction(deps.db, async (client) => {
        const inserted = await client.query(
          `INSERT INTO metrics_raw (link_id, recorded_at, latency_ms, download_mbps, upload_mbps, packet_loss_pct)
           SELECT * FROM unnest($1::uuid[], $2::timestamptz[], $3::real[], $4::real[], $5::real[], $6::real[])
           ON CONFLICT (link_id, recorded_at) DO NOTHING`,
          [
            valid.map((r) => r.linkId),
            valid.map((r) => r.recordedAt),
            valid.map((r) => r.latencyMs),
            valid.map((r) => r.downloadMbps),
            valid.map((r) => r.uploadMbps),
            valid.map((r) => r.packetLossPct),
          ],
        );
        // Late data is stored but never moves "latest" backwards.
        await client.query(
          `UPDATE link_status ls SET last_seen_at = r.recorded_at, latest_latency_ms = r.latency_ms,
             latest_download_mbps = r.download_mbps, latest_upload_mbps = r.upload_mbps, latest_packet_loss_pct = r.packet_loss_pct
           FROM (
             SELECT DISTINCT ON (link_id) * FROM unnest($1::uuid[], $2::timestamptz[], $3::real[], $4::real[], $5::real[], $6::real[])
               AS t(link_id, recorded_at, latency_ms, download_mbps, upload_mbps, packet_loss_pct)
             ORDER BY link_id, recorded_at DESC
           ) r
           WHERE ls.link_id = r.link_id AND (ls.last_seen_at IS NULL OR ls.last_seen_at < r.recorded_at)`,
          [
            valid.map((r) => r.linkId),
            valid.map((r) => r.recordedAt),
            valid.map((r) => r.latencyMs),
            valid.map((r) => r.downloadMbps),
            valid.map((r) => r.uploadMbps),
            valid.map((r) => r.packetLossPct),
          ],
        );
        return inserted.rowCount ?? 0;
      });
      const result = { accepted, duplicates: valid.length - accepted, rejected };
      await this.recordStats(result);
      return result;
    },

    async recordStats(result: IngestResult): Promise<void> {
      if (result.duplicates === 0 && result.rejected.length === 0) return;
      await deps.db.query(
        `INSERT INTO settings (key, value) VALUES ('sim_stats', jsonb_build_object('rejected', $1::int, 'duplicates', $2::int))
         ON CONFLICT (key) DO UPDATE SET value = jsonb_build_object(
           'rejected', coalesce((settings.value->>'rejected')::int, 0) + $1::int,
           'duplicates', coalesce((settings.value->>'duplicates')::int, 0) + $2::int)`,
        [result.rejected.length, result.duplicates],
      );
    },

    /** Active links with their quality limits, so the simulator can produce realistic numbers. */
    async listLinks(): Promise<IngestLink[]> {
      const { rows } = await deps.db.query(`
        SELECT l.id, l.vessel_id, l.role, l.technology, l.expected_report_interval_sec,
               coalesce(hp.latency_max_ms, d.latency_max_ms) AS latency_max_ms,
               coalesce(hp.packet_loss_max_pct, d.packet_loss_max_pct) AS packet_loss_max_pct,
               coalesce(hp.download_min_mbps, d.download_min_mbps) AS download_min_mbps,
               coalesce(hp.upload_min_mbps, d.upload_min_mbps) AS upload_min_mbps
        FROM links l
        JOIN vessels v ON v.id = l.vessel_id AND v.decommissioned_at IS NULL
        LEFT JOIN health_profiles hp ON hp.id = l.health_profile_id
        LEFT JOIN health_profiles d ON d.default_for_technology = l.technology
        WHERE l.is_active`);
      return rows.map((row) => ({
        linkId: row.id,
        vesselId: row.vessel_id,
        role: row.role,
        technology: row.technology,
        expectedReportIntervalSec: row.expected_report_interval_sec,
        latencyMaxMs: row.latency_max_ms,
        packetLossMaxPct: row.packet_loss_max_pct,
        downloadMinMbps: row.download_min_mbps,
        uploadMinMbps: row.upload_min_mbps,
      }));
    },

    async listScenarios(): Promise<IngestScenarios> {
      const state = await loadSimulatorState(deps.db);
      const { rows } = await deps.db.query(
        'SELECT vessel_id, scenario, ends_at FROM sim_scenarios WHERE ends_at IS NULL OR ends_at > now()',
      );
      return {
        ...state,
        scenarios: rows.map((row) => ({ vesselId: row.vessel_id, scenario: row.scenario, endsAt: row.ends_at?.toISOString() ?? null })),
      };
    },
  };
}
