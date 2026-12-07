import { describe, expect, it } from 'vitest';
import { bucketSecondsForRange, summariseHistory } from './history.js';

const at = (time) => new Date(`2026-11-25T${time}:00Z`);

describe('summariseHistory', () => {
  const base = {
    from: at('00:00'),
    to: at('10:00'),
    now: at('10:00'),
    vesselCreatedAt: new Date('2026-01-01T00:00:00Z'),
    stateBeforeRange: { status: 'ONLINE', cause: 'NONE' },
  };

  it('is 100% when nothing happened', () => {
    const summary = summariseHistory({ ...base, changesInRange: [] });
    expect(summary.hadInternetPct).toBe(100);
    expect(summary.goodInternetPct).toBe(100);
    expect(summary.events).toEqual([]);
  });

  it('counts degraded time as "had internet" but not "good internet"', () => {
    const summary = summariseHistory({
      ...base,
      changesInRange: [
        { changedAt: at('02:00'), toStatus: 'DEGRADED', cause: 'FAILOVER' },
        { changedAt: at('03:00'), toStatus: 'ONLINE', cause: 'NONE' },
        { changedAt: at('05:00'), toStatus: 'OFFLINE', cause: 'OFFLINE' },
        { changedAt: at('06:00'), toStatus: 'ONLINE', cause: 'NONE' },
      ],
    });
    expect(summary.hadInternetPct).toBe(90);
    expect(summary.goodInternetPct).toBe(80);
    expect(summary.switchedToBackupCount).toBe(1);
    expect(summary.events.map((event) => event.kind)).toEqual(['OFFLINE', 'FAILOVER']);
    expect(summary.events[0]).toMatchObject({ durationSeconds: 3600, ongoing: false });
  });

  it('marks a problem that is still going as ongoing', () => {
    const summary = summariseHistory({
      ...base,
      changesInRange: [{ changedAt: at('09:30'), toStatus: 'DEGRADED', cause: 'DEGRADED' }],
    });
    expect(summary.events[0]).toMatchObject({ kind: 'DEGRADED', ongoing: true, durationSeconds: 1800 });
  });

  it('starts history when a young vessel was added', () => {
    const summary = summariseHistory({
      ...base,
      vesselCreatedAt: at('08:00'),
      stateBeforeRange: null,
      changesInRange: [],
    });
    expect(summary.historyStartsAt).toEqual(at('08:00'));
    expect(summary.segments[0].from).toBe(at('08:00').toISOString());
    expect(summary.hadInternetPct).toBeNull();
  });

  it('merges repeated same-state changes into one segment', () => {
    const summary = summariseHistory({
      ...base,
      changesInRange: [{ changedAt: at('04:00'), toStatus: 'ONLINE', cause: 'NONE' }],
    });
    expect(summary.segments).toHaveLength(1);
  });
});

describe('bucketSecondsForRange', () => {
  it('chooses bigger groups for longer ranges', () => {
    expect(bucketSecondsForRange(at('00:00'), at('04:00'))).toBe(30);
    expect(bucketSecondsForRange(at('00:00'), new Date('2026-11-26T00:00:00Z'))).toBe(60);
    expect(bucketSecondsForRange(new Date('2026-11-18T00:00:00Z'), at('00:00'))).toBe(900);
    expect(bucketSecondsForRange(new Date('2026-10-27T00:00:00Z'), at('00:00'))).toBe(3600);
  });
});
