import { Link } from 'react-router-dom';
import type { DashboardSummary } from '@fleet/contracts';
import { formatDuration } from '../../shared/format';

interface CardProps {
  to: string;
  title: string;
  value: number | undefined;
  note: string;
  dot?: string;
  titleClass?: string;
  noteClass?: string;
}

function StatusCard({ to, title, value, note, dot, titleClass = 'text-ink-3 font-medium', noteClass = 'text-ink-3' }: CardProps) {
  return (
    <Link to={to} className="card flex flex-col gap-1.5 px-5 py-[18px] text-ink no-underline hover:border-primary hover:text-ink">
      <span className={`flex items-center gap-2 text-[13px] ${titleClass}`}>
        {dot && <span className={`h-[9px] w-[9px] rounded-full ${dot}`} aria-hidden="true" />}
        {title}
      </span>
      <span className="text-[34px] font-bold leading-tight">{value ?? '–'}</span>
      <span className={`text-xs ${noteClass}`}>{note}</span>
    </Link>
  );
}

const percentOf = (part: number, total: number) => (total ? `${Math.round((part / total) * 100)}% of fleet` : '');

/** Total / Online / Degraded / Offline — each opens the Vessels page filtered. */
export function StatusCards({ summary }: { summary: DashboardSummary | undefined }) {
  const total = summary?.total ?? 0;
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
      <StatusCard to="/vessels" title="Total vessels" value={summary?.total} note={summary?.retired ? `${summary.retired} retired vessel${summary.retired > 1 ? 's' : ''} not counted` : 'All monitored vessels'} />
      <StatusCard
        to="/vessels?status=ONLINE"
        title="Online"
        value={summary?.online}
        note={summary ? percentOf(summary.online, total) : ''}
        dot="bg-online"
        titleClass="text-online-fg font-semibold"
      />
      <StatusCard
        to="/vessels?status=DEGRADED"
        title="Degraded"
        value={summary?.degraded}
        note={summary ? `Slow or unstable · ${summary.onBackup} using backup` : ''}
        dot="bg-degraded"
        titleClass="text-degraded-fg font-semibold"
        noteClass="text-degraded-fg font-medium"
      />
      <StatusCard
        to="/vessels?status=OFFLINE"
        title="Offline"
        value={summary?.offline}
        note={summary?.longestOfflineSeconds ? `Longest: ${formatDuration(summary.longestOfflineSeconds)}` : 'No vessel is offline'}
        dot="bg-offline"
        titleClass="text-offline-fg font-semibold"
      />
    </div>
  );
}
