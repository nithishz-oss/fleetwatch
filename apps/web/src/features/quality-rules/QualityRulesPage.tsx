import { showFormError } from '../../shared/api/formErrors';
import { useEffect, useState, type FormEvent } from 'react';
import { previewQualityRule } from '@fleet/core';
import { TECHNOLOGY_SPEED_WORD, type QualityRuleDto } from '@fleet/contracts';
import { ApiError } from '../../shared/api/client';
import { useUrlState } from '../../shared/hooks/useUrlState';
import { ConfirmDialog } from '../../shared/ui/Drawer';
import { Pagination } from '../../shared/ui/Pagination';
import { Segmented } from '../../shared/ui/Segmented';
import { ErrorCard, SkeletonRows } from '../../shared/ui/States';
import { useToast } from '../../shared/ui/toast';
import { useDeleteQualityRule, useQualityRules, useSaveQualityRule } from './api';
import { CHECKS, EMPTY_FORM, formToInput, ruleToForm, validateQualityForm, type CheckKey, type QualityForm } from './formState';

const WINDOW_OPTIONS = [30, 60, 120, 300, 600];
const windowLabel = (seconds: number) => (seconds < 60 ? `${seconds} seconds` : seconds === 60 ? '1 minute' : `${Math.round(seconds / 60)} minutes`);

const shipsLabel = (count: number) => (count === 1 ? '1 ship' : `${count} ships`);

