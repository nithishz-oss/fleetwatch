/** Worker configuration from environment variables. */
const num = (name: string, fallback: number) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
};

export const config = {
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://vessel:vessel@localhost:5432/vessel',
  appBaseUrl: process.env.APP_BASE_URL ?? 'http://localhost:8080',
  smtpHost: process.env.SMTP_HOST ?? 'localhost',
  smtpPort: num('SMTP_PORT', 1025),
  emailFrom: process.env.EMAIL_FROM ?? 'FleetWatch Alerts <alerts@fleet.local>',
  emailDomainCheckEnabled: (process.env.EMAIL_DOMAIN_CHECK_ENABLED ?? 'false').toLowerCase() === 'true',
  allowedEmailDomains: (process.env.ALLOWED_EMAIL_DOMAINS ?? '').split(',').map((d) => d.trim().toLowerCase()).filter(Boolean),
  emailCapPerAddressPerHour: num('EMAIL_CAP_PER_ADDRESS_PER_HOUR', 20),
  emailCapGlobalPerHour: num('EMAIL_CAP_GLOBAL_PER_HOUR', 500),
  evaluatorIntervalSeconds: num('EVALUATOR_INTERVAL_SEC', 30),
  dispatcherIntervalSeconds: num('DISPATCHER_INTERVAL_SEC', 10),
};
