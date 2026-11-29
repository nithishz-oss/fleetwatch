import { Link } from 'react-router-dom';
import { ALERT_TYPES, type AlertType } from '@fleet/contracts';
import { useUrlState } from '../../shared/hooks/useUrlState';
import { Pagination } from '../../shared/ui/Pagination';
import { EmptyState, ErrorCard, SkeletonRows } from '../../shared/ui/States';
import { ALERT_TYPE_LABEL } from '../../shared/wording';
import { AlertDrawer } from './AlertDrawer';
import { AlertsTable } from './AlertsTable';
import { useAlertCounts, useAlerts } from './api';

const DEFAULTS = { tab: 'open', type: '', page: '1', alert: '' };

function TabLink({ isActive, onClick, children }: { isActive: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={isActive}
      onClick={onClick}
      className={`-mb-px border-b-2 px-4 py-3 text-sm ${isActive ? 'border-primary font-semibold text-primary' : 'border-transparent font-medium text-ink-2 hover:text-ink'}`}
    >
      {children}
    </button>
  );
}

function TypeChips(props: { counts: Record<AlertType, number> | undefined; total: number | undefined; value: string; onChange: (type: string) => void }) {
  const chips = [{ value: '', label: 'All', count: props.total }, ...ALERT_TYPES.map((type) => ({ value: type, label: ALERT_TYPE_LABEL[type], count: props.counts?.[type] }))];
  return (
    <div role="group" aria-label="Show alerts of type" className="flex flex-wrap gap-2">
      {chips.map((chip) => {
        const isSelected = chip.value === props.value;
        return (
          <button
            key={chip.value || 'all'}
            type="button"
            aria-pressed={isSelected}
            onClick={() => props.onChange(chip.value)}
            className={`min-h-[36px] rounded-full border px-3.5 text-[13px] font-semibold ${isSelected ? 'border-primary bg-primary text-white' : 'border-line-input bg-white text-ink-2 hover:border-ink-4'}`}
          >
            {chip.label} · {chip.count ?? '…'}
          </button>
        );
      })}
    </div>
  );
}

/** Alerts: Open / Closed (last 30 days), one row of type chips, fixed sort, drawer for details. */
export function AlertsPage() {
  const [params, setParams] = useUrlState(DEFAULTS);
  const state = params.tab === 'closed' ? 'closed' : 'open';
  const type = (ALERT_TYPES as readonly string[]).includes(params.type) ? (params.type as AlertType) : undefined;
  const alerts = useAlerts({ state, type, page: Number(params.page) || 1, pageSize: 25 });
  const openCounts = useAlertCounts('open');
  const tabCounts = useAlertCounts(state);
  const rows = alerts.data?.data ?? [];

  return (
    <main className="page-main">
      <div>
        <h1 className="page-title">Alerts</h1>
        <p className="page-subtitle">
          One alert per vessel problem. It closes by itself when the vessel is back to normal. Who gets emailed? <Link to="/alert-rules">See Alert Rules →</Link>
        </p>
      </div>
      <div role="tablist" className="flex gap-1 border-b border-line">
        <TabLink isActive={state === 'open'} onClick={() => setParams({ tab: 'open', type: '' })}>
          Open · {openCounts.data?.open ?? '…'}
        </TabLink>
        <TabLink isActive={state === 'closed'} onClick={() => setParams({ tab: 'closed', type: '' })}>
          Closed <span className="font-normal text-ink-3">(last 30 days)</span>
        </TabLink>
      </div>
      <TypeChips counts={tabCounts.data?.byType} total={tabCounts.data?.open} value={params.type} onChange={(value) => setParams({ type: value })} />
      <section className="card min-w-0">
        {alerts.isPending && <SkeletonRows rows={6} />}
        {alerts.isError && !alerts.data && <ErrorCard title="Couldn't load alerts" onRetry={() => alerts.refetch()} />}
        {alerts.data && rows.length === 0 && (
          <EmptyState title={state === 'open' ? 'No active alerts' : 'No closed alerts'} text={state === 'open' ? 'All vessels healthy' : 'Nothing in the last 30 days'} />
        )}
        {rows.length > 0 && (
          <AlertsTable alerts={rows} isClosed={state === 'closed'} selectedId={params.alert || null} onSelect={(id) => setParams({ alert: id }, { resetPage: false })} />
        )}
        <Pagination page={alerts.data?.page} onPageChange={(page) => setParams({ page: String(page) }, { resetPage: false })} />
      </section>
      <AlertDrawer alertId={params.alert || null} onClose={() => setParams({ alert: '' }, { resetPage: false })} />
    </main>
  );
}
