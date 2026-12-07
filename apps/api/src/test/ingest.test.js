import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { LIMITS, RATE_LIMITS } from '@fleet/contracts';
import {
  API,
  INGEST_KEY,
  UNKNOWN_ID,
  activeLinkIds,
  backupLink,
  buildApp,
  expectError,
  expectValidationError,
  hasTestDatabase,
  mainLink,
  retiredVesselId,
  useTestApi,
  vesselBody,
  vesselIdByName,
} from './helpers.js';

const SECOND = 1000;
const HOUR = 3600 * SECOND;

describe.skipIf(!hasTestDatabase)('ingestion (integration)', () => {
  const api = useTestApi('fleetwatch_test_ingest');
  let linkId;
  let otherLinkId;
  /** Each test uses its own past times so readings never collide by accident. */
  let clockOffset = 0;

  const ingest = (body) => request(api.app).post(`${API}/ingest/metrics`).set('X-Ingest-Key', INGEST_KEY).send(body);
  const report = (overrides = {}) => ({
    linkId,
    recordedAt: new Date(Date.now() - 10 * SECOND).toISOString(),
    latencyMs: 40,
    downloadMbps: 150,
    uploadMbps: 20,
    packetLossPct: 0.2,
    ...overrides,
  });
  /** A distinct recent time, `secondsAgo` before this test's own starting point. */
  const at = (secondsAgo) => new Date(Date.now() - clockOffset - secondsAgo * SECOND).toISOString();
  const linkStatus = async (id) =>
    (await api.db.query('SELECT last_seen_at, latest_latency_ms FROM link_status WHERE link_id = $1', [id])).rows[0];

  beforeAll(async () => {
    const vesselId = await vesselIdByName(api.db, 'Tug Al Hamriya');
    const links = await activeLinkIds(api.db, vesselId);
    linkId = links[0].id;
    otherLinkId = links[1].id;
  });

  /** The main link of a brand-new vessel: nothing has been reported for it yet. */
  async function freshLinkId() {
    const vessel = await api.as('admin').post('/vessels', vesselBody());
    expect(vessel.status).toBe(201);
    return vessel.body.links[0].id;
  }

  const nextClock = () => {
    clockOffset += 20 * 60 * SECOND;
  };

  describe('ingest key', () => {
    it('is required for every ingest endpoint (401)', async () => {
      for (const path of ['/ingest/links', '/ingest/scenarios']) {
        expect(expectError(await request(api.app).get(`${API}${path}`), 401, 'UNAUTHORIZED').message).toBe(
          'Missing or wrong ingest key.',
        );
        expectError(await request(api.app).get(`${API}${path}`).set('X-Ingest-Key', 'dev-ingest-kez'), 401);
        expectError(await request(api.app).get(`${API}${path}`).set('X-Ingest-Key', 'short'), 401);
      }
      expectError(
        await request(api.app)
          .post(`${API}/ingest/metrics`)
          .send({ reports: [report()] }),
        401,
      );
      // A signed-in user's cookie is not an ingest key.
      expectError(await request(api.app).get(`${API}/ingest/links`).set('Cookie', api.cookiesOf('admin')), 401);
    });
  });

  describe('GET /ingest/links and /ingest/scenarios', () => {
    it('lists active links of active vessels with their limits', async () => {
      const response = await request(api.app).get(`${API}/ingest/links`).set('X-Ingest-Key', INGEST_KEY);
      expect(response.status).toBe(200);
      const { rows } = await api.db.query(
        'SELECT l.id FROM links l JOIN vessels v ON v.id = l.vessel_id WHERE l.is_active AND v.decommissioned_at IS NULL',
      );
      expect(response.body).toHaveLength(rows.length);
      expect(response.body[0]).toMatchObject({
        linkId: expect.any(String),
        vesselId: expect.any(String),
        role: expect.any(String),
        expectedReportIntervalSec: expect.any(Number),
        latencyMaxMs: expect.any(Number),
      });
      const retiredLinks = await activeLinkIds(api.db, await retiredVesselId(api.db));
      const listed = new Set(response.body.map((link) => link.linkId));
      for (const link of retiredLinks) expect(listed.has(link.id)).toBe(false);
    });

    it('lists the problems running now and the simulator state', async () => {
      const vesselId = await vesselIdByName(api.db, 'Tug Al Hamriya');
      await api.as('admin').post('/test-data/problems', { vesselId, scenario: 'PACKET_LOSS' });
      const response = await request(api.app).get(`${API}/ingest/scenarios`).set('X-Ingest-Key', INGEST_KEY);
      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        running: true,
        speed: 1,
        scenarios: [{ vesselId, scenario: 'PACKET_LOSS', endsAt: null }],
      });
    });
  });

  describe('POST /ingest/metrics', () => {
    it('stores readings (202) and counts duplicates within and across batches', async () => {
      nextClock();
      const reading = report({ recordedAt: at(0) });
      const first = await ingest({ reports: [reading, reading] });
      expect(first.status).toBe(202);
      expect(first.body).toEqual({ accepted: 1, duplicates: 1, rejected: [] });
      expect((await ingest({ reports: [reading] })).body).toEqual({ accepted: 0, duplicates: 1, rejected: [] });
      const { rows } = await api.db.query(
        'SELECT count(*) AS count FROM metrics_raw WHERE link_id = $1 AND recorded_at = $2',
        [linkId, reading.recordedAt],
      );
      expect(rows[0].count).toBe(1);
    });

    it('rejects bad reports one by one without failing the batch, naming the problem', async () => {
      nextClock();
      const { rows } = await api.db.query('SELECT id FROM links WHERE vessel_id = $1', [await retiredVesselId(api.db)]);
      const reports = [
        report({ recordedAt: at(0) }),
        report({ recordedAt: at(1), packetLossPct: 150 }),
        report({ recordedAt: at(2), latencyMs: -1 }),
        report({ recordedAt: at(3), downloadMbps: '150' }),
        report({ recordedAt: at(4), linkId: UNKNOWN_ID }),
        report({ recordedAt: at(5), linkId: rows[0].id }),
        report({ recordedAt: at(6), linkId: 'not-a-link' }),
        report({ recordedAt: at(7), uploadMbps: undefined }),
        report({ recordedAt: at(8), jitterMs: 3 }),
        report({ recordedAt: 'yesterday' }),
        null,
        report({ recordedAt: at(9), linkId: otherLinkId }),
      ];
      const response = await ingest({ reports });
      expect(response.status).toBe(202);
      const result = response.body;
      expect(result.accepted).toBe(2);
      expect(result.rejected.map((item) => item.index)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      const reasons = Object.fromEntries(result.rejected.map((item) => [item.index, item.reason]));
      expect(reasons[1]).toBe('packetLossPct: Enter a number of 100 or less.');
      expect(reasons[2]).toBe('latencyMs: Enter a number of 0 or more.');
      expect(reasons[3]).toBe('downloadMbps: Enter a number.');
      expect(reasons[4]).toBe('linkId: this internet connection is unknown, switched off or on a retired vessel.');
      expect(reasons[5]).toBe(reasons[4]);
      expect(reasons[6]).toBe('linkId: This link looks broken. Go back and try again.');
      expect(reasons[7]).toBe('uploadMbps: Fill in this field.');
      expect(reasons[8]).toBe("This request has a field we don't recognise: jitterMs.");
      expect(reasons[9]).toBe('recordedAt: Use a date and time like 2026-11-24T14:00:00Z.');
      for (const reason of Object.values(reasons)) expect(reason).not.toMatch(/Expected|Required|Invalid|undefined/);
    });

    it('rejects a switched-off link', async () => {
      nextClock();
      const vessel = await api.as('admin').post('/vessels', vesselBody({ links: [mainLink, backupLink] }));
      const main = vessel.body.links.find((link) => link.role === 'PRIMARY');
      const backup = vessel.body.links.find((link) => link.role === 'BACKUP');
      expect((await ingest({ reports: [report({ linkId: backup.id, recordedAt: at(0) })] })).body.accepted).toBe(1);
      await api.as('admin').patch(`/vessels/${vessel.body.id}`, { links: [{ ...mainLink, id: main.id }] });
      const result = (await ingest({ reports: [report({ linkId: backup.id, recordedAt: at(1) })] })).body;
      expect(result).toMatchObject({ accepted: 0, rejected: [{ index: 0 }] });
    });

    it(`accepts readings up to ${LIMITS.ingestMaxFutureSeconds} s ahead and ${LIMITS.ingestMaxPastHours} h old`, async () => {
      const now = Date.now();
      const reports = [
        report({ recordedAt: new Date(now + 30 * SECOND).toISOString() }),
        report({ recordedAt: new Date(now + 5 * 60 * SECOND).toISOString() }),
        report({ recordedAt: new Date(now - 23 * HOUR).toISOString() }),
        report({ recordedAt: new Date(now - 25 * HOUR).toISOString() }),
      ];
      const result = (await ingest({ reports })).body;
      expect(result.accepted).toBe(2);
      expect(result.rejected).toEqual([
        { index: 1, reason: 'recordedAt: the reading time is in the future.' },
        { index: 3, reason: 'recordedAt: readings older than 24 hours are not accepted.' },
      ]);
    });

    it('stores late readings but never moves "last seen" and the latest numbers backwards', async () => {
      const freshLink = await freshLinkId();
      const newer = report({ linkId: freshLink, recordedAt: at(0), latencyMs: 55 });
      const older = report({ linkId: freshLink, recordedAt: at(60), latencyMs: 999 });
      await ingest({ reports: [newer] });
      expect((await linkStatus(freshLink)).latest_latency_ms).toBe(55);

      expect((await ingest({ reports: [older] })).body.accepted).toBe(1);
      const afterLate = await linkStatus(freshLink);
      expect(afterLate.last_seen_at.toISOString()).toBe(newer.recordedAt);
      expect(afterLate.latest_latency_ms).toBe(55);
      const stored = await api.db.query('SELECT latency_ms FROM metrics_raw WHERE link_id = $1 AND recorded_at = $2', [
        freshLink,
        older.recordedAt,
      ]);
      expect(stored.rows).toEqual([{ latency_ms: 999 }]);
    });

    it('takes the newest reading of a batch as "latest", whatever the order', async () => {
      const newLinkId = await freshLinkId();
      expect(await linkStatus(newLinkId)).toEqual({ last_seen_at: null, latest_latency_ms: null });
      const latest = report({ linkId: newLinkId, recordedAt: at(10), latencyMs: 80 });
      await ingest({ reports: [latest, report({ linkId: newLinkId, recordedAt: at(20), latencyMs: 70 })] });
      const status = await linkStatus(newLinkId);
      expect(status.last_seen_at.toISOString()).toBe(latest.recordedAt);
      expect(status.latest_latency_ms).toBe(80);
    });

    it('adds rejected and duplicate counts to the test data page', async () => {
      const before = (await api.as('admin').get('/test-data')).body;
      nextClock();
      const reading = report({ recordedAt: at(0) });
      await ingest({ reports: [reading, reading, report({ packetLossPct: -1 })] });
      const after = (await api.as('admin').get('/test-data')).body;
      expect(after.duplicates).toBe(before.duplicates + 1);
      expect(after.rejected).toBe(before.rejected + 1);
    });

    it(`refuses readings for one connection less than ${LIMITS.ingestMinGapMs} ms apart, in a batch or next to stored ones`, async () => {
      nextClock();
      const start = new Date(at(0)).getTime();
      const msBefore = (ms) => new Date(start - ms).toISOString();
      const tooClose = 'recordedAt: readings for the same internet connection must be at least 0.5 seconds apart.';
      const first = await ingest({
        reports: [
          report({ recordedAt: msBefore(1000) }),
          report({ recordedAt: msBefore(900) }), // 0.1 s after the first: refused
          report({ recordedAt: msBefore(1000), latencyMs: 41 }), // the same time again: a retry, so a duplicate
          report({ recordedAt: msBefore(0) }), // 1 s later: fine
          report({ linkId: otherLinkId, recordedAt: msBefore(900) }), // another connection: fine
        ],
      });
      expect(first.status).toBe(202);
      expect(first.body).toEqual({ accepted: 3, duplicates: 1, rejected: [{ index: 1, reason: tooClose }] });

      // A later request is checked against what is already stored.
      const later = await ingest({
        reports: [report({ recordedAt: msBefore(300) }), report({ recordedAt: msBefore(2000) })],
      });
      expect(later.body).toEqual({ accepted: 1, duplicates: 0, rejected: [{ index: 0, reason: tooClose }] });
      const { rows } = await api.db.query(
        'SELECT count(*)::int AS n FROM metrics_raw WHERE link_id = $1 AND recorded_at BETWEEN $2 AND $3',
        [linkId, msBefore(5000), msBefore(0)],
      );
      expect(rows[0].n).toBe(3);
    });

    it(`takes 1 to ${LIMITS.ingestBatch} reports per request`, async () => {
      nextClock();
      const full = Array.from({ length: LIMITS.ingestBatch }, (_, i) => report({ recordedAt: at(i) }));
      const accepted = await ingest({ reports: full });
      expect(accepted.status).toBe(202);
      expect(accepted.body.accepted).toBe(LIMITS.ingestBatch);

      const tooMany = expectValidationError(await ingest({ reports: [...full, report()] }), 'reports');
      expect(tooMany.message).toBe('Send up to 500 reports at a time.');
      expect(expectValidationError(await ingest({ reports: [] }), 'reports').message).toBe('Send at least one report.');
      expect(expectValidationError(await ingest({}), 'reports').message).toBe('Send a list of reports.');
      expect(expectValidationError(await ingest({ reports: report() }), 'reports').message).toBe(
        'Send a list of reports.',
      );
      expectValidationError(await ingest({ reports: [report()], source: 'sim' }), 'source');
    });

    it('accepts bodies up to 1 MB (more than the usual 100 KB) and refuses larger ones (413)', async () => {
      nextClock();
      const reports = Array.from({ length: LIMITS.ingestBatch }, (_, i) => report({ recordedAt: at(i) }));
      const roomy = JSON.stringify({ reports }, null, 6);
      expect(roomy.length).toBeGreaterThan(100 * 1024);
      const ok = await request(api.app)
        .post(`${API}/ingest/metrics`)
        .set('X-Ingest-Key', INGEST_KEY)
        .set('Content-Type', 'application/json')
        .send(roomy);
      expect(ok.status).toBe(202);

      const huge = JSON.stringify({ reports: [report()], padding: 'x'.repeat(1024 * 1024) });
      const tooLarge = await request(api.app)
        .post(`${API}/ingest/metrics`)
        .set('X-Ingest-Key', INGEST_KEY)
        .set('Content-Type', 'application/json')
        .send(huge);
      expect(expectError(tooLarge, 413, 'TOO_LARGE').message).toBe('This request is too large.');
    });

    it('answers broken JSON with 400 and a plain message', async () => {
      const response = await request(api.app)
        .post(`${API}/ingest/metrics`)
        .set('X-Ingest-Key', INGEST_KEY)
        .set('Content-Type', 'application/json')
        .send('{"reports": [');
      expect(expectError(response, 400, 'BAD_REQUEST').message).toBe(
        'We could not read the data sent with this request. Check it and try again.',
      );
    });

    it(`limits the ingest key to ${RATE_LIMITS.ingestPerMinute} requests a minute (429 + Retry-After)`, async () => {
      const app = buildApp(api.db);
      for (let i = 0; i < RATE_LIMITS.ingestPerMinute; i += 1) {
        const response = await request(app).get(`${API}/ingest/scenarios`).set('X-Ingest-Key', INGEST_KEY);
        expect(response.status).toBe(200);
      }
      const blocked = await request(app).get(`${API}/ingest/scenarios`).set('X-Ingest-Key', INGEST_KEY);
      expect(expectError(blocked, 429).message).toBe('Too many ingest requests. Wait a minute and try again.');
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    }, 30_000);
  });
});
