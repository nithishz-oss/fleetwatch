import { useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { VESSEL_TYPE_LABEL, type VesselDetail } from '@fleet/contracts';
import { formatAgo, formatDayTime, utcTitle } from '../../../shared/format';
import { useCan } from '../../../shared/hooks/useAuth';
import { useNow } from '../../../shared/hooks/useNow';
import { BackupBadge, StatusPill } from '../../../shared/ui/StatusPill';
import { RetireVesselDialog } from './RetireVesselDialog';

export function VesselHeader({ vessel }: { vessel: VesselDetail }) {
  const canManage = useCan('manageVessels');
  const now = useNow();
  const [isRetiring, setRetiring] = useState(false);
  const isRetired = vessel.decommissionedAt !== null;
  return (
    <>
      <nav aria-label="Breadcrumb" className="text-[13px] text-ink-3">
        <Link to="/vessels">Vessels</Link> / {vessel.name}
      </nav>
      {isRetired && (
        <div role="status" className="rounded-xl border border-line bg-[#E2E8F0] px-4 py-3 text-[13px] text-[#334155]">
          <strong>This vessel is retired</strong> since {formatDayTime(vessel.decommissionedAt as string)}. It is no longer monitored; its history is kept.
        </div>
      )}
      <section className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="m-0 text-[28px] font-bold leading-tight">{vessel.name}</h1>
            {!isRetired && <StatusPill status={vessel.status} size="lg" />}
            {!isRetired && vessel.onBackup && <BackupBadge size="lg" />}
          </div>
          <div className="flex flex-wrap gap-x-[18px] gap-y-1 text-[13px] text-ink-2">
            <span>
              IMO <span className="font-mono text-ink">{vessel.imo}</span>
            </span>
            <span>{VESSEL_TYPE_LABEL[vessel.vesselType]}</span>
            <span>Flag: {vessel.flag}</span>
            <span>Home port: {vessel.homePort}</span>
            <span title={vessel.lastSeenAt ? utcTitle(vessel.lastSeenAt) : undefined}>
              Last seen <strong className="text-ink">{formatAgo(vessel.lastSeenAt, now)}</strong>
            </span>
          </div>
        </div>
        {canManage && !isRetired && (
          <div className="flex gap-2.5">
            <Link to={`/vessels/${vessel.id}/edit`} className="btn-secondary text-ink hover:text-ink">
              Edit vessel
            </Link>
            <button type="button" className="btn-danger" onClick={() => setRetiring(true)}>
              Retire vessel
            </button>
          </div>
        )}
      </section>
      <VesselTabs vessel={vessel} isAdmin={canManage} />
      <RetireVesselDialog vessel={isRetiring ? vessel : null} onClose={() => setRetiring(false)} />
    </>
  );
}

function VesselTabs({ vessel, isAdmin }: { vessel: VesselDetail; isAdmin: boolean }) {
  const tabClass = ({ isActive }: { isActive: boolean }) =>
    `-mb-px whitespace-nowrap border-b-2 px-4 py-3 text-sm no-underline ${isActive ? 'border-primary font-semibold text-primary' : 'border-transparent font-medium text-ink-2 hover:text-ink'}`;
  const base = `/vessels/${vessel.id}`;
  return (
    <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-line">
      <NavLink role="tab" end to={base} className={tabClass}>
        Overview
      </NavLink>
      <NavLink role="tab" to={`${base}/history`} className={tabClass}>
        History
      </NavLink>
      <NavLink role="tab" to={`${base}/alerts`} className={tabClass}>
        Alerts {vessel.activeAlertCount > 0 && <span className="text-ink-3">({vessel.activeAlertCount} active)</span>}
      </NavLink>
      <NavLink role="tab" to={`${base}/settings`} className={tabClass}>
        Settings {!isAdmin && <span className="text-ink-3">(view only)</span>}
      </NavLink>
    </div>
  );
}
