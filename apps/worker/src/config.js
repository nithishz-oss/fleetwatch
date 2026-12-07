/** Worker configuration from environment variables. Startup stops with a clear message when a value can't work. */
const num = (env, name, fallback) => {
  const value = Number(env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
};

const bool = (env, name) => (env[name] ?? 'false').trim().toLowerCase() === 'true';

export function loadWorkerConfig(env = process.env) {
  if (!env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not set. docker compose sets it for you; when running without Docker, export it.');
  }
  const smtpUser = env.SMTP_USER || null;
  const smtpPassword = env.SMTP_PASSWORD || null;
  if (Boolean(smtpUser) !== Boolean(smtpPassword)) {
    throw new Error('Set both SMTP_USER and SMTP_PASSWORD (to sign in to the mail server), or neither.');
  }
  return {
    databaseUrl: env.DATABASE_URL,
    appBaseUrl: env.APP_BASE_URL ?? 'http://localhost:8080',
    smtpHost: env.SMTP_HOST ?? 'localhost',
    smtpPort: num(env, 'SMTP_PORT', 1025),
    smtpUser,
    smtpPassword,
    // SMTP_SECURE: TLS from the first byte (usually port 465). SMTP_REQUIRE_TLS: insist on STARTTLS (usually 587).
    smtpSecure: bool(env, 'SMTP_SECURE'),
    smtpRequireTls: bool(env, 'SMTP_REQUIRE_TLS'),
    emailFrom: env.EMAIL_FROM ?? 'FleetWatch Alerts <alerts@fleet.local>',
    emailDomainCheckEnabled: bool(env, 'EMAIL_DOMAIN_CHECK_ENABLED'),
    allowedEmailDomains: (env.ALLOWED_EMAIL_DOMAINS ?? '')
      .split(',')
      .map((d) => d.trim().toLowerCase())
      .filter(Boolean),
    emailCapPerAddressPerHour: num(env, 'EMAIL_CAP_PER_ADDRESS_PER_HOUR', 20),
    emailCapGlobalPerHour: num(env, 'EMAIL_CAP_GLOBAL_PER_HOUR', 500),
    evaluatorIntervalSeconds: num(env, 'EVALUATOR_INTERVAL_SEC', 30),
    dispatcherIntervalSeconds: num(env, 'DISPATCHER_INTERVAL_SEC', 10),
  };
}

/** True when the worker would send its mail-server password without encryption. */
export function sendsSmtpPasswordInPlainText(config) {
  return Boolean(config.smtpUser) && !config.smtpSecure && !config.smtpRequireTls;
}
