import { LIMITS } from '@fleet/contracts';

export const DEFAULT_SETTINGS = {
  missedReportsDefault: LIMITS.missedUpdatesDefault,
  pollIntervalSeconds: LIMITS.pollIntervalSecondsDefault,
};

const isWholeNumberBetween = (value, min, max) =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

/** Reads settings; any missing or invalid stored value falls back to the safe default. */
export async function loadSettings(db) {
  const { rows } = await db.query(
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

/** Simulator on/off and speed, kept in the settings table. */
export async function loadSimulatorState(db) {
  const { rows } = await db.query("SELECT value FROM settings WHERE key = 'sim_state'");
  const value = rows[0]?.value ?? {};
  return { running: value.running ?? true, speed: [1, 5, 10].includes(value.speed ?? 1) ? (value.speed ?? 1) : 1 };
}
