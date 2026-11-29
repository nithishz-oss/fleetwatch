import { LIMITS } from '@fleet/contracts';
import type { Queryable } from './pool';

export interface StoredSettings {
  missedReportsDefault: number;
  pollIntervalSeconds: number;
}

export const DEFAULT_SETTINGS: StoredSettings = {
  missedReportsDefault: LIMITS.missedUpdatesDefault,
  pollIntervalSeconds: LIMITS.pollIntervalSecondsDefault,
};

const isWholeNumberBetween = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

/** Reads settings; any missing or invalid stored value falls back to the safe default. */
export async function loadSettings(db: Queryable): Promise<StoredSettings> {
  const { rows } = await db.query<{ key: string; value: unknown }>(
    "SELECT key, value FROM settings WHERE key IN ('missed_reports_default', 'poll_interval_seconds')",
  );
  const byKey = new Map(rows.map((row) => [row.key, row.value]));
  const missed = byKey.get('missed_reports_default');
  const poll = byKey.get('poll_interval_seconds');
  return {
    missedReportsDefault: isWholeNumberBetween(missed, LIMITS.missedUpdates.min, LIMITS.missedUpdates.max)
      ? missed
      : DEFAULT_SETTINGS.missedReportsDefault,
    pollIntervalSeconds: isWholeNumberBetween(poll, 5, 300) ? poll : DEFAULT_SETTINGS.pollIntervalSeconds,
  };
}

export interface SimulatorState {
  running: boolean;
  speed: number;
}

/** Simulator on/off and speed, kept in the settings table. */
export async function loadSimulatorState(db: Queryable): Promise<SimulatorState> {
  const { rows } = await db.query<{ value: Partial<SimulatorState> }>("SELECT value FROM settings WHERE key = 'sim_state'");
  const value = rows[0]?.value ?? {};
  return { running: value.running ?? true, speed: [1, 5, 10].includes(value.speed ?? 1) ? (value.speed ?? 1) : 1 };
}
