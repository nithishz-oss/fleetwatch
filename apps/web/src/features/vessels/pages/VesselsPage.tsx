import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PROVIDERS, PROVIDER_LABEL, VESSEL_TYPES, VESSEL_TYPE_LABEL, type VesselListItem } from '@fleet/contracts';
import { formatAgo, formatPercent, utcTitle } from '../../../shared/format';
import { useCan } from '../../../shared/hooks/useAuth';
import { useDebounced } from '../../../shared/hooks/useDebounced';
import { useNow } from '../../../shared/hooks/useNow';
import { useUrlState } from '../../../shared/hooks/useUrlState';
import { Icon } from '../../../shared/ui/Icon';
import { InfoTip } from '../../../shared/ui/InfoTip';
import { Pagination } from '../../../shared/ui/Pagination';
import { EmptyState, ErrorCard, SkeletonRows } from '../../../shared/ui/States';
import { BackupBadge, StatusPill } from '../../../shared/ui/StatusPill';
import { TIP } from '../../../shared/wording';
import { useFleetSummary, useVessels, type VesselFilters } from '../api';
import { RetireVesselDialog } from '../components/RetireVesselDialog';
import { RowMenu } from '../components/RowMenu';
import { internetInUse, latencyCell, lossCell, speedCell } from '../components/metricCells';

const URL_DEFAULTS = { search: '', status: '', provider: '', technology: '', type: '', retired: '', backup: '', sort: 'name', page: '1' };
type UrlFilters = typeof URL_DEFAULTS;

function toApiFilters(values: UrlFilters, search: string): VesselFilters {
  return {
    search: search || undefined,
    status: values.status || undefined,
    provider: values.provider || undefined,
    technology: values.technology || undefined,
    type: values.type || undefined,
    includeDecommissioned: values.retired === 'true' || undefined,
    onBackup: values.backup === 'true' || undefined,
    sort: values.sort,
    page: Number(values.page) || 1,
    pageSize: 25,
  };
}

/** Text filter kept locally while typing; written to the URL 300 ms after typing stops. */
function useSearchBox(urlValue: string, onChange: (value: string) => void) {
  const [text, setText] = useState(urlValue);
  const debounced = useDebounced(text.trim(), 300);
  useEffect(() => {
    if (debounced !== urlValue) onChange(debounced);
  }, [debounced]); // only react to typing, not to URL changes
  useEffect(() => setText((current) => (current.trim() === urlValue ? current : urlValue)), [urlValue]);
  return [text, setText] as const;
}

function FilterBar({ values, update }: { values: UrlFilters; update: (changes: Partial<UrlFilters>) => void }) {
  const [text, setText] = useSearchBox(values.search, (search) => update({ search }));
  return (
    <section className="card flex flex-wrap items-center gap-2.5 px-4 py-3.5">
      <label className="flex h-10 flex-[1_1_240px] items-center gap-2 rounded-lg border border-line-input px-3">
        <Icon name="funnel" size={15} className="text-ink-3" />
        <input
          type="search"
          aria-label="Filter vessels by name or IMO"
          placeholder="Filter list by name or IMO…"
          maxLength={100}
          value={text}
          onChange={(event) => setText(event.target.value)}
          className="min-w-0 flex-1 border-0 text-[13px] outline-none"
        />
      </label>
      <select className="input w-auto text-[13px]" aria-label="Status" value={values.status} onChange={(e) => update({ status: e.target.value })}>
        <option value="">Status: Any</option>
        <option value="ONLINE">Online</option>
        <option value="DEGRADED">Degraded</option>
        <option value="OFFLINE">Offline</option>
        <option value="UNKNOWN">No data yet</option>
      </select>
      <select className="input w-auto text-[13px]" aria-label="Provider" value={values.provider} onChange={(e) => update({ provider: e.target.value })}>
        <option value="">Provider: Any</option>
        {PROVIDERS.map((provider) => (
          <option key={provider} value={provider}>
            {PROVIDER_LABEL[provider]}
          </option>
        ))}
      </select>
      <select className="input w-auto text-[13px]" aria-label="Internet type" value={values.technology} onChange={(e) => update({ technology: e.target.value })}>
        <option value="">Internet type: Any</option>
        <option value="LEO">Fast (Starlink, OneWeb)</option>
        <option value="GEO_VSAT">Medium (VSAT)</option>
        <option value="L_BAND">Slow (Inmarsat, Iridium)</option>
      </select>
      <select className="input w-auto text-[13px]" aria-label="Vessel type" value={values.type} onChange={(e) => update({ type: e.target.value })}>
        <option value="">Type: Any</option>
        {VESSEL_TYPES.map((type) => (
          <option key={type} value={type}>
            {VESSEL_TYPE_LABEL[type]}
          </option>
        ))}
      </select>
      <label className="flex min-h-10 items-center gap-2 text-[13px] text-ink-2">
        <input
          type="checkbox"
          className="h-[18px] w-[18px]"
          checked={values.retired === 'true'}
          onChange={(e) => update({ retired: e.target.checked ? 'true' : '' })}
        />
        Show retired vessels
      </label>
    </section>
  );
}

