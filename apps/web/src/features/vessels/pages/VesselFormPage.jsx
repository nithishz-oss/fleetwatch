import { showFormError } from '../../../shared/api/formErrors';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { VESSEL_TYPES, VESSEL_TYPE_LABEL } from '@fleet/contracts';
import { formatDuration, providerName } from '../../../shared/format';
import { ApiError } from '../../../shared/api/client';
import { useCan } from '../../../shared/hooks/useAuth';
import { Icon } from '../../../shared/ui/Icon';
import { ErrorCard, SkeletonRows } from '../../../shared/ui/States';
import { useToast } from '../../../shared/ui/toast';
import { useCreateVessel, useFleetSettings, useQualityRuleOptions, useUpdateVessel, useVessel } from '../api';
import { InternetBlock } from '../components/InternetBlock';
import {
  canAddLink,
  draftFromVessel,
  draftToInput,
  emptyDraft,
  newLinkDraft,
  validateDraft,
} from '../components/vesselDraft';

const MISSED_UPDATE_CHOICES = [
  { value: '2', label: '2 · important vessel, warn quickly' },
  { value: '3', label: '3' },
  { value: '4', label: '4' },
  { value: '5', label: '5' },
  { value: '6', label: '6' },
  { value: '8', label: '8' },
  { value: '10', label: '10 · patchy route, be more patient' },
  { value: '15', label: '15' },
  { value: '20', label: '20' },
];

function TextField(props) {
  return (
    <label className="label">
      {props.label}
      <input
        className={`input h-[42px] ${props.mono ? 'font-mono' : ''} ${props.error ? 'input-error' : ''}`}
        value={props.value}
        inputMode={props.inputMode}
        maxLength={props.maxLength}
        aria-invalid={Boolean(props.error)}
        onChange={(event) => props.onChange(event.target.value)}
      />
      {props.hint && !props.error && <span className="hint">{props.hint}</span>}
      {props.error && <span className="field-error">{props.error}</span>}
    </label>
  );
}

