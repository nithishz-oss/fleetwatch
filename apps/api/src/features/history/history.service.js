import { LIMITS } from '@fleet/contracts';
import { bucketSecondsForRange, resolveQualityRule, summariseHistory } from '@fleet/core';
import { BadRequestError, NotFoundError } from '../../shared/errors.js';
import { iso } from '../../shared/time.js';
import { createQualityRulesRepo } from '../quality-rules/quality-rules.repo.js';
import { createVesselsRepo } from '../vessels/vessels.repo.js';
import { createHistoryRepo } from './history.repo.js';

const MINUTE = 60_000;
// Small tolerance so "Last 30 days" sent a moment after the page loaded is still accepted.
const CLOCK_SKEW_MS = 2 * MINUTE;

/** Range rules shared by charts and the history summary (PLAN §8). */
export function assertValidRange(from, to, now) {
  if (from >= to) throw new BadRequestError('Pick an end time after the start time.');
  if (to.getTime() > now.getTime() + CLOCK_SKEW_MS) throw new BadRequestError('The end time cannot be in the future.');
  const oldest = now.getTime() - LIMITS.historyDays * 24 * 60 * MINUTE - CLOCK_SKEW_MS;
  if (from.getTime() < oldest)
    throw new BadRequestError(`History is kept for ${LIMITS.historyDays} days. Pick a later start time.`);
  if (to.getTime() - from.getTime() < LIMITS.historyMinRangeMinutes * MINUTE) {
    throw new BadRequestError(`Choose a range of at least ${LIMITS.historyMinRangeMinutes} minutes.`);
  }
}

const round = (value, digits = 2) => (value == null ? null : Number(Number(value).toFixed(digits)));

function toPoints(rows) {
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

export function createHistoryService(deps) {
  const repo = createHistoryRepo(deps.db);
  const vessels = createVesselsRepo(deps.db);
  const qualityRules = createQualityRulesRepo(deps.db);
  const now = deps.now ?? (() => new Date());

  async function vesselOrThrow(vesselId) {
    const vessel = await vessels.findVessel(vesselId);
    if (!vessel) throw new NotFoundError('vessel');
    return vessel;
  }

  return {
    async getMetrics(vesselId, from, to, linkId) {
      assertValidRange(from, to, now());
      await vesselOrThrow(vesselId);
      const allLinks = await repo.findLinksForHistory(vesselId);
      const links = linkId ? allLinks.filter((link) => link.id === linkId) : allLinks;
      if (linkId && links.length === 0) throw new NotFoundError('internet connection');
      const bucketSeconds = bucketSecondsForRange(from, to);
      const [rows, rules] = await Promise.all([
        links.length
          ? repo.groupReadings(
              links.map((link) => link.id),
              from,
              to,
              bucketSeconds,
            )
          : Promise.resolve([]),
        qualityRules.listAll(),
      ]);
      const ruleList = rules.map((rule) => ({ ...rule, defaultForTechnology: rule.default_for_technology }));
      const series = links
        .map((link) => {
          const rule = resolveQualityRule(
            { healthProfileId: link.health_profile_id, technology: link.technology },
            ruleList,
          ).value;
          return {
            linkId: link.id,
            role: link.role,
            provider: link.provider,
            technology: link.technology,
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

    async getHistory(vesselId, from, to) {
      const currentTime = now();
      assertValidRange(from, to, currentTime);
      const vessel = await vesselOrThrow(vesselId);
      const [stateBeforeRange, changes] = await Promise.all([
        repo.stateBefore(vesselId, from),
        repo.changesBetween(vesselId, from, to),
      ]);
      const summary = summariseHistory({
        from,
        to,
        now: currentTime,
        vesselCreatedAt: vessel.created_at,
        // Before the first recorded change a vessel was working normally.
        stateBeforeRange: stateBeforeRange ?? { status: 'ONLINE', cause: 'NONE' },
        changesInRange: changes.map((change) => ({
          changedAt: change.changed_at,
          toStatus: change.to_status,
          cause: change.cause,
        })),
      });
      return {
        from: from.toISOString(),
        to: to.toISOString(),
        ...summary,
        historyStartsAt: iso(summary.historyStartsAt),
        lastSwitchedAt: iso(summary.lastSwitchedAt),
      };
    },
  };
}
