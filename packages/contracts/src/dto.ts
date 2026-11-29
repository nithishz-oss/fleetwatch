/** Response shapes returned by the API (camelCase JSON, ISO-8601 UTC timestamps). */
import type {
  AlertEventKind,
  AlertState,
  AlertType,
  Cause,
  LinkRole,
  MatchMode,
  NotificationKind,
  NotificationStatus,
  Provider,
  Role,
  RuleScope,
  Scenario,
  Severity,
  Status,
  Technology,
  VesselType,
} from './enums';

export interface Paged<T> {
  data: T[];
  page: { page: number; pageSize: number; totalItems: number; totalPages: number };
}

export interface ApiErrorBody {
  error: { code: string; message: string; details?: { field: string; message: string }[] };
}

export interface UserDto {
  id: string;
  name: string;
  email: string;
  role: Role;
  isActive: boolean;
  timezone: string | null;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface Breach {
  metric: 'latency' | 'packetLoss' | 'download' | 'upload';
  value: number;
  threshold: number;
  op: '>' | '<';
}

export interface LatestMetrics {
  latencyMs: number | null;
  downloadMbps: number | null;
  uploadMbps: number | null;
  packetLossPct: number | null;
}

export interface VesselListItem {
  id: string;
  name: string;
  imo: string;
  vesselType: VesselType;
  status: Status;
  cause: Cause;
  onBackup: boolean;
  statusSince: string | null;
  activeLink: { id: string; provider: Provider; technology: Technology; role: LinkRole } | null;
  latest: LatestMetrics;
  breaches: Breach[];
  lastSeenAt: string | null;
  isOverdue: boolean;
  uptime24h: number | null;
  decommissionedAt: string | null;
}

export interface QualityRuleSummary {
  id: string;
  name: string;
  latencyMaxMs: number | null;
  packetLossMaxPct: number | null;
  downloadMinMbps: number | null;
  uploadMinMbps: number | null;
  matchMode: MatchMode;
  sustainSeconds: number;
  recoverySeconds: number;
}

export type RuleSource = 'TECHNOLOGY_DEFAULT' | 'ASSIGNED' | 'VESSEL_OVERRIDE' | 'GLOBAL_DEFAULT';

export interface LinkDetail {
  id: string;
  provider: Provider;
  technology: Technology;
  role: LinkRole;
  expectedReportIntervalSec: number;
  healthProfileId: string | null;
  status: Status;
  statusSince: string | null;
  lastSeenAt: string | null;
  latest: LatestMetrics;
  breaches: Breach[];
  isActiveLink: boolean;
  effectiveQualityRule: { rule: QualityRuleSummary | null; source: RuleSource };
  offlineAfterSeconds: number;
}

export interface VesselDetail {
  id: string;
  name: string;
  imo: string;
  vesselType: VesselType;
  flag: string;
  homePort: string;
  missedReportsOverride: number | null;
  decommissionedAt: string | null;
  createdAt: string;
  status: Status;
  cause: Cause;
  onBackup: boolean;
  statusSince: string | null;
  lastSeenAt: string | null;
  links: LinkDetail[];
  effectiveMissedUpdates: { value: number; source: RuleSource };
  activeAlert: AlertListItem | null;
  activeAlertCount: number;
}

export interface VesselSuggestion {
  id: string;
  name: string;
  imo: string;
  status: Status;
}

export interface DashboardSummary {
  total: number;
  online: number;
  degraded: number;
  offline: number;
  unknown: number;
  onBackup: number;
  retired: number;
  linksWatched: number;
  longestOfflineSeconds: number | null;
  activeAlerts: { critical: number; warning: number };
  fleetUptime24h: number | null;
}

export interface MetricsPoint {
  t: string;
  latencyAvg: number | null;
  latencyMax: number | null;
  downloadAvg: number | null;
  downloadMin: number | null;
  uploadAvg: number | null;
  uploadMin: number | null;
  lossAvg: number | null;
  lossMax: number | null;
  readings: number;
}

export interface MetricsSeries {
  linkId: string;
  role: LinkRole;
  provider: Provider;
  technology: Technology;
  thresholds: {
    latencyMaxMs: number | null;
    packetLossMaxPct: number | null;
    downloadMinMbps: number | null;
    uploadMinMbps: number | null;
  };
  points: MetricsPoint[];
}

export interface MetricsResponse {
  bucketSeconds: number;
  from: string;
  to: string;
  series: MetricsSeries[];
}

export interface HistorySegment {
  from: string;
  to: string;
  status: Status;
  cause: Cause;
}

export interface HistoryEvent {
  at: string;
  kind: Cause;
  label: string;
  durationSeconds: number;
  ongoing: boolean;
}

export interface HistoryResponse {
  from: string;
  to: string;
  historyStartsAt: string | null;
  hadInternetPct: number | null;
  goodInternetPct: number | null;
  switchedToBackupCount: number;
  lastSwitchedAt: string | null;
  segments: HistorySegment[];
  events: HistoryEvent[];
}

export interface EmailSummary {
  state: 'NONE' | 'WAITING' | 'SENT' | 'TRYING' | 'FAILED' | 'NOT_NEEDED';
  sentCount: number;
  waitingUntil: string | null;
  remindersStopped: boolean;
  nextReminderAt: string | null;
}

export interface AlertListItem {
  id: string;
  vesselId: string;
  vesselName: string;
  type: AlertType;
  severity: Severity;
  state: AlertState;
  summary: string;
  openedAt: string;
  acknowledgedAt: string | null;
  acknowledgedBy: { id: string; name: string } | null;
  resolvedAt: string | null;
  email: EmailSummary;
}

export interface AlertTimelineEntry {
  id: string;
  kind: AlertEventKind;
  at: string;
  actorName: string | null;
  data: Record<string, unknown>;
}

export interface AlertNote {
  id: string;
  userName: string;
  body: string;
  createdAt: string;
}

export interface AlertDetail extends AlertListItem {
  timeline: AlertTimelineEntry[];
  notes: AlertNote[];
  myNoteCount: number;
  totalNoteCount: number;
}

export interface AlertCounts {
  open: number;
  byType: Record<AlertType, number>;
}

export interface AlertRuleDto {
  id: string;
  name: string;
  events: AlertType[];
  notifyOnRecovery: boolean;
  scope: RuleScope;
  vesselIds: string[];
  vesselTypes: VesselType[];
  minDurationMinutes: number;
  recipients: string[];
  reminderMinutes: number | null;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface QualityRuleDto extends QualityRuleSummary {
  description: string | null;
  defaultForTechnology: Technology | null;
  usedByLinks: number;
  usedByVessels: number;
  createdAt: string;
  updatedAt: string;
}

export interface SettingsDto {
  missedReportsDefault: number;
  pollIntervalSeconds: number;
}

export interface SystemInfoDto {
  realtimeEnabled: boolean;
  pollIntervalSeconds: number;
  retention: { readingsDays: number };
  lastEvaluationAt: string | null;
  evaluatorIntervalSeconds: number;
  workerHealthy: boolean;
  databaseReachable: boolean;
  /** True when no ship has sent anything for a few minutes: statuses are paused (data feed problem). */
  dataFeedStalled: boolean;
}

export interface EmailHistoryItem {
  id: string;
  createdAt: string;
  sentAt: string | null;
  recipient: string;
  alertLabel: string | null;
  kind: NotificationKind;
  status: NotificationStatus;
  attempts: number;
  maxAttempts: number;
  nextAttemptAt: string;
  lastError: string | null;
  ruleName: string | null;
}

export interface EmailHistoryStats {
  sentToday: number;
  retrying: number;
  failed: number;
  cancelled: number;
}

export interface SimulatorStateDto {
  running: boolean;
  speed: number;
  linksWatched: number;
  updatesLastMinute: number;
  rejected: number;
  duplicates: number;
}

export interface ScenarioDto {
  id: string;
  vesselId: string;
  vesselName: string;
  scenario: Scenario;
  startedAt: string;
  endsAt: string | null;
}

export interface IngestLink {
  linkId: string;
  vesselId: string;
  role: LinkRole;
  technology: Technology;
  expectedReportIntervalSec: number;
  latencyMaxMs: number | null;
  packetLossMaxPct: number | null;
  downloadMinMbps: number | null;
  uploadMinMbps: number | null;
}

export interface IngestScenarios {
  running: boolean;
  speed: number;
  scenarios: { vesselId: string; scenario: Scenario; endsAt: string | null }[];
}
