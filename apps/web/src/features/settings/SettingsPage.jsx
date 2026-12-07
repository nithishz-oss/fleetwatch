import { showFormError } from '../../shared/api/formErrors';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { LIMITS, updateSettingsSchema } from '@fleet/contracts';
import { formatClock } from '../../shared/format';
import { ErrorCard, SkeletonRows } from '../../shared/ui/States';
import { useToast } from '../../shared/ui/toast';
import { useSaveSettings, useSettings, useSystemInfo } from './api';

const toForm = (settings) => ({
  missedReportsDefault: String(settings.missedReportsDefault),
  pollIntervalSeconds: String(settings.pollIntervalSeconds),
});

function SettingsForm({ settings }) {
  const [form, setForm] = useState(toForm(settings));
  const [errors, setErrors] = useState({});
  const save = useSaveSettings();
  const showToast = useToast();
  useEffect(() => setForm(toForm(settings)), [settings]);

  const missed = Number(form.missedReportsDefault);
  const offlineMinutes = Number.isInteger(missed) && missed >= LIMITS.missedUpdates.min ? (missed * 30) / 60 : null;

  function onSubmit(event) {
    event.preventDefault();
    const parsed = updateSettingsSchema.safeParse({
      missedReportsDefault: form.missedReportsDefault.trim() === '' ? Number.NaN : Number(form.missedReportsDefault),
      pollIntervalSeconds: Number(form.pollIntervalSeconds),
    });
    if (!parsed.success) {
      const found = {};
      parsed.error.issues.forEach(
        (issue) =>
          (found[String(issue.path[0])] ??= issue.message.includes('nan')
            ? 'Enter a number from 2 to 20.'
            : issue.message),
      );
      return setErrors(found);
    }
    setErrors({});
    save.mutate(parsed.data, {
      onSuccess: () => showToast('Settings saved · they apply to all ships within a minute', 'success'),
      onError: (error) => showFormError(error, setErrors, showToast),
    });
  }

  return (
    <form onSubmit={onSubmit} noValidate className="card flex min-w-0 flex-[2_1_480px] flex-col gap-[18px] p-[22px]">
      <h2 className="m-0 text-[17px] font-semibold">Same for all ships</h2>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-4">
        <label className="label">
          Mark offline after this many missed updates
          <input
            type="number"
            min={LIMITS.missedUpdates.min}
            max={LIMITS.missedUpdates.max}
            className={`input h-[42px] font-normal ${errors.missedReportsDefault ? 'input-error' : ''}`}
            value={form.missedReportsDefault}
            onChange={(event) => setForm({ ...form, missedReportsDefault: event.target.value })}
          />
          {errors.missedReportsDefault ? (
            <span className="field-error">{errors.missedReportsDefault}</span>
          ) : (
            <span className="hint">
              Ships send a short update every 30 seconds to 2 minutes.
              {offlineMinutes !== null &&
                ` With ${missed}, internet that updates every 30 seconds is marked offline after ${offlineMinutes} min.`}
            </span>
          )}
        </label>
        <label className="label">
          Dashboard refresh
          <select
            className="input h-[42px] font-normal"
            value={form.pollIntervalSeconds}
            onChange={(event) => setForm({ ...form, pollIntervalSeconds: event.target.value })}
          >
            {LIMITS.pollIntervalSecondsOptions.map((seconds) => (
              <option key={seconds} value={seconds}>
                {seconds} seconds
              </option>
            ))}
          </select>
          {errors.pollIntervalSeconds ? (
            <span className="field-error">{errors.pollIntervalSeconds}</span>
          ) : (
            <span className="hint">Used when live updates are off or disconnected.</span>
          )}
        </label>
      </div>
      <Link
        to="/alert-rules"
        className="rounded-[10px] border border-line-soft bg-[#F8FAFC] px-4 py-3 text-[13px] text-ink-2 no-underline hover:border-primary"
      >
        Who gets emailed, and after how long, is set on each <strong className="text-primary">Alert rule →</strong>
      </Link>
      <div className="flex flex-wrap justify-end gap-2.5">
        <button
          type="button"
          className="btn-secondary h-[42px]"
          onClick={() => {
            setForm(toForm(settings));
            setErrors({});
          }}
        >
          Reset
        </button>
        <button type="submit" className="btn-primary h-[42px] px-5" disabled={save.isPending}>
          {save.isPending ? 'Saving…' : 'Save settings'}
        </button>
      </div>
    </form>
  );
}

