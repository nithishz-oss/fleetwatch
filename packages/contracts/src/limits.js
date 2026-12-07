/** Every field limit and cap in one place (PLAN §18.2). Shown in the UI where helpful. */
export const LIMITS = {
  vesselName: { min: 2, max: 80 },
  flagOrPort: { min: 2, max: 60 },
  linksPerVessel: { min: 1, max: 3 },
  missedUpdates: { min: 2, max: 20 },
  missedUpdatesDefault: 4,
  maxActiveVessels: 1000,
  qualityRuleName: { min: 3, max: 60 },
  qualityRuleDescription: { max: 120 },
  maxQualityRules: 30,
  latencyMs: { min: 1, max: 10_000 },
  packetLossPct: { min: 0.1, max: 100 },
  speedMbps: { min: 0.01, max: 10_000 },
  sustainSeconds: { min: 5, max: 1800 },
  alertRuleName: { min: 3, max: 60 },
  maxAlertRules: 50,
  recipientsPerRule: { min: 1, max: 2 },
  emailLength: 254,
  ruleVesselIds: 200,
  noteLength: { min: 1, max: 1000 },
  notesPerPersonPerAlert: 10,
  notesPerAlert: 50,
  maxUsers: 200,
  userName: { min: 2, max: 80 },
  password: { min: 10, max: 128 },
  searchText: 100,
  pageSizeDefault: 25,
  pageSizeMax: 100,
  historyDays: 30,
  historyMinRangeMinutes: 15,
  ingestBatch: 500,
  ingestMaxFutureSeconds: 60,
  ingestMaxPastHours: 24,
  // Readings for one internet connection closer together than this are refused (the fastest real
  // connection reports every 5 s), so one sender can't flood the history with near-identical rows.
  ingestMinGapMs: 500,
  emailCapPerAddressPerHour: 20,
  emailCapGlobalPerHour: 500,
  emailMaxAttempts: 5,
  pollIntervalSecondsOptions: [15, 30, 60],
  pollIntervalSecondsDefault: 30,
};

export const RATE_LIMITS = {
  readsPerMinute: 120,
  writesPerMinute: 30,
  notesPerMinute: 10,
  // Sign-in: failed attempts are counted per account; the per-address limit only stops floods, so people
  // sharing one network address (VPN, load balancer) aren't locked out by someone else.
  loginFailuresPerAccount: 10,
  loginFailureWindowMinutes: 15,
  loginAttemptsPerMinutePerAddress: 60,
  passwordAttemptsPerMinute: 10,
  testEmailsPerRulePerHour: 5,
  testEmailsPerAdminPerHour: 20,
  ingestPerMinute: 600,
  liveConnectionsPerUser: 3,
};

/** Who may do what (PLAN §3.8). The API enforces it; the web app uses it to hide actions. */
export const PERMISSIONS = {
  acknowledgeAlerts: ['ADMIN', 'OPERATOR'],
  addNotes: ['ADMIN', 'OPERATOR'],
  manageVessels: ['ADMIN'],
  manageAlertRules: ['ADMIN'],
  administer: ['ADMIN'],
};

/** True when the role may perform the action. */
export function roleCan(role, permission) {
  return PERMISSIONS[permission].includes(role);
}
