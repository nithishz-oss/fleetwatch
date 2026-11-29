import type { AlertType, LatestMetrics, NotificationKind, Severity } from '@fleet/contracts';
import { ALERT_TYPE_LABEL } from '@fleet/contracts';
import { formatDuration } from './describe';

export interface EmailMessage {
  subject: string;
  text: string;
  html: string;
}

export interface AlertEmailInput {
  kind: Exclude<NotificationKind, 'TEST' | 'NOTICE'>;
  appBaseUrl: string;
  alert: { id: string; type: AlertType; severity: Severity; summary: string; openedAt: Date; resolvedAt: Date | null };
  vessel: { id: string; name: string; imo: string };
  activeLinkLabel: string | null;
  latest: LatestMetrics | null;
}

/** Escapes text before it goes into an HTML email. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const STATUS_WORD: Record<AlertType, string> = {
  OFFLINE: 'is OFFLINE',
  FAILOVER: 'switched to backup internet',
  DEGRADED: 'has slow or unstable internet (Degraded)',
};

function buildSubject(input: AlertEmailInput): string {
  const name = input.vessel.name;
  if (input.kind === 'RESOLVED') {
    const lastedSeconds = ((input.alert.resolvedAt ?? new Date()).getTime() - input.alert.openedAt.getTime()) / 1000;
    return `[RESOLVED] ${name} recovered after ${formatDuration(lastedSeconds)}`;
  }
  const prefix = input.kind === 'REMINDER' ? `[REMINDER][${input.alert.severity}]` : `[${input.alert.severity}]`;
  return `${prefix} ${name} ${STATUS_WORD[input.alert.type]}`;
}

function formatLatest(latest: LatestMetrics | null): string {
  if (!latest || latest.latencyMs == null) return 'No recent readings';
  return `delay ${Math.round(latest.latencyMs)} ms · download ${latest.downloadMbps} Mbps · upload ${latest.uploadMbps} Mbps · packet loss ${latest.packetLossPct}%`;
}

function buildLines(input: AlertEmailInput): [string, string][] {
  return [
    ['Vessel', `${input.vessel.name} (IMO ${input.vessel.imo})`],
    ['Problem', input.kind === 'RESOLVED' ? 'Back to normal' : `${ALERT_TYPE_LABEL[input.alert.type]} — ${input.alert.summary}`],
    ['Started', input.alert.openedAt.toISOString().replace('T', ' ').slice(0, 16) + ' UTC'],
    ['Internet in use', input.activeLinkLabel ?? 'None'],
    ['Last readings', formatLatest(input.latest)],
  ];
}

/** Subject + plain text + simple HTML for an alert email. Links only point at the app; no tokens. */
export function buildAlertEmail(input: AlertEmailInput): EmailMessage {
  const alertUrl = `${input.appBaseUrl}/alerts?alert=${input.alert.id}`;
  const vesselUrl = `${input.appBaseUrl}/vessels/${input.vessel.id}`;
  const lines = buildLines(input);
  const text = [
    ...lines.map(([label, value]) => `${label}: ${value}`),
    '',
    `Open this alert: ${alertUrl}`,
    `View vessel: ${vesselUrl}`,
    '',
    'You get this email because of an alert rule in FleetWatch. You will be asked to sign in.',
  ].join('\n');
  const rows = lines
    .map(([label, value]) => `<tr><td style="padding:4px 12px 4px 0;color:#5B6B80">${escapeHtml(label)}</td><td>${escapeHtml(value)}</td></tr>`)
    .join('');
  const html =
    `<div style="font-family:Arial,sans-serif;font-size:14px;color:#0F1B2D">` +
    `<h2 style="margin:0 0 12px">${escapeHtml(buildSubject(input))}</h2>` +
    `<table>${rows}</table>` +
    `<p><a href="${escapeHtml(alertUrl)}">Open this alert</a> · <a href="${escapeHtml(vesselUrl)}">View vessel</a></p>` +
    `<p style="color:#5B6B80;font-size:12px">You get this email because of an alert rule in FleetWatch. You will be asked to sign in.</p></div>`;
  return { subject: buildSubject(input), text, html };
}

/** Test email for an alert rule. Rule names are never put in emails (user-entered text). */
export function buildTestEmail(appBaseUrl: string): EmailMessage {
  const text = `This is a test email from FleetWatch. If you can read this, alert emails will reach you.\n\nAlert rules: ${appBaseUrl}/alert-rules`;
  return {
    subject: '[TEST] FleetWatch alert emails work',
    text,
    html: `<p>This is a test email from FleetWatch. If you can read this, alert emails will reach you.</p><p><a href="${escapeHtml(appBaseUrl)}/alert-rules">Alert rules</a></p>`,
  };
}

/** Sent once when an address hits the hourly email cap. */
export function buildTooManyEmailsNotice(appBaseUrl: string): EmailMessage {
  const text = `You're getting a lot of alerts — open the Alerts page for the full list: ${appBaseUrl}/alerts`;
  return {
    subject: "[NOTICE] You're getting a lot of FleetWatch alerts",
    text,
    html: `<p>You're getting a lot of alerts — open the <a href="${escapeHtml(appBaseUrl)}/alerts">Alerts page</a> for the full list.</p>`,
  };
}
