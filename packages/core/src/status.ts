import type { AlertType, Breach, Cause, LinkRole, MatchMode, Status } from '@fleet/contracts';

/** At least this many updates in a row are needed before a link's status changes. */
export const MIN_READINGS_FOR_CHANGE = 3;

export interface QualityRule {
  latencyMaxMs: number | null;
  packetLossMaxPct: number | null;
  downloadMinMbps: number | null;
  uploadMinMbps: number | null;
  matchMode: MatchMode;
  sustainSeconds: number;
  recoverySeconds: number;
}

export interface Reading {
  recordedAt: Date;
  latencyMs: number;
  downloadMbps: number;
  uploadMbps: number;
  packetLossPct: number;
}

export interface LinkEvaluationInput {
  intervalSeconds: number;
  missedReports: number;
  rule: QualityRule;
  now: Date;
  lastSeenAt: Date | null;
  linkCreatedAt: Date;
  /** Recent readings, oldest first. */
  readings: Reading[];
  currentStatus: Status;
}

export interface LinkEvaluation {
  status: Status;
  breaches: Breach[];
}

/** Lists which enabled checks of the rule this reading fails. */
export function findBreaches(reading: Reading, rule: QualityRule): Breach[] {
  const breaches: Breach[] = [];
  if (rule.latencyMaxMs != null && reading.latencyMs > rule.latencyMaxMs) {
    breaches.push({ metric: 'latency', value: reading.latencyMs, threshold: rule.latencyMaxMs, op: '>' });
  }
  if (rule.packetLossMaxPct != null && reading.packetLossPct > rule.packetLossMaxPct) {
    breaches.push({ metric: 'packetLoss', value: reading.packetLossPct, threshold: rule.packetLossMaxPct, op: '>' });
  }
  if (rule.downloadMinMbps != null && reading.downloadMbps < rule.downloadMinMbps) {
    breaches.push({ metric: 'download', value: reading.downloadMbps, threshold: rule.downloadMinMbps, op: '<' });
  }
  if (rule.uploadMinMbps != null && reading.uploadMbps < rule.uploadMinMbps) {
    breaches.push({ metric: 'upload', value: reading.uploadMbps, threshold: rule.uploadMinMbps, op: '<' });
  }
  return breaches;
}

/** Number of checks the rule has switched on. */
export function countEnabledChecks(rule: QualityRule): number {
  return [rule.latencyMaxMs, rule.packetLossMaxPct, rule.downloadMinMbps, rule.uploadMinMbps].filter(
    (limit) => limit != null,
  ).length;
}

/** True when the reading counts as "poor" under the rule's ANY / ALL match mode. */
export function isPoorReading(reading: Reading, rule: QualityRule): boolean {
  const breachCount = findBreaches(reading, rule).length;
  if (rule.matchMode === 'ALL') return breachCount > 0 && breachCount === countEnabledChecks(rule);
  return breachCount > 0;
}

/** How long a link may stay silent before it is Offline. */
export function offlineAfterSeconds(intervalSeconds: number, missedReports: number): number {
  return intervalSeconds * missedReports;
}

/**
 * The most recent readings that make up a decision window.
 * The window always spans at least 3 updates; returns null when there are not enough readings.
 */
export function selectWindowReadings(
  readings: Reading[],
  windowSeconds: number,
  intervalSeconds: number,
  now: Date,
): Reading[] | null {
  const effectiveWindowSeconds = Math.max(windowSeconds, MIN_READINGS_FOR_CHANGE * intervalSeconds);
  const neededCount = Math.max(MIN_READINGS_FOR_CHANGE, Math.ceil(effectiveWindowSeconds / intervalSeconds));
  // One extra interval of slack so normal network jitter doesn't drop a reading out of the window.
  const oldestAllowed = now.getTime() - (effectiveWindowSeconds + intervalSeconds) * 1000;
  const recent = readings.filter((reading) => reading.recordedAt.getTime() >= oldestAllowed);
  if (recent.length < neededCount) return null;
  return recent.slice(-neededCount);
}

