/** Missed updates before Offline: a ship's own setting wins over the global one. */
export function resolveMissedUpdates(vessel, settings) {
  if (vessel.missedReportsOverride != null) return { value: vessel.missedReportsOverride, source: 'VESSEL_OVERRIDE' };
  return { value: settings.missedReportsDefault, source: 'GLOBAL_DEFAULT' };
}

/** Quality rule for a link: one assigned to the link wins over the internet type's standard rule. */
export function resolveQualityRule(link, rules) {
  const assigned = link.healthProfileId ? rules.find((rule) => rule.id === link.healthProfileId) : undefined;
  if (assigned) return { value: assigned, source: 'ASSIGNED' };
  const standard = rules.find((rule) => rule.defaultForTechnology === link.technology) ?? null;
  return { value: standard, source: 'TECHNOLOGY_DEFAULT' };
}
