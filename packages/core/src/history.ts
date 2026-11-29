import type { Cause, HistoryEvent, HistorySegment, Status } from '@fleet/contracts';

export interface StatusChange {
  changedAt: Date;
  toStatus: Status;
  cause: Cause;
}

export interface HistoryInput {
  from: Date;
  to: Date;
  now: Date;
  vesselCreatedAt: Date;
  /** The vessel's state just before `from` (null when nothing is known). */
  stateBeforeRange: { status: Status; cause: Cause } | null;
  /** Changes inside the range, oldest first. */
  changesInRange: StatusChange[];
}

export interface HistorySummary {
  historyStartsAt: Date | null;
  hadInternetPct: number | null;
  goodInternetPct: number | null;
  switchedToBackupCount: number;
  lastSwitchedAt: Date | null;
  segments: HistorySegment[];
  events: HistoryEvent[];
}

interface Segment {
  from: Date;
  to: Date;
  status: Status;
  cause: Cause;
}

const EVENT_LABEL: Record<Exclude<Cause, 'NONE'>, string> = {
  FAILOVER: 'Switched to backup: main internet stopped sending updates',
  OFFLINE: 'Offline: no updates from main or backup internet',
  DEGRADED: 'Degraded: internet was slow or unstable',
};

/** Splits the range into continuous same-status segments. */
export function buildSegments(input: HistoryInput): Segment[] {
  const start = new Date(Math.max(input.from.getTime(), input.vesselCreatedAt.getTime()));
  const end = new Date(Math.min(input.to.getTime(), input.now.getTime()));
  if (end <= start) return [];

  const segments: Segment[] = [];
  let current: Segment = {
    from: start,
    to: end,
    status: input.stateBeforeRange?.status ?? 'UNKNOWN',
    cause: input.stateBeforeRange?.cause ?? 'NONE',
  };
  for (const change of input.changesInRange) {
    if (change.changedAt <= start || change.changedAt >= end) continue;
    segments.push({ ...current, to: change.changedAt });
    current = { from: change.changedAt, to: end, status: change.toStatus, cause: change.cause };
  }
  segments.push(current);
  return mergeSameStateSegments(segments);
}

function mergeSameStateSegments(segments: Segment[]): Segment[] {
  const merged: Segment[] = [];
  for (const segment of segments) {
    const previous = merged[merged.length - 1];
    if (previous && previous.status === segment.status && previous.cause === segment.cause) {
      previous.to = segment.to;
    } else if (segment.to > segment.from) {
      merged.push({ ...segment });
    }
  }
  return merged;
}

const durationMs = (segment: Segment) => segment.to.getTime() - segment.from.getTime();

function percentOfKnownTime(segments: Segment[], isCounted: (status: Status) => boolean): number | null {
  const known = segments.filter((segment) => segment.status !== 'UNKNOWN');
  const knownMs = known.reduce((sum, segment) => sum + durationMs(segment), 0);
  if (knownMs === 0) return null;
  const countedMs = known.filter((segment) => isCounted(segment.status)).reduce((sum, s) => sum + durationMs(s), 0);
  return Math.round((countedMs / knownMs) * 10_000) / 100;
}

function toEvents(segments: Segment[], now: Date): HistoryEvent[] {
  const ongoingThresholdMs = 60_000;
  return segments
    .filter((segment) => segment.cause !== 'NONE')
    .map((segment) => ({
      at: segment.from.toISOString(),
      kind: segment.cause,
      label: EVENT_LABEL[segment.cause as Exclude<Cause, 'NONE'>],
      durationSeconds: Math.round(durationMs(segment) / 1000),
      ongoing: now.getTime() - segment.to.getTime() < ongoingThresholdMs,
    }))
    .reverse();
}

/** Cards, status bar and "What happened" list for a vessel's History tab. */
export function summariseHistory(input: HistoryInput): HistorySummary {
  const segments = buildSegments(input);
  const switches = segments.filter((segment) => segment.cause === 'FAILOVER');
  const startedLater = input.vesselCreatedAt > input.from;
  return {
    historyStartsAt: startedLater ? input.vesselCreatedAt : null,
    hadInternetPct: percentOfKnownTime(segments, (status) => status === 'ONLINE' || status === 'DEGRADED'),
    goodInternetPct: percentOfKnownTime(segments, (status) => status === 'ONLINE'),
    switchedToBackupCount: switches.filter((segment) => segment.from > input.from).length,
    lastSwitchedAt: switches.length > 0 ? switches[switches.length - 1].from : null,
    segments: segments.map((segment) => ({
      from: segment.from.toISOString(),
      to: segment.to.toISOString(),
      status: segment.status,
      cause: segment.cause,
    })),
    events: toEvents(segments, input.now),
  };
}

/** Group size for history charts, chosen from the range length (PLAN §8). */
export function bucketSecondsForRange(from: Date, to: Date): number {
  const hours = (to.getTime() - from.getTime()) / 3_600_000;
  if (hours <= 6) return 30;
  if (hours <= 24) return 60;
  if (hours <= 24 * 7) return 15 * 60;
  return 60 * 60;
}
