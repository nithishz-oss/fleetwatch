import { describe, expect, it } from 'vitest';
import {
  UNKNOWN_ID,
  expectError,
  expectValidationError,
  hasTestDatabase,
  retiredVesselId,
  useTestApi,
  vesselIdByName,
} from './helpers.js';

const SECOND = 1000;
const MINUTE = 60 * SECOND;

describe.skipIf(!hasTestDatabase)('settings and test data (integration)', () => {
  const api = useTestApi('fleetwatch_test_settings');

  describe('GET/PATCH /settings', () => {
    it('everyone signed in can read the settings', async () => {
      for (const user of ['admin', 'viewer']) {
        const response = await api.as(user).get('/settings');
        expect(response.status).toBe(200);
        expect(response.body).toEqual({ missedReportsDefault: 4, pollIntervalSeconds: 30 });
      }
      expectError(await api.anonymous.get('/settings'), 401);
    });

    it('accepts missed updates from 2 to 20 and refresh every 15, 30 or 60 seconds', async () => {
      expect((await api.as('admin').patch('/settings', { missedReportsDefault: 2 })).body.missedReportsDefault).toBe(2);
      expect(
        (await api.as('admin').patch('/settings', { missedReportsDefault: 20, pollIntervalSeconds: 15 })).body,
      ).toEqual({
        missedReportsDefault: 20,
        pollIntervalSeconds: 15,
      });
      expect((await api.as('admin').patch('/settings', {})).body).toEqual({
        missedReportsDefault: 20,
        pollIntervalSeconds: 15,
      });
      expect(
        (await api.as('admin').patch('/settings', { missedReportsDefault: 4, pollIntervalSeconds: 30 })).status,
      ).toBe(200);
    });

    it('rejects values outside the allowed choices in plain words', async () => {
      for (const value of [1, 21, 3.5, 'four', null]) {
        expect(
          expectValidationError(
            await api.as('admin').patch('/settings', { missedReportsDefault: value }),
            'missedReportsDefault',
          ).message,
        ).toBe('Enter a whole number from 2 to 20.');
      }
      for (const value of [45, 0, 'often']) {
        expect(
          expectValidationError(
            await api.as('admin').patch('/settings', { pollIntervalSeconds: value }),
            'pollIntervalSeconds',
          ).message,
        ).toBe('Pick 15, 30 or 60 seconds.');
      }
      expectValidationError(await api.as('admin').patch('/settings', { retentionDays: 90 }), 'retentionDays');
      expect((await api.as('admin').get('/settings')).body).toEqual({
        missedReportsDefault: 4,
        pollIntervalSeconds: 30,
      });
    });

    it('only admins change settings', async () => {
      expectError(await api.as('operator').patch('/settings', { missedReportsDefault: 5 }), 403, 'FORBIDDEN');
      expectError(await api.as('viewer').patch('/settings', { missedReportsDefault: 5 }), 403);
      expectError(await api.anonymous.patch('/settings', { missedReportsDefault: 5 }), 401);
    });

    it('a stored setting that is invalid falls back to the safe default', async () => {
      await api.db.query("UPDATE settings SET value = '\"lots\"' WHERE key = 'missed_reports_default'");
      expect((await api.as('viewer').get('/settings')).body.missedReportsDefault).toBe(4);
      await api.db.query("UPDATE settings SET value = '4' WHERE key = 'missed_reports_default'");
    });
  });

  describe('GET /system/info', () => {
    it('describes how the system is running', async () => {
      const response = await api.as('viewer').get('/system/info');
      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        realtimeEnabled: false,
        pollIntervalSeconds: 30,
        retention: { readingsDays: 30 },
        lastEvaluationAt: null,
        evaluatorIntervalSeconds: expect.any(Number),
        workerHealthy: false,
        databaseReachable: true,
        dataFeedStalled: false,
      });
      expectError(await api.anonymous.get('/system/info'), 401);
    });

    it('reports a healthy worker after a recent evaluation', async () => {
      await api.db.query(
        `INSERT INTO settings (key, value) VALUES ('worker_heartbeat', jsonb_build_object('lastEvaluationAt', now()))
         ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
      );
      const response = await api.as('viewer').get('/system/info');
      expect(response.body).toMatchObject({ workerHealthy: true, lastEvaluationAt: expect.any(String) });
    });
  });

  describe('test data: simulator state', () => {
    it('shows the simulator state to admins only', async () => {
      const response = await api.as('admin').get('/test-data');
      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        running: true,
        speed: 1,
        linksWatched: expect.any(Number),
        updatesLastMinute: expect.any(Number),
        rejected: 0,
        duplicates: 0,
      });
      expect(response.body.linksWatched).toBeGreaterThan(50);
      expectError(await api.as('operator').get('/test-data'), 403);
      expectError(await api.anonymous.get('/test-data'), 401);
    });

    it('starts, stops and changes speed', async () => {
      expect((await api.as('admin').post('/test-data/stop')).body.running).toBe(false);
      expect((await api.as('admin').patch('/test-data/speed', { speed: 10 })).body).toMatchObject({
        running: false,
        speed: 10,
      });
      expect((await api.as('admin').post('/test-data/start')).body).toMatchObject({ running: true, speed: 10 });
      expect((await api.as('admin').patch('/test-data/speed', { speed: 1 })).body.speed).toBe(1);
      expectError(await api.as('operator').post('/test-data/stop'), 403);
      expectError(await api.as('viewer').patch('/test-data/speed', { speed: 5 }), 403);
    });

    it('only offers 1×, 5× and 10×', async () => {
      for (const speed of [3, 0, 100, 'fast', undefined]) {
        expect(expectValidationError(await api.as('admin').patch('/test-data/speed', { speed }), 'speed').message).toBe(
          'Pick 1×, 5× or 10×.',
        );
      }
      expectValidationError(await api.as('admin').patch('/test-data/speed', { speed: 5, running: false }), 'running');
    });
  });

  describe('test data: problems caused on purpose', () => {
    const start = (body) => api.as('admin').post('/test-data/problems', body);
    const running = async () => (await api.as('admin').get('/test-data/problems')).body;

    it('starts a problem (201) and lists it; the same problem twice is refused (409)', async () => {
      const vesselId = await vesselIdByName(api.db, 'Tug Al Hamriya');
      const response = await start({ vesselId, scenario: 'PRIMARY_OFFLINE' });
      expect(response.status).toBe(201);
      const problem = response.body.find((item) => item.vesselId === vesselId && item.scenario === 'PRIMARY_OFFLINE');
      expect(problem).toMatchObject({ vesselName: 'Tug Al Hamriya', endsAt: null, startedAt: expect.any(String) });
      expect((await running()).map((item) => item.id)).toContain(problem?.id);

      const twice = expectError(await start({ vesselId, scenario: 'PRIMARY_OFFLINE' }), 409, 'CONFLICT');
      expect(twice.message).toBe('This problem is already running on this vessel. Undo it first.');
      // A different problem on the same vessel is fine.
      expect((await start({ vesselId, scenario: 'PACKET_LOSS' })).status).toBe(201);
    });

    it('ends after 5 or 15 minutes when asked; "one bad reading" ends by itself within seconds', async () => {
      const vesselId = await vesselIdByName(api.db, 'Tug Al Hamriya');
      const endsIn = (problem) => new Date(problem?.endsAt).getTime() - new Date(problem?.startedAt).getTime();
      const find = (list, scenario) => list.find((item) => item.vesselId === vesselId && item.scenario === scenario);

      expect(
        endsIn(
          find((await start({ vesselId, scenario: 'DEGRADE_LATENCY', durationMinutes: 5 })).body, 'DEGRADE_LATENCY'),
        ),
      ).toBe(5 * MINUTE);
      expect(
        endsIn(
          find(
            (await start({ vesselId, scenario: 'DEGRADE_THROUGHPUT', durationMinutes: 15 })).body,
            'DEGRADE_THROUGHPUT',
          ),
        ),
      ).toBe(15 * MINUTE);
      const spike = find(
        (await start({ vesselId, scenario: 'LATENCY_SPIKE', durationMinutes: 15 })).body,
        'LATENCY_SPIKE',
      );
      expect(endsIn(spike)).toBe(25 * SECOND);
    });

    it('checks the vessel, the problem and the duration', async () => {
      const vesselId = await vesselIdByName(api.db, 'Tug Al Hamriya');
      expect(expectError(await start({ vesselId: UNKNOWN_ID, scenario: 'ALL_OFFLINE' }), 404).message).toBe(
        "We couldn't find this vessel. It may have been removed.",
      );
      expectError(await start({ vesselId: await retiredVesselId(api.db), scenario: 'ALL_OFFLINE' }), 404);
      expectValidationError(await start({ vesselId: 'tug', scenario: 'ALL_OFFLINE' }), 'vesselId');
      expect(expectValidationError(await start({ vesselId, scenario: 'SINK' }), 'scenario').message).toBe(
        'Pick a problem to cause.',
      );
      expect(expectValidationError(await start({ vesselId }), 'scenario').message).toBe('Pick a problem to cause.');
      for (const durationMinutes of [10, 0, 'long']) {
        expect(
          expectValidationError(await start({ vesselId, scenario: 'ALL_OFFLINE', durationMinutes }), 'durationMinutes')
            .message,
        ).toBe('Pick 5 or 15 minutes.');
      }
      expectValidationError(await start({ vesselId, scenario: 'ALL_OFFLINE', linkId: UNKNOWN_ID }), 'linkId');
      expectError(await api.as('operator').post('/test-data/problems', { vesselId, scenario: 'ALL_OFFLINE' }), 403);
      expectError(await api.as('viewer').get('/test-data/problems'), 403);
    });

    it('undo ends a problem now (204), again is harmless, unknown ones are 404', async () => {
      const vesselId = await vesselIdByName(api.db, 'Tug Al Hamriya');
      const problem = (await start({ vesselId, scenario: 'ALL_OFFLINE' })).body.find(
        (item) => item.vesselId === vesselId && item.scenario === 'ALL_OFFLINE',
      );
      expect((await api.as('admin').delete(`/test-data/problems/${problem.id}`)).status).toBe(204);
      expect((await running()).map((item) => item.id)).not.toContain(problem.id);
      expect((await api.as('admin').delete(`/test-data/problems/${problem.id}`)).status).toBe(204);
      // Once undone, it can be started again.
      expect((await start({ vesselId, scenario: 'ALL_OFFLINE' })).status).toBe(201);

      expect(expectError(await api.as('admin').delete(`/test-data/problems/${UNKNOWN_ID}`), 404).message).toBe(
        "We couldn't find this problem. It may have been removed.",
      );
      expectValidationError(await api.as('admin').delete('/test-data/problems/123'), 'id');
      expectError(await api.as('operator').delete(`/test-data/problems/${problem.id}`), 403);
    });
  });
});
