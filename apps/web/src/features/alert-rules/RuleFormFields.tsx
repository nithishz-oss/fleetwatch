import { useState, type ReactNode } from 'react';
import { LIMITS, VESSEL_TYPES, VESSEL_TYPE_LABEL, emailSchema, type AlertType, type VesselType } from '@fleet/contracts';
import { useDebounced } from '../../shared/hooks/useDebounced';
import { useVesselNames, useVesselSearch } from './api';
import type { RuleForm } from './formState';

interface FieldsProps {
  form: RuleForm;
  errors: Record<string, string>;
  readOnly: boolean;
  onChange: (changes: Partial<RuleForm>) => void;
}

const PROBLEMS: { value: AlertType; label: string }[] = [
  { value: 'OFFLINE', label: 'Ship is Offline' },
  { value: 'FAILOVER', label: 'Ship switched to backup internet' },
  { value: 'DEGRADED', label: 'Internet is slow or unstable (Degraded)' },
];

const WAIT_OPTIONS = [
  { value: 0, label: 'Email straight away' },
  { value: 5, label: 'Wait 5 minutes' },
  { value: 15, label: 'Wait 15 minutes' },
  { value: 30, label: 'Wait 30 minutes' },
];

const REMINDER_OPTIONS = [
  { value: '', label: 'No reminders' },
  { value: '30', label: "Every 30 minutes, until someone says they're on it" },
  { value: '60', label: "Every hour, until someone says they're on it" },
  { value: '240', label: "Every 4 hours, until someone says they're on it" },
];

const toggleIn = <T,>(list: T[], value: T): T[] => (list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);

function Step({ number, title, children }: { number: number; title: string; children: ReactNode }) {
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-2.5 rounded-[10px] border border-line-soft p-4">
      <legend className="flex items-center gap-2.5 px-1 text-sm font-semibold">
        <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-primary text-xs font-bold text-white">{number}</span>
        {title}
      </legend>
      {children}
    </fieldset>
  );
}

function ChoiceBox(props: { type: 'checkbox' | 'radio'; checked: boolean; disabled: boolean; name?: string; onChange: () => void; children: ReactNode }) {
  return (
    <label
      className={`flex min-h-[42px] items-center gap-2 rounded-lg border px-3 text-[13px] font-medium ${props.checked ? 'border-primary bg-primary-soft' : 'border-line-input bg-white'} ${props.disabled ? 'cursor-default' : 'cursor-pointer'}`}
    >
      <input type={props.type} name={props.name} checked={props.checked} disabled={props.disabled} onChange={props.onChange} className="h-[18px] w-[18px]" />
      {props.children}
    </label>
  );
}

function FieldError({ message }: { message?: string }) {
  return message ? <span className="field-error">{message}</span> : null;
}

function ProblemsStep({ form, errors, readOnly, onChange }: FieldsProps) {
  return (
    <Step number={1} title="Which problems?">
      <div className="flex flex-wrap gap-2">
        {PROBLEMS.map((problem) => (
          <ChoiceBox key={problem.value} type="checkbox" checked={form.events.includes(problem.value)} disabled={readOnly} onChange={() => onChange({ events: toggleIn(form.events, problem.value) })}>
            {problem.label}
          </ChoiceBox>
        ))}
      </div>
      <FieldError message={errors.events} />
      <label className="flex items-center gap-2 self-start text-[13px] font-medium">
        <input type="checkbox" className="h-[18px] w-[18px]" checked={form.notifyOnRecovery} disabled={readOnly} onChange={() => onChange({ notifyOnRecovery: !form.notifyOnRecovery })} />
        Also email when the problem is over
      </label>
    </Step>
  );
}