function InfoRow({ label, children }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-line-soft py-2.5 text-[13px]">
      <span className="text-ink-2">{label}</span>
      <strong className="text-right">{children}</strong>
    </div>
  );
}

function SystemInfoCard() {
  const info = useSystemInfo();
  if (info.isPending)
    return (
      <section className="card flex-[1_1_320px]">
        <SkeletonRows rows={6} height="h-6" />
      </section>
    );
  if (info.isError || !info.data)
    return (
      <section className="card flex-[1_1_320px]">
        <ErrorCard compact title="Couldn't load system info" onRetry={() => info.refetch()} />
      </section>
    );
  const data = info.data;
  return (
    <section className="card flex min-w-0 flex-[1_1_320px] flex-col p-[22px]">
      <h2 className="m-0 mb-2 text-[17px] font-semibold">
        System info <span className="text-[13px] font-normal text-ink-3">· read-only</span>
      </h2>
      <InfoRow label="Pages refresh">Every {data.pollIntervalSeconds} seconds</InfoRow>
      <InfoRow label="Live updates (instant)">{data.realtimeEnabled ? 'On' : 'Off'}</InfoRow>
      <InfoRow label="Readings kept for">{data.retention.readingsDays} days</InfoRow>
      <InfoRow label="Status check">
        every {data.evaluatorIntervalSeconds}s
        {data.lastEvaluationAt ? ` · last ${formatClock(data.lastEvaluationAt)}` : ''}
      </InfoRow>
      <InfoRow label="Background jobs">
        <span className={data.workerHealthy ? 'text-online-fg' : 'text-offline-text'}>
          {data.workerHealthy ? 'Working' : 'Not responding'}
        </span>
      </InfoRow>
      <InfoRow label="Updates from ships">
        <span className={data.dataFeedStalled ? 'text-offline-text' : 'text-online-fg'}>
          {data.dataFeedStalled ? 'Not arriving · statuses paused' : 'Arriving'}
        </span>
      </InfoRow>
      <InfoRow label="Database">
        <span className={data.databaseReachable ? 'text-online-fg' : 'text-offline-text'}>
          {data.databaseReachable ? 'Reachable' : 'Not reachable'}
        </span>
      </InfoRow>
      <p className="mb-0 mt-3 text-[13px] leading-relaxed text-ink-3">
        Want changes to appear instantly instead of every {data.pollIntervalSeconds} seconds? Ask your tech team to turn
        on live updates in the server setup. If live updates ever drop, pages go back to refreshing every{' '}
        {data.pollIntervalSeconds} seconds by themselves.
      </p>
    </section>
  );
}

/** Admin › Settings: settings that are the same for all ships, plus read-only system info. */
export function SettingsPage() {
  const settings = useSettings();
  return (
    <main className="page-main">
      <div>
        <h1 className="page-title">Settings</h1>
        <p className="page-subtitle">
          Settings that are the same for all ships, unless an admin sets something for one ship only.
        </p>
      </div>
      <div className="flex flex-wrap items-start gap-5">
        {settings.isPending && (
          <section className="card flex-[2_1_480px]">
            <SkeletonRows rows={4} />
          </section>
        )}
        {settings.isError && (
          <section className="card flex-[2_1_480px]">
            <ErrorCard title="Couldn't load settings" onRetry={() => settings.refetch()} />
          </section>
        )}
        {settings.data && <SettingsForm settings={settings.data} />}
        <SystemInfoCard />
      </div>
    </main>
  );
}
