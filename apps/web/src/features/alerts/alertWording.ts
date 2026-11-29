import type { AlertDetail, AlertListItem, AlertType } from '@fleet/contracts';
import { formatTime } from '../../shared/format';
import { ALERT_TYPE_LABEL } from '../../shared/wording';

const MINUTE = 60_000;

/** "Sent · 3 people", "Waiting · emails at 15 min", … for the Emailed column. */
export function describeEmailState(alert: AlertListItem): string {
  const { email } = alert;
  if (email.state === 'SENT') {
    if (email.remindersStopped) return 'Sent · reminders stopped';
    return `Sent · ${email.sentCount === 1 ? '1 person' : `${email.sentCount} people`}`;
  }
  if (email.state === 'WAITING' && email.waitingUntil) {
    const waitMinutes = Math.round((new Date(email.waitingUntil).getTime() - new Date(alert.openedAt).getTime()) / MINUTE);
    return `Waiting · emails at ${waitMinutes} min`;
  }
  if (email.state === 'TRYING') return 'Sending…';
  if (email.state === 'FAILED') return 'Failed · see Email History';
  if (email.state === 'NOT_NEEDED') return 'Not needed';
  return 'No alert rule';
}

export const severityAndType = (alert: Pick<AlertListItem, 'severity' | 'type'>) =>
  `${alert.severity === 'CRITICAL' ? 'Critical' : 'Warning'} · ${ALERT_TYPE_LABEL[alert.type]}`;

const STARTED_TEXT: Record<AlertType, string> = {
  OFFLINE: 'Started: vessel went Offline',
  FAILOVER: 'Started: vessel switched to its backup internet',
  DEGRADED: 'Started: internet became slow or unstable',
};

const EMAIL_KIND_WORD: Record<string, string> = { OPENED: 'Emailed', REMINDER: 'Reminder emailed to', RESOLVED: '"Problem is over" email sent to' };

function closedTitle(reason: string | undefined, nextType: AlertType | undefined): string {
  if (reason === 'retired') return 'Closed: vessel was retired';
  if (reason === 'changed' && nextType) return `Closed: the problem changed to "${ALERT_TYPE_LABEL[nextType]}" — see the new alert`;
  return 'Closed: back to normal';
}

export interface TimelineLine {
  id: string;
  dot: string;
  title: string;
  meta: string;
}

function describeEntry(entry: AlertDetail['timeline'][number], alert: AlertDetail): Omit<TimelineLine, 'id'> {
  const time = formatTime(entry.at);
  const data = entry.data as { recipient?: string; emailKind?: string; ruleName?: string | null; recipients?: string[]; reason?: string; nextType?: AlertType };
  switch (entry.kind) {
    case 'OPENED':
      return { dot: alert.severity === 'CRITICAL' ? 'bg-offline' : 'bg-degraded', title: STARTED_TEXT[alert.type], meta: time };
    case 'NOTIFIED':
      return {
        dot: 'bg-primary',
        title: `${EMAIL_KIND_WORD[data.emailKind ?? 'OPENED'] ?? 'Emailed'} ${data.recipient ?? (data.recipients ?? []).join(', ')}`,
        meta: data.ruleName ? `${time} · alert rule “${data.ruleName}”` : time,
      };
    case 'NOTIFY_FAILED':
      return { dot: 'bg-offline', title: `Email to ${data.recipient} failed after 5 tries`, meta: `${time} · see Email History` };
    case 'REMINDER':
      return { dot: 'bg-degraded', title: 'Reminder emails queued', meta: `${time} · nobody is on it yet` };
    case 'ACKNOWLEDGED':
      return { dot: 'bg-online', title: `${entry.actorName ?? 'Someone'} is on it`, meta: `${time} · reminder emails stopped` };
    case 'RESOLVED':
      return { dot: 'bg-online', title: closedTitle(data.reason, data.nextType), meta: time };
    default:
      return { dot: 'bg-ink-4', title: entry.kind, meta: time };
  }
}

/** Plain-English timeline, oldest first, plus what happens next for open alerts. */
export function buildTimeline(alert: AlertDetail): TimelineLine[] {
  const lines = alert.timeline.map((entry) => ({ id: entry.id, ...describeEntry(entry, alert) }));
  if (alert.state !== 'RESOLVED') {
    lines.push({ id: 'next', dot: 'bg-[#CBD5E1]', title: 'Closes by itself', meta: 'When its internet works well again for 2 min' });
  }
  return lines;
}
