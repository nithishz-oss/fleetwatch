import { LIMITS, metricReportSchema } from '@fleet/contracts';
import { loadSimulatorState, withTransaction } from '@fleet/db';

const SECOND = 1000;
/** Advisory-lock namespace: one ingest at a time per internet connection while its gap is checked. */
const LINK_LOCK_CLASS = 7_302;
const TOO_CLOSE = `recordedAt: readings for the same internet connection must be at least ${LIMITS.ingestMinGapMs / SECOND} seconds apart.`;

function checkTimeWindow(report, now) {
  const recorded = report.recordedAt.getTime();
  if (recorded > now + LIMITS.ingestMaxFutureSeconds * SECOND) return 'recordedAt: the reading time is in the future.';
  if (recorded < now - LIMITS.ingestMaxPastHours * 3600 * SECOND) {
    return `recordedAt: readings older than ${LIMITS.ingestMaxPastHours} hours are not accepted.`;
  }
  return null;
}

/** "packetLossPct: Enter a number of 100 or less." — names the field so the sender can fix it. */
function describeProblem(error) {
  const issue = error.issues[0];
  if (!issue) return 'This report is not valid.';
  const field = issue.path.join('.');
  return field ? `${field}: ${issue.message}` : issue.message;
}

/** Validates each report on its own so one bad report doesn't reject the whole batch. */
function splitReports(reports, activeLinkIds, now) {
  const valid = [];
  const rejected = [];
  reports.forEach((raw, index) => {
    const parsed = metricReportSchema.safeParse(raw);
    if (!parsed.success) return rejected.push({ index, reason: describeProblem(parsed.error) });
    if (!activeLinkIds.has(parsed.data.linkId)) {
      return rejected.push({
        index,
        reason: 'linkId: this internet connection is unknown, switched off or on a retired vessel.',
      });
    }
    const timeProblem = checkTimeWindow(parsed.data, now);
    if (timeProblem) return rejected.push({ index, reason: timeProblem });
    valid.push({ ...parsed.data, index });
  });
  return { valid, rejected };
}

/**
 * Within one batch, refuses a reading that is closer than the minimum gap to an earlier one for the same
 * connection. Readings with exactly the same time are kept: they are retries and count as duplicates.
 */
function keepSpacedReadings(readings) {
  const kept = [];
  const rejected = [];
  const ordered = [...readings].sort(
    (a, b) => a.linkId.localeCompare(b.linkId) || a.recordedAt - b.recordedAt || a.index - b.index,
  );
  let previous = null;
  for (const reading of ordered) {
    const gap = previous?.linkId === reading.linkId ? reading.recordedAt - previous.recordedAt : Infinity;
    if (gap > 0 && gap < LIMITS.ingestMinGapMs) {
      rejected.push({ index: reading.index, reason: TOO_CLOSE });
      continue;
    }
    kept.push(reading);
    previous = reading;
  }
  return { kept, rejected };
}

/** Waits for any other ingest of the same connections to finish (consistent order, so no deadlocks). */
async function lockLinks(client, readings) {
  await client.query(
    `SELECT pg_advisory_xact_lock($1, k) FROM (
       SELECT DISTINCT hashtext(id::text) AS k FROM unnest($2::uuid[]) AS id ORDER BY k
     ) AS keys`,
    [LINK_LOCK_CLASS, readings.map((r) => r.linkId)],
  );
}

/** Indexes of readings that land closer than the minimum gap to one already stored for the same connection. */
async function findTooCloseToStored(client, readings) {
  const { rows } = await client.query(
    `SELECT t.i FROM unnest($1::uuid[], $2::timestamptz[], $3::int[]) AS t(link_id, recorded_at, i)
     WHERE EXISTS (
       SELECT 1 FROM metrics_raw m
       WHERE m.link_id = t.link_id
         AND m.recorded_at > t.recorded_at - $4::int * interval '1 millisecond'
         AND m.recorded_at < t.recorded_at + $4::int * interval '1 millisecond'
         AND m.recorded_at <> t.recorded_at
     )`,
    [
      readings.map((r) => r.linkId),
      readings.map((r) => r.recordedAt),
      readings.map((r) => r.index),
      LIMITS.ingestMinGapMs,
    ],
  );
  return new Set(rows.map((row) => row.i));
}

export function createIngestService(deps) {
  async function findActiveLinkIds(linkIds) {
    const { rows } = await deps.db.query(
      `SELECT l.id FROM links l JOIN vessels v ON v.id = l.vessel_id AND v.decommissioned_at IS NULL
       WHERE l.is_active AND l.id = ANY($1::uuid[])`,
      [linkIds],
    );
    return new Set(rows.map((row) => row.id));
  }

  return {
    /** Stores readings idempotently and moves "last seen" forward. Status is decided later by the worker. */
    async ingestReports(reports) {
      const candidateIds = [
        ...new Set(reports.map((r) => r?.linkId).filter((id) => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id))),
      ];
      const split = splitReports(reports, await findActiveLinkIds(candidateIds), Date.now());
      const spaced = keepSpacedReadings(split.valid);
      const rejected = [...split.rejected, ...spaced.rejected];
      const byIndex = (a, b) => a.index - b.index;
      if (spaced.kept.length === 0) return { accepted: 0, duplicates: 0, rejected: rejected.sort(byIndex) };
      const { accepted, stored } = await withTransaction(deps.db, async (client) => {
        await lockLinks(client, spaced.kept);
        const tooClose = await findTooCloseToStored(client, spaced.kept);
        for (const reading of spaced.kept)
          if (tooClose.has(reading.index)) rejected.push({ index: reading.index, reason: TOO_CLOSE });
        const valid = spaced.kept.filter((reading) => !tooClose.has(reading.index));
        if (valid.length === 0) return { accepted: 0, stored: valid };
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
        return { accepted: inserted.rowCount ?? 0, stored: valid };
      });
      const result = { accepted, duplicates: stored.length - accepted, rejected: rejected.sort(byIndex) };
      await this.recordStats(result);
      return result;
    },

    async recordStats(result) {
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
    async listLinks() {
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

    async listScenarios() {
      const state = await loadSimulatorState(deps.db);
      const { rows } = await deps.db.query(
        'SELECT vessel_id, scenario, ends_at FROM sim_scenarios WHERE ends_at IS NULL OR ends_at > now()',
      );
      return {
        ...state,
        scenarios: rows.map((row) => ({
          vesselId: row.vessel_id,
          scenario: row.scenario,
          endsAt: row.ends_at?.toISOString() ?? null,
        })),
      };
    },
  };
}
