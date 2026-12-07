import { useEffect, useState } from 'react';
import { ErrorCard, SkeletonRows } from '../../shared/ui/States';
import { useToast } from '../../shared/ui/toast';
import { formatTime, providerName } from '../../shared/format';
import {
  useFleetForPicker,
  useRunningProblems,
  useSetRunning,
  useSetSpeed,
  useSimulatorState,
  useStartProblem,
  useUndoProblem,
} from './api';

const SCENARIOS = [
  {
    value: 'PRIMARY_OFFLINE',
    title: 'Cut the main internet',
    effect: '→ ship switches to backup',
    short: 'Main internet cut',
  },
  {
    value: 'DEGRADE_LATENCY',
    title: 'Make it slow (high delay)',
    effect: 'delay goes over the limit',
    short: 'Slow (high delay)',
  },
  {
    value: 'DEGRADE_THROUGHPUT',
    title: 'Make downloads slow',
    effect: 'speed drops under the limit',
    short: 'Slow downloads',
  },
  { value: 'PACKET_LOSS', title: 'Drop data', effect: 'packet loss goes over the limit', short: 'Dropping data' },
  {
    value: 'ALL_OFFLINE',
    title: 'Cut all internet',
    effect: '→ vessel Offline, critical alert',
    short: 'All internet cut',
  },
  {
    value: 'LATENCY_SPIKE',
    title: 'One bad reading',
    effect: 'should not change the status',
    short: 'One bad reading',
  },
];

const PROBLEMS_SHOWN = 10;

function ControlsCard() {
  const state = useSimulatorState();
  const setRunning = useSetRunning();
  const setSpeed = useSetSpeed();
  const showToast = useToast();
  if (state.isPending)
    return (
      <section className="card">
        <SkeletonRows rows={2} />
      </section>
    );
  if (state.isError || !state.data)
    return (
      <section className="card">
        <ErrorCard compact title="Couldn't load test data controls" onRetry={() => state.refetch()} />
      </section>
    );
  const data = state.data;
  const stats = [
    { value: data.running ? data.updatesLastMinute : 0, label: 'updates a minute' },
    { value: data.linksWatched, label: 'pretend internet services' },
    { value: data.rejected, label: 'rejected' },
    { value: data.duplicates, label: 'repeats ignored' },
  ];
  return (
    <section className="card flex flex-wrap items-center gap-x-8 gap-y-4 px-[22px] py-5">
      <div className="flex items-center gap-3">
        <span
          className={`pill px-3 py-1 text-[13px] ${data.running ? 'bg-online-bg text-online-fg' : 'bg-[#E2E8F0] text-[#334155]'}`}
        >
          <span className={`h-2 w-2 rounded-full ${data.running ? 'bg-online' : 'bg-[#64748B]'}`} aria-hidden="true" />
          {data.running ? 'Running' : 'Stopped'}
        </span>
        <button
          type="button"
          className={`btn h-[42px] text-white ${data.running ? 'bg-offline-text hover:bg-offline-fg' : 'bg-primary hover:bg-primary-dark'}`}
          disabled={setRunning.isPending}
          onClick={() =>
            setRunning.mutate(!data.running, {
              onSuccess: (next) =>
                showToast(
                  next.running
                    ? 'Test data started'
                    : 'Test data stopped · with no updates arriving from any ship, statuses pause after 3 minutes',
                  'success',
                ),
              onError: (error) => showToast(error.message, 'error'),
            })
          }
        >
          {data.running ? 'Stop test data' : 'Start test data'}
        </button>
      </div>
      <label className="flex items-center gap-2.5 text-[13px] font-semibold">
        Speed
        <select
          className="input h-10 w-auto font-normal"
          value={data.speed}
          disabled={setSpeed.isPending}
          onChange={(event) =>
            setSpeed.mutate(Number(event.target.value), {
              onSuccess: (next) =>
                showToast(
                  next.speed === 1
                    ? 'Speed set to real time'
                    : `Speed set to ${next.speed}× · random problems happen ${next.speed}× more often`,
                  'success',
                ),
              onError: (error) => showToast(error.message, 'error'),
            })
          }
        >
          <option value={1}>1× real time</option>
          <option value={5}>5×</option>
          <option value={10}>10×</option>
        </select>
      </label>
      <div className="flex flex-wrap gap-6 text-[13px] text-ink-2">
        {stats.map((stat) => (
          <span key={stat.label} className="flex flex-col">
            <strong className="font-mono text-xl text-ink">{stat.value}</strong>
            {stat.label}
          </span>
        ))}
      </div>
    </section>
  );
}

function vesselLabel(vessel) {
  if (!vessel.activeLink) return vessel.name;
  return `${vessel.name} · ${providerName(vessel.activeLink.provider)} ${vessel.activeLink.role === 'PRIMARY' ? 'main' : 'backup'}${vessel.onBackup ? ' (using backup)' : ''}`;
}

