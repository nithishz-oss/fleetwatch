import { useState } from 'react';
import { Pagination } from '../../shared/ui/Pagination';
import { EmptyState, ErrorCard, SkeletonRows } from '../../shared/ui/States';
import { AlertDrawer } from './AlertDrawer';
import { AlertsTable } from './AlertsTable';
import { useAlerts } from './api';

function VesselAlertList({ vesselId, state, onSelect, selectedId }: { vesselId: string; state: 'open' | 'closed'; onSelect: (id: string) => void; selectedId: string | null }) {
  const [page, setPage] = useState(1);
  const alerts = useAlerts({ state, vesselId, page, pageSize: 10 });
  const rows = alerts.data?.data ?? [];
  return (
    <section className="card min-w-0">
      <div className="border-b border-line-soft px-5 py-4">
        <h2 className="m-0 text-base font-semibold">{state === 'open' ? 'Open alerts' : 'Closed alerts (last 30 days)'}</h2>
      </div>
      {alerts.isPending && <SkeletonRows rows={3} />}
      {alerts.isError && !alerts.data && <ErrorCard compact onRetry={() => alerts.refetch()} />}
      {alerts.data && rows.length === 0 && <EmptyState title={state === 'open' ? 'No active alerts' : 'No closed alerts'} text={state === 'open' ? 'This vessel is healthy' : 'Nothing in the last 30 days'} />}
      {rows.length > 0 && <AlertsTable alerts={rows} isClosed={state === 'closed'} selectedId={selectedId} onSelect={onSelect} showVessel={false} />}
      <Pagination page={alerts.data?.page} onPageChange={setPage} />
    </section>
  );
}

/** A vessel's own alerts (open and closed), used on the vessel's Alerts tab. */
export function VesselAlertsTab({ vesselId }: { vesselId: string }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-5">
      <VesselAlertList vesselId={vesselId} state="open" onSelect={setSelectedId} selectedId={selectedId} />
      <VesselAlertList vesselId={vesselId} state="closed" onSelect={setSelectedId} selectedId={selectedId} />
      <AlertDrawer alertId={selectedId} onClose={() => setSelectedId(null)} />
    </div>
  );
}