function VesselPicker({ form, readOnly, onChange }: FieldsProps) {
  const [search, setSearch] = useState('');
  const debounced = useDebounced(search.trim(), 300);
  const names = useVesselNames();
  const results = useVesselSearch(debounced);
  const nameOf = (id: string) => names.data?.data.find((vessel) => vessel.id === id)?.name ?? 'Unknown ship';
  const isFull = form.vesselIds.length >= LIMITS.ruleVesselIds;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {form.vesselIds.map((id) => (
          <Chip key={id} label={nameOf(id)} readOnly={readOnly} onRemove={() => onChange({ vesselIds: form.vesselIds.filter((other) => other !== id) })} />
        ))}
        {form.vesselIds.length === 0 && <span className="text-[13px] text-ink-3">No ships picked yet</span>}
      </div>
      {!readOnly && (
        <div className="relative max-w-[360px]">
          <input
            type="search"
            className="input"
            aria-label="Find a ship to add"
            placeholder={isFull ? `Up to ${LIMITS.ruleVesselIds} ships` : 'Type a ship name or IMO…'}
            disabled={isFull}
            value={search}
            maxLength={LIMITS.searchText}
            onChange={(event) => setSearch(event.target.value)}
          />
          {debounced && (
            <div className="absolute left-0 right-0 top-11 z-20 max-h-64 overflow-y-auto rounded-lg border border-line bg-white p-1 shadow-lg">
              {(results.data?.data ?? []).map((vessel) => {
                const isPicked = form.vesselIds.includes(vessel.id);
                return (
                  <button
                    key={vessel.id}
                    type="button"
                    disabled={isPicked}
                    onClick={() => {
                      onChange({ vesselIds: [...form.vesselIds, vessel.id] });
                      setSearch('');
                    }}
                    className="flex min-h-[40px] w-full items-center justify-between gap-2 rounded-md px-2.5 text-left text-[13px] hover:bg-page disabled:text-ink-4"
                  >
                    <span className="font-semibold">{vessel.name}</span>
                    <span className="font-mono text-xs text-ink-3">{isPicked ? 'Added' : vessel.imo}</span>
                  </button>
                );
              })}
              {results.data && results.data.data.length === 0 && <span className="block px-2.5 py-2 text-[13px] text-ink-3">No ship matches</span>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ShipsStep(props: FieldsProps) {
  const { form, errors, readOnly, onChange } = props;
  const options = [
    { value: 'ALL' as const, label: 'All ships' },
    { value: 'VESSEL_TYPES' as const, label: 'Only some ship types' },
    { value: 'VESSELS' as const, label: 'Only ships I pick' },
  ];
  return (
    <Step number={2} title="Which ships?">
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <ChoiceBox key={option.value} type="radio" name="ships" checked={form.scope === option.value} disabled={readOnly} onChange={() => onChange({ scope: option.value })}>
            {option.label}
          </ChoiceBox>
        ))}
      </div>
      {form.scope === 'VESSEL_TYPES' && (
        <div className="flex flex-wrap gap-2">
          {VESSEL_TYPES.map((type: VesselType) => (
            <ChoiceBox key={type} type="checkbox" checked={form.vesselTypes.includes(type)} disabled={readOnly} onChange={() => onChange({ vesselTypes: toggleIn(form.vesselTypes, type) })}>
              {VESSEL_TYPE_LABEL[type]}
            </ChoiceBox>
          ))}
        </div>
      )}
      {form.scope === 'VESSELS' && <VesselPicker {...props} />}
      <FieldError message={errors.scope ?? errors.vesselIds ?? errors.vesselTypes} />
    </Step>
  );
}

function WaitStep({ form, readOnly, onChange }: FieldsProps) {
  return (
    <Step number={3} title="How long to wait?">
      <select
        className="input h-[42px] max-w-[320px]"
        aria-label="How long to wait before emailing"
        disabled={readOnly}
        value={form.minDurationMinutes}
        onChange={(event) => onChange({ minDurationMinutes: Number(event.target.value) })}
      >
        {WAIT_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <span className="text-xs text-ink-3">If the problem is fixed before then, no email is sent. It still shows on the Alerts page.</span>
    </Step>
  );
}

function Chip({ label, readOnly, onRemove }: { label: string; readOnly: boolean; onRemove: () => void }) {
  return (
    <span className="inline-flex h-[30px] items-center gap-1 rounded-full bg-backup-bg pl-2.5 pr-1 text-[13px] font-semibold text-backup-fg">
      {label}
      {!readOnly && (
        <button type="button" aria-label={`Remove ${label}`} onClick={onRemove} className="h-[26px] w-[26px] text-backup-fg">
          ✕
        </button>
      )}
      {readOnly && <span className="w-1.5" />}
    </span>
  );
}

function RecipientsStep({ form, errors, readOnly, onChange }: FieldsProps) {
  const [draft, setDraft] = useState('');
  const [draftError, setDraftError] = useState<string | null>(null);
  const max = LIMITS.recipientsPerRule.max;
  const isFull = form.recipients.length >= max;

  function addDraft() {
    const parsed = emailSchema.safeParse(draft);
    if (!parsed.success) return setDraftError(parsed.error.issues[0]?.message ?? 'Enter a valid email address.');
    if (form.recipients.includes(parsed.data)) return setDraftError('This email address is already on the list.');
    onChange({ recipients: [...form.recipients, parsed.data] });
    setDraft('');
    setDraftError(null);
  }

  return (
    <Step number={4} title="Who should get the email?">
      <div className={`flex min-h-[44px] flex-wrap items-center gap-2 rounded-lg border px-2 py-1.5 ${errors.recipients || draftError ? 'border-offline' : 'border-line-input'}`}>
        {form.recipients.map((email) => (
          <Chip key={email} label={email} readOnly={readOnly} onRemove={() => onChange({ recipients: form.recipients.filter((other) => other !== email) })} />
        ))}
        {!readOnly && (
          <input
            type="email"
            aria-label="Add an email address"
            disabled={isFull}
            placeholder={isFull ? 'Remove one to add another' : 'Type an email and press Enter'}
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              setDraftError(null);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ',') {
                event.preventDefault();
                if (draft.trim()) addDraft();
              }
            }}
            onBlur={() => draft.trim() && addDraft()}
            className="h-[30px] min-w-0 flex-[1_1_180px] border-0 bg-transparent text-[13px] outline-none"
          />
        )}
      </div>
      <FieldError message={draftError ?? errors.recipients} />
      <span className="text-xs text-ink-3">
        {form.recipients.length} of {max} email addresses. Tip: use a team mailbox (like fleet-managers@) to reach more people.
      </span>
      <label className="label max-w-[480px]">
        Send reminders?
        <select
          className="input h-[42px] font-normal"
          disabled={readOnly}
          value={form.reminderMinutes == null ? '' : String(form.reminderMinutes)}
          onChange={(event) => onChange({ reminderMinutes: event.target.value ? Number(event.target.value) : null })}
        >
          {REMINDER_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
    </Step>
  );
}

/** The four numbered steps of an alert rule (also used read-only for operators and viewers). */
export function RuleFormFields(props: FieldsProps) {
  return (
    <>
      <ProblemsStep {...props} />
      <ShipsStep {...props} />
      <WaitStep {...props} />
      <RecipientsStep {...props} />
    </>
  );
}
