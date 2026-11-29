import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { VesselDetail } from '@fleet/contracts';
import { describeQualityRule, formatDuration } from '@fleet/core';
import { formatEvery, providerName } from '../../../shared/format';
import { useCan } from '../../../shared/hooks/useAuth';
import { INTERNET_TYPE_OPTION, ruleSourceTag } from '../../../shared/wording';

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap justify-between gap-2 border-b border-line-soft py-3 text-[13px] last:border-0">
      <span className="text-ink-2">{label}</span>
      <span className="text-right font-medium">{children}</span>
    </div>
  );
}

/** Read-only summary of this ship's settings; admins get an Edit button. */
export function SettingsTab({ vessel }: { vessel: VesselDetail }) {
  const canManage = useCan('manageVessels');
  const missed = vessel.effectiveMissedUpdates;
  return (
    <div className="flex flex-wrap gap-4">
      <section className="card flex flex-[1_1_380px] flex-col p-5">
        <div className="mb-2 flex items-center justify-between gap-3">
          <h2 className="m-0 text-base font-semibold">This ship</h2>
          {canManage && !vessel.decommissionedAt && (
            <Link to={`/vessels/${vessel.id}/edit`} className="btn-secondary h-9 text-ink hover:text-ink">
              Edit vessel
            </Link>
          )}
        </div>
        <Row label="Mark offline after">
          {missed.value} missed updates <span className="text-ink-3">· {ruleSourceTag(missed.source)}</span>
        </Row>
        <Row label="Internet connections">{vessel.links.length}</Row>
        <Row label="Added">{new Date(vessel.createdAt).toLocaleDateString()}</Row>
      </section>
      {vessel.links.map((link) => {
        const rule = link.effectiveQualityRule.rule;
        return (
          <section key={link.id} className="card flex flex-[1_1_380px] flex-col p-5">
            <h2 className="m-0 mb-2 text-base font-semibold">
              {link.role === 'PRIMARY' ? 'Main internet' : 'Backup internet'} · {providerName(link.provider)}
            </h2>
            <Row label="Internet type">{INTERNET_TYPE_OPTION[link.technology]}</Row>
            <Row label="Sends an update">{formatEvery(link.expectedReportIntervalSec)}</Row>
            <Row label="Marked offline after">{formatDuration(link.offlineAfterSeconds)} with no updates</Row>
            <Row label="Quality rule">{rule ? rule.name : 'None'}</Row>
            {rule && <p className="m-0 pt-2 text-xs text-ink-3">Degraded when {describeQualityRule(rule)}</p>}
          </section>
        );
      })}
    </div>
  );
}
