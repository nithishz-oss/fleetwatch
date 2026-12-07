import { errorMessage, showFormError } from '../../shared/api/formErrors';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { describeAlertRule } from '@fleet/core';
import { useCan } from '../../shared/hooks/useAuth';
import { useUrlState } from '../../shared/hooks/useUrlState';
import { ConfirmDialog } from '../../shared/ui/Drawer';
import { Pagination } from '../../shared/ui/Pagination';
import { EmptyState, ErrorCard, SkeletonRows } from '../../shared/ui/States';
import { useToast } from '../../shared/ui/toast';
import { useAlertRules, useDeleteAlertRule, useSaveAlertRule, useSendTestEmail, useToggleAlertRule } from './api';
import { EMPTY_RULE, ruleToForm, topLevelErrors, validateRuleForm } from './formState';
import { RuleFormFields } from './RuleFormFields';

function ExplainerCards({ isAdmin }) {
  const cardClass = 'flex flex-col gap-1 rounded-[10px] border border-line bg-white px-4 py-3.5 text-ink no-underline';
  return (
    <section className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-3">
      {isAdmin ? (
        <Link to="/admin/quality-rules" className={`${cardClass} hover:border-primary`}>
          <span className="text-[13px] text-ink-3">What counts as slow internet?</span>
          <strong className="text-sm text-primary">Quality Rules →</strong>
        </Link>
      ) : (
        <div className={cardClass}>
          <span className="text-[13px] text-ink-3">What counts as slow internet?</span>
          <strong className="text-sm">Quality Rules (set by admins)</strong>
        </div>
      )}
      {isAdmin ? (
        <Link to="/admin/settings" className={`${cardClass} hover:border-primary`}>
          <span className="text-[13px] text-ink-3">When is a ship Offline?</span>
          <strong className="text-sm text-primary">Settings →</strong>
        </Link>
      ) : (
        <div className={cardClass}>
          <span className="text-[13px] text-ink-3">When is a ship Offline?</span>
          <strong className="text-sm">Settings (set by admins)</strong>
        </div>
      )}
      <div className="flex flex-col gap-1 rounded-[10px] border border-[#C9DBF5] bg-primary-soft px-4 py-3.5">
        <span className="text-[13px] text-ink-2">Who gets an email?</span>
        <strong className="text-sm">This page</strong>
      </div>
    </section>
  );
}

function RuleList(props) {
  const toggle = useToggleAlertRule();
  const showToast = useToast();
  return (
    <>
      {props.rules.map((rule) => (
        <div
          key={rule.id}
          className={`flex items-start gap-3.5 border-b border-line-soft px-[18px] py-4 ${rule.id === props.selectedId ? 'bg-primary-soft' : 'bg-white'}`}
        >
          <button
            type="button"
            onClick={() => props.onSelect(rule)}
            className="flex min-w-0 flex-1 flex-col gap-1.5 text-left"
          >
            <strong className="text-sm">{rule.name}</strong>
            <span className="text-[13px] leading-normal text-ink-2">{describeAlertRule(rule)}</span>
          </button>
          <label className="flex min-h-[44px] items-center gap-1.5 text-xs text-ink-2">
            <input
              type="checkbox"
              className="h-[18px] w-[18px]"
              checked={rule.enabled}
              disabled={!props.canEdit || toggle.isPending}
              aria-label={`${rule.name} is ${rule.enabled ? 'on' : 'off'}`}
              onChange={() =>
                toggle.mutate(
                  { id: rule.id, enabled: !rule.enabled },
                  {
                    onSuccess: (saved) =>
                      showToast(
                        saved.enabled
                          ? `"${saved.name}" is on`
                          : `"${saved.name}" is off · its waiting emails were cancelled`,
                        'success',
                      ),
                    onError: (error) => showToast(errorMessage(error), 'error'),
                  },
                )
              }
            />
            On
          </label>
        </div>
      ))}
    </>
  );
}