/** "Delay over 150 ms · loss over 2% · download under 10 · any one" */
function summariseRule(rule: QualityRuleDto): string {
  const parts: string[] = [];
  if (rule.latencyMaxMs != null) parts.push(`Delay over ${rule.latencyMaxMs} ms`);
  if (rule.packetLossMaxPct != null) parts.push(`loss over ${rule.packetLossMaxPct}%`);
  if (rule.downloadMinMbps != null) parts.push(`download under ${rule.downloadMinMbps}`);
  if (rule.uploadMinMbps != null) parts.push(`upload under ${rule.uploadMinMbps}`);
  parts.push(rule.matchMode === 'ALL' ? 'all together' : 'any one');
  const text = parts.join(' · ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function standardLabel(rule: QualityRuleDto): string | null {
  if (rule.defaultForTechnology) return `Standard for ${TECHNOLOGY_SPEED_WORD[rule.defaultForTechnology]} internet`;
  return rule.description;
}

function RuleList({ rules, selectedId, onSelect }: { rules: QualityRuleDto[]; selectedId: string | null; onSelect: (rule: QualityRuleDto) => void }) {
  return (
    <>
      {rules.map((rule) => (
        <button
          key={rule.id}
          type="button"
          onClick={() => onSelect(rule)}
          className={`flex w-full flex-col gap-1 border-b border-line-soft px-[18px] py-3.5 text-left ${rule.id === selectedId ? 'bg-primary-soft' : 'bg-white hover:bg-[#FAFBFD]'}`}
        >
          <span className="flex items-center justify-between gap-2">
            <strong className="text-sm">{rule.name}</strong>
            <span className="text-xs text-ink-3">{shipsLabel(rule.usedByVessels)}</span>
          </span>
          <span className="text-xs text-ink-2">{summariseRule(rule)}</span>
          {standardLabel(rule) && <span className="text-xs font-semibold text-backup-fg">{standardLabel(rule)}</span>}
        </button>
      ))}
    </>
  );
}

function CheckRow({ checkKey, form, error, onChange }: { checkKey: CheckKey; form: QualityForm; error?: string; onChange: (form: QualityForm) => void }) {
  const meta = CHECKS.find((item) => item.key === checkKey) ?? CHECKS[0];
  const current = form.checks[checkKey];
  const set = (changes: Partial<{ on: boolean; value: string }>) => onChange({ ...form, checks: { ...form.checks, [checkKey]: { ...current, ...changes } } });
  return (
    <div className="flex flex-col gap-1">
      <label className={`flex flex-wrap items-center gap-3 rounded-[10px] border px-3.5 py-3 ${error ? 'border-offline' : 'border-line'} ${current.on ? '' : 'bg-[#FAFBFD]'}`}>
        <input type="checkbox" className="h-[18px] w-[18px]" checked={current.on} onChange={() => set({ on: !current.on })} />
        <span className={`flex-[1_1_180px] text-sm ${current.on ? '' : 'text-ink-3'}`}>{meta.label}</span>
        <input
          inputMode="decimal"
          aria-label={meta.aria}
          disabled={!current.on}
          value={current.value}
          onChange={(event) => set({ value: event.target.value })}
          className="h-10 w-[110px] rounded-lg border border-line-input px-2.5 font-mono text-sm disabled:bg-page disabled:text-ink-4"
        />
        <span className="w-11 text-[13px] text-ink-3">{meta.unit}</span>
      </label>
      {error && <span className="field-error">{error}</span>}
    </div>
  );
}

function WindowSelect({ label, hint, value, onChange }: { label: string; hint: string; value: number; onChange: (value: number) => void }) {
  const options = WINDOW_OPTIONS.includes(value) ? WINDOW_OPTIONS : [...WINDOW_OPTIONS, value].sort((a, b) => a - b);
  return (
    <label className="label">
      {label}
      <select className="input h-[42px] font-normal" value={value} onChange={(event) => onChange(Number(event.target.value))}>
        {options.map((seconds) => (
          <option key={seconds} value={seconds}>
            {windowLabel(seconds)}
          </option>
        ))}
      </select>
      <span className="hint">{hint}</span>
    </label>
  );
}

function deleteBlockedReason(rule: QualityRuleDto | null): string | null {
  if (!rule) return null;
  if (rule.usedByVessels > 0) return `Can't delete while ${shipsLabel(rule.usedByVessels)} use this rule`;
  if (rule.defaultForTechnology) return 'Standard rules can\'t be deleted. Make another rule the standard first.';
  return null;
}

function RuleEditor({ rule, onSaved, onDeleted }: { rule: QualityRuleDto | null; onSaved: (rule: QualityRuleDto) => void; onDeleted: () => void }) {
  const [form, setForm] = useState<QualityForm>(rule ? ruleToForm(rule) : EMPTY_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isConfirmingDelete, setConfirmingDelete] = useState(false);
  const save = useSaveQualityRule();
  const remove = useDeleteQualityRule();
  const showToast = useToast();
  const input = formToInput(form);
  const hasValidNumbers = Object.keys(validateQualityForm(form)).every((key) => !CHECKS.some((check) => check.key === key));
  const hasAnyCheckOn = Object.values(form.checks).some((check) => check.on);
  const previewText = !hasAnyCheckOn ? 'Turn on at least one check.' : hasValidNumbers ? previewQualityRule(input) : 'Enter a number for each check that is on.';
  const blocked = deleteBlockedReason(rule);

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const found = validateQualityForm(form);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    save.mutate(
      { id: rule?.id ?? null, rule: input },
      {
        onSuccess: (saved) => {
          showToast(`Saved "${saved.name}"`, 'success');
          onSaved(saved);
        },
        onError: (error) => showFormError(error, setErrors, showToast),
      },
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="card flex min-w-0 flex-[2_1_520px] flex-col gap-[18px] p-[22px]">
      <div className="flex flex-wrap items-baseline justify-between gap-2.5">
        <h2 className="m-0 text-[17px] font-semibold">{rule ? 'Edit quality rule' : 'New quality rule'}</h2>
        {rule && (
          <span className="text-[13px] text-ink-2">
            Used on <strong>{shipsLabel(rule.usedByVessels)}</strong>
          </span>
        )}
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4">
        <label className="label">
          Rule name
          <input className={`input h-[42px] font-normal ${errors.name ? 'input-error' : ''}`} value={form.name} maxLength={60} onChange={(event) => setForm({ ...form, name: event.target.value })} />
          {errors.name && <span className="field-error">{errors.name}</span>}
        </label>
        <label className="label">
          Standard rule for
          <select className="input h-[42px] font-normal" value={form.standardFor} onChange={(event) => setForm({ ...form, standardFor: event.target.value as QualityForm['standardFor'] })}>
            <option value="">Not a standard (pick it per ship)</option>
            <option value="LEO">Fast internet (e.g. Starlink)</option>
            <option value="GEO_VSAT">Medium internet (e.g. VSAT)</option>
            <option value="L_BAND">Slow internet (e.g. Inmarsat)</option>
          </select>
          {errors.defaultForTechnology && <span className="field-error">{errors.defaultForTechnology}</span>}
        </label>
      </div>
      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="mb-2 text-[13px] font-semibold">Checks · turn on the ones that matter</legend>
        {CHECKS.map((check) => (
          <CheckRow key={check.key} checkKey={check.key} form={form} error={errors[check.key]} onChange={setForm} />
        ))}
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-[13px] font-semibold">Mark Degraded when</span>
        <Segmented
          label="Match mode"
          value={form.matchMode}
          onChange={(matchMode) => setForm({ ...form, matchMode })}
          options={[
            { value: 'ANY', label: 'ANY check fails' },
            { value: 'ALL', label: 'ALL checks fail' },
          ]}
        />
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4">
        <WindowSelect label="Must last for" hint="Always at least 3 updates in a row" value={form.sustainSeconds} onChange={(sustainSeconds) => setForm({ ...form, sustainSeconds })} />
        <WindowSelect label="Back to normal after" hint="Stops the status jumping back and forth" value={form.recoverySeconds} onChange={(recoverySeconds) => setForm({ ...form, recoverySeconds })} />
      </div>
      <label className="label">
        <span>
          Note <span className="font-normal text-ink-3">· optional, e.g. who this rule is for</span>
        </span>
        <input className="input h-[42px] font-normal" value={form.description} maxLength={120} onChange={(event) => setForm({ ...form, description: event.target.value })} />
      </label>
      <div aria-live="polite" className="rounded-[10px] border border-[#C9DBF5] bg-[#F0F6FE] px-4 py-3.5 text-sm leading-relaxed text-[#173C6E]">
        <strong>Preview:</strong> {previewText}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <span className="text-[13px] text-ink-3">{blocked}</span>
        <div className="flex gap-2.5">
          {rule && (
            <button type="button" className="btn h-[42px] text-offline-text hover:bg-offline-bg disabled:hover:bg-transparent" disabled={blocked !== null} onClick={() => setConfirmingDelete(true)}>
              Delete
            </button>
          )}
          <button type="submit" className="btn-primary h-[42px] px-5" disabled={save.isPending}>
            {save.isPending ? 'Saving…' : 'Save rule'}
          </button>
        </div>
      </div>
      <ConfirmDialog
        open={isConfirmingDelete}
        title="Delete this quality rule?"
        text={`"${rule?.name}" isn't used by any ship. It will be removed for good.`}
        confirmLabel="Delete rule"
        danger
        busy={remove.isPending}
        onCancel={() => setConfirmingDelete(false)}
        onConfirm={() =>
          rule &&
          remove.mutate(rule.id, {
            onSuccess: () => {
              setConfirmingDelete(false);
              showToast(`Deleted "${rule.name}"`, 'success');
              onDeleted();
            },
            onError: (error) => {
              setConfirmingDelete(false);
              showToast(error.message, 'error');
            },
          })
        }
      />
    </form>
  );
}

/** Admin › Quality Rules (health profiles): when a ship's internet counts as poor. */
export function QualityRulesPage() {
  const [url, setUrl] = useUrlState({ page: '1' });
  const rules = useQualityRules(Number(url.page) || 1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isCreating, setCreating] = useState(false);
  const list = rules.data?.data ?? [];
  const selected = isCreating ? null : (list.find((rule) => rule.id === selectedId) ?? list[0] ?? null);

  useEffect(() => {
    if (!isCreating && !selectedId && list[0]) setSelectedId(list[0].id);
  }, [isCreating, selectedId, list]);

  return (
    <main className="page-main">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="page-title">Quality rules</h1>
          <p className="page-subtitle">
            Quality rules decide when a ship’s internet counts as poor (Degraded: connected, but slow or unstable). Each internet type (fast, medium, slow) has a standard rule. An admin can give one ship’s internet a
            different rule.
          </p>
        </div>
        <button type="button" className="btn-primary h-[42px]" onClick={() => setCreating(true)}>
          + New quality rule
        </button>
      </div>
      <div className="flex flex-wrap items-start gap-5">
        <section className="card min-w-0 flex-[1_1_320px] overflow-hidden">
          {rules.isPending && <SkeletonRows rows={5} height="h-14" />}
          {rules.isError && <ErrorCard title="Couldn't load quality rules" onRetry={() => rules.refetch()} />}
          <RuleList
            rules={list}
            selectedId={selected?.id ?? null}
            onSelect={(rule) => {
              setCreating(false);
              setSelectedId(rule.id);
            }}
          />
          <Pagination page={rules.data?.page} onPageChange={(page) => setUrl({ page: String(page) })} />
        </section>
        {(isCreating || selected) && (
          <RuleEditor
            key={isCreating ? 'new' : selected?.id}
            rule={selected}
            onSaved={(saved) => {
              setCreating(false);
              setSelectedId(saved.id);
            }}
            onDeleted={() => setSelectedId(null)}
          />
        )}
      </div>
    </main>
  );
}
