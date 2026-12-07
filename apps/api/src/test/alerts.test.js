import { describe, expect, it } from 'vitest';
import { LIMITS, RATE_LIMITS } from '@fleet/contracts';
import {
  UNKNOWN_ID,
  expectError,
  expectPage,
  expectValidationError,
  hasTestDatabase,
  openAlert,
  useTestApi,
  userIdByEmail,
  vesselWithoutOpenAlert,
} from './helpers.js';

describe.skipIf(!hasTestDatabase)('alerts (integration)', () => {
  const api = useTestApi('fleetwatch_test_alerts');

  async function addNotesDirectly(alertId, email, count) {
    const userId = await userIdByEmail(api.db, email);
    await api.db.query(
      'INSERT INTO alert_notes (alert_id, user_id, body) SELECT $1, $2, $3 || n FROM generate_series(1, $4::int) n',
      [alertId, userId, 'note ', count],
    );
  }

  const listOpen = async (query = {}) => (await api.as('viewer').get('/alerts', { pageSize: 100, ...query })).body.data;

  describe('GET /alerts', () => {
    it('lists open alerts, critical first, then oldest first', async () => {
      const warning = await openAlert(api.db, { type: 'DEGRADED' });
      const critical = await openAlert(api.db, { type: 'OFFLINE' });
      const response = await api.as('viewer').get('/alerts');
      const data = expectPage(response, { page: 1, pageSize: 25 });
      const ids = data.map((alert) => alert.id);
      expect(ids.indexOf(critical)).toBeLessThan(ids.indexOf(warning));
      expect(data.every((alert) => alert.state !== 'RESOLVED')).toBe(true);
      expect(data[0]).toMatchObject({
        vesselName: expect.any(String),
        summary: expect.any(String),
        email: { state: expect.any(String) },
      });
    });

    it('lists closed alerts from the last 30 days, newest first', async () => {
      const recent = await openAlert(api.db, { state: 'RESOLVED' });
      const old = await openAlert(api.db, { state: 'RESOLVED' });
      await api.db.query("UPDATE alerts SET resolved_at = now() - interval '31 days' WHERE id = $1", [old]);
      const closed = (await api.as('viewer').get('/alerts', { state: 'closed', pageSize: 100 })).body.data;
      expect(closed.map((alert) => alert.id)).toContain(recent);
      expect(closed.map((alert) => alert.id)).not.toContain(old);
      expect(closed.every((alert) => alert.state === 'RESOLVED')).toBe(true);
      const resolvedTimes = closed.map((alert) => alert.resolvedAt);
      expect(resolvedTimes).toEqual([...resolvedTimes].sort().reverse());
      expect((await listOpen()).map((alert) => alert.id)).not.toContain(recent);
    });

    it('filters by type and by vessel', async () => {
      const vesselId = await vesselWithoutOpenAlert(api.db);
      const failover = await openAlert(api.db, { vesselId, type: 'FAILOVER' });
      const failovers = await listOpen({ type: 'FAILOVER' });
      expect(failovers.map((alert) => alert.id)).toContain(failover);
      expect(failovers.every((alert) => alert.type === 'FAILOVER')).toBe(true);
      expect((await listOpen({ vesselId })).map((alert) => alert.id)).toEqual([failover]);
      expect(await listOpen({ vesselId: UNKNOWN_ID })).toEqual([]);
    });

    it('pages: beyond the end keeps the total; page size over 100 is refused', async () => {
      const total = (await api.as('viewer').get('/alerts')).body.page.totalItems;
      expect(total).toBeGreaterThan(0);
      const beyond = await api.as('viewer').get('/alerts', { page: 50, pageSize: 10 });
      expect(expectPage(beyond, { page: 50, pageSize: 10, totalItems: total })).toEqual([]);
      expectValidationError(await api.as('viewer').get('/alerts', { pageSize: 101 }), 'pageSize');
    });

    it('rejects unknown states, types, broken vessel ids and unknown filters', async () => {
      expect(expectValidationError(await api.as('viewer').get('/alerts', { state: 'active' }), 'state').message).toBe(
        'Pick open or closed alerts.',
      );
      expect(expectValidationError(await api.as('viewer').get('/alerts', { type: 'FIRE' }), 'type').message).toBe(
        'Pick Offline, Switched to backup, Degraded or Quality rule added.',
      );
      expectValidationError(await api.as('viewer').get('/alerts', { vesselId: '42' }), 'vesselId');
      expectValidationError(await api.as('viewer').get('/alerts', { severity: 'CRITICAL' }), 'severity');
      expectError(await api.anonymous.get('/alerts'), 401);
    });
  });

  describe('GET /alerts/counts', () => {
    it('counts open and closed alerts by type, optionally for one vessel', async () => {
      const vesselId = await vesselWithoutOpenAlert(api.db);
      await openAlert(api.db, { vesselId, type: 'DEGRADED' });
      const open = await api.as('viewer').get('/alerts/counts');
      expect(open.status).toBe(200);
      expect(Object.keys(open.body.byType).sort()).toEqual(['DEGRADED', 'FAILOVER', 'OFFLINE', 'QUALITY_RULE_ADDED']);
      expect(open.body.open).toBe(Object.values(open.body.byType).reduce((sum, count) => sum + count, 0));
      const { rows } = await api.db.query("SELECT count(*) AS count FROM alerts WHERE state <> 'RESOLVED'");
      expect(open.body.open).toBe(rows[0].count);

      const forVessel = await api.as('viewer').get('/alerts/counts', { vesselId });
      expect(forVessel.body).toEqual({
        open: 1,
        byType: { OFFLINE: 0, FAILOVER: 0, DEGRADED: 1, QUALITY_RULE_ADDED: 0 },
      });
      expect((await api.as('viewer').get('/alerts/counts', { state: 'closed' })).status).toBe(200);
    });

    it('validates its filters', async () => {
      expectValidationError(await api.as('viewer').get('/alerts/counts', { state: 'all' }), 'state');
      expectValidationError(await api.as('viewer').get('/alerts/counts', { vesselId: 'x' }), 'vesselId');
      expectValidationError(await api.as('viewer').get('/alerts/counts', { type: 'OFFLINE' }), 'type');
      expectError(await api.anonymous.get('/alerts/counts'), 401);
    });
  });

  describe('GET /alerts/:id', () => {
    it('returns the alert with its timeline and notes', async () => {
      const alertId = await openAlert(api.db);
      await addNotesDirectly(alertId, 'operator@demo.com', 2);
      const response = await api.as('operator').get(`/alerts/${alertId}`);
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        id: alertId,
        state: 'OPEN',
        myNoteCount: 2,
        totalNoteCount: 2,
        acknowledgedBy: null,
      });
      expect(response.body.timeline.map((entry) => entry.kind)).toEqual(['OPENED']);
      expect(response.body.notes).toHaveLength(2);
      expect(response.body.notes[0]).toMatchObject({
        userName: 'Ravi Kumar',
        body: expect.any(String),
        createdAt: expect.any(String),
      });
      expect((await api.as('viewer').get(`/alerts/${alertId}`)).body.myNoteCount).toBe(0);
    });

    it('shows the raw delivery error of a failed email only to admins (as in Email History)', async () => {
      const alertId = await openAlert(api.db);
      await api.db.query("INSERT INTO alert_events (alert_id, kind, data) VALUES ($1, 'NOTIFY_FAILED', $2)", [
        alertId,
        {
          recipient: 'ops@fleet.local',
          emailKind: 'OPENED',
          ruleName: 'Night desk',
          error: 'connect ECONNREFUSED 10.9.8.7:2525',
        },
      ]);
      const failedEntry = async (user) =>
        (await api.as(user).get(`/alerts/${alertId}`)).body.timeline.find((entry) => entry.kind === 'NOTIFY_FAILED');
      for (const user of ['viewer', 'operator']) {
        expect((await failedEntry(user)).data).toEqual({
          recipient: 'ops@fleet.local',
          emailKind: 'OPENED',
          ruleName: 'Night desk',
        });
      }
      expect((await failedEntry('admin')).data.error).toBe('connect ECONNREFUSED 10.9.8.7:2525');
    });

    it('404 for an unknown alert, 422 for a broken id, 401 when signed out', async () => {
      expect(expectError(await api.as('viewer').get(`/alerts/${UNKNOWN_ID}`), 404).message).toBe(
        "We couldn't find this alert. It may have been removed.",
      );
      expectValidationError(await api.as('viewer').get('/alerts/abc'), 'id');
      expectError(await api.anonymous.get(`/alerts/${UNKNOWN_ID}`), 401);
    });
  });

  describe('POST /alerts/:id/acknowledge', () => {
    it("operators say I'm on it once; reminders stop, the first email is kept", async () => {
      const alertId = await openAlert(api.db);
      await api.db.query(
        `INSERT INTO notifications (alert_id, recipient, kind, subject, body_text, body_html) VALUES
           ($1, 'a@fleet.local', 'REMINDER', 's', 't', 'h'), ($1, 'a@fleet.local', 'OPENED', 's', 't', 'h')`,
        [alertId],
      );
      const response = await api.as('operator').post(`/alerts/${alertId}/acknowledge`);
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        state: 'ACKNOWLEDGED',
        acknowledgedBy: { name: 'Ravi Kumar' },
        acknowledgedAt: expect.any(String),
      });
      expect(response.body.timeline.map((entry) => entry.kind)).toEqual(['OPENED', 'ACKNOWLEDGED']);
      const emails = (
        await api.db.query('SELECT kind, status FROM notifications WHERE alert_id = $1 ORDER BY kind', [alertId])
      ).rows;
      expect(emails).toEqual([
        { kind: 'OPENED', status: 'PENDING' },
        { kind: 'REMINDER', status: 'CANCELLED' },
      ]);

      const again = expectError(await api.as('admin').post(`/alerts/${alertId}/acknowledge`), 409, 'CONFLICT');
      expect(again.message).toBe('Someone is already on it.');
    });

    it('refuses closed alerts and viewers', async () => {
      const closed = await openAlert(api.db, { state: 'RESOLVED' });
      expect(expectError(await api.as('operator').post(`/alerts/${closed}/acknowledge`), 409).message).toBe(
        'This alert is already closed.',
      );
      const open = await openAlert(api.db);
      expectError(await api.as('viewer').post(`/alerts/${open}/acknowledge`), 403, 'FORBIDDEN');
      expectError(await api.anonymous.post(`/alerts/${open}/acknowledge`), 401);
      expect((await api.as('admin').post(`/alerts/${open}/acknowledge`)).status).toBe(200);
    });

    it('404 for an unknown alert and 422 for a broken id', async () => {
      expectError(await api.as('operator').post(`/alerts/${UNKNOWN_ID}/acknowledge`), 404);
      expectValidationError(await api.as('operator').post('/alerts/1/acknowledge'), 'id');
    });
  });

  describe('POST /alerts/:id/notes', () => {
    it('adds a trimmed plain-text note (201) and returns the updated alert', async () => {
      const alertId = await openAlert(api.db);
      const response = await api
        .as('operator')
        .post(`/alerts/${alertId}/notes`, { body: '  Called the captain. <b>Router rebooted</b>  ' });
      expect(response.status).toBe(201);
      expect(response.body.notes[0]).toMatchObject({
        userName: 'Ravi Kumar',
        body: 'Called the captain. <b>Router rebooted</b>',
      });
      expect(response.body).toMatchObject({ myNoteCount: 1, totalNoteCount: 1 });
      // Notes are not timeline entries of their own.
      expect(response.body.timeline.map((entry) => entry.kind)).toEqual(['OPENED']);
    });

    it('needs some text, up to 1000 characters', async () => {
      const alertId = await openAlert(api.db);
      for (const body of ['', '    ', undefined]) {
        expect(
          expectValidationError(await api.as('operator').post(`/alerts/${alertId}/notes`, { body }), 'body').message,
        ).toBe('Write a note first.');
      }
      expect(
        expectValidationError(
          await api.as('operator').post(`/alerts/${alertId}/notes`, { body: 'x'.repeat(1001) }),
          'body',
        ).message,
      ).toBe('Notes can be up to 1000 characters.');
      expectValidationError(await api.as('operator').post(`/alerts/${alertId}/notes`, { body: 42 }), 'body');
      expectValidationError(
        await api.as('operator').post(`/alerts/${alertId}/notes`, { body: 'ok', pinned: true }),
        'pinned',
      );
      expect((await api.as('operator').post(`/alerts/${alertId}/notes`, { body: 'x'.repeat(1000) })).status).toBe(201);
    });

    it('viewers cannot add notes; unknown alerts are 404', async () => {
      const alertId = await openAlert(api.db);
      expectError(await api.as('viewer').post(`/alerts/${alertId}/notes`, { body: 'Hello' }), 403);
      expectError(await api.anonymous.post(`/alerts/${alertId}/notes`, { body: 'Hello' }), 401);
      expectError(await api.as('operator').post(`/alerts/${UNKNOWN_ID}/notes`, { body: 'Hello' }), 404);
      expectValidationError(await api.as('operator').post('/alerts/zzz/notes', { body: 'Hello' }), 'id');
    });

    it(`allows ${LIMITS.notesPerPersonPerAlert} notes per person per alert (409 LIMIT_REACHED)`, async () => {
      const alertId = await openAlert(api.db);
      await addNotesDirectly(alertId, 'ahmed@demo.com', LIMITS.notesPerPersonPerAlert);
      const error = expectError(
        await api.as('ahmed').post(`/alerts/${alertId}/notes`, { body: 'One more' }),
        409,
        'LIMIT_REACHED',
      );
      expect(error.message).toBe('You can add up to 10 notes to one alert.');
      // Someone else can still add theirs.
      expect((await api.as('operator').post(`/alerts/${alertId}/notes`, { body: 'Mine' })).status).toBe(201);
    });

    it(`allows ${LIMITS.notesPerAlert} notes per alert in total`, async () => {
      const alertId = await openAlert(api.db);
      // 50 notes by other people; the admin has written none yet.
      for (const email of ['ahmed@demo.com', 'operator@demo.com']) await addNotesDirectly(alertId, email, 10);
      await addNotesDirectly(alertId, 'viewer@demo.com', 30);
      const error = expectError(
        await api.as('admin').post(`/alerts/${alertId}/notes`, { body: 'Too many' }),
        409,
        'LIMIT_REACHED',
      );
      expect(error.message).toBe('This alert already has 50 notes.');
    });

    it(`limits notes to ${RATE_LIMITS.notesPerMinute} a minute per person (429 + Retry-After)`, async () => {
      const alertId = await openAlert(api.db);
      for (let i = 0; i < RATE_LIMITS.notesPerMinute; i += 1) {
        expect((await api.as('ahmed').post(`/alerts/${alertId}/notes`, { body: `Update ${i}` })).status).toBe(201);
      }
      const blocked = await api.as('ahmed').post(`/alerts/${alertId}/notes`, { body: 'Too fast' });
      expect(expectError(blocked, 429, 'TOO_MANY_REQUESTS').message).toBe(
        "You're adding notes too quickly. Wait a moment and try again.",
      );
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    });
  });
  describe('quality rule added alerts', () => {
    async function addQualityRule() {
      const name = `Alerted rule ${Date.now()}${Math.floor(Math.random() * 1000)}`;
      const response = await api.as('admin').post('/quality-rules', { name, latencyMaxMs: 400 });
      expect(response.status, JSON.stringify(response.body)).toBe(201);
      const alert = (await listOpen({ type: 'QUALITY_RULE_ADDED' })).find((item) => item.summary.includes(name));
      return { name, rule: response.body, alert };
    }

    it('adding a quality rule opens an INFO alert with no vessel and sends no emails', async () => {
      const { name, rule, alert } = await addQualityRule();
      expect(alert).toMatchObject({
        type: 'QUALITY_RULE_ADDED',
        severity: 'INFO',
        state: 'OPEN',
        vesselId: null,
        vesselName: null,
        summary: `New quality rule "${name}" added by Priya Raman`,
      });
      const detail = (await api.as('viewer').get(`/alerts/${alert.id}`)).body;
      expect(detail.timeline).toEqual([
        expect.objectContaining({
          kind: 'OPENED',
          actorName: 'Priya Raman',
          data: { qualityRuleId: rule.id, ruleName: name },
        }),
      ]);
      const emails = await api.db.query('SELECT count(*) AS count FROM notifications WHERE alert_id = $1', [alert.id]);
      expect(emails.rows[0].count).toBe(0);
      expect((await api.as('viewer').get('/alerts/counts')).body.byType.QUALITY_RULE_ADDED).toBeGreaterThan(0);
    });

    it('is listed after vessel alerts and is not counted as critical or warning', async () => {
      await openAlert(api.db, { type: 'DEGRADED' });
      const before = (await api.as('viewer').get('/dashboard/summary')).body.activeAlerts;
      await addQualityRule();
      const rank = { CRITICAL: 0, WARNING: 1, INFO: 2 };
      const ranks = (await listOpen()).map((item) => rank[item.severity]);
      expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
      expect((await api.as('viewer').get('/dashboard/summary')).body.activeAlerts).toEqual(before);
    });

    it('a failed quality rule save opens no alert', async () => {
      const { name } = await addQualityRule();
      const before = (await listOpen({ type: 'QUALITY_RULE_ADDED' })).length;
      expectError(await api.as('admin').post('/quality-rules', { name, latencyMaxMs: 400 }), 409);
      expectError(await api.as('operator').post('/quality-rules', { name: `${name} 2`, latencyMaxMs: 400 }), 403);
      expect((await listOpen({ type: 'QUALITY_RULE_ADDED' })).length).toBe(before);
    });

    it('operators dismiss it once; viewers cannot', async () => {
      const { alert } = await addQualityRule();
      expectError(await api.as('viewer').post(`/alerts/${alert.id}/dismiss`), 403);
      const response = await api.as('operator').post(`/alerts/${alert.id}/dismiss`);
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ state: 'RESOLVED', resolvedAt: expect.any(String) });
      expect(response.body.timeline.at(-1)).toMatchObject({
        kind: 'RESOLVED',
        actorName: 'Ravi Kumar',
        data: { reason: 'dismissed' },
      });
      expect((await listOpen()).map((item) => item.id)).not.toContain(alert.id);
      expect(expectError(await api.as('operator').post(`/alerts/${alert.id}/dismiss`), 409).message).toBe(
        'This alert is already closed.',
      );
    });

    it('vessel alerts cannot be dismissed; unknown alerts are 404', async () => {
      const vesselAlert = await openAlert(api.db);
      expect(expectError(await api.as('operator').post(`/alerts/${vesselAlert}/dismiss`), 409).message).toBe(
        'Vessel alerts close by themselves when the vessel is back to normal.',
      );
      expectError(await api.as('operator').post(`/alerts/${UNKNOWN_ID}/dismiss`), 404);
    });
  });
});
