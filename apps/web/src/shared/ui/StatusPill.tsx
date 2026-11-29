import type { Severity, Status } from '@fleet/contracts';
import { STATUS_LABEL } from '../wording';

const STATUS_STYLE: Record<Status, { pill: string; dot: string }> = {
  ONLINE: { pill: 'bg-online-bg text-online-fg', dot: 'bg-online' },
  DEGRADED: { pill: 'bg-degraded-bg text-degraded-fg', dot: 'bg-degraded' },
  OFFLINE: { pill: 'bg-offline-bg text-offline-fg', dot: 'bg-offline' },
  UNKNOWN: { pill: 'bg-[#E2E8F0] text-[#334155]', dot: 'bg-[#64748B]' },
};

export const statusDotClass = (status: Status) => STATUS_STYLE[status].dot;

export function StatusPill({ status, size = 'sm' }: { status: Status; size?: 'sm' | 'lg' }) {
  const sizing = size === 'lg' ? 'px-3.5 py-1 text-sm' : '';
  return (
    <span className={`pill ${STATUS_STYLE[status].pill} ${sizing}`}>
      <span className={`h-[7px] w-[7px] rounded-full ${STATUS_STYLE[status].dot}`} aria-hidden="true" />
      {STATUS_LABEL[status]}
    </span>
  );
}

export function SeverityPill({ severity, label }: { severity: Severity; label?: string }) {
  const style = severity === 'CRITICAL' ? 'bg-offline-bg text-offline-fg' : 'bg-degraded-bg text-degraded-fg';
  return <span className={`pill min-w-[64px] justify-center ${style}`}>{label ?? (severity === 'CRITICAL' ? 'Critical' : 'Warning')}</span>;
}

export function BackupBadge({ size = 'sm' }: { size?: 'sm' | 'lg' }) {
  return <span className={`pill bg-backup-bg text-backup-fg ${size === 'lg' ? 'px-3 py-1 text-[13px]' : ''}`}>Using backup</span>;
}

export function StatusDot({ status }: { status: Status }) {
  return <span className={`inline-block h-2 w-2 shrink-0 rounded-full ${STATUS_STYLE[status].dot}`} aria-hidden="true" />;
}
