import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { MetricsPoint, MetricsResponse, MetricsSeries } from '@fleet/contracts';
import { providerName } from '../../../shared/format';
import { describeSlot, tickFormatFor, ticksFor, type TimeRange } from './historyRange';

export type ChartMetric = 'latency' | 'speed' | 'loss';
export type InternetChoice = 'main' | 'backup' | 'both';

interface LineDef {
  key: string;
  label: string;
  color: string;
  unit: string;
  peakWord: 'highest' | 'lowest';
  average: (point: MetricsPoint) => number | null;
  peak: (point: MetricsPoint) => number | null;
  seriesId: string;
}

interface LimitDef {
  value: number;
  label: string;
  color: string;
}

type ChartRow = Record<string, number | null>;

const COLORS = {
  PRIMARY: { main: '#1D5FBF', light: '#7FB0F0' },
  BACKUP: { main: '#0D9488', light: '#5EEAD4' },
};

const roleWord = (series: MetricsSeries) => (series.role === 'PRIMARY' ? 'Main' : 'Backup');

function linesFor(series: MetricsSeries, metric: ChartMetric): LineDef[] {
  const colors = COLORS[series.role];
  const base = { seriesId: series.linkId };
  if (metric === 'latency') {
    return [{ ...base, key: `${series.linkId}-lat`, label: `${roleWord(series)} internet (${providerName(series.provider)})`, color: colors.main, unit: 'ms', peakWord: 'highest', average: (p) => p.latencyAvg, peak: (p) => p.latencyMax }];
  }
  if (metric === 'loss') {
    return [{ ...base, key: `${series.linkId}-loss`, label: `${roleWord(series)} internet (${providerName(series.provider)})`, color: colors.main, unit: '%', peakWord: 'highest', average: (p) => p.lossAvg, peak: (p) => p.lossMax }];
  }
  return [
    { ...base, key: `${series.linkId}-down`, label: `${roleWord(series)} download`, color: colors.main, unit: 'Mbps', peakWord: 'lowest', average: (p) => p.downloadAvg, peak: (p) => p.downloadMin },
    { ...base, key: `${series.linkId}-up`, label: `${roleWord(series)} upload`, color: colors.light, unit: 'Mbps', peakWord: 'lowest', average: (p) => p.uploadAvg, peak: (p) => p.uploadMin },
  ];
}

function limitFor(series: MetricsSeries, metric: ChartMetric): LimitDef | null {
  const color = COLORS[series.role].main;
  const word = roleWord(series);
  if (metric === 'latency' && series.thresholds.latencyMaxMs != null) return { value: series.thresholds.latencyMaxMs, label: `${word} limit ${series.thresholds.latencyMaxMs} ms`, color };
  if (metric === 'loss' && series.thresholds.packetLossMaxPct != null) return { value: series.thresholds.packetLossMaxPct, label: `${word} limit ${series.thresholds.packetLossMaxPct}%`, color };
  if (metric === 'speed' && series.thresholds.downloadMinMbps != null) return { value: series.thresholds.downloadMinMbps, label: `${word} limit ${series.thresholds.downloadMinMbps} Mbps`, color };
  return null;
}

export function visibleSeries(data: MetricsResponse, choice: InternetChoice): MetricsSeries[] {
  if (choice === 'both') return data.series;
  return data.series.filter((series) => series.role === (choice === 'main' ? 'PRIMARY' : 'BACKUP'));
}

// Slots without a reading count as "no updates" only after this long; shorter holes
// (e.g. a link that reports every 2 minutes on a 1-minute chart) are bridged.
const MIN_GAP_SECONDS = 360;

/** Fills short runs of empty slots by drawing straight across them (they are never shown in the tooltip). */
function bridgeShortGaps(rows: ChartRow[], key: string, maxSlots: number): void {
  let lastIndex = -1;
  rows.forEach((row, index) => {
    if (row[key] == null) return;
    const holeSize = index - lastIndex - 1;
    if (lastIndex >= 0 && holeSize > 0 && holeSize <= maxSlots) {
      const start = rows[lastIndex][key] as number;
      const end = row[key] as number;
      for (let i = 1; i <= holeSize; i++) rows[lastIndex + i][key] = start + ((end - start) * i) / (holeSize + 1);
    }
    lastIndex = index;
  });
}

