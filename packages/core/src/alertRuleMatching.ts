import type { AlertType, RuleScope, VesselType } from '@fleet/contracts';

export interface MatchableRule {
  enabled: boolean;
  events: AlertType[];
  scope: RuleScope;
  vesselIds: string[];
  vesselTypes: VesselType[];
}

export const isEnabled = (rule: MatchableRule) => rule.enabled;

export const eventMatches = (rule: MatchableRule, alert: { type: AlertType }) => rule.events.includes(alert.type);

/** True when the rule covers this ship (all ships, its type, or picked by name). */
export function shipMatches(rule: MatchableRule, vessel: { id: string; vesselType: VesselType }): boolean {
  if (rule.scope === 'ALL') return true;
  if (rule.scope === 'VESSELS') return rule.vesselIds.includes(vessel.id);
  return rule.vesselTypes.includes(vessel.vesselType);
}

/** True when this alert rule should email about this alert. */
export function ruleMatchesAlert(
  rule: MatchableRule,
  alert: { type: AlertType },
  vessel: { id: string; vesselType: VesselType },
): boolean {
  return isEnabled(rule) && eventMatches(rule, alert) && shipMatches(rule, vessel);
}

export interface PlannedEmail<Rule> {
  recipient: string;
  rule: Rule;
}

/**
 * One email per address per alert event, even when several rules name the same address.
 * The rule with the shortest wait wins so nobody is told later than any rule promises.
 */
export function planRecipients<Rule extends MatchableRule & { recipients: string[]; minDurationMinutes: number }>(
  matchingRules: Rule[],
): PlannedEmail<Rule>[] {
  const byRecipient = new Map<string, Rule>();
  for (const rule of matchingRules) {
    for (const recipient of rule.recipients) {
      const current = byRecipient.get(recipient);
      if (!current || rule.minDurationMinutes < current.minDurationMinutes) byRecipient.set(recipient, rule);
    }
  }
  return [...byRecipient.entries()].map(([recipient, rule]) => ({ recipient, rule }));
}
