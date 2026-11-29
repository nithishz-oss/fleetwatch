import type { HistorySegment, Status } from '@fleet/contracts';
import { formatDayTime, formatDuration } from '../../../shared/format';
import { STATUS_LABEL } from '../../../shared/wording';
import { axisLabels, type TimeRange } from './historyRange';

const SEGMENT_COLOR: Record<Status, string> = {
  ONLINE: 'bg-[#22A55B]',
  DEGRADED: 'bg-[#F59E0B]',
  OFFLINE: 'bg-[#DC2626]',
  UNKNOWN: 'bg-[#CBD5E1]',
};

const durationSeconds = (segment: HistorySegment) => (new Date(segment.to).getTime() - new Date(segment.from).getTime()) / 1000;

/** Green / amber / red bar of the vessel's status across the selected range. */
export function StatusBar({ segments, range }: { segments: HistorySegment[]; range: TimeRange }) {
  const total = Math.max(1, (range.to.getTime() - range.from.getTime()) / 1000);
  const startGap = segments.length ? (new Date(segments[0].from).getTime() - range.from.getTime()) / 1000 : total;
  const problems = segments.filter((segment) => segment.status !== 'ONLINE').length;
  return (
    <div className="flex flex-col gap-2">
      <div
        role="img"
        aria-label={`Status over ${range.label.toLowerCase()}: ${problems === 0 ? 'online the whole time' : `${problems} periods with problems`}`}
        className="flex h-8 w-full overflow-hidden rounded-md bg-[#EEF1F5]"
      >
        {startGap > 0 && <div style={{ flexGrow: startGap }} className="bg-[#EEF1F5]" />}
        {segments.map((segment) => (
          <div
            key={segment.from}
            title={`${STATUS_LABEL[segment.status]} · ${formatDayTime(segment.from)} · ${formatDuration(durationSeconds(segment))}`}
            style={{ flexGrow: durationSeconds(segment), minWidth: segment.status === 'ONLINE' ? 0 : 3 }}
            className={SEGMENT_COLOR[segment.status]}
          />
        ))}
      </div>
      <div className="flex justify-between font-mono text-[11px] text-ink-3">
        {axisLabels(range).map((label, index) => (
          <span key={`${label}-${index}`}>{label}</span>
        ))}
      </div>
      <div className="flex flex-wrap gap-4 text-xs text-ink-2">
        <Legend className="bg-[#22A55B]" label="Online" />
        <Legend className="bg-[#F59E0B]" label="Degraded (slow or unstable)" />
        <Legend className="bg-[#DC2626]" label="Offline" />
      </div>
    </div>
  );
}

function Legend({ className, label }: { className: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`h-2.5 w-2.5 rounded-sm ${className}`} aria-hidden="true" />
      {label}
    </span>
  );
}
