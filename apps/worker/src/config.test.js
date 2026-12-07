import { describe, expect, it } from 'vitest';
import { loadWorkerConfig, sendsSmtpPasswordInPlainText } from './config.js';
import { smtpTransportOptions } from './shared/notificationChannel.js';

const BASE = { DATABASE_URL: 'postgres://fleetwatch_app@postgres:5432/vessel' };

describe('worker configuration', () => {
  it('has no built-in database address or password', () => {
    expect(() => loadWorkerConfig({})).toThrow(/^DATABASE_URL is not set/);
    expect(loadWorkerConfig(BASE).databaseUrl).toBe(BASE.DATABASE_URL);
  });

  it('needs both SMTP_USER and SMTP_PASSWORD, or neither', () => {
    expect(() => loadWorkerConfig({ ...BASE, SMTP_USER: 'fleetwatch' })).toThrow(
      /Set both SMTP_USER and SMTP_PASSWORD/,
    );
    expect(() => loadWorkerConfig({ ...BASE, SMTP_PASSWORD: 'x' })).toThrow(/Set both/);
    expect(loadWorkerConfig(BASE)).toMatchObject({ smtpUser: null, smtpPassword: null });
  });

  it('signs in to the mail server and uses TLS when asked', () => {
    const config = loadWorkerConfig({
      ...BASE,
      SMTP_HOST: 'smtp.example.com',
      SMTP_PORT: '587',
      SMTP_USER: 'apikey',
      SMTP_PASSWORD: 'provider-password',
      SMTP_REQUIRE_TLS: 'true',
    });
    expect(sendsSmtpPasswordInPlainText(config)).toBe(false);
    expect(
      smtpTransportOptions({
        host: config.smtpHost,
        port: config.smtpPort,
        user: config.smtpUser,
        password: config.smtpPassword,
        secure: config.smtpSecure,
        requireTls: config.smtpRequireTls,
      }),
    ).toMatchObject({
      host: 'smtp.example.com',
      port: 587,
      secure: false,
      requireTLS: true,
      auth: { user: 'apikey', pass: 'provider-password' },
    });
  });

  it('flags a mail-server password that would travel without TLS (local Mailpit only)', () => {
    const plain = loadWorkerConfig({ ...BASE, SMTP_USER: 'fleetwatch', SMTP_PASSWORD: 'x' });
    expect(sendsSmtpPasswordInPlainText(plain)).toBe(true);
    expect(sendsSmtpPasswordInPlainText(loadWorkerConfig(BASE))).toBe(false);
    expect(smtpTransportOptions({ host: 'mailpit', port: 1025 }).auth).toBeUndefined();
  });
});
