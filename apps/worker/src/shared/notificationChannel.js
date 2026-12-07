import nodemailer from 'nodemailer';

/** Strategy: any way of delivering a notification (email today; Slack/Teams are future work). */

/** Sends email over SMTP (Mailpit locally). */
export function createEmailChannel(options) {
  const transport = nodemailer.createTransport({
    host: options.host,
    port: options.port,
    secure: false,
    connectionTimeout: 10_000,
  });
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
