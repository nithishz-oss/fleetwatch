/** Server configuration from environment variables, with safe local defaults. */
function readBoolean(name, fallback) {
  const value = process.env[name];
  if (value === undefined || value === '') return fallback;
  return value.trim().toLowerCase() === 'true';
}

function readNumber(name, fallback) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function readList(name) {
  return (process.env[name] ?? '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

export function loadConfig() {
  const appBaseUrl = process.env.APP_BASE_URL ?? 'http://localhost:8080';
  return {
    port: readNumber('PORT', 3000),
    databaseUrl: process.env.DATABASE_URL ?? 'postgres://vessel:vessel@localhost:5432/vessel',
    jwtSecret: process.env.JWT_SECRET ?? 'change-me',
    ingestApiKey: process.env.INGEST_API_KEY ?? 'dev-ingest-key',
    realtimeEnabled: readBoolean('REALTIME_ENABLED', false),
    appBaseUrl,
    allowedOrigins: [new URL(appBaseUrl).origin, ...readList('EXTRA_ALLOWED_ORIGINS')],
    isProduction: process.env.NODE_ENV === 'production' && appBaseUrl.startsWith('https://'),
    emailDomainCheckEnabled: readBoolean('EMAIL_DOMAIN_CHECK_ENABLED', false),
    allowedEmailDomains: readList('ALLOWED_EMAIL_DOMAINS'),
    evaluatorIntervalSeconds: readNumber('EVALUATOR_INTERVAL_SEC', 30),
  };
}