/** One row per time slot across the whole range, so long gaps (no updates) show as breaks in the line. */
function buildRows(data: MetricsResponse, lines: LineDef[], series: MetricsSeries[]): ChartRow[] {
  const from = new Date(data.from).getTime();
  const to = new Date(data.to).getTime();
  const step = data.bucketSeconds * 1000;
  const pointsBySeries = new Map(series.map((s) => [s.linkId, new Map(s.points.map((point) => [new Date(point.t).getTime(), point]))]));
  const rows: ChartRow[] = [];
  for (let t = from; t < to; t += step) {
    const row: ChartRow = { t };
    for (const line of lines) {
      const point = pointsBySeries.get(line.seriesId)?.get(t);
      row[line.key] = point ? line.average(point) : null;
      row[`${line.key}:peak`] = point ? line.peak(point) : null;
      row[`${line.key}:n`] = point ? point.readings : 0;
    }
    rows.push(row);
  }
  const maxSlots = Math.max(0, Math.floor(Math.max(MIN_GAP_SECONDS, data.bucketSeconds * 3) / data.bucketSeconds) - 1);
  for (const line of lines) bridgeShortGaps(rows, line.key, maxSlots);
  return rows;
}

const formatValue = (value: number, unit: string) => `${unit === 'ms' ? Math.round(value) : Number(value.toFixed(2))} ${unit}`.replace(' %', '%');

interface TooltipProps {
  active?: boolean;
  label?: number;
  payload?: { payload: ChartRow }[];
  lines: LineDef[];
  bucketSeconds: number;
}

/** "Tue 24 Nov 15:00–15:15 · average 455 ms · highest 690 ms" */
function SlotTooltip({ active, label, payload, lines, bucketSeconds }: TooltipProps) {
  const row = payload?.[0]?.payload;
  if (!active || !row || label == null) return null;
  const entries = lines.filter((line) => row[line.key] != null && (row[`${line.key}:n`] ?? 0) > 0);
  return (
    <div className="rounded-lg border border-line bg-white px-3 py-2 text-xs shadow-lg">
      <div className="mb-1 font-semibold">{describeSlot(label, bucketSeconds)}</div>
      {entries.length === 0 && <div className="text-ink-3">No updates in this slot</div>}
      {entries.map((line) => {
        const average = row[line.key] as number;
        const peak = row[`${line.key}:peak`];
        const readings = row[`${line.key}:n`] ?? 0;
        return (
          <div key={line.key} className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ background: line.color }} aria-hidden="true" />
            <span>
              {line.label} · {readings > 1 ? `average ${formatValue(average, line.unit)}` : formatValue(average, line.unit)}
              {readings > 1 && peak != null ? ` · ${line.peakWord} ${formatValue(peak, line.unit)}` : ''}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function ChartLegend({ lines, limits }: { lines: LineDef[]; limits: LimitDef[] }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-ink-2">
      {lines.map((line) => (
        <span key={line.key} className="inline-flex items-center gap-1.5">
          <span className="h-[3px] w-4 rounded" style={{ background: line.color }} aria-hidden="true" />
          {line.label}
        </span>
      ))}
      {limits.map((limit) => (
        <span key={limit.label} className="inline-flex items-center gap-1.5">
          <span className="w-4 border-t-2 border-dashed" style={{ borderColor: limit.color }} aria-hidden="true" />
          {limit.label}
        </span>
      ))}
    </div>
  );
}

/** One chart for the selected measurement; dashed lines are the quality-rule limits. */
export function HistoryChart({ data, metric, choice, range }: { data: MetricsResponse; metric: ChartMetric; choice: InternetChoice; range: TimeRange }) {
  const series = visibleSeries(data, choice);
  const lines = series.flatMap((s) => linesFor(s, metric));
  const limits = series.map((s) => limitFor(s, metric)).filter((limit): limit is LimitDef => limit !== null);
  const visibleLimits = metric === 'speed' ? limits.slice(0, 1) : limits;
  const rows = buildRows(data, lines, series);
  const hasData = rows.some((row) => lines.some((line) => row[line.key] != null));
  return (
    <div className="flex flex-col gap-3">
      <ChartLegend lines={lines} limits={visibleLimits} />
      {!hasData ? (
        <div className="flex h-[260px] items-center justify-center rounded-lg bg-page text-[13px] text-ink-3">No updates in this time range</div>
      ) : (
        <div className="h-[260px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="#EEF1F5" vertical={false} />
              <XAxis dataKey="t" type="number" scale="time" domain={[range.from.getTime(), range.to.getTime()]} ticks={ticksFor(range)} tickFormatter={tickFormatFor(range)} tick={{ fontSize: 11, fill: '#5B6B80' }} minTickGap={40} />
              <YAxis width={56} tick={{ fontSize: 11, fill: '#5B6B80' }} unit={metric === 'loss' ? '%' : ''} allowDecimals />
              <Tooltip content={<SlotTooltip lines={lines} bucketSeconds={data.bucketSeconds} />} />
              {visibleLimits.map((limit) => (
                <ReferenceLine key={limit.label} y={limit.value} stroke={limit.color} strokeDasharray="6 4" strokeOpacity={0.7} ifOverflow="extendDomain" />
              ))}
              {lines.map((line) => (
                <Line key={line.key} dataKey={line.key} name={line.label} stroke={line.color} strokeWidth={1.6} dot={false} isAnimationActive={false} connectNulls={false} />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
