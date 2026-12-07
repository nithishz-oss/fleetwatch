export const isEnabled = (rule) => rule.enabled;

export const eventMatches = (rule, alert) => rule.events.includes(alert.type);

/** True when the rule covers this ship (all ships, its type, or picked by name). */
export function shipMatches(rule, vessel) {
  if (rule.scope === 'ALL') return true;
  if (rule.scope === 'VESSELS') return rule.vesselIds.includes(vessel.id);
  return rule.vesselTypes.includes(vessel.vesselType);
}

/** True when this alert rule should email about this alert. */
export function ruleMatchesAlert(rule, alert, vessel) {
  return isEnabled(rule) && eventMatches(rule, alert) && shipMatches(rule, vessel);
}

/**
 * One email per address per alert event, even when several rules name the same address.
 * The rule with the shortest wait wins so nobody is told later than any rule promises.
 */
export function planRecipients(matchingRules) {
  const byRecipient = new Map();
  for (const rule of matchingRules) {
    for (const recipient of rule.recipients) {
      const current = byRecipient.get(recipient);
      if (!current || rule.minDurationMinutes < current.minDurationMinutes) byRecipient.set(recipient, rule);
    }
  }
  return [...byRecipient.entries()].map(([recipient, rule]) => ({ recipient, rule }));
}
