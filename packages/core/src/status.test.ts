import { describe, expect, it } from 'vitest';
import type { Status } from '@fleet/contracts';
import {
  aggregateVessel,
  alertTypeFor,
  evaluateLink,
  findBreaches,
  isPoorReading,
  type LinkEvaluationInput,
  type QualityRule,
  type Reading,
} from './status';

const NOW = new Date('2026-11-25T12:00:00Z');

const fastInternetRule: QualityRule = {
  latencyMaxMs: 150,
  packetLossMaxPct: 2,
  downloadMinMbps: 10,
  uploadMinMbps: 2,
  matchMode: 'ANY',
  sustainSeconds: 120,
  recoverySeconds: 120,
};

const goodValues = { latencyMs: 40, downloadMbps: 150, uploadMbps: 20, packetLossPct: 0.2 };
const slowValues = { latencyMs: 900, downloadMbps: 150, uploadMbps: 20, packetLossPct: 0.2 };

/** Readings every `intervalSeconds`, newest at `NOW - offsetSeconds`, built from a list of value sets (oldest first). */
function readingsEvery(intervalSeconds: number, values: (typeof goodValues)[], offsetSeconds = 0): Reading[] {
  return values.map((value, index) => ({
    ...value,
    recordedAt: new Date(NOW.getTime() - ((values.length - 1 - index) * intervalSeconds + offsetSeconds) * 1000),
  }));
}

const repeat = <T>(value: T, times: number): T[] => Array.from({ length: times }, () => value);

/** Test data builder for evaluateLink input. */
function aLink(overrides: Partial<LinkEvaluationInput> = {}): LinkEvaluationInput {
  const readings = overrides.readings ?? readingsEvery(30, repeat(goodValues, 10));
  return {
    intervalSeconds: 30,
    missedReports: 4,
    rule: fastInternetRule,
    now: NOW,
    lastSeenAt: readings.length ? readings[readings.length - 1].recordedAt : null,
    linkCreatedAt: new Date('2026-01-01T00:00:00Z'),
    readings,
    currentStatus: 'ONLINE',
    ...overrides,
  };
}