function Section({ title, aside, children }) {
  return (
    <section className="card flex flex-col gap-4 p-[22px]">
      <div className="flex items-center justify-between gap-3">
        <h2 className="m-0 text-base font-semibold">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

function linkTitle(links, index) {
  if (links[index].role === 'PRIMARY') return 'Main internet';
  const backupNumber = links.slice(0, index + 1).filter((link) => link.role === 'BACKUP').length;
  const totalBackups = links.filter((link) => link.role === 'BACKUP').length;
  return totalBackups > 1 ? `Backup internet ${backupNumber}` : 'Backup internet';
}

/** Plain sentence: how long each internet may stay silent before it is Offline. */
function offlineExplanation(draft, missed) {
  const parts = draft.links.map((link) => {
    const every =
      link.expectedReportIntervalSec === 60
        ? 'every minute'
        : `every ${link.expectedReportIntervalSec === 30 ? '30 seconds' : '2 minutes'}`;
    return `${providerName(link.provider)} (an update ${every}) is marked offline after ${formatDuration(link.expectedReportIntervalSec * missed)}`;
  });
  return `Applies to this ship's main and backup internet. With ${missed} missed updates, ${parts.join(', and ')}.`;
}

function ShipOnlySettings({ draft, defaultMissed, onChange }) {
  const [isOpen, setOpen] = useState(draft.missedReportsOverride !== '');
  const missed = draft.missedReportsOverride === '' ? defaultMissed : Number(draft.missedReportsOverride);
  return (
    <section className="card flex flex-col gap-3.5 p-[22px]">
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={() => setOpen((open) => !open)}
        className="flex items-center justify-between gap-3 text-left"
      >
        <h2 className="m-0 text-base font-semibold">
          Settings for this ship only <span className="font-normal text-ink-3">· optional</span>
        </h2>
        <Icon name={isOpen ? 'chevronUp' : 'chevronDown'} size={16} className="text-ink-3" />
      </button>
      {isOpen && (
        <div className="flex flex-wrap items-start gap-4">
          <label className="label flex-[1_1_260px]">
            Mark offline after this many missed updates
            <select
              className="input h-[42px]"
              value={draft.missedReportsOverride}
              onChange={(e) => onChange(e.target.value)}
            >
              <option value="">Same as all ships ({defaultMissed})</option>
              {MISSED_UPDATE_CHOICES.map((choice) => (
                <option key={choice.value} value={choice.value}>
                  {choice.label}
                </option>
              ))}
            </select>
          </label>
          <p className="m-0 flex-[1_1_300px] text-[13px] leading-relaxed text-ink-2">
            {offlineExplanation(draft, missed)}
          </p>
        </div>
      )}
    </section>
  );
}

function StatusRulesAside() {
  return (
    <aside className="flex flex-[1_1_280px] flex-col gap-4">
      <section className="card flex flex-col gap-2.5 p-[18px] text-[13px] leading-relaxed text-ink-2">
        <h2 className="m-0 text-[15px] font-semibold text-ink">How vessel status is decided</h2>
        <span>
          <strong className="text-online-fg">Online</strong>: main internet working well
        </span>
        <span>
          <strong className="text-degraded-fg">Degraded</strong>: internet is slow or unstable, or the ship is using its
          backup
        </span>
        <span>
          <strong className="text-offline-fg">Offline</strong>: no updates from main or backup internet
        </span>
      </section>
    </aside>
  );
}

function useDraft(isEditing, existing) {
  const [draft, setDraft] = useState(isEditing ? null : emptyDraft());
  useEffect(() => {
    if (existing && draft === null) setDraft(draftFromVessel(existing));
  }, [existing, draft]);
  return [draft, setDraft];
}

/** Changes one link; choosing "Main" for one makes the others backups (exactly one main). */
function changeLink(draft, index, changes) {
  const links = draft.links.map((link, i) => {
    if (i === index) return { ...link, ...changes };
    if (changes.role === 'PRIMARY' && link.role === 'PRIMARY') return { ...link, role: 'BACKUP' };
    return link;
  });
  return { ...draft, links };
}

function VesselForm({ vessel, draft, setDraft }) {
  const navigate = useNavigate();
  const showToast = useToast();
  const rules = useQualityRuleOptions().data?.data ?? [];
  const defaultMissed = useFleetSettings().data?.missedReportsDefault ?? 4;
  const create = useCreateVessel();
  const update = useUpdateVessel(vessel?.id ?? '');
  const [errors, setErrors] = useState({});
  const isSaving = create.isPending || update.isPending;
  const set = (changes) => setDraft({ ...draft, ...changes });

  function onSubmit(event) {
    event.preventDefault();
    const clientErrors = validateDraft(draft);
    setErrors(clientErrors);
    if (Object.keys(clientErrors).length > 0) return;
    const options = {
      onSuccess: (saved) => {
        showToast(vessel ? 'Changes saved' : `${saved.name} was added`, 'success');
        navigate(`/vessels/${saved.id}`);
      },
      onError: (error) => {
        showFormError(error, setErrors, showToast);
        if (!(error instanceof ApiError && error.details.length > 0)) setErrors({ form: error.message });
      },
    };
    if (vessel) update.mutate(draftToInput(draft), options);
    else create.mutate(draftToInput(draft), options);
  }

  const generalError = errors.form ?? errors.links;
  return (
    <form noValidate onSubmit={onSubmit} className="flex min-w-0 flex-[999_1_560px] flex-col gap-5">
      <div>
        <nav aria-label="Breadcrumb" className="text-[13px] text-ink-3">
          <Link to="/vessels">Vessels</Link>
          {vessel && (
            <>
              {' / '}
              <Link to={`/vessels/${vessel.id}`}>{vessel.name}</Link>
            </>
          )}
          {' / '}
          {vessel ? 'Edit' : 'Add'}
        </nav>
        <h1 className="page-title mt-2">{vessel ? 'Edit vessel' : 'Add vessel'}</h1>
      </div>
      {generalError && (
        <div
          role="alert"
          className="rounded-lg border border-[#F3C4C4] bg-offline-bg px-4 py-3 text-[13px] font-medium text-offline-fg"
        >
          {generalError}
        </div>
      )}
      <Section title="Basic details">
        <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-4">
          <TextField
            label="Vessel name"
            value={draft.name}
            maxLength={80}
            error={errors.name}
            onChange={(name) => set({ name })}
          />
          <TextField
            label="IMO number"
            value={draft.imo}
            mono
            inputMode="numeric"
            maxLength={7}
            hint="7 digits · must be unique"
            error={errors.imo}
            onChange={(imo) => set({ imo: imo.replace(/\D/g, '') })}
          />
          <label className="label">
            Vessel type
            <select
              className="input h-[42px]"
              value={draft.vesselType}
              onChange={(e) => set({ vesselType: e.target.value })}
            >
              {VESSEL_TYPES.map((type) => (
                <option key={type} value={type}>
                  {VESSEL_TYPE_LABEL[type]}
                </option>
              ))}
            </select>
          </label>
          <TextField
            label="Flag"
            value={draft.flag}
            maxLength={60}
            error={errors.flag}
            onChange={(flag) => set({ flag })}
          />
          <TextField
            label="Home port"
            value={draft.homePort}
            maxLength={60}
            error={errors.homePort}
            onChange={(homePort) => set({ homePort })}
          />
        </div>
      </Section>
      <Section title="Internet on this ship" aside={<span className="hint">Pick exactly one main internet</span>}>
        {draft.links.map((link, index) => (
          <InternetBlock
            key={link.key}
            index={index}
            title={linkTitle(draft.links, index)}
            link={link}
            rules={rules}
            errors={errors}
            canRemove={draft.links.length > 1}
            onChange={(changes) => setDraft(changeLink(draft, index, changes))}
            onRemove={() => set({ links: draft.links.filter((_, i) => i !== index) })}
          />
        ))}
        {canAddLink(draft) ? (
          <button
            type="button"
            onClick={() =>
              set({
                links: [
                  ...draft.links,
                  newLinkDraft(draft.links.some((l) => l.role === 'PRIMARY') ? 'BACKUP' : 'PRIMARY'),
                ],
              })
            }
            className="min-h-10 self-start rounded-lg border border-dashed border-[#9DB1C7] bg-[#F8FAFC] px-3.5 text-sm font-semibold text-primary"
          >
            + Add another internet
          </button>
        ) : (
          <span className="hint">A vessel can have up to 3 internet connections.</span>
        )}
      </Section>
      <ShipOnlySettings
        draft={draft}
        defaultMissed={defaultMissed}
        onChange={(missedReportsOverride) => set({ missedReportsOverride })}
      />
      {errors.missedReportsOverride && <span className="field-error">{errors.missedReportsOverride}</span>}
      <div className="flex flex-wrap justify-end gap-3">
        <Link to={vessel ? `/vessels/${vessel.id}` : '/vessels'} className="btn-secondary h-11 text-ink hover:text-ink">
          Cancel
        </Link>
        <button type="submit" className="btn-primary h-11 px-[22px]" disabled={isSaving}>
          {isSaving ? 'Saving…' : vessel ? 'Save changes' : 'Add vessel'}
        </button>
      </div>
    </form>
  );
}

export function VesselFormPage() {
  const { id } = useParams();
  const canManage = useCan('manageVessels');
  const vessel = useVessel(id);
  const [draft, setDraft] = useDraft(Boolean(id), vessel.data);
  if (!canManage) {
    return (
      <main className="page-main">
        <div className="card p-8 text-center">
          <h1 className="m-0 text-xl font-semibold">Admins only</h1>
          <p className="mt-2 text-sm text-ink-3">Only admins can add or change vessels.</p>
        </div>
      </main>
    );
  }
  return (
    <main className="page-main !flex-row flex-wrap items-start gap-6">
      {id && vessel.isError && (
        <div className="card flex-1">
          <ErrorCard
            title="Couldn't load this vessel"
            onRetry={() => vessel.refetch()}
            error={vessel.error}
            backTo={{ to: '/vessels', label: 'Back to Vessels' }}
          />
        </div>
      )}
      {id && vessel.data?.decommissionedAt && (
        <div className="card flex-1 p-8 text-center text-sm text-ink-2">
          This vessel is retired and can no longer be changed.
        </div>
      )}
      {(!id || (vessel.data && !vessel.data.decommissionedAt)) &&
        (draft ? (
          <VesselForm vessel={vessel.data} draft={draft} setDraft={setDraft} />
        ) : (
          <div className="card flex-[999_1_560px]">
            <SkeletonRows rows={6} />
          </div>
        ))}
      {id && vessel.isPending && (
        <div className="card flex-[999_1_560px]">
          <SkeletonRows rows={6} />
        </div>
      )}
      <StatusRulesAside />
    </main>
  );
}
