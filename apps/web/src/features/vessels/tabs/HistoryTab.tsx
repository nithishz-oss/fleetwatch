import { useState } from 'react';
import { format } from 'date-fns';
import type { Cause, HistoryEvent, HistoryResponse, VesselDetail } from '@fleet/contracts';
import { formatDayTime, formatDuration, formatPercent, utcTitle } from '../../../shared/format';
import { useNow } from '../../../shared/hooks/useNow';
import { useUrlState } from '../../../shared/hooks/useUrlState';
import { Icon } from '../../../shared/ui/Icon';
import { Segmented } from '../../../shared/ui/Segmented';
import { ErrorCard, SkeletonRows } from '../../../shared/ui/States';
import { useVesselHistory, useVesselMetrics } from '../api';
import { CustomRangePicker } from './CustomRangePicker';
import { HistoryChart, type ChartMetric, type InternetChoice } from './HistoryChart';
import { resolveRange, type RangePreset, type TimeRange } from './historyRange';
import { StatusBar } from './StatusBar';

const URL_DEFAULTS = { range: '24h', from: '', to: '', internet: 'both', metric: 'latency' };
const EVENTS_PER_PAGE = 20;

const EVENT_DOT: Record<Cause, string> = {
  OFFLINE: 'bg-offline',
  FAILOVER: 'bg-primary',
  DEGRADED: 'bg-degraded',
  NONE: 'bg-online',
};

function RangeControls(props: {
  range: TimeRange;
  preset: RangePreset;
  internet: InternetChoice;
  onPreset: (preset: RangePreset) => void;
  onCustom: (from: Date, to: Date) => void;
  onInternet: (choice: InternetChoice) => void;
}) {
  const [isPickerOpen, setPickerOpen] = useState(false);
  const isCustom = props.preset === 'custom';
  const segmentClass = (selected: boolean) =>
    `min-h-[34px] rounded-md px-3 text-[13px] font-semibold ${selected ? 'bg-white text-ink shadow-sm' : 'text-ink-2 hover:text-ink'}`;
  return (
    <section className="flex flex-wrap items-center gap-3">
      <div role="group" aria-label="Time range" className="inline-flex flex-wrap gap-1 rounded-lg bg-[#EEF1F5] p-1">
        {(['24h', '7d', '30d'] as const).map((preset) => (
          <button
            key={preset}
            type="button"
            aria-pressed={props.preset === preset}
            className={segmentClass(props.preset === preset)}
            onClick={() => {
              setPickerOpen(false);
              props.onPreset(preset);
            }}
          >
            {{ '24h': 'Last 24 hours', '7d': 'Last 7 days', '30d': 'Last 30 days' }[preset]}
          </button>
        ))}
        <button type="button" aria-pressed={isCustom} aria-expanded={isPickerOpen} className={`${segmentClass(isCustom)} inline-flex items-center gap-1.5`} onClick={() => setPickerOpen(true)}>
          <Icon name="calendar" size={14} />
          Custom
        </button>
      </div>
      {isCustom && (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-soft py-1 pl-3 pr-1 text-[13px] font-semibold text-primary">
          {props.range.label}
          <button type="button" aria-label="Clear custom range" onClick={() => props.onPreset('24h')} className="inline-flex h-7 w-7 items-center justify-center rounded-full hover:bg-white">
            ✕
          </button>
        </span>
      )}
      <div className="ml-auto flex items-center gap-2 text-[13px] text-ink-2">
        <span className="hidden sm:inline">Which internet</span>
        <Segmented
          label="Which internet"
          value={props.internet}
          onChange={props.onInternet}
          options={[
            { value: 'main', label: 'Main' },
            { value: 'backup', label: 'Backup' },
            { value: 'both', label: 'Both' },
          ]}
        />
      </div>
      {isPickerOpen && (
        <CustomRangePicker
          initialFrom={props.range.from}
          initialTo={props.range.to}
          onCancel={() => setPickerOpen(false)}
          onApply={(from, to) => {
            setPickerOpen(false);
            props.onCustom(from, to);
          }}
        />
      )}
    </section>
  );
}

function SummaryCard({ title, value, note }: { title: string; value: string; note: string }) {
  return (
    <div className="card flex flex-col gap-1.5 px-5 py-[18px]">
      <span className="text-[13px] font-medium text-ink-3">{title}</span>
      <span className="font-mono text-[30px] font-bold leading-tight">{value}</span>
      <span className="text-xs text-ink-3">{note}</span>
    </div>
  );
}

function switchedNote(history: HistoryResponse): string {
  if (!history.lastSwitchedAt) return 'Main internet stayed on';
  const stillOnBackup = history.events.some((event) => event.kind === 'FAILOVER' && event.ongoing);
  return `${formatDayTime(history.lastSwitchedAt)}${stillOnBackup ? ', still on backup' : ''}`;
}

