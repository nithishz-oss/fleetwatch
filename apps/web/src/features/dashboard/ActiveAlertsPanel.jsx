import { Link } from 'react-router-dom';
import { ErrorCard, EmptyState, SkeletonRows } from '../../shared/ui/States';
import { SeverityPill } from '../../shared/ui/StatusPill';
import { formatDuration, secondsSince } from '../../shared/format';
import { useNow } from '../../shared/hooks/useNow';
import { useAlerts } from '../alerts';
import { alertSubject } from '../../shared/wording';

/** Critical first, then longest running; live duration and who's on it. */
export function ActiveAlertsPanel({ critical, warning }) {
  const alerts = useAlerts({ state: 'open', page: 1, pageSize: 6 });
  const now = useNow();
  const total = alerts.data?.page.totalItems;
  return (
    <section className="card min-w-0">
      <div className="flex items-center justify-between border-b border-line-soft px-5 py-4">
        <h2 className="m-0 text-base font-semibold">
          Active alerts{' '}
          {critical !== undefined && (
            <span className="font-medium text-ink-3">
              · {critical} critical · {warning} warning
            </span>
          )}
        </h2>
        <Link to="/alerts" className="text-[13px] font-semibold">
          View all {total ?? ''}
        </Link>
      </div>
      {alerts.isPending && <SkeletonRows rows={3} />}
      {alerts.isError && !alerts.data && (
        <ErrorCard title="Couldn't load alerts" compact onRetry={() => alerts.refetch()} />
      )}
      {alerts.data && alerts.data.data.length === 0 && (
        <EmptyState title="No active alerts" text="All vessels healthy" />
      )}
      {alerts.data?.data.map((alert) => (
        <Link
          key={alert.id}
          to={`/alerts?alert=${alert.id}`}
          className="flex items-center gap-3.5 border-b border-line-soft px-5 py-3 text-ink last:border-b-0 hover:bg-page hover:text-ink"
        >
          <SeverityPill severity={alert.severity} />
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="text-sm font-semibold">{alertSubject(alert)}</span>
            <span className="truncate text-[13px] text-ink-2">{alert.summary}</span>
          </span>
          <span className="flex flex-col items-end gap-0.5">
            <span className="font-mono text-[13px] font-medium">
              {formatDuration(secondsSince(alert.openedAt, now))}
            </span>
            <span className="text-xs text-ink-3">
              {alert.acknowledgedBy
                ? `${alert.acknowledgedBy.name} is on it`
                : alert.vesselId
                  ? 'Nobody on it yet'
                  : 'Open to dismiss'}
            </span>
          </span>
        </Link>
      ))}
    </section>
  );
}
