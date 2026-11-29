import type { AlertType, Breach, Provider, RuleScope, VesselType } from '@fleet/contracts';
import { PROVIDER_LABEL, VESSEL_TYPE_LABEL } from '@fleet/contracts';
import type { QualityRule } from './status';

/** "45s", "2 min", "1h 30m", "2d 4h". */
export function formatDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(totalSeconds));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 === 0 ? `${hours}h` : `${hours}h ${minutes % 60}m`;
  const days = Math.floor(hours / 24);
  return hours % 24 === 0 ? `${days}d` : `${days}d ${hours % 24}h`;
}

/** "30 seconds", "1 minute", "2 minutes" — for update intervals and windows. */
export function formatInterval(seconds: number): string {
  if (seconds < 60) return `${seconds} seconds`;
  const minutes = Math.round(seconds / 60);
  return minutes === 1 ? '1 minute' : `${minutes} minutes`;
}

const trimNumber = (value: number) => Number(value.toFixed(2)).toString();

/** One plain sentence fragment per enabled check, e.g. "delay over 150 ms". */
export function describeChecks(rule: QualityRule): string[] {
  const checks: string[] = [];
  if (rule.latencyMaxMs != null) checks.push(`delay over ${trimNumber(rule.latencyMaxMs)} ms`);
  if (rule.packetLossMaxPct != null) checks.push(`packet loss over ${trimNumber(rule.packetLossMaxPct)}%`);
  if (rule.downloadMinMbps != null) checks.push(`download under ${trimNumber(rule.downloadMinMbps)} Mbps`);
  if (rule.uploadMinMbps != null) checks.push(`upload under ${trimNumber(rule.uploadMinMbps)} Mbps`);
  return checks;
}

/** "delay over 150 ms, or packet loss over 2%, for 2 min" */
export function describeQualityRule(rule: QualityRule): string {
  const joiner = rule.matchMode === 'ALL' ? ', and ' : ', or ';
  return `${describeChecks(rule).join(joiner)}, for ${formatDuration(rule.sustainSeconds)}`;
}

/** Full preview sentence shown while editing a quality rule. */
export function previewQualityRule(rule: QualityRule): string {
  const joiner = rule.matchMode === 'ALL' ? ' AND ' : ' OR ';
  const checks = describeChecks(rule);
  if (checks.length === 0) return 'Turn on at least one check.';
  return (
    `Degraded when ${checks.join(joiner)}, for ${formatInterval(rule.sustainSeconds)} in a row. ` +
    `Back to Online after ${formatInterval(rule.recoverySeconds)} of good readings.`
  );
}

const BREACH_WORD: Record<Breach['metric'], string> = {
  latency: 'delay',
  packetLoss: 'packet loss',
  download: 'download',
  upload: 'upload',
};

function formatBreachValue(breach: Breach): string {
  if (breach.metric === 'latency') return `${Math.round(breach.value)} ms`;
  if (breach.metric === 'packetLoss') return `${trimNumber(breach.value)}%`;
  return `${trimNumber(breach.value)} Mbps`;
}

function formatBreachLimit(breach: Breach): string {
  if (breach.metric === 'latency') return `limit ${Math.round(breach.threshold)} ms`;
  if (breach.metric === 'packetLoss') return `limit ${trimNumber(breach.threshold)}%`;
  return `needs ${trimNumber(breach.threshold)}`;
}

/** "delay 920 ms (limit 150 ms)" */
export function describeBreach(breach: Breach): string {
  return `${BREACH_WORD[breach.metric]} ${formatBreachValue(breach)} (${formatBreachLimit(breach)})`;
}

export interface AlertSummaryInput {
  type: AlertType;
  primaryProvider: Provider | null;
  backupProvider: Provider | null;
  breaches: Breach[];
}

/** The one-line "Issue" text stored on an alert, e.g. "Switched to backup · Starlink → Marlink VSAT". */
export function describeAlertIssue(input: AlertSummaryInput): string {
  if (input.type === 'OFFLINE') return 'Offline · no updates from main or backup internet';
  if (input.type === 'FAILOVER') {
    const from = input.primaryProvider ? PROVIDER_LABEL[input.primaryProvider] : 'main internet';
    const to = input.backupProvider ? PROVIDER_LABEL[input.backupProvider] : 'backup';
    return `Switched to backup · ${from} → ${to}`;
  }
  const firstBreach = input.breaches[0];
  return firstBreach ? `Degraded · ${describeBreach(firstBreach)}` : 'Degraded · internet slow or unstable';
}

export interface DescribableAlertRule {
  events: AlertType[];
  notifyOnRecovery: boolean;
  scope: RuleScope;
  vesselIds: string[];
  vesselTypes: VesselType[];
  minDurationMinutes: number;
  recipients: string[];
  reminderMinutes: number | null;
}

const EVENT_PHRASE: Record<AlertType, string> = {
  OFFLINE: 'goes Offline',
  FAILOVER: 'switches to backup internet',
  DEGRADED: "has slow or unstable internet",
};

function describeShips(rule: DescribableAlertRule): string {
  if (rule.scope === 'ALL') return 'any ship';
  if (rule.scope === 'VESSELS') return rule.vesselIds.length === 1 ? '1 chosen ship' : `${rule.vesselIds.length} chosen ships`;
  const types = rule.vesselTypes.map((type) => VESSEL_TYPE_LABEL[type].toLowerCase());
  return `any ${types.join(' or ')}`;
}

function describeProblems(rule: DescribableAlertRule): string {
  if (rule.events.length === 3) return 'has any problem';
  return rule.events.map((event) => EVENT_PHRASE[event]).join(' or ');
}


function describeReminders(minutes: number | null): string {
  if (minutes == null) return 'No reminders.';
  const every = minutes === 60 ? 'every hour' : minutes === 240 ? 'every 4 hours' : `every ${minutes} minutes`;
  return `Remind ${every} until someone is on it.`;
}

/** "Email ops-desk@fleet.local as soon as any ship goes Offline. Remind every hour until someone is on it." */
export function describeAlertRule(rule: DescribableAlertRule): string {
  const recipients = rule.recipients.join(' and ') || 'nobody yet';
  const recovery = rule.notifyOnRecovery ? ", and again when it's fixed" : '';
  const when = rule.minDurationMinutes === 0 ? 'as soon as' : 'when';
  const lasting = rule.minDurationMinutes === 0 ? '' : ` for ${rule.minDurationMinutes} minutes`;
  return `Email ${recipients} ${when} ${describeShips(rule)} ${describeProblems(rule)}${lasting}${recovery}. ${describeReminders(rule.reminderMinutes)}`;
}