function SummaryCards({ history }: { history: HistoryResponse | undefined }) {
  if (!history) return <div className="grid grid-cols-[repeat(auto-fit,minmax(210px,1fr))] gap-4">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-[110px]" />)}</div>;
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(210px,1fr))] gap-4">
      <SummaryCard title="Had internet" value={formatPercent(history.hadInternetPct, 2)} note="Online or Degraded: the ship could connect" />
      <SummaryCard title="Good internet" value={formatPercent(history.goodInternetPct, 2)} note="Online: fast and stable" />
      <SummaryCard title="Times switched to backup" value={String(history.switchedToBackupCount)} note={switchedNote(history)} />
    </div>
  );
}

function EventRow({ event }: { event: HistoryEvent }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 border-b border-line-soft py-3 text-[13px] last:border-0">
      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${EVENT_DOT[event.kind]}`} aria-hidden="true" />
      <span className="w-[150px] shrink-0 font-mono text-ink-2" title={utcTitle(event.at)}>
        {formatDayTime(event.at)}
      </span>
      <span className="min-w-[200px] flex-1">{event.label}</span>
      <span className="font-mono font-semibold">
        {formatDuration(event.durationSeconds)}
        {event.ongoing && <span className="ml-1.5 font-sans font-semibold text-degraded-fg">· still going</span>}
      </span>
    </div>
  );
}

function WhatHappened({ history, label }: { history: HistoryResponse | undefined; label: string }) {
  const [shown, setShown] = useState(EVENTS_PER_PAGE);
  const events = history?.events ?? [];
  return (
    <section className="card flex flex-col p-5">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="m-0 text-base font-semibold">What happened</h2>
        <span className="text-[13px] text-ink-3">{label} · newest first</span>
      </div>
      {!history && <SkeletonRows rows={3} height="h-8" />}
      {history && events.length === 0 && <p className="m-0 py-3 text-[13px] text-ink-3">No problems in this time range.</p>}
      {events.slice(0, shown).map((event) => (
        <EventRow key={`${event.at}-${event.kind}`} event={event} />
      ))}
      {events.length > shown && (
        <button type="button" className="btn-secondary mt-3 h-9 self-start" onClick={() => setShown((count) => count + EVENTS_PER_PAGE)}>
          Show more
        </button>
      )}
      <p className="m-0 mt-3 text-xs text-ink-3">
        History is kept for 30 days.
        {history?.historyStartsAt && ` History starts ${format(new Date(history.historyStartsAt), 'EEE d MMM')}, when this vessel was added.`}
      </p>
    </section>
  );
}

function MeasurementCard(props: { vesselId: string; range: TimeRange; metric: ChartMetric; internet: InternetChoice; onMetric: (metric: ChartMetric) => void }) {
  const metrics = useVesselMetrics(props.vesselId, props.range.from.toISOString(), props.range.to.toISOString());
  return (
    <section className="card flex min-w-0 flex-col gap-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented
          role="tablist"
          label="Measurement"
          value={props.metric}
          onChange={props.onMetric}
          options={[
            { value: 'latency', label: 'Latency (delay)' },
            { value: 'speed', label: 'Speed' },
            { value: 'loss', label: 'Packet loss' },
          ]}
        />
        <span className="text-xs text-ink-3">Dashed line = the limit from the ship's quality rule</span>
      </div>
      {metrics.isPending && <div className="skeleton h-[280px]" />}
      {metrics.isError && !metrics.data && <ErrorCard title="Couldn't load the chart" onRetry={() => metrics.refetch()} compact />}
      {metrics.data && <HistoryChart data={metrics.data} metric={props.metric} choice={props.internet} range={props.range} />}
      <span className="text-xs text-ink-3">Hover any point to see its time and value.</span>
    </section>
  );
}

export function HistoryTab({ vessel }: { vessel: VesselDetail }) {
  const [values, update] = useUrlState(URL_DEFAULTS);
  const now = useNow(60_000);
  const preset = (['24h', '7d', '30d', 'custom'].includes(values.range) ? values.range : '24h') as RangePreset;
  const range = resolveRange(preset, values.from, values.to, now);
  const history = useVesselHistory(vessel.id, range.from.toISOString(), range.to.toISOString());
  const internet = values.internet as InternetChoice;
  return (
    <>
      <RangeControls
        range={range}
        preset={range.isPreset ? (preset === 'custom' ? '24h' : preset) : 'custom'}
        internet={internet}
        onPreset={(next) => update({ range: next, from: '', to: '' })}
        onCustom={(from, to) => update({ range: 'custom', from: from.toISOString(), to: to.toISOString() })}
        onInternet={(choice) => update({ internet: choice })}
      />
      {history.isError && !history.data ? (
        <div className="card">
          <ErrorCard title="Couldn't load this vessel's history" onRetry={() => history.refetch()} />
        </div>
      ) : (
        <SummaryCards history={history.data} />
      )}
      <section className="card flex flex-col gap-3 p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="m-0 text-base font-semibold">Status over time</h2>
          <span className="text-[13px] text-ink-3">{range.label}</span>
        </div>
        {history.data ? <StatusBar segments={history.data.segments} range={range} /> : <div className="skeleton h-14" />}
      </section>
      <MeasurementCard vesselId={vessel.id} range={range} metric={values.metric as ChartMetric} internet={internet} onMetric={(metric) => update({ metric })} />
      <WhatHappened key={range.label} history={history.data} label={range.label} />
    </>
  );
}
