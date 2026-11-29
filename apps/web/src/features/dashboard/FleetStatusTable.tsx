import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { Breach, Status, VesselListItem } from '@fleet/contracts';
import { formatAgo, formatLatency, formatLoss, formatSpeedPair, providerName, utcTitle } from '../../shared/format';
import { useDebounced } from '../../shared/hooks/useDebounced';
import { useNow } from '../../shared/hooks/useNow';
import { Icon } from '../../shared/ui/Icon';
import { InfoTip } from '../../shared/ui/InfoTip';
import { ErrorCard, EmptyState, SkeletonRows } from '../../shared/ui/States';
import { StatusPill } from '../../shared/ui/StatusPill';
import { TIP } from '../../shared/wording';
import { useFleetTable } from './api';

const isBreached = (breaches: Breach[], metric: Breach['metric']) => breaches.some((breach) => breach.metric === metric);

function internetInUse(vessel: VesselListItem): string {
  if (!vessel.activeLink) return '—';
  return `${providerName(vessel.activeLink.provider)} · ${vessel.activeLink.role === 'PRIMARY' ? 'main' : 'backup'}`;
}

function FleetRow({ vessel, now }: { vessel: VesselListItem; now: number }) {
  const red = (metric: Breach['metric']) => (isBreached(vessel.breaches, metric) ? 'font-bold text-offline-text' : '');
  return (
    <tr>
      <td>
        <Link to={`/vessels/${vessel.id}`} className="font-semibold text-ink hover:text-primary">
          {vessel.name}
        </Link>
      </td>
      <td>
        <StatusPill status={vessel.status} />
      </td>
      <td>{internetInUse(vessel)}</td>
      <td className={`font-mono ${red('latency')}`}>{formatLatency(vessel.latest.latencyMs)}</td>
      <td className={`font-mono ${red('download') || red('upload')}`}>{formatSpeedPair(vessel.latest)}</td>
      <td className={`font-mono ${red('packetLoss')}`}>{formatLoss(vessel.latest.packetLossPct)}</td>
      <td className={vessel.isOverdue ? 'font-semibold text-offline-text' : 'text-ink-2'} title={vessel.lastSeenAt ? utcTitle(vessel.lastSeenAt) : undefined}>
        {formatAgo(vessel.lastSeenAt, now)}
      </td>
    </tr>
  );
}

function FleetCard({ vessel, now }: { vessel: VesselListItem; now: number }) {
  return (
    <Link to={`/vessels/${vessel.id}`} className="flex flex-col gap-2.5 border-b border-line-soft px-4 py-3.5 text-ink hover:text-ink">
      <div className="flex items-center justify-between gap-2">
        <strong className="text-[15px]">{vessel.name}</strong>
        <StatusPill status={vessel.status} />
      </div>
      <div className="text-xs text-ink-2">
        {internetInUse(vessel)} · last seen {formatAgo(vessel.lastSeenAt, now)}
      </div>
      <div className="grid grid-cols-3 gap-2 text-xs">
        <div>
          <div className="text-ink-3">Latency</div>
          <div className="font-mono font-semibold">{formatLatency(vessel.latest.latencyMs)}</div>
        </div>
        <div>
          <div className="text-ink-3">Download</div>
          <div className="font-mono font-semibold">{vessel.latest.downloadMbps == null ? '—' : formatSpeedPair(vessel.latest).split(' /')[0]}</div>
        </div>
        <div>
          <div className="text-ink-3">Packet loss</div>
          <div className="font-mono font-semibold">{formatLoss(vessel.latest.packetLossPct)}</div>
        </div>
      </div>
    </Link>
  );
}

/** Dashboard fleet table: "Filter this table" narrows rows in place (never navigates). */
export function FleetStatusTable({ totalVessels }: { totalVessels: number | undefined }) {
  const [text, setText] = useState('');
  const [status, setStatus] = useState<Status | ''>('');
  const search = useDebounced(text.trim(), 300);
  const fleet = useFleetTable(search, status);
  const now = useNow();
  const rows = fleet.data?.data ?? [];
  const viewAllLink = `/vessels?${new URLSearchParams({ ...(search ? { search } : {}), ...(status ? { status } : {}) })}`;
  return (
    <section className="card min-w-0">
      <div className="flex items-center justify-between gap-2.5 px-5 pb-3 pt-4">
        <h2 className="m-0 text-base font-semibold">Fleet status</h2>
        <Link to={viewAllLink} className="text-[13px] font-semibold">
          View all {fleet.data?.page.totalItems ?? totalVessels ?? ''}
        </Link>
      </div>
      <div className="mx-5 mb-3 flex flex-wrap items-center gap-2.5 rounded-[10px] bg-page px-3 py-2.5">
        <span className="text-[13px] font-semibold text-ink-2">Filter this table</span>
        <label className="flex h-[38px] flex-[0_1_280px] items-center gap-2 rounded-lg border border-line-input bg-white px-3">
          <Icon name="funnel" size={15} className="text-ink-3" />
          <input
            type="search"
            aria-label="Filter the fleet table by name or IMO"
            placeholder="Type to narrow rows…"
            maxLength={100}
            value={text}
            onChange={(event) => setText(event.target.value)}
            className="min-w-0 flex-1 border-0 text-[13px] outline-none"
          />
        </label>
        <select aria-label="Filter the fleet table by status" value={status} onChange={(event) => setStatus(event.target.value as Status | '')} className="input h-[38px] w-auto">
          <option value="">Problems first</option>
          <option value="ONLINE">Online</option>
          <option value="DEGRADED">Degraded</option>
          <option value="OFFLINE">Offline</option>
        </select>
        <span className="ml-auto text-xs text-ink-3">
          Showing {rows.length} of {fleet.data?.page.totalItems ?? '…'} · rows update as you type
        </span>
      </div>
      {fleet.isPending && <SkeletonRows rows={5} />}
      {fleet.isError && !fleet.data && <ErrorCard title="Couldn't load fleet status" onRetry={() => fleet.refetch()} />}
      {fleet.data && rows.length === 0 && <EmptyState icon="vessels" title="No vessels match" text="Try a different name, IMO number or status." />}
      {rows.length > 0 && (
        <>
          <div className="hidden overflow-x-auto md:block">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Vessel</th>
                  <th>
                    Status
                    <InfoTip text={TIP.status} />
                  </th>
                  <th>Internet in use</th>
                  <th>
                    Latency (delay)
                    <InfoTip text={TIP.latency} />
                  </th>
                  <th>Download / Upload</th>
                  <th>
                    Packet loss
                    <InfoTip text={TIP.packetLoss} />
                  </th>
                  <th>Last seen</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((vessel) => (
                  <FleetRow key={vessel.id} vessel={vessel} now={now} />
                ))}
              </tbody>
            </table>
          </div>
          <div className="md:hidden">
            {rows.map((vessel) => (
              <FleetCard key={vessel.id} vessel={vessel} now={now} />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
