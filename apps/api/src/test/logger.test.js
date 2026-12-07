import { Writable } from 'node:stream';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { REDACT_PATHS } from '../shared/logger.js';

/** Logs one record with the API's redaction rules and returns the line that would be written. */
function logLine(record) {
  let output = '';
  const stream = new Writable({
    write(chunk, _encoding, done) {
      output += chunk.toString();
      done();
    },
  });
  pino({ redact: REDACT_PATHS }, stream).info(record, 'request completed');
  return output;
}

describe('API log redaction', () => {
  it('never writes the session token from a sign-in response, or the request cookie', () => {
    const token = 'eyJhbGciOiJIUzI1NiJ9.secret-session-token.signature';
    const line = logLine({
      req: { method: 'POST', url: '/api/v1/auth/login', headers: { cookie: `fw_session=${token}` } },
      res: { statusCode: 200, headers: { 'set-cookie': `fw_session=${token}; Path=/; HttpOnly` } },
    });
    expect(line).not.toContain(token);
    expect(JSON.parse(line).res.headers['set-cookie']).toBe('[Redacted]');
    expect(JSON.parse(line).req.headers.cookie).toBe('[Redacted]');
  });

  it('never writes passwords from a password change', () => {
    const line = logLine({ body: { currentPassword: 'old-secret-1', newPassword: 'new-secret-22' } });
    expect(line).not.toContain('old-secret-1');
    expect(line).not.toContain('new-secret-22');
  });
});
