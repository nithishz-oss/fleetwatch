/** UI copy that appears in several places (PLAN §12 plain-English rules). */

export const TIP = {
  status: 'Online: working well. Degraded: connected, but slow or unstable. Offline: no updates at all.',
  latency: 'How long data takes to reach the ship and come back. Lower is better.',
  packetLoss: 'Share of data that never arrives. Lower is better.',
  degraded: 'Connected, but slow or unstable.',
};

export const STATUS_LABEL = {
  ONLINE: 'Online',
  DEGRADED: 'Degraded',
  OFFLINE: 'Offline',
  UNKNOWN: 'No data yet',
};

export const ALERT_TYPE_LABEL = {
  OFFLINE: 'Offline',
  FAILOVER: 'Switched to backup',
  DEGRADED: 'Degraded',
  QUALITY_RULE_ADDED: 'Quality rule added',
};

export const SEVERITY_LABEL = { CRITICAL: 'Critical', WARNING: 'Warning', INFO: 'Info' };

/** Name shown where a vessel alert shows its vessel. */
export const alertSubject = (alert) => alert.vesselName ?? 'System';

export const INTERNET_TYPE_WORD = { LEO: 'fast', GEO_VSAT: 'medium', L_BAND: 'slow' };

export const INTERNET_TYPE_OPTION = {
  LEO: 'Fast (e.g. Starlink)',
  GEO_VSAT: 'Medium (e.g. VSAT)',
  L_BAND: 'Slow (e.g. Inmarsat)',
};

/** Tag text explaining where a rule comes from. */
export function ruleSourceTag(source, technology) {
  if (source === 'ASSIGNED') return "set for this ship's main internet only";
  if (source === 'VESSEL_OVERRIDE') return 'set for this ship only';
  if (source === 'GLOBAL_DEFAULT') return 'same for all ships';
  return `same for all ${technology ? INTERNET_TYPE_WORD[technology] : ''} internet`.replace('  ', ' ');
}

export const roleLabel = (role) => ({ ADMIN: 'Admin', OPERATOR: 'Operator', VIEWER: 'Viewer' })[role];
