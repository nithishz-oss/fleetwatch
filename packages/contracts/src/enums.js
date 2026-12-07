/** Closed lists shared by the database, API and web app. */
export const ROLES = ['ADMIN', 'OPERATOR', 'VIEWER'];

export const VESSEL_TYPES = ['CONTAINER_FEEDER', 'TUG', 'FERRY', 'OFFSHORE_SUPPORT', 'TANKER', 'DREDGER'];

export const PROVIDERS = ['STARLINK', 'ONEWEB', 'MARLINK_VSAT', 'SPEEDCAST_VSAT', 'INMARSAT_FBB', 'IRIDIUM_CERTUS'];

export const TECHNOLOGIES = ['LEO', 'GEO_VSAT', 'L_BAND'];

export const LINK_ROLES = ['PRIMARY', 'BACKUP'];

export const REPORT_INTERVALS_SECONDS = [5, 10, 15, 20, 25, 30, 60, 120];

export const STATUSES = ['ONLINE', 'DEGRADED', 'OFFLINE', 'UNKNOWN'];

export const CAUSES = ['NONE', 'DEGRADED', 'FAILOVER', 'OFFLINE'];

/** Vessel problems. Alert rules can email about these. */
export const ALERT_TYPES = ['OFFLINE', 'FAILOVER', 'DEGRADED'];

/** Alerts that are not about one vessel: shown in the app only, never emailed, closed by dismissing. */
export const SYSTEM_ALERT_TYPES = ['QUALITY_RULE_ADDED'];

export const ALL_ALERT_TYPES = [...ALERT_TYPES, ...SYSTEM_ALERT_TYPES];

export const SEVERITIES = ['CRITICAL', 'WARNING', 'INFO'];

export const ALERT_STATES = ['OPEN', 'ACKNOWLEDGED', 'RESOLVED'];

export const ALERT_EVENT_KINDS = [
  'OPENED',
  'NOTIFIED',
  'REMINDER',
  'ACKNOWLEDGED',
  'NOTE',
  'RESOLVED',
  'NOTIFY_FAILED',
];

export const MATCH_MODES = ['ANY', 'ALL'];

export const RULE_SCOPES = ['ALL', 'VESSELS', 'VESSEL_TYPES'];

export const WAIT_MINUTES = [0, 5, 15, 30];
export const REMINDER_MINUTES = [30, 60, 240];

export const NOTIFICATION_STATUSES = ['PENDING', 'SENT', 'RETRYING', 'FAILED', 'CANCELLED'];

export const NOTIFICATION_KINDS = ['OPENED', 'REMINDER', 'RESOLVED', 'TEST', 'NOTICE'];

export const SCENARIOS = [
  'PRIMARY_OFFLINE',
  'ALL_OFFLINE',
  'DEGRADE_LATENCY',
  'DEGRADE_THROUGHPUT',
  'PACKET_LOSS',
  'LATENCY_SPIKE',
];

/** The internet type a provider normally uses (the form pre-fills it). */
export const TECHNOLOGY_FOR_PROVIDER = {
  STARLINK: 'LEO',
  ONEWEB: 'LEO',
  MARLINK_VSAT: 'GEO_VSAT',
  SPEEDCAST_VSAT: 'GEO_VSAT',
  INMARSAT_FBB: 'L_BAND',
  IRIDIUM_CERTUS: 'L_BAND',
};

export const SEVERITY_FOR_ALERT_TYPE = {
  OFFLINE: 'CRITICAL',
  FAILOVER: 'WARNING',
  DEGRADED: 'WARNING',
  QUALITY_RULE_ADDED: 'INFO',
};
