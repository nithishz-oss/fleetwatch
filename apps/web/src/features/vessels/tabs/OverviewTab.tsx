import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Breach, LinkDetail, VesselDetail } from '@fleet/contracts';
import { describeBreach, describeQualityRule, formatDuration } from '@fleet/core';
import {
  formatAgo,
  formatClock,
  formatEvery,
  formatLatency,
  formatLoss,
  formatSpeed,
  formatTime,
  providerName,
  secondsSince,
  utcTitle,
} from '../../../shared/format';
import { useCan } from '../../../shared/hooks/useAuth';
import { useNow } from '../../../shared/hooks/useNow';
import { Icon } from '../../../shared/ui/Icon';
import { InfoTip } from '../../../shared/ui/InfoTip';
import { StatusPill } from '../../../shared/ui/StatusPill';
import { ALERT_TYPE_LABEL, INTERNET_TYPE_WORD, TIP, ruleSourceTag } from '../../../shared/wording';

const mainLink = (vessel: VesselDetail) => vessel.links.find((link) => link.role === 'PRIMARY');
const activeLink = (vessel: VesselDetail) => vessel.links.find((link) => link.isActiveLink);
const linkName = (link: LinkDetail) => providerName(link.provider);
const isSilent = (link: LinkDetail) => link.status === 'OFFLINE' || link.status === 'UNKNOWN';

function missedInARow(link: LinkDetail, now: number): number {
  if (!link.lastSeenAt) return 0;
  return Math.floor(secondsSince(link.lastSeenAt, now) / link.expectedReportIntervalSec);
}

function describeSilence(link: LinkDetail, now: number): string {
  if (!link.lastSeenAt) return `The ${link.role === 'PRIMARY' ? 'main' : 'backup'} internet (${linkName(link)}) has not sent any updates yet.`;
  return `The ${link.role === 'PRIMARY' ? 'main' : 'backup'} internet (${linkName(link)}) has sent no updates since ${formatTime(link.lastSeenAt)} (${missedInARow(link, now)} missed in a row).`;
}

function explainProblem(vessel: VesselDetail, now: number): { title: string; text: string } | null {
  const main = mainLink(vessel);
  const active = activeLink(vessel);
  if (vessel.cause === 'FAILOVER' && main && active) {
    return {
      title: 'Why is it Degraded? It switched to its backup internet',
      text: `${describeSilence(main, now)} The ship is now using its ${linkName(active)} backup: it still has internet, but it is slower and costs more.`,
    };
  }
  if (vessel.cause === 'DEGRADED' && main) {
    const rule = main.effectiveQualityRule.rule;
    const breaches = main.breaches.map(describeBreach).join(', ');
    const lasting = rule ? ` for at least ${formatDuration(rule.sustainSeconds)}` : '';
    return {
      title: 'Why is it Degraded? Its main internet is slow or unstable',
      text: `The main internet (${linkName(main)}) is connected, but its readings have broken its quality rule${lasting}${breaches ? `: ${breaches}` : ''}.`,
    };
  }
  if (vessel.status === 'OFFLINE') {
    const lastSeen = vessel.lastSeenAt ? ` since ${formatTime(vessel.lastSeenAt)}` : '';
    return { title: 'Why is it Offline? No internet is sending updates', text: `Neither the main nor the backup internet has sent an update${lastSeen}.` };
  }
  if (vessel.status === 'UNKNOWN') {
    return { title: 'No data yet', text: "This vessel hasn't sent any updates yet. Its status appears after the first few updates." };
  }
  return null;
}

function ProblemBanner({ vessel }: { vessel: VesselDetail }) {
  const now = useNow();
  const explanation = explainProblem(vessel, now);
  if (!explanation || vessel.decommissionedAt) return null;
  const alert = vessel.activeAlert;
  const isOffline = vessel.status === 'OFFLINE';
  const box = isOffline ? 'border-[#F3C4C4] bg-[#FEF2F2]' : 'border-[#F5D98B] bg-[#FFF8E6]';
  return (
    <section className={`flex flex-wrap items-center gap-3.5 rounded-xl border px-[18px] py-3.5 ${box}`}>
      <Icon name="alert" size={20} className={isOffline ? 'text-offline-text' : 'text-[#B45309]'} />
      <div className="flex flex-[1_1_400px] flex-col gap-0.5">
        <strong className={`text-sm ${isOffline ? 'text-offline-fg' : 'text-[#7A3A06]'}`}>{explanation.title}</strong>
        <span className={`text-[13px] ${isOffline ? 'text-offline-fg' : 'text-[#6B4A1E]'}`}>{explanation.text}</span>
      </div>
      {alert && (
        <Link to={`/alerts?alert=${alert.id}`} className="text-[13px] font-semibold">
          "{ALERT_TYPE_LABEL[alert.type]}" alert · {alert.acknowledgedBy ? `${alert.acknowledgedBy.name} is on it` : 'Nobody on it yet'} →
        </Link>
      )}
    </section>
  );
}

