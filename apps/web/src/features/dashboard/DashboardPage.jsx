import { formatClock, formatPercent, localZoneLabel } from '../../shared/format';
import { useLiveUpdates } from '../../shared/hooks/useLiveUpdates';
import { ErrorCard } from '../../shared/ui/States';
import { ActiveAlertsPanel } from './ActiveAlertsPanel';
import { FleetStatusTable } from './FleetStatusTable';
import { StatusCards } from './StatusCards';
import { useDashboardSummary } from './api';

/** Fleet overview: status cards, fleet connected time, active alerts and the fleet table. */
export function DashboardPage() {
  const summary = useDashboardSummary();
  const { mode, pollSeconds } = useLiveUpdates();
  const data = summary.data;
  return (
    <main className="page-main gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Fleet overview</h1>
          <p className="page-subtitle">
            {data
              ? `${data.total} active vessels · ${data.linksWatched} internet services watched (main + backup) · `
              : ''}
            times shown in {localZoneLabel()}
          </p>
        </div>
        {summary.dataUpdatedAt > 0 && (
          <span className="text-[13px] text-ink-3">
            {mode === 'live' ? 'Live updates on' : `Auto-refresh every ${pollSeconds}s`} · last updated{' '}
            <span className="font-mono">{formatClock(new Date(summary.dataUpdatedAt))}</span>
          </span>
        )}
      </div>
      {summary.isError && !data ? (
        <div className="card">
          <ErrorCard title="Couldn't load fleet status" onRetry={() => summary.refetch()} />
        </div>
      ) : (
        <StatusCards summary={data} />
      )}
      <p className="-mt-2 mb-0 text-[13px] text-ink-2">
        Fleet connected time, last 24h:{' '}
        <strong className="text-ink">{formatPercent(data?.fleetUptime24h ?? null)}</strong>{' '}
        <span className="text-ink-3">· open any vessel's History tab to see its trends</span>
      </p>
      <ActiveAlertsPanel critical={data?.activeAlerts.critical} warning={data?.activeAlerts.warning} />
      <FleetStatusTable totalVessels={data?.total} />
    </main>
  );
}
