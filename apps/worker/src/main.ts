import { systemClock } from '@fleet/core';
import { createPool } from '@fleet/db';
import { config } from './config';
import { createEmailSender } from './jobs/email-sender/emailSender';
import { applyRetention, ensurePartitions, refreshUptime } from './jobs/maintenance/maintenance';
import { createReminderChecker } from './jobs/reminders/reminders';
import { createStatusEvaluator } from './jobs/status-evaluator/statusEvaluator';
import { logger } from './shared/logger';
import { createEmailChannel } from './shared/notificationChannel';
import { runJob } from './shared/runJob';

const SECOND = 1000;
// Each job holds one connection for its advisory lock while it works with others, so keep headroom.
const db = createPool(config.databaseUrl, 20);

const evaluator = createStatusEvaluator({ db, clock: systemClock, appBaseUrl: config.appBaseUrl });
const emailSender = createEmailSender({
  db,
  channel: createEmailChannel({ host: config.smtpHost, port: config.smtpPort, from: config.emailFrom }),
  appBaseUrl: config.appBaseUrl,
  capPerAddressPerHour: config.emailCapPerAddressPerHour,
  capGlobalPerHour: config.emailCapGlobalPerHour,
  isAllowedRecipient: (email) => !config.emailDomainCheckEnabled || config.allowedEmailDomains.includes(email.split('@')[1] ?? ''),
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