describe('evaluateLink', () => {
  it('is ONLINE when every reading is within the quality rule', () => {
    expect(evaluateLink(aLink())).toEqual({ status: 'ONLINE', breaches: [] });
  });

  it('ignores a single latency spike (no flapping)', () => {
    const readings = readingsEvery(30, [...repeat(goodValues, 8), slowValues, goodValues]);
    expect(evaluateLink(aLink({ readings })).status).toBe('ONLINE');
  });

  it('reports the breach of the latest reading even while still ONLINE', () => {
    const readings = readingsEvery(30, [...repeat(goodValues, 9), slowValues]);
    const result = evaluateLink(aLink({ readings }));
    expect(result.status).toBe('ONLINE');
    expect(result.breaches).toEqual([{ metric: 'latency', value: 900, threshold: 150, op: '>' }]);
  });

  it('becomes DEGRADED when the whole sustain window breaches', () => {
    const readings = readingsEvery(30, [...repeat(goodValues, 5), ...repeat(slowValues, 4)]);
    expect(evaluateLink(aLink({ readings })).status).toBe('DEGRADED');
  });

  it('stays ONLINE when the breach has not lasted the full window yet', () => {
    const readings = readingsEvery(30, [...repeat(goodValues, 6), ...repeat(slowValues, 3)]);
    expect(evaluateLink(aLink({ readings })).status).toBe('ONLINE');
  });

  it('needs at least 3 readings before changing status', () => {
    const shortRule = { ...fastInternetRule, sustainSeconds: 30 };
    const twoBad = readingsEvery(30, repeat(slowValues, 2));
    expect(evaluateLink(aLink({ rule: shortRule, readings: twoBad })).status).toBe('ONLINE');
    const threeBad = readingsEvery(30, repeat(slowValues, 3));
    expect(evaluateLink(aLink({ rule: shortRule, readings: threeBad })).status).toBe('DEGRADED');
  });

  it('stays DEGRADED until the full recovery window is healthy', () => {
    const partlyRecovered = readingsEvery(30, [...repeat(slowValues, 6), ...repeat(goodValues, 3)]);
    expect(evaluateLink(aLink({ readings: partlyRecovered, currentStatus: 'DEGRADED' })).status).toBe('DEGRADED');
    const recovered = readingsEvery(30, [...repeat(slowValues, 6), ...repeat(goodValues, 4)]);
    expect(evaluateLink(aLink({ readings: recovered, currentStatus: 'DEGRADED' })).status).toBe('ONLINE');
  });

  it('stays DEGRADED when there are too few readings to prove recovery', () => {
    const readings = readingsEvery(30, repeat(goodValues, 2));
    expect(evaluateLink(aLink({ readings, currentStatus: 'DEGRADED' })).status).toBe('DEGRADED');
  });

  it('marks a link OFFLINE after the missed-update limit (30 s interval → 2 min)', () => {
    const readings = readingsEvery(30, repeat(goodValues, 5), 121);
    expect(evaluateLink(aLink({ readings })).status).toBe('OFFLINE');
    const stillFine = readingsEvery(30, repeat(goodValues, 5), 119);
    expect(evaluateLink(aLink({ readings: stillFine })).status).toBe('ONLINE');
  });

  it('uses the interval: a 120 s link is only OFFLINE after 8 min', () => {
    const readings = readingsEvery(120, repeat(goodValues, 5), 7 * 60);
    expect(evaluateLink(aLink({ intervalSeconds: 120, readings })).status).toBe('ONLINE');
    const silent = readingsEvery(120, repeat(goodValues, 5), 8 * 60 + 1);
    expect(evaluateLink(aLink({ intervalSeconds: 120, readings: silent })).status).toBe('OFFLINE');
  });

  it('honours a vessel override of missed updates', () => {
    const readings = readingsEvery(30, repeat(goodValues, 5), 61);
    expect(evaluateLink(aLink({ readings, missedReports: 2 })).status).toBe('OFFLINE');
    expect(evaluateLink(aLink({ readings, missedReports: 4 })).status).toBe('ONLINE');
  });

  it('is UNKNOWN for a brand-new link that has never reported', () => {
    const input = aLink({ readings: [], lastSeenAt: null, linkCreatedAt: new Date(NOW.getTime() - 60_000) });
    expect(evaluateLink(input)).toEqual({ status: 'UNKNOWN', breaches: [] });
  });

  it('becomes OFFLINE when a link never reports for longer than the limit', () => {
    const input = aLink({ readings: [], lastSeenAt: null, linkCreatedAt: new Date(NOW.getTime() - 10 * 60_000) });
    expect(evaluateLink(input).status).toBe('OFFLINE');
  });

  it('can return to ONLINE right after reconnecting from OFFLINE', () => {
    expect(evaluateLink(aLink({ currentStatus: 'OFFLINE' })).status).toBe('ONLINE');
  });

  it('applies the longer of the rule window and 3 updates for slow intervals', () => {
    const readings = readingsEvery(120, [...repeat(goodValues, 3), ...repeat(slowValues, 2)]);
    expect(evaluateLink(aLink({ intervalSeconds: 120, readings })).status).toBe('ONLINE');
    const sustained = readingsEvery(120, [...repeat(goodValues, 3), ...repeat(slowValues, 3)]);
    expect(evaluateLink(aLink({ intervalSeconds: 120, readings: sustained })).status).toBe('DEGRADED');
  });
});

