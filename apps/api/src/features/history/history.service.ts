import { LIMITS, type HistoryResponse, type MetricsResponse, type MetricsSeries } from '@fleet/contracts';
import { bucketSecondsForRange, resolveQualityRule, summariseHistory } from '@fleet/core';
import type { Db } from '@fleet/db';
import { BadRequestError, NotFoundError } from '../../shared/errors';
import { iso } from '../../shared/time';
import { createQualityRulesRepo } from '../quality-rules/quality-rules.repo';
import { createVesselsRepo } from '../vessels/vessels.repo';
import { createHistoryRepo, type BucketRow } from './history.repo';

const MINUTE = 60_000;
// Small tolerance so "Last 30 days" sent a moment after the page loaded is still accepted.
const CLOCK_SKEW_MS = 2 * MINUTE;

/** Range rules shared by charts and the history summary (PLAN §8). */
export function assertValidRange(from: Date, to: Date, now: Date): void {
  if (from >= to) throw new BadRequestError('Pick an end time after the start time.');
  if (to.getTime() > now.getTime() + CLOCK_SKEW_MS) throw new BadRequestError('The end time cannot be in the future.');
  const oldest = now.getTime() - LIMITS.historyDays * 24 * 60 * MINUTE - CLOCK_SKEW_MS;
  if (from.getTime() < oldest) throw new BadRequestError(`History is kept for ${LIMITS.historyDays} days. Pick a later start time.`);
  if (to.getTime() - from.getTime() < LIMITS.historyMinRangeMinutes * MINUTE) {
    throw new BadRequestError(`Choose a range of at least ${LIMITS.historyMinRangeMinutes} minutes.`);
  }
}

const round = (value: number | null, digits = 2) => (value == null ? null : Number(Number(value).toFixed(digits)));

function toPoints(rows: BucketRow[]) {
  return rows.map((row) => ({
    t: row.t.toISOString(),
    latencyAvg: round(row.latency_avg, 0),
    latencyMax: round(row.latency_max, 0),
    downloadAvg: round(row.download_avg),
    downloadMin: round(row.download_min),
    uploadAvg: round(row.upload_avg),
    uploadMin: round(row.upload_min),
    lossAvg: round(row.loss_avg),
    lossMax: round(row.loss_max),
    readings: row.readings,
  }));
}

export function createHistoryService(deps: { db: Db; now?: () => Date }) {
  const repo = createHistoryRepo(deps.db);
  const vessels = createVesselsRepo(deps.db);
  const qualityRules = createQualityRulesRepo(deps.db);
  const now = deps.now ?? (() => new Date());

  async function vesselOrThrow(vesselId: string) {
    const vessel = await vessels.findVessel(vesselId);
    if (!vessel) throw new NotFoundError('vessel');
    return vessel;
  }

  return {
    async getMetrics(vesselId: string, from: Date, to: Date, linkId?: string): Promise<MetricsResponse> {
      assertValidRange(from, to, now());
      await vesselOrThrow(vesselId);
      const allLinks = await repo.findLinksForHistory(vesselId);
      const links = linkId ? allLinks.filter((link) => link.id === linkId) : allLinks;
      if (linkId && links.length === 0) throw new NotFoundError('internet connection');
      const bucketSeconds = bucketSecondsForRange(from, to);
      const [rows, rules] = await Promise.all([
        links.length ? repo.groupReadings(links.map((link) => link.id), from, to, bucketSeconds) : Promise.resolve([]),
        qualityRules.listAll(),
      ]);
      const ruleList = rules.map((rule) => ({ ...rule, defaultForTechnology: rule.default_for_technology }));
      const series: MetricsSeries[] = links
        .map((link) => {
          const rule = resolveQualityRule({ healthProfileId: link.health_profile_id, technology: link.technology as MetricsSeries['technology'] }, ruleList).value;
          return {
            linkId: link.id,
            role: link.role,
            provider: link.provider as MetricsSeries['provider'],
            technology: link.technology as MetricsSeries['technology'],
            thresholds: {
              latencyMaxMs: rule?.latency_max_ms ?? null,
              packetLossMaxPct: rule?.packet_loss_max_pct ?? null,
              downloadMinMbps: rule?.download_min_mbps ?? null,
              uploadMinMbps: rule?.upload_min_mbps ?? null,
            },
            points: toPoints(rows.filter((row) => row.link_id === link.id)),
          };
        })
        .filter((entry, index) => entry.points.length > 0 || index < 2);
      return { bucketSeconds, from: from.toISOString(), to: to.toISOString(), series };
    },

    async getHistory(vesselId: string, from: Date, to: Date): Promise<HistoryResponse> {
      const currentTime = now();
      assertValidRange(from, to, currentTime);
      const vessel = await vesselOrThrow(vesselId);
      const [stateBeforeRange, changes] = await Promise.all([repo.stateBefore(vesselId, from), repo.changesBetween(vesselId, from, to)]);
      const summary = summariseHistory({
        from,
        to,
        now: currentTime,
        vesselCreatedAt: vessel.created_at,
        // Before the first recorded change a vessel was working normally.
        stateBeforeRange: stateBeforeRange ?? { status: 'ONLINE', cause: 'NONE' },
        changesInRange: changes.map((change) => ({ changedAt: change.changed_at, toStatus: change.to_status, cause: change.cause })),
      });
      return { from: from.toISOString(), to: to.toISOString(), ...summary, historyStartsAt: iso(summary.historyStartsAt), lastSwitchedAt: iso(summary.lastSwitchedAt) };
    },
  };
}