function QuickFilters({ values, update }: { values: UrlFilters; update: (changes: Partial<UrlFilters>) => void }) {
  const summary = useFleetSummary();
  const pill = (active: boolean) => (active ? 'ring-2 ring-offset-1 ring-current' : '');
  return (
    <div className="flex flex-wrap items-center gap-2 text-[13px] text-ink-2">
      <span>Quick filters:</span>
      <button
        type="button"
        aria-pressed={values.status === 'DEGRADED'}
        className={`pill bg-degraded-bg text-degraded-fg ${pill(values.status === 'DEGRADED')}`}
        onClick={() => update({ status: values.status === 'DEGRADED' ? '' : 'DEGRADED', backup: '' })}
      >
        Degraded · {summary.data?.degraded ?? '…'}
      </button>
      <button
        type="button"
        aria-pressed={values.status === 'OFFLINE'}
        className={`pill bg-offline-bg text-offline-fg ${pill(values.status === 'OFFLINE')}`}
        onClick={() => update({ status: values.status === 'OFFLINE' ? '' : 'OFFLINE', backup: '' })}
      >
        Offline · {summary.data?.offline ?? '…'}
      </button>
      <button
        type="button"
        aria-pressed={values.backup === 'true'}
        className={`pill bg-backup-bg text-backup-fg ${pill(values.backup === 'true')}`}
        onClick={() => update({ backup: values.backup === 'true' ? '' : 'true', status: '' })}
      >
        Using backup · {summary.data?.onBackup ?? '…'}
      </button>
      <span className="ml-auto hidden text-xs text-ink-3 sm:inline">Copy the page address to share this filtered view</span>
    </div>
  );
}

function SortHeader(props: { label: string; ascending: string; descending: string; sort: string; onSort: (sort: string) => void; firstDescending?: boolean }) {
  const isAsc = props.sort === props.ascending;
  const isDesc = props.sort === props.descending;
  const next = isAsc ? props.descending : isDesc ? props.ascending : props.firstDescending ? props.descending : props.ascending;
  return (
    <th aria-sort={isAsc ? 'ascending' : isDesc ? 'descending' : 'none'}>
      <button type="button" onClick={() => props.onSort(next)} className="inline-flex items-center gap-1 font-semibold uppercase tracking-wider">
        {props.label}
        {isAsc && <span aria-hidden="true">↑</span>}
        {isDesc && <span aria-hidden="true">↓</span>}
      </button>
    </th>
  );
}

interface RowsProps {
  vessels: VesselListItem[];
  now: number;
  canManage: boolean;
  onRetire: (vessel: VesselListItem) => void;
}

function lastSeenClass(vessel: VesselListItem) {
  return vessel.isOverdue ? 'font-semibold text-offline-text' : 'text-ink-2';
}

function VesselTableRow({ vessel, now, canManage, onRetire }: Omit<RowsProps, 'vessels'> & { vessel: VesselListItem }) {
  const latency = latencyCell(vessel);
  const speed = speedCell(vessel);
  const loss = lossCell(vessel);
  return (
    <tr>
      <td>
        <Link to={`/vessels/${vessel.id}`} className="font-semibold text-ink">
          {vessel.name}
        </Link>
        {vessel.decommissionedAt && <span className="pill ml-2 bg-[#E2E8F0] text-[#334155]">Retired</span>}
      </td>
      <td className="font-mono text-ink-2">{vessel.imo}</td>
      <td className="text-ink-2">{VESSEL_TYPE_LABEL[vessel.vesselType]}</td>
      <td>
        <span className="flex items-center gap-2">
          {internetInUse(vessel)}
          {vessel.onBackup && <BackupBadge />}
        </span>
      </td>
      <td>
        <StatusPill status={vessel.status} />
      </td>
      <td className={`font-mono ${latency.className}`}>{latency.text}</td>
      <td className={`font-mono ${speed.className}`}>{speed.text}</td>
      <td className={`font-mono ${loss.className}`}>{loss.text}</td>
      <td className={lastSeenClass(vessel)} title={vessel.lastSeenAt ? utcTitle(vessel.lastSeenAt) : undefined}>
        {formatAgo(vessel.lastSeenAt, now)}
      </td>
      <td className="font-mono">{formatPercent(vessel.uptime24h)}</td>
      <td>{canManage && !vessel.decommissionedAt && <RowMenu vessel={vessel} onRetire={() => onRetire(vessel)} />}</td>
    </tr>
  );
}

