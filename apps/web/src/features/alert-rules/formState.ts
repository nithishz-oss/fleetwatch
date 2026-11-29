import { createAlertRuleSchema, type AlertRuleDto, type AlertRuleInput } from '@fleet/contracts';

export type RuleForm = AlertRuleInput;

export const EMPTY_RULE: RuleForm = {
  name: '',
  events: ['OFFLINE'],
  notifyOnRecovery: false,
  scope: 'ALL',
  vesselIds: [],
  vesselTypes: [],
  minDurationMinutes: 0,
  recipients: [],
  reminderMinutes: null,
  enabled: true,
};

export function ruleToForm(rule: AlertRuleDto): RuleForm {
  return {
    name: rule.name,
    events: rule.events,
    notifyOnRecovery: rule.notifyOnRecovery,
    scope: rule.scope,
    vesselIds: rule.vesselIds,
    vesselTypes: rule.vesselTypes,
    minDurationMinutes: rule.minDurationMinutes,
    recipients: rule.recipients,
    reminderMinutes: rule.reminderMinutes,
    enabled: rule.enabled,
  };
}

/** Checks the form with the same schema the server uses; returns field → message. */
export function validateRuleForm(form: RuleForm): Record<string, string> {
  const result = createAlertRuleSchema.safeParse(form);
  if (result.success) return {};
  const errors: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const field = String(issue.path[0] ?? 'form');
    errors[field] ??= issue.message;
  }
  return errors;
}

/** Server details use paths like "recipients.1"; show them on the top-level field. */
export function topLevelErrors(fieldErrors: Record<string, string>): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const [field, message] of Object.entries(fieldErrors)) errors[field.split('.')[0]] ??= message;
  return errors;
}