const breachedMetric = (breaches: Breach[], metric: Breach['metric']) => breaches.some((breach) => breach.metric === metric);

function Metric({ label, value, tip, isBad, isMuted }: { label: string; value: string; tip?: string; isBad?: boolean; isMuted?: boolean }) {
  const color = isMuted ? 'text-ink-4' : isBad ? 'text-offline-text' : 'text-ink';
  return (
    <div>
      <div className="text-xs text-ink-3">
        {label}
        {tip && <InfoTip text={tip} />}
      </div>
      <div className={`font-mono text-xl font-semibold ${color}`}>{value}</div>
    </div>
  );
}

function LinkNote({ link, now }: { link: LinkDetail; now: number }) {
  if (link.status === 'UNKNOWN') return <div className="rounded-lg bg-page px-3 py-2.5 text-[13px] text-ink-2">No updates received yet</div>;
  if (link.status === 'OFFLINE') {
    const since = link.lastSeenAt ? `No updates for ${formatDuration(secondsSince(link.lastSeenAt, now))} · last update ${formatClock(link.lastSeenAt)}` : 'No updates received';
    return <div className="rounded-lg bg-[#FEF2F2] px-3 py-2.5 text-[13px] text-offline-fg">{since}</div>;
  }
  if (link.breaches.length > 0) {
    const prefix = link.status === 'DEGRADED' ? 'Breaking its quality rule' : 'Latest reading breaks the rule (status changes only if it lasts)';
    return (
      <div className="rounded-lg bg-[#FFF8E6] px-3 py-2.5 text-[13px] text-degraded-fg">
        {prefix}: {link.breaches.map(describeBreach).join(', ')}
      </div>
    );
  }
  return <div className="rounded-lg bg-[#F0FDF4] px-3 py-2.5 text-[13px] text-online-fg">All readings are within its quality rule</div>;
}

function LinkFooter({ link, now }: { link: LinkDetail; now: number }) {
  const every = `Sends an update ${formatEvery(link.expectedReportIntervalSec)}`;
  const detail =
    link.status === 'OFFLINE' && link.statusSince
      ? `Offline since ${formatTime(link.statusSince)}`
      : `last update ${formatAgo(link.lastSeenAt, now)}`;
  return (
    <div className="text-xs text-ink-3" title={link.lastSeenAt ? utcTitle(link.lastSeenAt) : undefined}>
      {every} · {detail}
    </div>
  );
}

export function LinkCard({ link, onBackup }: { link: LinkDetail; onBackup: boolean }) {
  const now = useNow();
  const silent = isSilent(link);
  const label = link.role === 'PRIMARY' ? 'Main internet' : `Backup internet${link.isActiveLink && onBackup ? ' · in use' : ''}`;
  return (
    <section className="card flex flex-[1_1_420px] flex-col gap-4 p-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="text-xs font-semibold uppercase tracking-[0.06em] text-ink-3">{label}</div>
          <h2 className="m-0 mt-1 text-lg font-semibold">
            {linkName(link)} · {INTERNET_TYPE_WORD[link.technology]} internet
          </h2>
        </div>
        <StatusPill status={link.status} />
      </div>
      <div className="grid grid-cols-2 gap-3.5">
        <Metric label="Latency (delay)" tip={TIP.latency} value={silent ? '—' : formatLatency(link.latest.latencyMs)} isMuted={silent} isBad={breachedMetric(link.breaches, 'latency')} />
        <Metric label="Packet loss (data dropped)" tip={TIP.packetLoss} value={silent ? '—' : formatLoss(link.latest.packetLossPct)} isMuted={silent} isBad={breachedMetric(link.breaches, 'packetLoss')} />
        <Metric label="Download speed" value={silent ? '—' : `${formatSpeed(link.latest.downloadMbps)} Mbps`} isMuted={silent} isBad={breachedMetric(link.breaches, 'download')} />
        <Metric label="Upload speed" value={silent ? '—' : `${formatSpeed(link.latest.uploadMbps)} Mbps`} isMuted={silent} isBad={breachedMetric(link.breaches, 'upload')} />
      </div>
      <LinkNote link={link} now={now} />
      <LinkFooter link={link} now={now} />
    </section>
  );
}