function CauseProblemCard() {
  const fleet = useFleetForPicker();
  const start = useStartProblem();
  const showToast = useToast();
  const [vesselId, setVesselId] = useState('');
  const [duration, setDuration] = useState('');
  const vessels = fleet.data?.data ?? [];
  useEffect(() => {
    if (!vesselId && vessels[0]) setVesselId(vessels[0].id);
  }, [vesselId, vessels]);
  const vesselName = vessels.find((vessel) => vessel.id === vesselId)?.name ?? 'the vessel';

  function causeProblem(scenario) {
    if (!vesselId) return;
    start.mutate(
      { vesselId, scenario: scenario.value, durationMinutes: duration ? Number(duration) : null },
      {
        onSuccess: () =>
          showToast(`${scenario.short} on ${vesselName}. Watch its status change within about 2 minutes.`, 'success'),
        onError: (error) => showToast(error.message, 'error'),
      },
    );
  }

  return (
    <section className="card flex min-w-0 flex-[3_1_480px] flex-col gap-4 p-[22px]">
      <h2 className="m-0 text-[17px] font-semibold">Cause a problem on purpose</h2>
      <label className="label">
        Vessel
        <select
          className="input h-[42px] font-normal"
          value={vesselId}
          onChange={(event) => setVesselId(event.target.value)}
          disabled={fleet.isPending}
        >
          {vessels.map((vessel) => (
            <option key={vessel.id} value={vessel.id}>
              {vesselLabel(vessel)}
            </option>
          ))}
        </select>
      </label>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-2.5">
        {SCENARIOS.map((scenario) => (
          <button
            key={scenario.value}
            type="button"
            disabled={!vesselId || start.isPending}
            onClick={() => causeProblem(scenario)}
            className="flex min-h-[64px] flex-col items-start justify-center gap-1 rounded-[10px] border border-line-input bg-white px-3.5 py-2.5 text-left hover:border-primary hover:bg-primary-soft disabled:opacity-50"
          >
            <span className="text-sm font-semibold">{scenario.title}</span>
            <span className="text-xs text-ink-3">{scenario.effect}</span>
          </button>
        ))}
      </div>
      <label className="label max-w-[320px]">
        For how long
        <select
          className="input h-[42px] font-normal"
          value={duration}
          onChange={(event) => setDuration(event.target.value)}
        >
          <option value="">Until I undo it</option>
          <option value="5">5 minutes</option>
          <option value="15">15 minutes</option>
        </select>
      </label>
    </section>
  );
}

function problemLine(problem) {
  const name = SCENARIOS.find((scenario) => scenario.value === problem.scenario)?.short ?? problem.scenario;
  return problem.endsAt
    ? `${name} · ends ${formatTime(problem.endsAt)}`
    : `${name} · since ${formatTime(problem.startedAt)}`;
}

function RunningProblemsCard() {
  const problems = useRunningProblems();
  const undo = useUndoProblem();
  const showToast = useToast();
  const [isShowingAll, setShowingAll] = useState(false);
  const list = problems.data ?? [];
  const shown = isShowingAll ? list : list.slice(0, PROBLEMS_SHOWN);
  return (
    <section className="card flex min-w-0 flex-[2_1_320px] flex-col">
      <div className="border-b border-line-soft px-[22px] py-4">
        <h2 className="m-0 text-[17px] font-semibold">Problems running now</h2>
      </div>
      {problems.isPending && <SkeletonRows rows={3} />}
      {problems.isError && (
        <ErrorCard compact title="Couldn't load running problems" onRetry={() => problems.refetch()} />
      )}
      {problems.data && list.length === 0 && (
        <p className="m-0 px-[22px] py-5 text-[13px] text-ink-3">
          Nothing running. Use the buttons to cause a problem on purpose.
        </p>
      )}
      {shown.map((problem) => (
        <div key={problem.id} className="flex items-center gap-3 border-b border-line-soft px-[22px] py-3">
          <div className="min-w-0 flex-1">
            <strong className="text-sm">{problem.vesselName}</strong>
            <div className="text-[13px] text-ink-2">{problemLine(problem)}</div>
          </div>
          <button
            type="button"
            className="btn-secondary h-9 px-3"
            disabled={undo.isPending}
            onClick={() =>
              undo.mutate(problem.id, {
                onSuccess: () =>
                  showToast(`Undone on ${problem.vesselName} · it recovers within a few minutes`, 'success'),
                onError: (error) => showToast(error.message, 'error'),
              })
            }
          >
            Undo
          </button>
        </div>
      ))}
      {list.length > PROBLEMS_SHOWN && (
        <button type="button" className="btn-ghost m-2 self-start" onClick={() => setShowingAll((value) => !value)}>
          {isShowingAll ? 'Show fewer' : `Show more (${list.length - PROBLEMS_SHOWN})`}
        </button>
      )}
    </section>
  );
}

/** Admin › Test Data: the simulator's controls. */
export function TestDataPage() {
  return (
    <main className="page-main">
      <div>
        <h1 className="page-title">Test data controls</h1>
        <p className="page-subtitle">
          Pretend ships that send test updates the same way real ships would. Use the buttons to cause problems on
          purpose for a demo.
        </p>
      </div>
      <ControlsCard />
      <div className="flex flex-wrap items-start gap-5">
        <CauseProblemCard />
        <RunningProblemsCard />
      </div>
      <p className="m-0 text-[13px] text-ink-3">
        Small problems also happen on their own (short spikes, 3–10 minutes of slowness, the odd outage), so the fleet
        looks realistic.
      </p>
    </main>
  );
}
