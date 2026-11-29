import { NOTIFICATION_KINDS, NOTIFICATION_STATUSES, type EmailHistoryItem, type NotificationKind, type NotificationStatus } from '@fleet/contracts';
import { formatClock, formatDayTime, formatTime, utcTitle } from '../../shared/format';
import { useUrlState } from '../../shared/hooks/useUrlState';
import { Pagination } from '../../shared/ui/Pagination';
import { EmptyState, ErrorCard, SkeletonRows } from '../../shared/ui/States';
import { useToast } from '../../shared/ui/toast';
import { useEmailHistory, useEmailStats, useRetryEmail } from './api';

export const STATUS_LABEL: Record<NotificationStatus, string> = {
  PENDING: 'Waiting',
  SENT: 'Sent',
  RETRYING: 'Trying again',
  FAILED: 'Failed',
  CANCELLED: 'Not needed',
};

const STATUS_STYLE: Record<NotificationStatus, string> = {
  PENDING: 'bg-backup-bg text-backup-fg',
  SENT: 'bg-online-bg text-online-fg',
  RETRYING: 'bg-degraded-bg text-degraded-fg',
  FAILED: 'bg-offline-bg text-offline-fg',
  CANCELLED: 'bg-[#E2E8F0] text-[#334155]',
};

const KIND_LABEL: Record<NotificationKind, string> = {
  OPENED: 'Alert started',
  REMINDER: 'Reminder',
  RESOLVED: 'Back to normal',
  TEST: 'Test',
  NOTICE: 'Too many emails notice',
};

const LEGEND: [NotificationStatus, string][] = [
  ['PENDING', "Will be sent soon, or is waiting for the rule's wait time (e.g. 15 min)"],
  ['SENT', 'Delivered to the mail server'],
  ['RETRYING', 'Sending failed for now; the system retries by itself'],
  ['FAILED', "Gave up after 5 tries, e.g. the address doesn't exist. Fix it and press Retry"],
  ['CANCELLED', 'The problem was fixed before the wait time ended, so no email was sent'],
];

function StatusBadge({ status }: { status: NotificationStatus }) {
  return <span className={`pill ${STATUS_STYLE[status]}`}>{STATUS_LABEL[status]}</span>;
}

function StatCards() {
  const stats = useEmailStats();
  const cards = [
    { label: 'Sent today', value: stats.data?.sentToday, color: 'text-ink' },
    { label: 'Trying again', value: stats.data?.retrying, color: 'text-degraded-fg' },
    { label: 'Failed', value: stats.data?.failed, color: 'text-offline-fg', note: 'Last 7 days' },
    { label: 'Not needed', value: stats.data?.cancelled, color: 'text-ink', note: 'Today · problem fixed itself before the wait ended' },
  ];
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-3">
      {cards.map((card) => (
        <div key={card.label} className="card flex flex-col gap-1 px-[18px] py-4">
          <div className="text-[13px] text-ink-3">{card.label}</div>
          <div className={`text-[28px] font-bold ${card.color}`}>{stats.isError ? '—' : (card.value ?? '…')}</div>
          {card.note && <div className="text-xs text-ink-3">{card.note}</div>}
        </div>
      ))}
    </div>
  );
}

function Legend() {
  return (
    <section className="card flex flex-col gap-2.5 px-[18px] py-4">
      <strong className="text-sm">What the statuses mean</strong>
      <div className="flex flex-col gap-2 text-[13px] text-ink-2">
        {LEGEND.map(([status, text]) => (
          <span key={status} className="flex flex-wrap items-center gap-2">
            <StatusBadge status={status} />
            {text}
          </span>
        ))}
      </div>
      <span className="text-xs text-ink-3">
        Each row is one email to one person. One alert can create several rows: one per person, plus any reminders and the "problem is over" email.
      </span>
    </section>
  );
}

function problemText(email: EmailHistoryItem): string {
  if (email.status === 'RETRYING') return `${email.lastError ?? 'Sending failed'} · next try ${formatTime(email.nextAttemptAt)}`;
  if (email.status === 'PENDING' && new Date(email.nextAttemptAt).getTime() > Date.now()) return `Sends at ${formatTime(email.nextAttemptAt)} if still a problem`;
  return email.lastError ?? '';
}

