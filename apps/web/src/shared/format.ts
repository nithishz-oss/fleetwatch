import { format, isToday, isYesterday } from 'date-fns';
import { formatDuration } from '@fleet/core';
import { PROVIDER_LABEL, type LatestMetrics, type Provider } from '@fleet/contracts';

export { formatDuration };

const toDate = (value: string | Date) => (typeof value === 'string' ? new Date(value) : value);

/** "10:42:15" in the viewer's local time. */
export const formatClock = (value: string | Date) => format(toDate(value), 'HH:mm:ss');

/** "10:42" local. */
export const formatTime = (value: string | Date) => format(toDate(value), 'HH:mm');

/** "Today 10:19", "Yesterday 18:40", "Tue 24 Nov 15:00". */
export function formatDayTime(value: string | Date): string {
  const date = toDate(value);
  if (isToday(date)) return `Today ${format(date, 'HH:mm')}`;
  if (isYesterday(date)) return `Yesterday ${format(date, 'HH:mm')}`;
  return format(date, 'EEE d MMM HH:mm');
}

/** Full UTC time for hover tooltips. */
export const utcTitle = (value: string | Date) => `${toDate(value).toISOString().replace('T', ' ').slice(0, 19)} UTC`;

/** "12s ago", "14 min ago", "2h 5m ago". */
export function formatAgo(value: string | Date | null, now = Date.now()): string {
  if (!value) return 'Never';
  const seconds = Math.max(0, (now - toDate(value).getTime()) / 1000);
  return `${formatDuration(seconds)} ago`;
}

/** Seconds between a time and now (for live durations). */
export const secondsSince = (value: string | Date, now = Date.now()) => Math.max(0, (now - toDate(value).getTime()) / 1000);

const trim = (value: number, digits = 1) => Number(value.toFixed(digits)).toString();

/** Speeds: 168 · 9.4 · 0.32 — fewer decimals for bigger numbers. */
export function formatSpeed(value: number | null): string {
  if (value == null) return '—';
  if (value >= 100) return trim(value, 0);
  if (value >= 1) return trim(value, 1);
  return trim(value, 2);
}

export const formatLatency = (value: number | null) => (value == null ? '—' : `${Math.round(value)} ms`);
export const formatLoss = (value: number | null) => (value == null ? '—' : `${trim(value, 1)}%`);
export const formatPercent = (value: number | null, digits = 1) => (value == null ? '—' : `${trim(value, digits)}%`);

export function formatSpeedPair(latest: Pick<LatestMetrics, 'downloadMbps' | 'uploadMbps'>): string {
  if (latest.downloadMbps == null) return '—';
  return `${formatSpeed(latest.downloadMbps)} / ${formatSpeed(latest.uploadMbps)} Mbps`;
}

export const providerName = (provider: Provider) => PROVIDER_LABEL[provider];

/** "every 30 seconds", "every minute", "every 2 minutes". */
export function formatEvery(seconds: number): string {
  if (seconds < 60) return `every ${seconds} seconds`;
  if (seconds === 60) return 'every minute';
  return `every ${Math.round(seconds / 60)} minutes`;
}

/** The viewer's time zone shown in the header, e.g. "IST (UTC+5:30)". */
export function localZoneLabel(): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZoneName: 'short' }).formatToParts(new Date());
  const short = parts.find((part) => part.type === 'timeZoneName')?.value ?? 'local time';
  const offsetMinutes = -new Date().getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const hours = Math.floor(Math.abs(offsetMinutes) / 60);
  const minutes = Math.abs(offsetMinutes) % 60;
  const offset = `UTC${sign}${hours}${minutes ? `:${String(minutes).padStart(2, '0')}` : ''}`;
  return short.startsWith('GMT') || short.startsWith('UTC') ? offset : `${short} (${offset})`;
}
