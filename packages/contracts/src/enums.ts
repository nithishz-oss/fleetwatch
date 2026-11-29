/** Closed lists shared by the database, API and web app. */
export const ROLES = ['ADMIN', 'OPERATOR', 'VIEWER'] as const;
export type Role = (typeof ROLES)[number];

export const VESSEL_TYPES = ['CONTAINER_FEEDER', 'TUG', 'FERRY', 'OFFSHORE_SUPPORT', 'TANKER', 'DREDGER'] as const;
export type VesselType = (typeof VESSEL_TYPES)[number];

export const PROVIDERS = ['STARLINK', 'ONEWEB', 'MARLINK_VSAT', 'SPEEDCAST_VSAT', 'INMARSAT_FBB', 'IRIDIUM_CERTUS'] as const;
export type Provider = (typeof PROVIDERS)[number];

export const TECHNOLOGIES = ['LEO', 'GEO_VSAT', 'L_BAND'] as const;
export type Technology = (typeof TECHNOLOGIES)[number];

export const LINK_ROLES = ['PRIMARY', 'BACKUP'] as const;
export type LinkRole = (typeof LINK_ROLES)[number];

export const REPORT_INTERVALS_SECONDS = [30, 60, 120] as const;
export type ReportIntervalSeconds = (typeof REPORT_INTERVALS_SECONDS)[number];

export const STATUSES = ['ONLINE', 'DEGRADED', 'OFFLINE', 'UNKNOWN'] as const;
export type Status = (typeof STATUSES)[number];

export const CAUSES = ['NONE', 'DEGRADED', 'FAILOVER', 'OFFLINE'] as const;
export type Cause = (typeof CAUSES)[number];

export const ALERT_TYPES = ['OFFLINE', 'FAILOVER', 'DEGRADED'] as const;
export type AlertType = (typeof ALERT_TYPES)[number];

export const SEVERITIES = ['CRITICAL', 'WARNING'] as const;
export type Severity = (typeof SEVERITIES)[number];

export const ALERT_STATES = ['OPEN', 'ACKNOWLEDGED', 'RESOLVED'] as const;
export type AlertState = (typeof ALERT_STATES)[number];

export const ALERT_EVENT_KINDS = [
  'OPENED',
  'NOTIFIED',
  'REMINDER',
  'ACKNOWLEDGED',
  'NOTE',
  'RESOLVED',
  'NOTIFY_FAILED',
] as const;
export type AlertEventKind = (typeof ALERT_EVENT_KINDS)[number];

export const MATCH_MODES = ['ANY', 'ALL'] as const;
export type MatchMode = (typeof MATCH_MODES)[number];

export const RULE_SCOPES = ['ALL', 'VESSELS', 'VESSEL_TYPES'] as const;
export type RuleScope = (typeof RULE_SCOPES)[number];

export const WAIT_MINUTES = [0, 5, 15, 30] as const;
export const REMINDER_MINUTES = [30, 60, 240] as const;

export const NOTIFICATION_STATUSES = ['PENDING', 'SENT', 'RETRYING', 'FAILED', 'CANCELLED'] as const;
export type NotificationStatus = (typeof NOTIFICATION_STATUSES)[number];

export const NOTIFICATION_KINDS = ['OPENED', 'REMINDER', 'RESOLVED', 'TEST', 'NOTICE'] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export const SCENARIOS = [
  'PRIMARY_OFFLINE',
  'ALL_OFFLINE',
  'DEGRADE_LATENCY',
  'DEGRADE_THROUGHPUT',
  'PACKET_LOSS',
  'LATENCY_SPIKE',
] as const;
export type Scenario = (typeof SCENARIOS)[number];

/** The internet type a provider normally uses (the form pre-fills it). */
export const TECHNOLOGY_FOR_PROVIDER: Record<Provider, Technology> = {
  STARLINK: 'LEO',
  ONEWEB: 'LEO',
  MARLINK_VSAT: 'GEO_VSAT',
  SPEEDCAST_VSAT: 'GEO_VSAT',
  INMARSAT_FBB: 'L_BAND',
  IRIDIUM_CERTUS: 'L_BAND',
};

export const SEVERITY_FOR_ALERT_TYPE: Record<AlertType, Severity> = {
  OFFLINE: 'CRITICAL',
  FAILOVER: 'WARNING',
  DEGRADED: 'WARNING',
};
