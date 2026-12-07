import { systemClock } from '@fleet/core';
import { createPool } from '@fleet/db';
import { loadWorkerConfig, sendsSmtpPasswordInPlainText } from './config.js';
import { createEmailSender } from './jobs/email-sender/emailSender.js';
import { applyRetention, ensurePartitions, refreshUptime } from './jobs/maintenance/maintenance.js';
import { createReminderChecker } from './jobs/reminders/reminders.js';
import { createStatusEvaluator } from './jobs/status-evaluator/statusEvaluator.js';
import { logger } from './shared/logger.js';
import { createEmailChannel } from './shared/notificationChannel.js';
import { runJob } from './shared/runJob.js';

const SECOND = 1000;

function loadConfigOrExit() {
  try {
    return loadWorkerConfig();
  } catch (error) {
    logger.fatal(error.message);
    process.exit(1);
  }
}

const config = loadConfigOrExit();
if (sendsSmtpPasswordInPlainText(config)) {
  logger.warn(
    'SMTP sign-in is sent without TLS. That is fine for the local Mailpit on the private Docker network; for a real ' +
      'mail provider set SMTP_REQUIRE_TLS=true (port 587) or SMTP_SECURE=true (port 465).',
  );
}
// Each job holds one connection for its advisory lock while it works with others, so keep headroom.
const db = createPool(config.databaseUrl, 20);

const evaluator = createStatusEvaluator({ db, clock: systemClock, appBaseUrl: config.appBaseUrl });
const emailSender = createEmailSender({
  db,
  channel: createEmailChannel({
    host: config.smtpHost,
    port: config.smtpPort,
    from: config.emailFrom,
    user: config.smtpUser,
    password: config.smtpPassword,
    secure: config.smtpSecure,
    requireTls: config.smtpRequireTls,
  }),
  appBaseUrl: config.appBaseUrl,
  capPerAddressPerHour: config.emailCapPerAddressPerHour,
  capGlobalPerHour: config.emailCapGlobalPerHour,
  isAllowedRecipient: (email) =>
    !config.emailDomainCheckEnabled || config.allowedEmailDomains.includes(email.split('@')[1] ?? ''),
});
const reminders = createReminderChecker({ db, appBaseUrl: config.appBaseUrl });

const stops = [
  runJob(db, 'partitions', 7_301_101, 3600 * SECOND, () => ensurePartitions(db)),
  runJob(db, 'status-evaluator', 7_301_102, config.evaluatorIntervalSeconds * SECOND, () => evaluator.evaluateFleet()),
  runJob(db, 'email-sender', 7_301_103, config.dispatcherIntervalSeconds * SECOND, () => emailSender.sendDueEmails()),
  runJob(db, 'reminders', 7_301_104, 60 * SECOND, () => reminders.queueDueReminders()),
  runJob(db, 'uptime', 7_301_105, 5 * 60 * SECOND, () => refreshUptime(db)),
  runJob(db, 'retention', 7_301_106, 6 * 3600 * SECOND, () => applyRetention(db)),
];
logger.info({ evaluatorIntervalSeconds: config.evaluatorIntervalSeconds }, 'FleetWatch worker started');

function shutDown() {
  stops.forEach((stop) => stop());
  db.end().finally(() => process.exit(0));
  setTimeout(() => process.exit(0), 5_000).unref();
}
process.on('SIGTERM', shutDown);
process.on('SIGINT', shutDown);
