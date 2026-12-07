import { formatTime } from '../../shared/format';
import { ALERT_TYPE_LABEL, SEVERITY_LABEL } from '../../shared/wording';

const MINUTE = 60_000;

/** "Sent · 3 people", "Waiting · emails at 15 min", … for the Emailed column. */
export function describeEmailState(alert) {
  const { email } = alert;
  if (!alert.vesselId) return 'Not emailed';
  if (email.state === 'SENT') {
    if (email.remindersStopped) return 'Sent · reminders stopped';
    return `Sent · ${email.sentCount === 1 ? '1 person' : `${email.sentCount} people`}`;
  }
  if (email.state === 'WAITING' && email.waitingUntil) {
    const waitMinutes = Math.round(
      (new Date(email.waitingUntil).getTime() - new Date(alert.openedAt).getTime()) / MINUTE,
    );
    return `Waiting · emails at ${waitMinutes} min`;
  }
  if (email.state === 'TRYING') return 'Sending…';
  if (email.state === 'FAILED') return 'Failed · see Email History';
  if (email.state === 'NOT_NEEDED') return 'Not needed';
  return 'No alert rule';
}

export const severityAndType = (alert) =>
  `${SEVERITY_LABEL[alert.severity] ?? 'Warning'} · ${ALERT_TYPE_LABEL[alert.type]}`;

const OPENED_DOT = { CRITICAL: 'bg-offline', WARNING: 'bg-degraded', INFO: 'bg-primary' };

const STARTED_TEXT = {
  OFFLINE: 'Started: vessel went Offline',
  FAILOVER: 'Started: vessel switched to its backup internet',
  DEGRADED: 'Started: internet became slow or unstable',
};

function startedTitle(alert, entry) {
  if (alert.type === 'QUALITY_RULE_ADDED') {
    const rule = entry.data.ruleName ? `Quality rule “${entry.data.ruleName}”` : 'A quality rule';
    return `${rule} was added by ${entry.actorName ?? 'someone'}`;
  }
  return STARTED_TEXT[alert.type];
}

const EMAIL_KIND_WORD = {
  OPENED: 'Emailed',
  REMINDER: 'Reminder emailed to',
  RESOLVED: '"Problem is over" email sent to',
};

function closedTitle(reason, nextType, actorName) {
  if (reason === 'dismissed') return `Dismissed by ${actorName ?? 'someone'}`;
  if (reason === 'retired') return 'Closed: vessel was retired';
  if (reason === 'changed' && nextType)
    return `Closed: the problem changed to "${ALERT_TYPE_LABEL[nextType]}" — see the new alert`;
  return 'Closed: back to normal';
}

function describeEntry(entry, alert) {
  const time = formatTime(entry.at);
  const data = entry.data;
  switch (entry.kind) {
    case 'OPENED':
      return {
        dot: OPENED_DOT[alert.severity] ?? 'bg-degraded',
        title: startedTitle(alert, entry),
        meta: time,
      };
    case 'NOTIFIED':
      return {
        dot: 'bg-primary',
        title: `${EMAIL_KIND_WORD[data.emailKind ?? 'OPENED'] ?? 'Emailed'} ${data.recipient ?? (data.recipients ?? []).join(', ')}`,
        meta: data.ruleName ? `${time} · alert rule “${data.ruleName}”` : time,
      };
    case 'NOTIFY_FAILED':
      return {
        dot: 'bg-offline',
        title: `Email to ${data.recipient} failed after 5 tries`,
        meta: `${time} · see Email History`,
      };
    case 'REMINDER':
      return { dot: 'bg-degraded', title: 'Reminder emails queued', meta: `${time} · nobody is on it yet` };
    case 'ACKNOWLEDGED':
      return {
        dot: 'bg-online',
        title: `${entry.actorName ?? 'Someone'} is on it`,
        meta: `${time} · reminder emails stopped`,
      };
    case 'RESOLVED':
      return { dot: 'bg-online', title: closedTitle(data.reason, data.nextType, entry.actorName), meta: time };
    default:
      return { dot: 'bg-ink-4', title: entry.kind, meta: time };
  }
}

/** Plain-English timeline, oldest first, plus what happens next for open alerts. */
export function buildTimeline(alert) {
  const lines = alert.timeline.map((entry) => ({ id: entry.id, ...describeEntry(entry, alert) }));
  if (alert.state !== 'RESOLVED') {
    lines.push(
      alert.vesselId
        ? {
            id: 'next',
            dot: 'bg-[#CBD5E1]',
            title: 'Closes by itself',
            meta: 'When its internet works well again for 2 min',
          }
        : {
            id: 'next',
            dot: 'bg-[#CBD5E1]',
            title: 'Stays open until dismissed',
            meta: 'No emails are sent for this alert',
          },
    );
  }
  return lines;
}