describe('match mode ANY vs ALL', () => {
  const onlyLatencyBad = { recordedAt: NOW, ...slowValues };
  const everythingBad = { recordedAt: NOW, latencyMs: 900, downloadMbps: 1, uploadMbps: 0.1, packetLossPct: 9 };

  it('ANY: one failed check is enough', () => {
    expect(isPoorReading(onlyLatencyBad, fastInternetRule)).toBe(true);
  });

  it('ALL: every enabled check must fail', () => {
    const allRule = { ...fastInternetRule, matchMode: 'ALL' as const };
    expect(isPoorReading(onlyLatencyBad, allRule)).toBe(false);
    expect(isPoorReading(everythingBad, allRule)).toBe(true);
  });

  it('ALL only counts checks that are switched on', () => {
    const latencyOnly = { ...fastInternetRule, matchMode: 'ALL' as const, packetLossMaxPct: null, downloadMinMbps: null, uploadMinMbps: null };
    expect(isPoorReading(onlyLatencyBad, latencyOnly)).toBe(true);
  });

  it('disabled checks are never breached', () => {
    const noLatencyCheck = { ...fastInternetRule, latencyMaxMs: null };
    expect(findBreaches(onlyLatencyBad, noLatencyCheck)).toEqual([]);
  });

  it('lists every failed check with value and limit', () => {
    expect(findBreaches(everythingBad, fastInternetRule).map((breach) => breach.metric)).toEqual([
      'latency',
      'packetLoss',
      'download',
      'upload',
    ]);
  });
});

describe('aggregateVessel', () => {
  const link = (id: string, role: 'PRIMARY' | 'BACKUP', status: Status) => ({ id, role, status });

  it('is ONLINE when the main internet is online', () => {
    expect(aggregateVessel([link('a', 'PRIMARY', 'ONLINE'), link('b', 'BACKUP', 'OFFLINE')])).toEqual({
      status: 'ONLINE',
      cause: 'NONE',
      onBackup: false,
      activeLinkId: 'a',
    });
  });

  it('is DEGRADED when the main internet is degraded', () => {
    expect(aggregateVessel([link('a', 'PRIMARY', 'DEGRADED'), link('b', 'BACKUP', 'ONLINE')])).toMatchObject({
      status: 'DEGRADED',
      cause: 'DEGRADED',
      onBackup: false,
      activeLinkId: 'a',
    });
  });

  it('switches to backup when the main internet is down', () => {
    expect(aggregateVessel([link('a', 'PRIMARY', 'OFFLINE'), link('b', 'BACKUP', 'ONLINE')])).toEqual({
      status: 'DEGRADED',
      cause: 'FAILOVER',
      onBackup: true,
      activeLinkId: 'b',
    });
  });

  it('prefers an online backup over a degraded one', () => {
    const links = [link('a', 'PRIMARY', 'UNKNOWN'), link('b', 'BACKUP', 'DEGRADED'), link('c', 'BACKUP', 'ONLINE')];
    expect(aggregateVessel(links).activeLinkId).toBe('c');
  });

  it('uses a degraded backup when it is the only one working', () => {
    const links = [link('a', 'PRIMARY', 'OFFLINE'), link('b', 'BACKUP', 'DEGRADED')];
    expect(aggregateVessel(links)).toMatchObject({ cause: 'FAILOVER', activeLinkId: 'b' });
  });

  it('is OFFLINE when every link is down', () => {
    expect(aggregateVessel([link('a', 'PRIMARY', 'OFFLINE'), link('b', 'BACKUP', 'UNKNOWN')])).toEqual({
      status: 'OFFLINE',
      cause: 'OFFLINE',
      onBackup: false,
      activeLinkId: null,
    });
  });

  it('is UNKNOWN when nothing has reported yet', () => {
    expect(aggregateVessel([link('a', 'PRIMARY', 'UNKNOWN')]).status).toBe('UNKNOWN');
  });

  it('is UNKNOWN when the vessel has no links', () => {
    expect(aggregateVessel([])).toEqual({ status: 'UNKNOWN', cause: 'NONE', onBackup: false, activeLinkId: null });
  });
});

describe('alertTypeFor', () => {
  it('maps the vessel cause to an alert type', () => {
    expect(alertTypeFor({ cause: 'OFFLINE' })).toBe('OFFLINE');
    expect(alertTypeFor({ cause: 'FAILOVER' })).toBe('FAILOVER');
    expect(alertTypeFor({ cause: 'DEGRADED' })).toBe('DEGRADED');
    expect(alertTypeFor({ cause: 'NONE' })).toBeNull();
  });
});
