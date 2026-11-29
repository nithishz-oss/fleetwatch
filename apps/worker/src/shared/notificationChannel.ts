import nodemailer from 'nodemailer';

export interface OutgoingMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** Strategy: any way of delivering a notification (email today; Slack/Teams are future work). */
export interface NotificationChannel {
  send(message: OutgoingMessage): Promise<void>;
}

/** Sends email over SMTP (Mailpit locally). */
export function createEmailChannel(options: { host: string; port: number; from: string }): NotificationChannel {
  const transport = nodemailer.createTransport({ host: options.host, port: options.port, secure: false, connectionTimeout: 10_000 });
  return {
    async send(message) {
      await transport.sendMail({ from: options.from, ...message });
    },
  };
}

/** In-memory channel for tests. */
export function createFakeChannel(shouldFail = false): NotificationChannel & { sent: OutgoingMessage[] } {
  const sent: OutgoingMessage[] = [];
  return {
    sent,
    async send(message) {
      if (shouldFail) throw new Error('fake channel failure');
      sent.push(message);
    },
  };
}
