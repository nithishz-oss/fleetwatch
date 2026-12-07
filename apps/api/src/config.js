import { secretErrorMessage, secretProblem } from '@fleet/core';

/** Server configuration from environment variables, with safe local defaults (secrets have none). */

/** Throwaway values used only when Vitest runs (NODE_ENV=test) and the variable is not set. */
const TEST_ONLY_SECRETS = {
  JWT_SECRET: 'test-only-jwt-secret-never-use-outside-vitest',
  INGEST_API_KEY: 'test-only-ingest-key-never-use-outside-vitest',
};

/** A required secret: startup stops with a clear message when it is missing, short or a published example. */
function readSecret(name) {
  const value = process.env[name];
  if (process.env.NODE_ENV === 'test' && (value === undefined || value === '')) return TEST_ONLY_SECRETS[name];
  const problem = secretProblem(value);
  if (problem) throw new Error(secretErrorMessage(name, problem));
  return value;
}

/** No built-in database address or password: docker compose passes DATABASE_URL (and PGPASSWORD) to each service. */
function readDatabaseUrl() {
  const value = process.env.DATABASE_URL;
  if (value) return value;
  if (process.env.NODE_ENV === 'test') return 'postgres://localhost:5432/test-only-unused';
  throw new Error('DATABASE_URL is not set. docker compose sets it for you; when running without Docker, export it.');
}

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
    databaseUrl: readDatabaseUrl(),
    jwtSecret: readSecret('JWT_SECRET'),
    ingestApiKey: readSecret('INGEST_API_KEY'),
    realtimeEnabled: readBoolean('REALTIME_ENABLED', false),
    appBaseUrl,
    allowedOrigins: [new URL(appBaseUrl).origin, ...readList('EXTRA_ALLOWED_ORIGINS')],
    isProduction: process.env.NODE_ENV === 'production' && appBaseUrl.startsWith('https://'),
    emailDomainCheckEnabled: readBoolean('EMAIL_DOMAIN_CHECK_ENABLED', false),
    allowedEmailDomains: readList('ALLOWED_EMAIL_DOMAINS'),
    evaluatorIntervalSeconds: readNumber('EVALUATOR_INTERVAL_SEC', 30),
  };
}