function VesselTable(props: RowsProps & { sort: string; onSort: (sort: string) => void }) {
  return (
    <div className="hidden overflow-x-auto md:block">
      <table className="table-base">
        <thead>
          <tr>
            <SortHeader label="Vessel" ascending="name" descending="-name" sort={props.sort} onSort={props.onSort} />
            <th>IMO</th>
            <th>Type</th>
            <th>Internet in use</th>
            <th>
              Status
              <InfoTip text={TIP.status} />
            </th>
            <th>
              Latency (delay)
              <InfoTip text={TIP.latency} />
            </th>
            <th>Download / Upload</th>
            <th>
              Packet loss
              <InfoTip text={TIP.packetLoss} />
            </th>
            <SortHeader label="Last update" ascending="-lastSeen" descending="lastSeen" sort={props.sort} onSort={props.onSort} />
            <SortHeader label="Connected (24h)" ascending="uptime" descending="-uptime" sort={props.sort} onSort={props.onSort} />
            <th>
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {props.vessels.map((vessel) => (
            <VesselTableRow key={vessel.id} vessel={vessel} now={props.now} canManage={props.canManage} onRetire={props.onRetire} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Phone layout: one card per vessel instead of a wide table. */
function VesselCards({ vessels, now, canManage, onRetire }: RowsProps) {
  return (
    <div className="flex flex-col gap-2.5 p-3 md:hidden">
      {vessels.map((vessel) => {
        const latency = latencyCell(vessel);
        const loss = lossCell(vessel);
        return (
          <div key={vessel.id} className="flex flex-col gap-2.5 rounded-xl border border-line p-3.5">
            <div className="flex items-center justify-between gap-2">
              <Link to={`/vessels/${vessel.id}`} className="text-[15px] font-semibold text-ink">
                {vessel.name}
              </Link>
              <div className="flex items-center gap-1">
                <StatusPill status={vessel.status} />
                {canManage && !vessel.decommissionedAt && <RowMenu vessel={vessel} onRetire={() => onRetire(vessel)} />}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-ink-2">
              {internetInUse(vessel)}
              {vessel.onBackup && <BackupBadge />}
              <span className={lastSeenClass(vessel)}>· last update {formatAgo(vessel.lastSeenAt, now)}</span>
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div>
                <div className="text-ink-3">Latency</div>
                <div className={`font-mono font-semibold ${latency.className}`}>{latency.text}</div>
              </div>
              <div>
                <div className="text-ink-3">Download</div>
                <div className="font-mono font-semibold">{speedCell(vessel).text.split(' /')[0]}</div>
              </div>
              <div>
                <div className="text-ink-3">Packet loss</div>
                <div className={`font-mono font-semibold ${loss.className}`}>{loss.text}</div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function VesselsPage() {
  const [values, update] = useUrlState(URL_DEFAULTS);
  const vessels = useVessels(toApiFilters(values, values.search));
  const summary = useFleetSummary();
  const canManage = useCan('manageVessels');
  const now = useNow();
  const [retiring, setRetiring] = useState<VesselListItem | null>(null);
  const rows = vessels.data?.data ?? [];

  return (
    <main className="page-main">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="page-title">Vessels</h1>
          <p className="page-subtitle">{summary.data ? `${summary.data.total} active · ${summary.data.retired} retired` : ' '}</p>
        </div>
        {canManage && (
          <Link to="/vessels/new" className="btn-primary h-[42px] text-white hover:text-white">
            <Icon name="plus" size={16} strokeWidth={2.4} />
            Add vessel
          </Link>
        )}
      </div>
      <FilterBar values={values} update={update} />
      <QuickFilters values={values} update={update} />
      <section className="card min-w-0">
        {vessels.isPending && <SkeletonRows rows={8} />}
        {vessels.isError && !vessels.data && <ErrorCard title="Couldn't load vessels" onRetry={() => vessels.refetch()} />}
        {vessels.data && rows.length === 0 && <EmptyState icon="vessels" title="No vessels match these filters" text="Try clearing a filter or the search text." />}
        {rows.length > 0 && (
          <>
            <VesselTable vessels={rows} now={now} canManage={canManage} onRetire={setRetiring} sort={values.sort} onSort={(sort) => update({ sort })} />
            <VesselCards vessels={rows} now={now} canManage={canManage} onRetire={setRetiring} />
          </>
        )}
        <Pagination
          page={vessels.data?.page}
          onPageChange={(page) => update({ page: String(page) }, { resetPage: false })}
          note={
            <>
              {' · '}
              <span className="font-semibold text-offline-text">red values</span> break that ship's quality rule
            </>
          }
        />
      </section>
      <RetireVesselDialog vessel={retiring} onClose={() => setRetiring(null)} />
    </main>
  );
}
