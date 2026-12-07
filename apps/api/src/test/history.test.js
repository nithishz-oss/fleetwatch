import { beforeAll, describe, expect, it } from 'vitest';
import {
  UNKNOWN_ID,
  activeLinkIds,
  expectError,
  expectValidationError,
  hasTestDatabase,
  useTestApi,
  vesselIdByName,
} from './helpers.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** A `from`/`to` query ending a minute ago (so "to" is never in the future). */
function lastPeriod(lengthMs) {
  const to = Date.now() - MINUTE;
  return { from: new Date(to - lengthMs).toISOString(), to: new Date(to).toISOString() };
}

describe.skipIf(!hasTestDatabase)('vessel history and metrics (integration)', () => {
  const api = useTestApi('fleetwatch_test_history');
  let vesselId;
  let mainLinkId;
  let backupLinkId;
  let otherVesselLinkId;
  /** Start of the 30-second group the test readings fall in; chart groups start at `from`. */
  let groupStart;
  const periodAroundReadings = () => ({
    from: new Date(groupStart - 40 * MINUTE).toISOString(),
    to: new Date(groupStart + 20 * MINUTE).toISOString(),
  });

  beforeAll(async () => {
    vesselId = await vesselIdByName(api.db, 'Tug Al Hamriya');
    const links = await activeLinkIds(api.db, vesselId);
    mainLinkId = links.find((link) => link.role === 'PRIMARY')?.id;
    backupLinkId = links.find((link) => link.role === 'BACKUP')?.id;
    const otherVessel = await api.db.query(
      'SELECT id FROM vessels WHERE id <> $1 AND decommissioned_at IS NULL LIMIT 1',
      [vesselId],
    );
    otherVesselLinkId = (await activeLinkIds(api.db, otherVessel.rows[0].id))[0].id;

    // Two readings in the same 30-second group 20 minutes ago, and one backup reading.
    groupStart = Math.floor((Date.now() - 20 * MINUTE) / 30_000) * 30_000;
    await api.db.query(
      `INSERT INTO metrics_raw (link_id, recorded_at, latency_ms, download_mbps, upload_mbps, packet_loss_pct) VALUES
         ($1, $3, 100, 50, 10, 1), ($1, $4, 300, 30, 6, 3), ($2, $3, 700, 2, 1, 0.5)`,
      [mainLinkId, backupLinkId, new Date(groupStart + 1_000), new Date(groupStart + 11_000)],
    );
    // Main internet down for 10 minutes, 2 hours ago.
    await api.db.query(
      `INSERT INTO status_changes (subject_type, subject_id, from_status, to_status, cause, changed_at) VALUES
         ('VESSEL', $1, 'ONLINE', 'DEGRADED', 'FAILOVER', now() - interval '2 hours'),
         ('VESSEL', $1, 'DEGRADED', 'ONLINE', 'NONE', now() - interval '110 minutes')`,
      [vesselId],
    );
  });

  describe('GET /vessels/:id/metrics', () => {
    it('groups readings per link with average, worst and thresholds', async () => {
      const response = await api.as('viewer').get(`/vessels/${vesselId}/metrics`, periodAroundReadings());
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ bucketSeconds: 30, from: expect.any(String), to: expect.any(String) });
      const main = response.body.series.find((series) => series.linkId === mainLinkId);
      expect(main).toMatchObject({ role: 'PRIMARY', provider: expect.any(String), technology: expect.any(String) });
      expect(main.thresholds.latencyMaxMs).toEqual(expect.any(Number));
      expect(main.points).toEqual([
        {
          t: expect.any(String),
          latencyAvg: 200,
          latencyMax: 300,
          downloadAvg: 40,
          downloadMin: 30,
          uploadAvg: 8,
          uploadMin: 6,
          lossAvg: 2,
          lossMax: 3,
          readings: 2,
        },
      ]);
    });

    it('picks the group size from the range length', async () => {
      const cases = [
        [15 * MINUTE, 30],
        [6 * HOUR, 30],
        [6 * HOUR + MINUTE, 60],
        [DAY, 60],
        [DAY + MINUTE, 900],
        [7 * DAY, 900],
        [7 * DAY + MINUTE, 3600],
        [29 * DAY, 3600],
      ];
      for (const [length, bucketSeconds] of cases) {
        const response = await api.as('viewer').get(`/vessels/${vesselId}/metrics`, lastPeriod(length));
        expect(response.status, `${length / MINUTE} minutes`).toBe(200);
        expect(response.body.bucketSeconds, `${length / MINUTE} minutes`).toBe(bucketSeconds);
      }
    });

    it('shows only one connection with linkId', async () => {
      const response = await api
        .as('viewer')
        .get(`/vessels/${vesselId}/metrics`, { ...periodAroundReadings(), linkId: backupLinkId });
      expect(response.status).toBe(200);
      expect(response.body.series.map((series) => series.linkId)).toEqual([backupLinkId]);
      expect(response.body.series[0].points[0]).toMatchObject({ latencyAvg: 700, readings: 1 });
    });

    it('404 for a connection that belongs to another vessel or does not exist', async () => {
      const foreign = expectError(
        await api.as('viewer').get(`/vessels/${vesselId}/metrics`, { ...lastPeriod(HOUR), linkId: otherVesselLinkId }),
        404,
      );
      expect(foreign.message).toBe("We couldn't find this internet connection. It may have been removed.");
      expectError(
        await api.as('viewer').get(`/vessels/${vesselId}/metrics`, { ...lastPeriod(HOUR), linkId: UNKNOWN_ID }),
        404,
      );
      expectValidationError(
        await api.as('viewer').get(`/vessels/${vesselId}/metrics`, { ...lastPeriod(HOUR), linkId: 'main' }),
        'linkId',
      );
    });

    it('returns empty series for a quiet period', async () => {
      const to = Date.now() - 10 * DAY;
      const response = await api
        .as('viewer')
        .get(`/vessels/${vesselId}/metrics`, {
          from: new Date(to - HOUR).toISOString(),
          to: new Date(to).toISOString(),
        });
      expect(response.status).toBe(200);
      for (const series of response.body.series) expect(series.points).toEqual([]);
    });
  });

  describe('range rules (metrics and history)', () => {
    const endpoints = ['metrics', 'history'];

    it('refuses an end before or equal to the start', async () => {
      const { from, to } = lastPeriod(HOUR);
      for (const endpoint of endpoints) {
        expect(
          expectError(
            await api.as('viewer').get(`/vessels/${vesselId}/${endpoint}`, { from: to, to: from }),
            400,
            'BAD_REQUEST',
          ).message,
        ).toBe('Pick an end time after the start time.');
        expectError(await api.as('viewer').get(`/vessels/${vesselId}/${endpoint}`, { from: to, to }), 400);
      }
    });

    it('needs at least 15 minutes', async () => {
      for (const endpoint of endpoints) {
        expect(
          expectError(await api.as('viewer').get(`/vessels/${vesselId}/${endpoint}`, lastPeriod(14 * MINUTE)), 400)
            .message,
        ).toBe('Choose a range of at least 15 minutes.');
        expect((await api.as('viewer').get(`/vessels/${vesselId}/${endpoint}`, lastPeriod(15 * MINUTE))).status).toBe(
          200,
        );
      }
    });

    it('only covers the last 30 days and never the future', async () => {
      const now = Date.now();
      for (const endpoint of endpoints) {
        const tooOld = { from: new Date(now - 31 * DAY).toISOString(), to: new Date(now - 30 * DAY).toISOString() };
        expect(expectError(await api.as('viewer').get(`/vessels/${vesselId}/${endpoint}`, tooOld), 400).message).toBe(
          'History is kept for 30 days. Pick a later start time.',
        );
        const longerThan30Days = { from: new Date(now - 31 * DAY).toISOString(), to: new Date(now).toISOString() };
        expectError(await api.as('viewer').get(`/vessels/${vesselId}/${endpoint}`, longerThan30Days), 400);
        const future = { from: new Date(now).toISOString(), to: new Date(now + HOUR).toISOString() };
        expect(expectError(await api.as('viewer').get(`/vessels/${vesselId}/${endpoint}`, future), 400).message).toBe(
          'The end time cannot be in the future.',
        );
        // "Last 30 days" sent a moment after the page loaded is still fine.
        const fullMonth = { from: new Date(now - 30 * DAY).toISOString(), to: new Date(now).toISOString() };
        expect((await api.as('viewer').get(`/vessels/${vesselId}/${endpoint}`, fullMonth)).status).toBe(200);
      }
    });

    it('rejects dates that are not ISO-8601 with a time zone', async () => {
      const { to } = lastPeriod(HOUR);
      for (const endpoint of endpoints) {
        for (const from of [
          'yesterday',
          '2026-11-29',
          '2026-11-29T10:00:00',
          '1732870000000',
          '2026-13-45T10:00:00Z',
        ]) {
          const error = expectValidationError(
            await api.as('viewer').get(`/vessels/${vesselId}/${endpoint}`, { from, to }),
            'from',
          );
          expect(error.message).toBe('Use a date and time like 2026-11-24T14:00:00Z.');
        }
        expect(
          expectValidationError(await api.as('viewer').get(`/vessels/${vesselId}/${endpoint}`, { to }), 'from').message,
        ).toBe('Pick a start time.');
        expect(
          expectValidationError(await api.as('viewer').get(`/vessels/${vesselId}/${endpoint}`, { from: to }), 'to')
            .message,
        ).toBe('Pick an end time.');
        expectValidationError(
          await api.as('viewer').get(`/vessels/${vesselId}/${endpoint}`, { ...lastPeriod(HOUR), zoom: 2 }),
          'zoom',
        );
      }
    });

    it('404 for an unknown vessel, 422 for a broken id, 401 when signed out', async () => {
      for (const endpoint of endpoints) {
        expectError(
          await api.as('viewer').get(`/vessels/${UNKNOWN_ID}/${endpoint}`, lastPeriod(HOUR)),
          404,
          'NOT_FOUND',
        );
        expectValidationError(await api.as('viewer').get(`/vessels/nope/${endpoint}`, lastPeriod(HOUR)), 'id');
        expectError(await api.anonymous.get(`/vessels/${vesselId}/${endpoint}`, lastPeriod(HOUR)), 401);
      }
    });
  });

  describe('GET /vessels/:id/history', () => {
    it('summarises the time with internet, switches to backup and what happened', async () => {
      const response = await api.as('viewer').get(`/vessels/${vesselId}/history`, lastPeriod(3 * HOUR));
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        from: expect.any(String),
        to: expect.any(String),
        switchedToBackupCount: 1,
        lastSwitchedAt: expect.any(String),
      });
      expect(response.body.hadInternetPct).toBe(100);
      expect(response.body.goodInternetPct).toBeGreaterThan(90);
      expect(response.body.goodInternetPct).toBeLessThan(100);
      expect(response.body.segments.map((segment) => segment.status)).toEqual(['ONLINE', 'DEGRADED', 'ONLINE']);
      expect(response.body.events[0]).toMatchObject({
        kind: 'FAILOVER',
        durationSeconds: 600,
        ongoing: false,
        label: expect.any(String),
      });
    });

    it('does not take a linkId', async () => {
      expectValidationError(
        await api.as('viewer').get(`/vessels/${vesselId}/history`, { ...lastPeriod(HOUR), linkId: mainLinkId }),
        'linkId',
      );
    });
  });
});