function statusWhenNeverSeen(input: LinkEvaluationInput): Status {
  const ageSeconds = (input.now.getTime() - input.linkCreatedAt.getTime()) / 1000;
  return ageSeconds > offlineAfterSeconds(input.intervalSeconds, input.missedReports) ? 'OFFLINE' : 'UNKNOWN';
}

function isSilentTooLong(input: LinkEvaluationInput, lastSeenAt: Date): boolean {
  const silentSeconds = (input.now.getTime() - lastSeenAt.getTime()) / 1000;
  return silentSeconds > offlineAfterSeconds(input.intervalSeconds, input.missedReports);
}

function decideStatusFromReadings(input: LinkEvaluationInput): Status {
  const { rule, readings, intervalSeconds, now } = input;
  if (input.currentStatus === 'DEGRADED') {
    const window = selectWindowReadings(readings, rule.recoverySeconds, intervalSeconds, now);
    const hasRecovered = window !== null && window.every((reading) => !isPoorReading(reading, rule));
    return hasRecovered ? 'ONLINE' : 'DEGRADED';
  }
  const window = selectWindowReadings(readings, rule.sustainSeconds, intervalSeconds, now);
  const isSustainedPoor = window !== null && window.every((reading) => isPoorReading(reading, rule));
  return isSustainedPoor ? 'DEGRADED' : 'ONLINE';
}

/** Decides one internet link's status from its heartbeat and recent readings (PLAN §7). */
export function evaluateLink(input: LinkEvaluationInput): LinkEvaluation {
  if (input.lastSeenAt === null) return { status: statusWhenNeverSeen(input), breaches: [] };
  if (isSilentTooLong(input, input.lastSeenAt)) return { status: 'OFFLINE', breaches: [] };

  const status = decideStatusFromReadings(input);
  const latestReading = input.readings[input.readings.length - 1];
  const breaches = latestReading ? findBreaches(latestReading, input.rule) : [];
  return { status, breaches };
}

export interface LinkWithStatus {
  id: string;
  role: LinkRole;
  status: Status;
}

export interface VesselState {
  status: Status;
  cause: Cause;
  onBackup: boolean;
  activeLinkId: string | null;
}

const isWorking = (status: Status) => status === 'ONLINE' || status === 'DEGRADED';

function pickBestBackup(backups: LinkWithStatus[]): LinkWithStatus | undefined {
  return backups.find((link) => link.status === 'ONLINE') ?? backups.find((link) => link.status === 'DEGRADED');
}

/** Rolls a vessel's links up into one vessel status (PLAN §3.5). */
export function aggregateVessel(links: LinkWithStatus[]): VesselState {
  if (links.length === 0) return { status: 'UNKNOWN', cause: 'NONE', onBackup: false, activeLinkId: null };

  const primary = links.find((link) => link.role === 'PRIMARY');
  if (primary?.status === 'ONLINE') {
    return { status: 'ONLINE', cause: 'NONE', onBackup: false, activeLinkId: primary.id };
  }
  if (primary?.status === 'DEGRADED') {
    return { status: 'DEGRADED', cause: 'DEGRADED', onBackup: false, activeLinkId: primary.id };
  }

  const backup = pickBestBackup(links.filter((link) => link.role === 'BACKUP' && isWorking(link.status)));
  if (backup) return { status: 'DEGRADED', cause: 'FAILOVER', onBackup: true, activeLinkId: backup.id };

  if (links.every((link) => link.status === 'UNKNOWN')) {
    return { status: 'UNKNOWN', cause: 'NONE', onBackup: false, activeLinkId: null };
  }
  return { status: 'OFFLINE', cause: 'OFFLINE', onBackup: false, activeLinkId: null };
}

/** Which alert (if any) a vessel in this state should have open. */
export function alertTypeFor(vessel: Pick<VesselState, 'cause'>): AlertType | null {
  if (vessel.cause === 'NONE') return null;
  return vessel.cause;
}
