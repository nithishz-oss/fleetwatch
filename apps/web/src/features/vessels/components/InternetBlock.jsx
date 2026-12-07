import { PROVIDERS, PROVIDER_LABEL, TECHNOLOGIES, TECHNOLOGY_FOR_PROVIDER } from '@fleet/contracts';
import { describeQualityRule } from '@fleet/core';
import { INTERNET_TYPE_OPTION } from '../../../shared/wording';

const INTERVAL_OPTIONS = [
  { value: 5, label: '5 seconds' },
  { value: 10, label: '10 seconds' },
  { value: 15, label: '15 seconds' },
  { value: 20, label: '20 seconds' },
  { value: 25, label: '25 seconds' },
  { value: 30, label: '30 seconds' },
  { value: 60, label: '1 minute' },
  { value: 120, label: '2 minutes' },
];

/** The rule this link would use: the one picked, or its internet type's standard. */
export function effectiveRule(link, rules) {
  return (
    rules.find((rule) => rule.id === link.healthProfileId) ??
    rules.find((rule) => rule.defaultForTechnology === link.technology) ??
    null
  );
}

function FieldError({ message }) {
  return message ? <span className="field-error">{message}</span> : null;
}

/** One "Main internet" / "Backup internet" block of the vessel form. */
export function InternetBlock({ index, title, link, rules, errors, canRemove, onChange, onRemove }) {
  const field = (name) => errors[`links.${index}.${name}`];
  const standard = rules.find((rule) => rule.defaultForTechnology === link.technology);
  const otherRules = rules.filter((rule) => rule.id !== standard?.id);
  const rule = effectiveRule(link, rules);
  return (
    <div className="flex flex-col gap-3.5 rounded-[10px] border border-line p-4">
      <div className="flex items-center justify-between">
        <strong className="text-sm">{title}</strong>
        {canRemove && (
          <button
            type="button"
            onClick={onRemove}
            className="min-h-9 px-2.5 text-[13px] font-semibold text-offline-text"
          >
            Remove
          </button>
        )}
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-3.5">
        <label className="label">
          Provider
          <select
            className="input"
            value={link.provider}
            onChange={(e) => {
              const provider = e.target.value;
              onChange({ provider, technology: TECHNOLOGY_FOR_PROVIDER[provider] });
            }}
          >
            {PROVIDERS.map((provider) => (
              <option key={provider} value={provider}>
                {PROVIDER_LABEL[provider]}
              </option>
            ))}
          </select>
        </label>
        <label className="label">
          Internet type
          <select
            className="input"
            value={link.technology}
            onChange={(e) => onChange({ technology: e.target.value, healthProfileId: '' })}
          >
            {TECHNOLOGIES.map((technology) => (
              <option key={technology} value={technology}>
                {INTERNET_TYPE_OPTION[technology]}
              </option>
            ))}
          </select>
        </label>
        <label className="label">
          Used as
          <select className="input" value={link.role} onChange={(e) => onChange({ role: e.target.value })}>
            <option value="PRIMARY">Main</option>
            <option value="BACKUP">Backup</option>
          </select>
        </label>
        <label className="label">
          Sends an update every
          <select
            className="input"
            value={link.expectedReportIntervalSec}
            onChange={(e) => onChange({ expectedReportIntervalSec: Number(e.target.value) })}
          >
            {INTERVAL_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <FieldError message={field('expectedReportIntervalSec')} />
        </label>
      </div>
      <label className="label">
        Quality rule
        <select
          className={`input ${field('healthProfileId') ? 'input-error' : ''}`}
          value={link.healthProfileId}
          onChange={(e) => onChange({ healthProfileId: e.target.value })}
        >
          <option value="">Standard for this internet type{standard ? ` (${standard.name})` : ''}</option>
          {otherRules.map((option) => (
            <option key={option.id} value={option.id}>
              {option.name}
            </option>
          ))}
        </select>
        {rule && <span className="hint">Degraded when {describeQualityRule(rule)}</span>}
        <FieldError message={field('healthProfileId')} />
      </label>
    </div>
  );
}
