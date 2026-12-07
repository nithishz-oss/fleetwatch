import { LIMITS } from '@fleet/contracts';
import { loadSettings, withTransaction } from '@fleet/db';
import { publishChange } from '../../shared/notify.js';
import { assertCan } from '../../shared/rbac.js';

const KEY_FOR_FIELD = { missedReportsDefault: 'missed_reports_default', pollIntervalSeconds: 'poll_interval_seconds' };

export function createSettingsService(deps) {
  return {
    async getSettings() {
      return loadSettings(deps.db);
    },

    async updateSettings(actor, changes) {
      assertCan(actor, 'administer');
      await withTransaction(deps.db, async (client) => {
        for (const [field, value] of Object.entries(changes)) {
          if (value === undefined) continue;
          await client.query(
            `INSERT INTO settings (key, value, updated_by, updated_at) VALUES ($1, $2, $3, now())
             ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`,
            [KEY_FOR_FIELD[field], JSON.stringify(value), actor.id],
          );
        }
      });
      await publishChange(deps.db, 'settings_changed', {});
      return loadSettings(deps.db);
    },

    async getSystemInfo() {
      const settings = await loadSettings(deps.db);
      const { rows } = await deps.db.query("SELECT value FROM settings WHERE key = 'worker_heartbeat'");
      const lastEvaluationAt = rows[0]?.value?.lastEvaluationAt ?? null;
      const dataFeedStalled = rows[0]?.value?.dataFeedStalled === true;
      const ageSeconds = lastEvaluationAt ? (Date.now() - new Date(lastEvaluationAt).getTime()) / 1000 : Infinity;
      return {
        realtimeEnabled: deps.realtimeEnabled,
        pollIntervalSeconds: settings.pollIntervalSeconds,
        retention: { readingsDays: LIMITS.historyDays },
        lastEvaluationAt,
        evaluatorIntervalSeconds: deps.evaluatorIntervalSeconds,
        workerHealthy: ageSeconds < deps.evaluatorIntervalSeconds * 3,
        databaseReachable: true,
        dataFeedStalled,
      };
    },
  };
}
