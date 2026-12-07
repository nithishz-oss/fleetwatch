import pino from 'pino';

/**
 * Values that must never reach the logs. The request Cookie carries the session; the response
 * Set-Cookie carries a brand-new session token on every sign-in, so both are hidden.
 */
export const REDACT_PATHS = [
  'req.headers.cookie',
  'req.headers.authorization',
  'req.headers["x-ingest-key"]',
  'res.headers["set-cookie"]',
  '*.password',
  '*.currentPassword',
  '*.newPassword',
];

export const logger = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  redact: REDACT_PATHS,
});
