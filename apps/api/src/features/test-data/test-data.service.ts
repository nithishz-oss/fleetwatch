import { type ScenarioDto, type SimulatorStateDto, startScenarioSchema } from '@fleet/contracts';
import { type Db, loadSimulatorState } from '@fleet/db';
import type { z } from 'zod';
import { ConflictError, NotFoundError } from '../../shared/errors';
import type { Actor } from '../../shared/http';
import { assertCan } from '../../shared/rbac';
import { iso } from '../../shared/time';

// "One bad reading" lasts just long enough for a single update.
const SPIKE_SECONDS = 25;

export function createTestDataService(deps: { db: Db }) {
  async function saveSimulatorState(running: boolean, speed: number) {
    await deps.db.query(
      `INSERT INTO settings (key, value) VALUES ('sim_state', $1)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = now()`,
      [JSON.stringify({ running, speed })],
    );
  }

  return {
    async getState(actor: Actor): Promise<SimulatorStateDto> {
      assertCan(actor, 'administer');
      const state = await loadSimulatorState(deps.db);
      const { rows } = await deps.db.query(`
        SELECT (SELECT count(*) FROM metrics_raw WHERE recorded_at > now() - interval '1 minute') AS updates,
               (SELECT count(*) FROM links l JOIN vessels v ON v.id = l.vessel_id AND v.decommissioned_at IS NULL WHERE l.is_active) AS links,
               (SELECT value FROM settings WHERE key = 'sim_stats') AS stats`);
      const stats = rows[0].stats ?? {};
      return {
        ...state,
        linksWatched: rows[0].links,
        updatesLastMinute: rows[0].updates,
        rejected: stats.rejected ?? 0,
        duplicates: stats.duplicates ?? 0,
      };
    },

    async setRunning(actor: Actor, running: boolean): Promise<SimulatorStateDto> {
      assertCan(actor, 'administer');
      const state = await loadSimulatorState(deps.db);
      await saveSimulatorState(running, state.speed);
      return this.getState(actor);
    },

    async setSpeed(actor: Actor, speed: number): Promise<SimulatorStateDto> {
      assertCan(actor, 'administer');
      const state = await loadSimulatorState(deps.db);
      await saveSimulatorState(state.running, speed);
      return this.getState(actor);
    },

    async listProblems(actor: Actor): Promise<ScenarioDto[]> {
      assertCan(actor, 'administer');
      const { rows } = await deps.db.query(`
        SELECT s.id, s.vessel_id, v.name AS vessel_name, s.scenario, s.started_at, s.ends_at
        FROM sim_scenarios s JOIN vessels v ON v.id = s.vessel_id
        WHERE s.ends_at IS NULL OR s.ends_at > now() ORDER BY s.started_at DESC LIMIT 100`);
      return rows.map((row) => ({
        id: row.id,
        vesselId: row.vessel_id,
        vesselName: row.vessel_name,
        scenario: row.scenario,
        startedAt: row.started_at.toISOString(),
        endsAt: iso(row.ends_at),
      }));
    },

    /** "Cause a problem on purpose" — the simulator picks it up within 5 seconds. */
    async startProblem(actor: Actor, input: z.infer<typeof startScenarioSchema>): Promise<ScenarioDto[]> {
      assertCan(actor, 'administer');
      const { rows } = await deps.db.query('SELECT 1 FROM vessels WHERE id = $1 AND decommissioned_at IS NULL', [input.vesselId]);
      if (rows.length === 0) throw new NotFoundError('vessel');
      const { rows: running } = await deps.db.query(
        'SELECT 1 FROM sim_scenarios WHERE vessel_id = $1 AND scenario = $2 AND (ends_at IS NULL OR ends_at > now())',
        [input.vesselId, input.scenario],
      );
      if (running.length > 0) throw new ConflictError('This problem is already running on this vessel. Undo it first.');
      const durationSeconds = input.scenario === 'LATENCY_SPIKE' ? SPIKE_SECONDS : (input.durationMinutes ?? 0) * 60;
      await deps.db.query(
        `INSERT INTO sim_scenarios (vessel_id, scenario, ends_at, created_by)
         VALUES ($1, $2, CASE WHEN $3::int > 0 THEN now() + make_interval(secs => $3::int) END, $4)`,
        [input.vesselId, input.scenario, durationSeconds, actor.id],
      );
      return this.listProblems(actor);
    },

    /** Undo: ends the problem now. Undoing a problem that already ended does nothing. */
    async stopProblem(actor: Actor, id: string): Promise<void> {
      assertCan(actor, 'administer');
      const { rows } = await deps.db.query('SELECT 1 FROM sim_scenarios WHERE id = $1', [id]);
      if (rows.length === 0) throw new NotFoundError('problem');
      await deps.db.query('UPDATE sim_scenarios SET ends_at = now() WHERE id = $1 AND (ends_at IS NULL OR ends_at > now())', [id]);
    },
  };
}
