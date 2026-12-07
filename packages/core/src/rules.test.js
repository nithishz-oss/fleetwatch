import { describe, expect, it } from 'vitest';
import { planRecipients, ruleMatchesAlert } from './alertRuleMatching.js';
import { nextAlertState } from './alertLifecycle.js';
import { resolveMissedUpdates, resolveQualityRule } from './effectiveSettings.js';
import { describeAlertRule, describeQualityRule, formatDuration, previewQualityRule } from './describe.js';
import { buildAlertEmail, escapeHtml } from './emailContent.js';
import { backoffDelayMs } from './retry.js';

const baseRule = {
  enabled: true,
  events: ['OFFLINE'],
  scope: 'ALL',
  vesselIds: [],
  vesselTypes: [],
  recipients: ['ops@fleet.local'],
  minDurationMinutes: 0,
  notifyOnRecovery: false,
  reminderMinutes: 60,
};
const tug = { id: 'v1', vesselType: 'TUG' };

describe('ruleMatchesAlert', () => {
  it('matches enabled rules for the right event and ship', () => {
    expect(ruleMatchesAlert(baseRule, { type: 'OFFLINE' }, tug)).toBe(true);
    expect(ruleMatchesAlert({ ...baseRule, enabled: false }, { type: 'OFFLINE' }, tug)).toBe(false);
    expect(ruleMatchesAlert(baseRule, { type: 'DEGRADED' }, tug)).toBe(false);
  });

  it('filters by ship type and by chosen ships', () => {
    expect(
      ruleMatchesAlert({ ...baseRule, scope: 'VESSEL_TYPES', vesselTypes: ['TUG'] }, { type: 'OFFLINE' }, tug),
    ).toBe(true);
    expect(
      ruleMatchesAlert({ ...baseRule, scope: 'VESSEL_TYPES', vesselTypes: ['FERRY'] }, { type: 'OFFLINE' }, tug),
    ).toBe(false);
    expect(ruleMatchesAlert({ ...baseRule, scope: 'VESSELS', vesselIds: ['v1'] }, { type: 'OFFLINE' }, tug)).toBe(true);
    expect(ruleMatchesAlert({ ...baseRule, scope: 'VESSELS', vesselIds: ['v2'] }, { type: 'OFFLINE' }, tug)).toBe(
      false,
    );
  });
});

describe('planRecipients', () => {
  it('sends one email per address, using the shortest wait', () => {
    const slow = { ...baseRule, minDurationMinutes: 15, recipients: ['a@x.io', 'b@x.io'] };
    const fast = { ...baseRule, minDurationMinutes: 0, recipients: ['a@x.io'] };
    const plan = planRecipients([slow, fast]);
    expect(plan).toHaveLength(2);
    expect(plan.find((p) => p.recipient === 'a@x.io')?.rule).toBe(fast);
  });
});

describe('nextAlertState', () => {
  it('allows open → acknowledged → resolved', () => {
    expect(nextAlertState('OPEN', 'ACKNOWLEDGE')).toBe('ACKNOWLEDGED');
    expect(nextAlertState('ACKNOWLEDGED', 'RESOLVE')).toBe('RESOLVED');
    expect(nextAlertState('OPEN', 'RESOLVE')).toBe('RESOLVED');
  });

  it('refuses invalid transitions', () => {
    expect(() => nextAlertState('RESOLVED', 'ACKNOWLEDGE')).toThrow();
    expect(() => nextAlertState('ACKNOWLEDGED', 'ACKNOWLEDGE')).toThrow();
  });
});

describe('resolvers', () => {
  it('ship override wins over the global missed-updates setting', () => {
    expect(resolveMissedUpdates({ missedReportsOverride: 2 }, { missedReportsDefault: 4 })).toEqual({
      value: 2,
      source: 'VESSEL_OVERRIDE',
    });
    expect(resolveMissedUpdates({ missedReportsOverride: null }, { missedReportsDefault: 4 })).toEqual({
      value: 4,
      source: 'GLOBAL_DEFAULT',
    });
  });

  it('assigned quality rule wins over the technology default', () => {
    const rules = [
      { id: 'std', defaultForTechnology: 'LEO' },
      { id: 'small', defaultForTechnology: null },
    ];
    expect(resolveQualityRule({ healthProfileId: 'small', technology: 'LEO' }, rules)).toEqual({
      value: rules[1],
      source: 'ASSIGNED',
    });
    expect(resolveQualityRule({ healthProfileId: null, technology: 'LEO' }, rules)).toEqual({
      value: rules[0],
      source: 'TECHNOLOGY_DEFAULT',
    });
  });
});

describe('plain-English descriptions', () => {
  const rule = {
    latencyMaxMs: 150,
    packetLossMaxPct: 2,
    downloadMinMbps: null,
    uploadMinMbps: null,
    matchMode: 'ANY',
    sustainSeconds: 120,
    recoverySeconds: 120,
  };

  it('describes quality rules', () => {
    expect(describeQualityRule(rule)).toBe('delay over 150 ms, or packet loss over 2%, for 2 min');
    expect(previewQualityRule({ ...rule, matchMode: 'ALL' })).toContain('delay over 150 ms AND packet loss over 2%');
  });

  it('describes alert rules as a sentence', () => {
    expect(describeAlertRule({ ...baseRule, recipients: ['ops-desk@fleet.local'] })).toBe(
      'Email ops-desk@fleet.local as soon as any ship goes Offline. Remind every hour until someone is on it.',
    );
  });

  it('formats durations', () => {
    expect(formatDuration(45)).toBe('45s');
    expect(formatDuration(120)).toBe('2 min');
    expect(formatDuration(5400)).toBe('1h 30m');
  });
});

describe('emails', () => {
  it('escapes vessel names and uses the subject format', () => {
    const email = buildAlertEmail({
      kind: 'OPENED',
      appBaseUrl: 'http://localhost:8080',
      alert: {
        id: 'a1',
        type: 'OFFLINE',
        severity: 'CRITICAL',
        summary: 'Offline',
        openedAt: new Date(),
        resolvedAt: null,
      },
      vessel: { id: 'v1', name: 'MV <Ocean> Pearl', imo: '9612408' },
      activeLinkLabel: null,
      latest: null,
    });
    expect(email.subject).toBe('[CRITICAL] MV <Ocean> Pearl is OFFLINE');
    expect(email.html).toContain('MV &lt;Ocean&gt; Pearl');
    expect(escapeHtml('"&\'')).toBe('&quot;&amp;&#39;');
  });

  it('backs off 1, 2, 4, 8 minutes', () => {
    expect([1, 2, 3, 4].map((attempt) => backoffDelayMs(attempt) / 60_000)).toEqual([1, 2, 4, 8]);
  });
});
