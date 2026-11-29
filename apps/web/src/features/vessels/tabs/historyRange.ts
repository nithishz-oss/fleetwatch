import { format, isSameDay } from 'date-fns';
import { LIMITS } from '@fleet/contracts';

export type RangePreset = '24h' | '7d' | '30d' | 'custom';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const PRESET_LABEL: Record<Exclude<RangePreset, 'custom'>, string> = {
  '24h': 'Last 24 hours',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
};

const PRESET_LENGTH_MS: Record<Exclude<RangePreset, 'custom'>, number> = {
  '24h': DAY,
  '7d': 7 * DAY,
  // One minute short of 30 days so the request is always inside the kept history.
  '30d': 30 * DAY - MINUTE,
};

export interface TimeRange {
  from: Date;
  to: Date;
  label: string;
  isPreset: boolean;
}

/** Turns the URL state into a concrete from/to. `now` is rounded to the minute so queries stay stable. */
export function resolveRange(preset: RangePreset, customFrom: string, customTo: string, now: number): TimeRange {
  const to = new Date(Math.floor(now / MINUTE) * MINUTE);
  if (preset === 'custom' && customFrom && customTo) {
    const from = new Date(customFrom);
    const end = new Date(customTo);
    if (!Number.isNaN(from.getTime()) && !Number.isNaN(end.getTime())) return { from, to: end, label: describeCustomRange(from, end), isPreset: false };
  }
  const key = preset === 'custom' ? '24h' : preset;
  return { from: new Date(to.getTime() - PRESET_LENGTH_MS[key]), to, label: PRESET_LABEL[key], isPreset: true };
}

/** "Tue 24 Nov, 14:00 – 18:00" or "Tue 24 Nov 14:00 – Wed 25 Nov 18:00". */
export function describeCustomRange(from: Date, to: Date): string {
  if (isSameDay(from, to)) return `${format(from, 'EEE d MMM')}, ${format(from, 'HH:mm')} – ${format(to, 'HH:mm')}`;
  return `${format(from, 'EEE d MMM HH:mm')} – ${format(to, 'EEE d MMM HH:mm')}`;
}

/** Plain-English problem with a custom range, or null when it is fine. */
export function checkCustomRange(from: Date, to: Date, now: number): string | null {
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return 'Pick a start and an end date and time.';
  if (to <= from) return 'Pick an end time after the start time.';
  if (to.getTime() > now + MINUTE) return 'The end time cannot be in the future.';
  if (from.getTime() < now - LIMITS.historyDays * DAY) return `History is kept for ${LIMITS.historyDays} days. Pick a later start time.`;
  if (to.getTime() - from.getTime() > LIMITS.historyDays * DAY) return 'Choose a range of 30 days or less.';
  if (to.getTime() - from.getTime() < LIMITS.historyMinRangeMinutes * MINUTE) return 'Choose a range of at least 15 minutes.';
  return null;
}

/** Evenly spaced axis labels; ranges ending now end with "Now". */
export function axisLabels(range: TimeRange, count = 5): string[] {
  const span = range.to.getTime() - range.from.getTime();
  const pattern = span <= DAY ? 'HH:mm' : span <= 8 * DAY ? 'EEE d' : 'd MMM';
  return Array.from({ length: count }, (_, index) => {
    if (index === count - 1 && range.isPreset) return 'Now';
    return format(new Date(range.from.getTime() + (span * index) / (count - 1)), pattern);
  });
}

/** Tick format for the chart's time axis. */
export function tickFormatFor(range: TimeRange): (value: number) => string {
  const span = range.to.getTime() - range.from.getTime();
  const pattern = span <= DAY ? 'HH:mm' : span <= 8 * DAY ? 'EEE d' : 'd MMM';
  return (value) => format(new Date(value), pattern);
}

/** Tick positions: local midnights for multi-day ranges (one label per day), otherwise let the chart choose. */
export function ticksFor(range: TimeRange): number[] | undefined {
  const span = range.to.getTime() - range.from.getTime();
  if (span <= DAY) return undefined;
  const stepDays = span <= 8 * DAY ? 1 : 7;
  const ticks: number[] = [];
  const day = new Date(range.from);
  day.setHours(0, 0, 0, 0);
  day.setDate(day.getDate() + 1);
  for (; day.getTime() < range.to.getTime(); day.setDate(day.getDate() + stepDays)) ticks.push(day.getTime());
  return ticks;
}

/** "Tue 24 Nov 15:00–15:15" for one chart point. */
export function describeSlot(start: number, bucketSeconds: number): string {
  const end = start + bucketSeconds * 1000;
  const startText = format(new Date(start), bucketSeconds < 60 ? 'EEE d MMM HH:mm:ss' : 'EEE d MMM HH:mm');
  return `${startText}–${format(new Date(end), bucketSeconds < 60 ? 'HH:mm:ss' : 'HH:mm')}`;
}

/** Value for a `datetime-local` input from a Date (local time). */
export const toLocalInput = (date: Date) => format(date, "yyyy-MM-dd'T'HH:mm");
