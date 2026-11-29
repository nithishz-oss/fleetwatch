import type { AlertListItem } from '@fleet/contracts';
import { formatDayTime, formatDuration, utcTitle } from '../../shared/format';
import { useNow } from '../../shared/hooks/useNow';
import { SeverityPill } from '../../shared/ui/StatusPill';
import { describeEmailState } from './alertWording';

interface AlertsTableProps {
  alerts: AlertListItem[];
  isClosed: boolean;
  selectedId: string | null;
  onSelect: (alertId: string) => void;
  showVessel?: boolean;
}

function lastedSeconds(alert: AlertListItem, now: number): number {
  const end = alert.resolvedAt ? new Date(alert.resolvedAt).getTime() : now;
  return (end - new Date(alert.openedAt).getTime()) / 1000;
}

function WhoIsOnIt({ alert }: { alert: AlertListItem }) {
  if (alert.acknowledgedBy) return <span>{alert.acknowledgedBy.name}</span>;
  if (alert.state === 'RESOLVED') return <span className="text-ink-3">Nobody</span>;
  return <span className="font-semibold text-degraded-fg">Nobody yet</span>;
}

/** Card version of a row for phones. */
function AlertCard({ alert, isClosed, now, onSelect }: { alert: AlertListItem; isClosed: boolean; now: number; onSelect: (id: string) => void }) {
  return (
    <button type="button" onClick={() => onSelect(alert.id)} className="flex w-full items-start gap-2.5 border-b border-line-soft px-4 py-3 text-left">
      <SeverityPill severity={alert.severity} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-sm font-semibold">{alert.vesselName}</span>
        <span className="text-xs text-ink-2">{alert.summary}</span>
        <span className="text-xs text-ink-3">
          {alert.acknowledgedBy ? `${alert.acknowledgedBy.name} is on it` : isClosed ? 'Closed' : 'Nobody on it yet'} · {describeEmailState(alert)}
        </span>
      </span>
      <span className="font-mono text-xs font-semibold">{formatDuration(lastedSeconds(alert, now))}</span>
    </button>
  );
}

/** Alerts as a table (cards on phones). Clicking a row opens the side drawer. */
export function AlertsTable({ alerts, isClosed, selectedId, onSelect, showVessel = true }: AlertsTableProps) {
  const now = useNow();
  return (
    <>
      <div className="hidden overflow-x-auto md:block">
        <table className="table-base">
          <thead>
            <tr>
              <th>Severity</th>
              {showVessel && <th>Vessel</th>}
              <th>Issue</th>
              <th>Started</th>
              <th>{isClosed ? 'Lasted' : 'Duration'}</th>
              <th>{isClosed ? 'Who was on it' : "Who's on it"}</th>
              <th>{isClosed ? 'Closed' : 'Emailed'}</th>
            </tr>
          </thead>
          <tbody>
            {alerts.map((alert) => (
              <tr
                key={alert.id}
                onClick={() => onSelect(alert.id)}
                className={`cursor-pointer ${alert.id === selectedId ? 'bg-primary-soft' : ''}`}
              >
                <td>
                  <SeverityPill severity={alert.severity} />
                </td>
                {showVessel && (
                  <td>
                    <button type="button" className="font-semibold text-ink hover:text-primary" onClick={() => onSelect(alert.id)}>
                      {alert.vesselName}
                    </button>
                  </td>
                )}
                <td className="text-ink-2">{alert.summary}</td>
                <td className="font-mono" title={utcTitle(alert.openedAt)}>
                  {formatDayTime(alert.openedAt)}
                </td>
                <td className="font-mono">{formatDuration(lastedSeconds(alert, now))}</td>
                <td>
                  <WhoIsOnIt alert={alert} />
                </td>
                <td className="text-ink-2">
                  {isClosed && alert.resolvedAt ? <span title={utcTitle(alert.resolvedAt)}>{formatDayTime(alert.resolvedAt)}</span> : describeEmailState(alert)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="md:hidden">
        {alerts.map((alert) => (
          <AlertCard key={alert.id} alert={alert} isClosed={isClosed} now={now} onSelect={onSelect} />
        ))}
      </div>
    </>
  );
}
