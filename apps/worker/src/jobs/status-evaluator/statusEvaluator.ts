import type { Breach, Status } from '@fleet/contracts';
import { aggregateVessel, evaluateLink, resolveMissedUpdates, resolveQualityRule, type Clock, type QualityRule } from '@fleet/core';
import { type Db, loadSettings, withTransaction } from '@fleet/db';
import { logger } from '../../shared/logger';
import { createEvaluatorRepo, type MonitoredLink, type QualityRuleWithId, type StoredVesselState } from './evaluator.repo';
import { applyVesselChange, hasStatusChanged } from './vesselChange';

const LONGEST_INTERVAL_SECONDS = 120;
/**
 * If no ship at all has sent anything for this long, the problem is our data feed (ingestion / simulator / network),
 * not the fleet: status changes pause instead of marking every ship Offline and emailing everyone.
 */
export const DATA_FEED_STALL_SECONDS = 180;
// Used only if a link's internet type has no standard rule (should not happen): never marks anything Degraded.
const NEVER_DEGRADED: QualityRule = {
  latencyMaxMs: null, packetLossMaxPct: null, downloadMinMbps: null, uploadMinMbps: null,
  matchMode: 'ANY', sustainSeconds: 120, recoverySeconds: 120,
};

interface LinkResult {
  link: MonitoredLink;
  status: Status;
  breaches: Breach[];
}

function readingsWindowStart(rules: QualityRuleWithId[], now: Date): Date {
  const longestRuleWindow = Math.max(120, ...rules.flatMap((rule) => [rule.sustainSeconds, rule.recoverySeconds]));
  const seconds = Math.max(longestRuleWindow, 3 * LONGEST_INTERVAL_SECONDS) + 2 * LONGEST_INTERVAL_SECONDS;
  return new Date(now.getTime() - seconds * 1000);
}

function groupByVessel(results: LinkResult[]): Map<string, LinkResult[]> {
  const byVessel = new Map<string, LinkResult[]>();
  for (const result of results) {
    const list = byVessel.get(result.link.vesselId) ?? [];
    list.push(result);
    byVessel.set(result.link.vesselId, list);
  }
  return byVessel;
}

export function createStatusEvaluator(deps: { db: Db; clock: Clock; appBaseUrl: string }) {
  const repo = createEvaluatorRepo(deps.db);

  async function evaluateLinks(now: Date): Promise<LinkResult[]> {
    const [settings, rules, links] = await Promise.all([loadSettings(deps.db), repo.loadQualityRules(), repo.loadMonitoredLinks()]);
    const readings = await repo.loadRecentReadings(links.map((link) => link.id), readingsWindowStart(rules, now));
    return links.map((link) => {
      const rule = resolveQualityRule(link, rules).value ?? NEVER_DEGRADED;
      const missedReports = resolveMissedUpdates(link, settings).value;
      const result = evaluateLink({
        intervalSeconds: link.intervalSeconds,
        missedReports,
        rule,
        now,
        lastSeenAt: link.lastSeenAt,
        linkCreatedAt: link.createdAt,
        readings: readings.get(link.id) ?? [],
        currentStatus: link.status,
      });
      return { link, ...result };
    });
  }

  async function saveLinkResults(results: LinkResult[], now: Date) {
    await repo.saveLinkStatuses(results.map((r) => ({ linkId: r.link.id, status: r.status, breaches: r.breaches, changed: r.status !== r.link.status })), now);
    const changed = results.filter((r) => r.status !== r.link.status);
    await repo.insertLinkStatusChanges(changed.map((r) => ({ linkId: r.link.id, from: r.link.status, to: r.status })), now);
  }

  async function applyVesselChanges(results: LinkResult[], vessels: StoredVesselState[], now: Date): Promise<number> {
    const byVessel = groupByVessel(results);
    let changedCount = 0;
    for (const previous of vessels) {
      const linkResults = byVessel.get(previous.vesselId) ?? [];
      const next = aggregateVessel(linkResults.map((r) => ({ id: r.link.id, role: r.link.role, status: r.status })));
      const isSame = !hasStatusChanged({ previous, next }) && previous.onBackup === next.onBackup && previous.activeLinkId === next.activeLinkId;
      if (isSame) continue;
      const primaryBreaches = linkResults.find((r) => r.link.role === 'PRIMARY')?.breaches ?? [];
      await withTransaction(deps.db, (client) =>
        applyVesselChange(client, { vesselId: previous.vesselId, previous, next, links: linkResults.map((r) => r.link), primaryBreaches, now }, deps.appBaseUrl),
      );
      changedCount += 1;
    }
    return changedCount;
  }

  async function isDataFeedStalled(now: Date): Promise<boolean> {
    const lastReceivedAt = await repo.findLastReadingReceivedAt(now);
    // No readings in the last hour at all = a fresh/empty system, not a stalled feed.
    if (!lastReceivedAt) return false;
    return now.getTime() - lastReceivedAt.getTime() > DATA_FEED_STALL_SECONDS * 1000;
  }

  return {
    /** One evaluation pass over the whole fleet (PLAN §9 status-evaluator). */
    async evaluateFleet(): Promise<void> {
      const now = deps.clock.now();
      if (await isDataFeedStalled(now)) {
        logger.warn({ stalledForSeconds: DATA_FEED_STALL_SECONDS }, 'no readings from any ship: data feed problem, status changes paused');
        await repo.writeHeartbeat(now, true);
        return;
      }
      const [results, vessels] = await Promise.all([evaluateLinks(now), repo.loadVesselStates()]);
      await saveLinkResults(results, now);
      const changedVessels = await applyVesselChanges(results, vessels, now);
      await repo.touchVesselEvaluations(now);
      await repo.writeHeartbeat(now);
      if (changedVessels > 0) {
        await deps.db.query("SELECT pg_notify('vessel_status_changed', $1)", [JSON.stringify({ changed: changedVessels })]);
        logger.info({ changedVessels }, 'vessel statuses changed');
      }
    },
  };
}
