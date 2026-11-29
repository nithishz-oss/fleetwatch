import { createQualityRuleSchema, type QualityRuleDto, type QualityRuleInput, type Technology } from '@fleet/contracts';

export type CheckKey = 'latencyMaxMs' | 'packetLossMaxPct' | 'downloadMinMbps' | 'uploadMinMbps';

export const CHECKS: { key: CheckKey; label: string; unit: string; aria: string }[] = [
  { key: 'latencyMaxMs', label: 'Latency (delay) above', unit: 'ms', aria: 'Latency limit in ms' },
  { key: 'packetLossMaxPct', label: 'Packet loss (data dropped) above', unit: '%', aria: 'Packet loss limit in percent' },
  { key: 'downloadMinMbps', label: 'Download speed below', unit: 'Mbps', aria: 'Download minimum in Mbps' },
  { key: 'uploadMinMbps', label: 'Upload speed below', unit: 'Mbps', aria: 'Upload minimum in Mbps' },
];

export interface QualityForm {
  name: string;
  description: string;
  standardFor: Technology | '';
  checks: Record<CheckKey, { on: boolean; value: string }>;
  matchMode: 'ANY' | 'ALL';
  sustainSeconds: number;
  recoverySeconds: number;
}

const check = (value: number | null, fallback: string) => ({ on: value != null, value: value != null ? String(value) : fallback });

export const EMPTY_FORM: QualityForm = {
  name: '',
  description: '',
  standardFor: '',
  checks: {
    latencyMaxMs: { on: true, value: '150' },
    packetLossMaxPct: { on: true, value: '2' },
    downloadMinMbps: { on: false, value: '10' },
    uploadMinMbps: { on: false, value: '2' },
  },
  matchMode: 'ANY',
  sustainSeconds: 120,
  recoverySeconds: 120,
};

export function ruleToForm(rule: QualityRuleDto): QualityForm {
  return {
    name: rule.name,
    description: rule.description ?? '',
    standardFor: rule.defaultForTechnology ?? '',
    checks: {
      latencyMaxMs: check(rule.latencyMaxMs, '150'),
      packetLossMaxPct: check(rule.packetLossMaxPct, '2'),
      downloadMinMbps: check(rule.downloadMinMbps, '10'),
      uploadMinMbps: check(rule.uploadMinMbps, '2'),
    },
    matchMode: rule.matchMode,
    sustainSeconds: rule.sustainSeconds,
    recoverySeconds: rule.recoverySeconds,
  };
}

const limitOf = (form: QualityForm, key: CheckKey) => {
  if (!form.checks[key].on) return null;
  const value = Number(form.checks[key].value);
  return form.checks[key].value.trim() === '' || Number.isNaN(value) ? Number.NaN : value;
};

/** The form as the API expects it (unparsed numbers become NaN so validation catches them). */
export function formToInput(form: QualityForm): QualityRuleInput {
  return {
    name: form.name,
    description: form.description.trim() || null,
    latencyMaxMs: limitOf(form, 'latencyMaxMs'),
    packetLossMaxPct: limitOf(form, 'packetLossMaxPct'),
    downloadMinMbps: limitOf(form, 'downloadMinMbps'),
    uploadMinMbps: limitOf(form, 'uploadMinMbps'),
    matchMode: form.matchMode,
    sustainSeconds: form.sustainSeconds,
    recoverySeconds: form.recoverySeconds,
    defaultForTechnology: form.standardFor || null,
  };
}

export function validateQualityForm(form: QualityForm): Record<string, string> {
  const result = createQualityRuleSchema.safeParse(formToInput(form));
  if (result.success) return {};
  const errors: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const field = String(issue.path[0] ?? 'form');
    errors[field] ??= issue.message.includes('Expected number, received nan') ? 'Enter a number.' : issue.message;
  }
  return errors;
}