function EmailRow({ email }: { email: EmailHistoryItem }) {
  const retry = useRetryEmail();
  const showToast = useToast();
  const time = email.sentAt ?? email.nextAttemptAt;
  return (
    <tr>
      <td className="font-mono" title={utcTitle(time)}>
        {new Date(time).toDateString() === new Date().toDateString() ? formatClock(time) : formatDayTime(time)}
      </td>
      <td>{email.recipient}</td>
      <td className="text-ink-2">{email.alertLabel ?? (email.ruleName ? `Rule: ${email.ruleName}` : '—')}</td>
      <td>{KIND_LABEL[email.kind]}</td>
      <td>
        <StatusBadge status={email.status} />
      </td>
      <td className="font-mono">
        {email.attempts} / {email.maxAttempts}
      </td>
      <td className={`max-w-[320px] truncate ${email.status === 'FAILED' ? 'text-offline-text' : 'text-ink-2'}`} title={problemText(email)}>
        {problemText(email)}
      </td>
      <td>
        {email.status === 'FAILED' && (
          <button
            type="button"
            className="btn-secondary h-8 px-3 text-[13px]"
            disabled={retry.isPending}
            onClick={() => retry.mutate(email.id, { onSuccess: () => showToast('Email queued to send again', 'success'), onError: (error) => showToast(error.message, 'error') })}
          >
            Retry now
          </button>
        )}
      </td>
    </tr>
  );
}

/** Admin › Email History: every alert email the system tried to send (the outbox). */
export function EmailHistoryPage() {
  const [url, setUrl] = useUrlState({ page: '1', status: '', kind: '' });
  const status = (NOTIFICATION_STATUSES as readonly string[]).includes(url.status) ? (url.status as NotificationStatus) : undefined;
  const kind = (NOTIFICATION_KINDS as readonly string[]).includes(url.kind) ? (url.kind as NotificationKind) : undefined;
  const emails = useEmailHistory({ page: Number(url.page) || 1, status, kind });
  const rows = emails.data?.data ?? [];
  return (
    <main className="page-main">
      <div>
        <h1 className="page-title">Email history</h1>
        <p className="page-subtitle">Every alert email the system tried to send. If sending fails, it tries again after 1, 2, 4 and 8 minutes, and gives up after 5 tries.</p>
      </div>
      <StatCards />
      <Legend />
      <div className="flex flex-wrap gap-2.5">
        <select className="input w-auto" aria-label="Status" value={url.status} onChange={(event) => setUrl({ status: event.target.value })}>
          <option value="">Status: All</option>
          {NOTIFICATION_STATUSES.map((value) => (
            <option key={value} value={value}>
              {STATUS_LABEL[value]}
            </option>
          ))}
        </select>
        <select className="input w-auto" aria-label="Email type" value={url.kind} onChange={(event) => setUrl({ kind: event.target.value })}>
          <option value="">Email type: All</option>
          {NOTIFICATION_KINDS.map((value) => (
            <option key={value} value={value}>
              {KIND_LABEL[value]}
            </option>
          ))}
        </select>
      </div>
      <section className="card min-w-0">
        {emails.isPending && <SkeletonRows rows={6} />}
        {emails.isError && <ErrorCard title="Couldn't load email history" onRetry={() => emails.refetch()} />}
        {emails.data && rows.length === 0 && <EmptyState icon="mail" title="No emails here" text={status || kind ? 'Try another filter.' : 'Emails appear here when an alert rule sends one.'} />}
        {rows.length > 0 && (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Recipient</th>
                  <th>Alert</th>
                  <th>Email type</th>
                  <th>Status</th>
                  <th>Tries</th>
                  <th>Problem</th>
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((email) => (
                  <EmailRow key={email.id} email={email} />
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination page={emails.data?.page} onPageChange={(page) => setUrl({ page: String(page) })} />
      </section>
    </main>
  );
}
