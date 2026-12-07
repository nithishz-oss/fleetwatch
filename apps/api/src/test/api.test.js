import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { API, INGEST_KEY, expectError, hasTestDatabase, openAlert, useTestApi, vesselBody } from './helpers.js';

/**
 * End-to-end smoke test of the main rules (README §12). Each area has its own, more detailed file:
 * usersAndAuth, vessels, history, alerts, alertRules, qualityRules, settingsAndTestData, emailHistory, ingest, crossCutting.
 */
describe.skipIf(!hasTestDatabase)('API smoke test (integration)', () => {
  const api = useTestApi('fleetwatch_test_api');

  it('signs in with an httpOnly, SameSite=Strict cookie and refuses a wrong password', async () => {
    const cookie = api.cookiesOf('admin').join(';');
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    const wrong = await request(api.app).post(`${API}/auth/login`).send({ email: 'admin@demo.com', password: 'nope' });
    expect(expectError(wrong, 401).message).toBe('Invalid email or password');
    expectError(await api.anonymous.get('/vessels'), 401);
  });

  it('enforces roles: viewers read, operators acknowledge, admins manage', async () => {
    const alertId = await openAlert(api.db);
    expectError(await api.as('viewer').post(`/alerts/${alertId}/acknowledge`), 403);
    const acknowledged = await api.as('operator').post(`/alerts/${alertId}/acknowledge`);
    expect(acknowledged.body.acknowledgedBy.name).toBe('Ravi Kumar');
    expectError(await api.as('admin').post(`/alerts/${alertId}/acknowledge`), 409);
    expectError(await api.as('operator').post('/vessels', vesselBody()), 403);
    expectError(await api.as('operator').get('/users'), 403);
    const rules = await api.as('viewer').get('/alert-rules');
    expect(rules.status).toBe(200);
    expectError(await api.as('viewer').patch(`/alert-rules/${rules.body.data[0].id}`, { enabled: false }), 403);
  });

  it('creates a vessel (201 + Location), validates it (422) and refuses a duplicate IMO (409)', async () => {
    expect((await api.as('viewer').get('/vessels', { pageSize: 5 })).body.page).toMatchObject({
      page: 1,
      pageSize: 5,
      totalItems: 50,
      totalPages: 10,
    });
    expect((await api.as('admin').post('/vessels', vesselBody({ imo: '1234568' }))).body.error.details[0].field).toBe(
      'imo',
    );
    const created = await api.as('admin').post('/vessels', vesselBody({ name: 'MV Test Voyager' }));
    expect(created.status).toBe(201);
    expect(created.headers.location).toBe(`/api/v1/vessels/${created.body.id}`);
    const duplicate = await api.as('admin').post('/vessels', vesselBody({ imo: created.body.imo }));
    expect(expectError(duplicate, 409).message).toContain('already used by MV Test Voyager');
  });

  it('keeps one admin, caps recipients and refuses history older than 30 days', async () => {
    const users = await api.as('admin').get('/users');
    const admin = users.body.data.find((user) => user.email === 'admin@demo.com');
    expectError(await api.as('admin').patch(`/users/${admin.id}`, { role: 'VIEWER' }), 409);
    expectError(
      await api
        .as('admin')
        .post('/alert-rules', { name: 'Too many', events: ['OFFLINE'], recipients: ['a@x.io', 'b@x.io', 'c@x.io'] }),
      422,
    );
    const vesselId = (await api.as('viewer').get('/vessels', { pageSize: 1 })).body.data[0].id;
    const from = new Date(Date.now() - 40 * 86_400_000).toISOString();
    const history = await api.as('viewer').get(`/vessels/${vesselId}/history`, { from, to: new Date().toISOString() });
    expect(expectError(history, 400).message).toContain('30 days');
  });

  it('stores readings idempotently with the ingest key', async () => {
    expectError(await request(api.app).get(`${API}/ingest/links`), 401);
    const links = await request(api.app).get(`${API}/ingest/links`).set('X-Ingest-Key', INGEST_KEY);
    const report = {
      linkId: links.body[0].linkId,
      recordedAt: new Date().toISOString(),
      latencyMs: 40,
      downloadMbps: 150,
      uploadMbps: 20,
      packetLossPct: 0.2,
    };
    const send = (reports) =>
      request(api.app).post(`${API}/ingest/metrics`).set('X-Ingest-Key', INGEST_KEY).send({ reports });
    const first = await send([report, { ...report, packetLossPct: 150 }]);
    expect(first.status).toBe(202);
    expect(first.body).toMatchObject({ accepted: 1, duplicates: 0 });
    expect(first.body.rejected).toHaveLength(1);
    expect((await send([report])).body).toMatchObject({ accepted: 0, duplicates: 1 });
  });
});
