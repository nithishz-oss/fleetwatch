import type { IngestLink, IngestScenarios, Scenario } from '@fleet/contracts';
import { backoffDelayMs } from '@fleet/core';
import pino from 'pino';
import type { createApiClient, OutgoingReport } from './apiClient';
import { generateReading, nextDrift, type LinkCondition } from './readings';

const logger = pino({ base: { service: 'simulator' } });
const MINUTE = 60_000;
const MAX_BUFFERED_REPORTS = 5_000;
const BATCH_SIZE = 500;

/** Chance per update that something goes wrong by itself (multiplied by the speed setting). */
const RANDOM_EVENT_CHANCE = { spike: 0.01, degraded: 0.0006, primaryOutage: 0.0003, fullOutage: 0.00002 };

type Api = ReturnType<typeof createApiClient>;

const randomBetween = (min: number, max: number) => min + Math.random() * (max - min);

export function createSimulator(api: Api) {
  let links: IngestLink[] = [];
  let control: IngestScenarios = { running: true, speed: 1, scenarios: [] };
  const conditions = new Map<string, LinkCondition>();
  const nextDueAt = new Map<string, number>();
  const vesselOutageUntil = new Map<string, number>();
  let buffer: OutgoingReport[] = [];
  let failedSends = 0;
  let nextSendAllowedAt = 0;

  function conditionFor(linkId: string): LinkCondition {
    const existing = conditions.get(linkId);
    if (existing) return existing;
    const created = { drift: randomBetween(0.9, 1.1), degradedUntil: 0, outageUntil: 0 };
    conditions.set(linkId, created);
    return created;
  }

  function activeScenarios(vesselId: string, now: number): Scenario[] {
    return control.scenarios
      .filter((s) => s.vesselId === vesselId && (!s.endsAt || new Date(s.endsAt).getTime() > now))
      .map((s) => s.scenario);
  }

  function rollRandomEvents(link: IngestLink, condition: LinkCondition, now: number) {
    const speed = control.speed;
    if (link.role === 'PRIMARY' && Math.random() < RANDOM_EVENT_CHANCE.degraded * speed) {
      condition.degradedUntil = now + randomBetween(3, 10) * MINUTE;
    }
    if (link.role === 'PRIMARY' && Math.random() < RANDOM_EVENT_CHANCE.primaryOutage * speed) {
      condition.outageUntil = now + randomBetween(2, 20) * MINUTE;
    }
    if (Math.random() < RANDOM_EVENT_CHANCE.fullOutage * speed) {
      vesselOutageUntil.set(link.vesselId, now + randomBetween(3, 12) * MINUTE);
    }
  }

  function isSilent(link: IngestLink, condition: LinkCondition, scenarios: Scenario[], now: number): boolean {
    if (scenarios.includes('ALL_OFFLINE') || (vesselOutageUntil.get(link.vesselId) ?? 0) > now) return true;
    if (link.role !== 'PRIMARY') return false;
    return scenarios.includes('PRIMARY_OFFLINE') || condition.outageUntil > now;
  }

  function pickProblem(link: IngestLink, condition: LinkCondition, scenarios: Scenario[], now: number): Scenario | 'DEGRADED' | null {
    if (link.role !== 'PRIMARY') return null;
    const forced = scenarios.find((s) => s !== 'PRIMARY_OFFLINE' && s !== 'ALL_OFFLINE');
    if (forced) return forced;
    if (condition.degradedUntil > now) return 'DEGRADED';
    return Math.random() < RANDOM_EVENT_CHANCE.spike ? 'LATENCY_SPIKE' : null;
  }

  function produceReport(link: IngestLink, now: number): OutgoingReport | null {
    const condition = conditionFor(link.linkId);
    condition.drift = nextDrift(condition.drift);
    rollRandomEvents(link, condition, now);
    const scenarios = activeScenarios(link.vesselId, now);
    if (isSilent(link, condition, scenarios, now)) return null;
    const values = generateReading(link, condition, pickProblem(link, condition, scenarios, now));
    return { linkId: link.linkId, recordedAt: new Date(now).toISOString(), ...values };
  }

  async function flush(now: number) {
    if (buffer.length === 0 || now < nextSendAllowedAt) return;
    const batch = buffer.slice(0, BATCH_SIZE);
    try {
      const result = await api.sendReports(batch);
      buffer = buffer.slice(batch.length);
      failedSends = 0;
      if (result.rejected.length) logger.warn({ rejected: result.rejected.length }, 'some reports were rejected');
    } catch (error) {
      failedSends += 1;
      nextSendAllowedAt = now + Math.min(backoffDelayMs(failedSends, 1_000), 30_000);
      logger.warn({ err: (error as Error).message, buffered: buffer.length }, 'API unreachable, will retry');
    }
  }

  return {
    async refreshLinks() {
      const previousCount = links.length;
      links = await api.fetchLinks();
      const now = Date.now();
      for (const link of links) {
        // Spread the first updates out so the API isn't hit by every ship in the same second.
        if (!nextDueAt.has(link.linkId)) nextDueAt.set(link.linkId, now + Math.random() * link.expectedReportIntervalSec * 1000);
      }
      if (links.length !== previousCount) logger.info({ links: links.length }, 'links loaded');
    },

    async refreshControl() {
      control = await api.fetchScenarios();
    },

    /** Runs every second: produce due updates, then send them in batches. */
    async tick() {
      const now = Date.now();
      if (control.running) {
        for (const link of links) {
          if ((nextDueAt.get(link.linkId) ?? 0) > now) continue;
          nextDueAt.set(link.linkId, now + link.expectedReportIntervalSec * 1000);
          const report = produceReport(link, now);
          if (report) buffer.push(report);
        }
      }
      if (buffer.length > MAX_BUFFERED_REPORTS) buffer = buffer.slice(-MAX_BUFFERED_REPORTS);
      await flush(now);
    },
  };
}
