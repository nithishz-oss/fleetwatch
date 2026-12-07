import nodemailer from 'nodemailer';

/** Strategy: any way of delivering a notification (email today; Slack/Teams are future work). */

/**
 * Nodemailer transport options. Signs in when a user is given; `secure` uses TLS from the start (port 465) and
 * `requireTls` refuses to continue unless the server upgrades to TLS (STARTTLS, port 587).
 */
export function smtpTransportOptions(options) {
  return {
    host: options.host,
    port: options.port,
    secure: Boolean(options.secure),
    requireTLS: Boolean(options.requireTls),
    auth: options.user ? { user: options.user, pass: options.password } : undefined,
    connectionTimeout: 10_000,
  };
}

/** Sends email over SMTP (Mailpit locally, any SMTP provider in production). */
export function createEmailChannel(options) {
  const transport = nodemailer.createTransport(smtpTransportOptions(options));
  return {
    async send(message) {
      await transport.sendMail({ from: options.from, ...message });
    },
  };
}

/** In-memory channel for tests. */
export function createFakeChannel(shouldFail = false) {
  const sent = [];
  return {
    sent,
    async send(message) {
      if (shouldFail) throw new Error('fake channel failure');
      sent.push(message);
    },
  };
}
