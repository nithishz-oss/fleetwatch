import type { RuleSource, Technology } from '@fleet/contracts';

export interface Resolved<T> {
  value: T;
  source: RuleSource;
}

/** Missed updates before Offline: a ship's own setting wins over the global one. */
export function resolveMissedUpdates(
  vessel: { missedReportsOverride: number | null },
  settings: { missedReportsDefault: number },
): Resolved<number> {
  if (vessel.missedReportsOverride != null) return { value: vessel.missedReportsOverride, source: 'VESSEL_OVERRIDE' };
  return { value: settings.missedReportsDefault, source: 'GLOBAL_DEFAULT' };
}

/** Quality rule for a link: one assigned to the link wins over the internet type's standard rule. */
export function resolveQualityRule<Rule extends { id: string; defaultForTechnology: Technology | null }>(
  link: { healthProfileId: string | null; technology: Technology },
  rules: Rule[],
): Resolved<Rule | null> {
  const assigned = link.healthProfileId ? rules.find((rule) => rule.id === link.healthProfileId) : undefined;
  if (assigned) return { value: assigned, source: 'ASSIGNED' };
  const standard = rules.find((rule) => rule.defaultForTechnology === link.technology) ?? null;
  return { value: standard, source: 'TECHNOLOGY_DEFAULT' };
}