function SourceTag({ text, isException }: { text: string; isException: boolean }) {
  const style = isException ? 'bg-backup-bg text-backup-fg' : 'bg-[#EEF2F7] text-[#334155]';
  return <span className={`inline-flex self-start rounded-full px-2.5 py-0.5 text-xs font-semibold ${style}`}>{text}</span>;
}

function linkLabel(link: LinkDetail) {
  return `${link.role === 'PRIMARY' ? 'Main internet' : 'Backup internet'} (${linkName(link)})`;
}

function RulesBlock({ title, changeTo, canChange, children }: { title: string; changeTo: string; canChange: boolean; children: ReactNode }) {
  return (
    <div className="flex flex-[1_1_400px] flex-col gap-3 rounded-[10px] border border-line-soft bg-[#F8FAFC] p-4 text-[13px] leading-normal">
      <div className="flex items-baseline justify-between gap-2.5">
        <strong className="text-sm">{title}</strong>
        {canChange && (
          <Link to={changeTo} className="text-[13px] font-semibold">
            Change
          </Link>
        )}
      </div>
      {children}
    </div>
  );
}

/** Read-only "Rules used for this ship", each tagged with where the rule comes from. */
export function RulesUsedSection({ vessel }: { vessel: VesselDetail }) {
  const canChange = useCan('administer');
  const missed = vessel.effectiveMissedUpdates;
  return (
    <section className="card flex flex-col gap-4 p-5">
      <div className="flex flex-col gap-1">
        <h2 className="m-0 text-base font-semibold">Rules used for this ship</h2>
        <span className="text-[13px] text-ink-3">Shown so anyone can see why this ship has its status. Only admins can change them.</span>
      </div>
      <div className="flex flex-wrap gap-4">
        <RulesBlock title="When is internet counted as poor (Degraded)?" changeTo="/admin/quality-rules" canChange={canChange}>
          {vessel.links.map((link) => {
            const rule = link.effectiveQualityRule.rule;
            const source = link.effectiveQualityRule.source;
            const tag = source === 'ASSIGNED' ? `set for this ship's ${link.role === 'PRIMARY' ? 'main' : 'backup'} internet only` : ruleSourceTag(source, link.technology);
            return (
              <div key={link.id} className="flex flex-col gap-1.5">
                <span>
                  <strong>{linkLabel(link)}:</strong> {rule ? describeQualityRule(rule) : 'no quality rule (never marked Degraded)'}
                </span>
                {rule && <SourceTag text={`Using: ${rule.name} · ${tag}`} isException={source === 'ASSIGNED'} />}
              </div>
            );
          })}
        </RulesBlock>
        <RulesBlock title="When is the ship counted as Offline?" changeTo={missed.source === 'VESSEL_OVERRIDE' ? `/vessels/${vessel.id}/edit` : '/admin/settings'} canChange={canChange}>
          {vessel.links.map((link) => (
            <span key={link.id}>
              <strong>{link.role === 'PRIMARY' ? 'Main internet' : 'Backup internet'}:</strong> after {formatDuration(link.offlineAfterSeconds)} with no updates (it sends one{' '}
              {formatEvery(link.expectedReportIntervalSec)})
            </span>
          ))}
          <SourceTag text={`Using: ${missed.value} missed updates · ${ruleSourceTag(missed.source)}`} isException={missed.source === 'VESSEL_OVERRIDE'} />
        </RulesBlock>
      </div>
      <p className="m-0 text-xs leading-relaxed text-ink-3">Status only changes after at least 3 updates in a row.</p>
    </section>
  );
}

export function OverviewTab({ vessel }: { vessel: VesselDetail }) {
  return (
    <>
      <ProblemBanner vessel={vessel} />
      {vessel.links.length === 0 ? (
        <div className="card p-6 text-sm text-ink-2">This vessel has no internet connections set up.</div>
      ) : (
        <div className="flex flex-wrap gap-4">
          {vessel.links.map((link) => (
            <LinkCard key={link.id} link={link} onBackup={vessel.onBackup} />
          ))}
        </div>
      )}
      <RulesUsedSection vessel={vessel} />
    </>
  );
}