function RuleEditor({ rule, canEdit, onSaved, onDeleted }) {
  const [form, setForm] = useState(rule ? ruleToForm(rule) : EMPTY_RULE);
  const [errors, setErrors] = useState({});
  const [isConfirmingDelete, setConfirmingDelete] = useState(false);
  const save = useSaveAlertRule();
  const remove = useDeleteAlertRule();
  const testEmail = useSendTestEmail();
  const showToast = useToast();
  const readOnly = !canEdit;

  const update = (changes) => {
    setForm((current) => ({ ...current, ...changes }));
    setErrors((current) => {
      const next = { ...current };
      Object.keys(changes).forEach((key) => delete next[key]);
      return next;
    });
  };

  function onSubmit(event) {
    event.preventDefault();
    const found = validateRuleForm(form);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    save.mutate(
      { id: rule?.id ?? null, rule: form },
      {
        onSuccess: (saved) => {
          showToast(`Saved "${saved.name}"`, 'success');
          onSaved(saved);
        },
        onError: (error) => showFormError(error, (fieldErrors) => setErrors(topLevelErrors(fieldErrors)), showToast),
      },
    );
  }

  function sendTest() {
    if (!rule) return;
    testEmail.mutate(rule.id, {
      onSuccess: (result) =>
        showToast(`Test email queued for ${result.queued} ${result.queued === 1 ? 'person' : 'people'}`, 'success'),
      onError: (error) => showToast(error.message, 'error'),
    });
  }

  return (
    <form onSubmit={onSubmit} noValidate className="card flex min-w-0 flex-[2_1_500px] flex-col gap-3.5 p-[22px]">
      <h2 className="m-0 text-[17px] font-semibold">{readOnly ? 'Rule details' : rule ? 'Edit rule' : 'New rule'}</h2>
      {readOnly && (
        <p className="m-0 rounded-lg bg-page px-3 py-2 text-[13px] text-ink-2">
          Operators and viewers can see these rules but can't change them.
        </p>
      )}
      <label className="label">
        Rule name
        <input
          className={`input h-[42px] font-normal ${errors.name ? 'input-error' : ''}`}
          value={form.name}
          disabled={readOnly}
          maxLength={60}
          onChange={(event) => update({ name: event.target.value })}
        />
        {errors.name && <span className="field-error">{errors.name}</span>}
      </label>
      <RuleFormFields form={form} errors={errors} readOnly={readOnly} onChange={update} />
      <div
        aria-live="polite"
        className="rounded-[10px] border border-[#C9DBF5] bg-[#F0F6FE] px-4 py-3.5 text-sm leading-relaxed text-[#173C6E]"
      >
        <strong>This rule will:</strong> {describeAlertRule(form).replace(/^Email/, 'email')}
        {!form.enabled && ' (This rule is off right now.)'}
      </div>
      {canEdit && (
        <div className="flex flex-wrap justify-between gap-2.5">
          <button
            type="button"
            className="btn-secondary h-[42px]"
            disabled={!rule || testEmail.isPending}
            title={rule ? undefined : 'Save the rule first'}
            onClick={sendTest}
          >
            Send test email
          </button>
          <div className="flex gap-2.5">
            {rule && (
              <button
                type="button"
                className="btn h-[42px] text-offline-text hover:bg-offline-bg"
                onClick={() => setConfirmingDelete(true)}
              >
                Delete rule
              </button>
            )}
            <button type="submit" className="btn-primary h-[42px] px-5" disabled={save.isPending}>
              {save.isPending ? 'Saving…' : 'Save rule'}
            </button>
          </div>
        </div>
      )}
      <ConfirmDialog
        open={isConfirmingDelete}
        title="Delete this rule?"
        text={`"${rule?.name}" will stop emailing anyone, and emails it is still waiting to send will be cancelled. Alerts still show on the Alerts page.`}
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
            onError: (error) => showToast(error.message, 'error'),
          })
        }
      />
    </form>
  );
}

/** Alert rules: who gets emailed, and when. Admins edit; everyone else can read them. */
export function AlertRulesPage() {
  const canEdit = useCan('manageAlertRules');
  const [url, setUrl] = useUrlState({ page: '1' });
  const rules = useAlertRules(Number(url.page) || 1);
  const [selectedId, setSelectedId] = useState(null);
  const [isCreating, setCreating] = useState(false);
  const list = rules.data?.data ?? [];
  const selected = isCreating ? null : (list.find((rule) => rule.id === selectedId) ?? list[0] ?? null);

  useEffect(() => {
    if (!isCreating && !selectedId && list[0]) setSelectedId(list[0].id);
  }, [isCreating, selectedId, list]);

  const showEditor = isCreating || selected !== null;
  return (
    <main className="page-main">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="page-title">Alert rules</h1>
          <p className="page-subtitle">
            Choose who gets an email when a ship has a problem. Problems always show on the Alerts page; these rules
            only decide who is emailed.
          </p>
        </div>
        {canEdit && (
          <button type="button" className="btn-primary h-[42px]" onClick={() => setCreating(true)}>
            + Add a rule
          </button>
        )}
      </div>
      <ExplainerCards isAdmin={canEdit} />
      <div className="flex flex-wrap items-start gap-5">
        <section className="card min-w-0 flex-[1_1_340px] overflow-hidden">
          {rules.isPending && <SkeletonRows rows={3} height="h-16" />}
          {rules.isError && <ErrorCard title="Couldn't load alert rules" onRetry={() => rules.refetch()} />}
          {rules.data && list.length === 0 && (
            <EmptyState
              icon="mail"
              title="No alert rules yet"
              text="Nobody is emailed about problems. Problems still show on the Alerts page."
            />
          )}
          <RuleList
            rules={list}
            selectedId={selected?.id ?? null}
            canEdit={canEdit}
            onSelect={(rule) => {
              setCreating(false);
              setSelectedId(rule.id);
            }}
          />
          <Pagination page={rules.data?.page} onPageChange={(page) => setUrl({ page: String(page) })} />
        </section>
        {showEditor && (
          <RuleEditor
            key={isCreating ? 'new' : selected?.id}
            rule={selected}
            canEdit={canEdit}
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
