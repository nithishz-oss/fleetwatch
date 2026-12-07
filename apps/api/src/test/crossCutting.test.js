import { describe, expect, it } from 'vitest';
import { get } from 'node:http';
import request from 'supertest';
import { RATE_LIMITS } from '@fleet/contracts';
import { createApp } from '../app.js';
import { API, buildApp, expectError, hasTestDatabase, testConfig, useTestApi } from './helpers.js';

const OUR_ORIGIN = 'http://localhost:8080';

describe.skipIf(!hasTestDatabase)('cross-cutting HTTP behaviour (integration)', () => {
  const api = useTestApi('fleetwatch_test_cross_cutting');

  describe('unknown routes and broken requests', () => {
    it('answers unknown routes with the JSON error shape', async () => {
      const signedIn = expectError(await api.as('viewer').get('/no-such-thing'), 404, 'NOT_FOUND');
      expect(signedIn.message).toBe('This page or action does not exist.');
      expectError(await request(api.app).get('/not-the-api'), 404, 'NOT_FOUND');
      expectError(await api.as('admin').delete('/vessels'), 404);
      // Signed out, nothing past sign-in is revealed.
      expectError(await api.anonymous.get('/no-such-thing'), 401);
    });

    it('answers broken JSON with 400 and a plain message', async () => {
      const response = await request(api.app)
        .post(`${API}/alert-rules`)
        .set('Cookie', api.cookiesOf('admin'))
        .set('Content-Type', 'application/json')
        .send('{"name": "oops",');
      expect(expectError(response, 400, 'BAD_REQUEST').message).toBe(
        'We could not read the data sent with this request. Check it and try again.',
      );
    });

    it('refuses bodies over 100 KB (413), even for sign-in', async () => {
      const big = { name: 'x'.repeat(101 * 1024) };
      expect(expectError(await api.as('admin').patch('/auth/me', big), 413, 'TOO_LARGE').message).toBe(
        'This request is too large.',
      );
      expectError(
        await request(api.app)
          .post(`${API}/auth/login`)
          .send({ email: 'a@b.co', password: 'x'.repeat(101 * 1024) }),
        413,
      );
    });

    it('never leaks internal details when something breaks (500)', async () => {
      const brokenDb = {
        query: () => Promise.reject(new Error('relation "users" does not exist at Parser.parse (pg/lib/parser.js:42)')),
      };
      const app = createApp(brokenDb, testConfig()).app;
      const response = await request(app).get(`${API}/vessels`).set('Cookie', api.cookiesOf('viewer'));
      expect(expectError(response, 500, 'INTERNAL').message).toBe(
        'Something went wrong on our side. Please try again.',
      );
      expect(JSON.stringify(response.body)).not.toMatch(/relation|parser|stack/i);
      expect((await request(app).get('/readyz')).status).toBe(503);
    });
  });

  describe('security', () => {
    it('blocks writes sent from another website (Origin check)', async () => {
      const foreign = await api.as('admin').patch('/settings', {}).set('Origin', 'https://evil.example');
      expect(expectError(foreign, 403, 'FORBIDDEN').message).toBe(
        'This request came from another website and was blocked.',
      );
      expectError(
        await request(api.app)
          .post(`${API}/auth/login`)
          .set('Origin', 'https://evil.example')
          .send({ email: 'admin@demo.com', password: 'x' }),
        403,
      );
      expect((await api.as('admin').patch('/settings', {}).set('Origin', OUR_ORIGIN)).status).toBe(200);
      expect((await api.as('admin').patch('/settings', {}).set('Origin', OUR_ORIGIN.toUpperCase())).status).toBe(200);
      // Reads are not changed by the Origin header.
      expect((await api.as('viewer').get('/vessels').set('Origin', 'https://evil.example')).status).toBe(200);
    });

    it('sends safe headers and no framework fingerprint', async () => {
      const response = await api.as('viewer').get('/dashboard/summary');
      expect(response.headers['x-powered-by']).toBeUndefined();
      expect(response.headers['x-content-type-options']).toBe('nosniff');
      expect(response.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    });

    it('gives every response an X-Request-Id, reusing a sensible incoming one', async () => {
      const fresh = await api.as('viewer').get('/vessels');
      expect(fresh.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
      expect(
        (await api.as('viewer').get('/vessels').set('X-Request-Id', 'trace-12345678')).headers['x-request-id'],
      ).toBe('trace-12345678');
      const unsafe = await api.as('viewer').get('/vessels').set('X-Request-Id', 'bad id <script>');
      expect(unsafe.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
      expect((await api.anonymous.get('/no-such-thing')).headers['x-request-id']).toBeDefined();
    });
  });

  describe('caching', () => {
    it('supports ETag / 304 on lists', async () => {
      for (const path of ['/vessels', '/alerts']) {
        const first = await api.as('viewer').get(path);
        expect(first.headers.etag).toBeDefined();
        const again = await api.as('viewer').get(path).set('If-None-Match', first.headers.etag);
        expect(again.status).toBe(304);
        expect(again.text).toBe('');
      }
      const changed = await api.as('viewer').get('/vessels').set('If-None-Match', 'W/"stale"');
      expect(changed.status).toBe(200);
    });
  });

  describe('rate limits', () => {
    it(`limits reads to ${RATE_LIMITS.readsPerMinute} a minute per person (429 + Retry-After)`, async () => {
      const app = buildApp(api.db);
      const read = () => request(app).get(`${API}/system/info`).set('Cookie', api.cookiesOf('viewer'));
      for (let i = 0; i < RATE_LIMITS.readsPerMinute; i += 1) expect((await read()).status).toBe(200);
      const blocked = await read();
      expect(expectError(blocked, 429, 'TOO_MANY_REQUESTS').message).toBe(
        'Too many requests — please wait a moment and try again.',
      );
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
      // Someone else is not affected.
      expect((await request(app).get(`${API}/system/info`).set('Cookie', api.cookiesOf('operator'))).status).toBe(200);
    });

    it(`limits writes to ${RATE_LIMITS.writesPerMinute} a minute per person`, async () => {
      const app = buildApp(api.db);
      const write = () => request(app).patch(`${API}/settings`).set('Cookie', api.cookiesOf('admin')).send({});
      for (let i = 0; i < RATE_LIMITS.writesPerMinute; i += 1) expect((await write()).status).toBe(200);
      expectError(await write(), 429);
      // Reads have their own allowance.
      expect((await request(app).get(`${API}/settings`).set('Cookie', api.cookiesOf('admin'))).status).toBe(200);
    });
  });

  describe('health, dashboard and live updates', () => {
    it('reports health without sign-in', async () => {
      expect((await request(api.app).get('/healthz')).body).toEqual({ status: 'ok' });
      expect((await request(api.app).get('/readyz')).body).toEqual({ status: 'ready' });
    });

    it('summarises the fleet for the dashboard', async () => {
      const response = await api.as('viewer').get('/dashboard/summary');
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        total: 50,
        retired: 1,
        online: expect.any(Number),
        degraded: expect.any(Number),
        offline: expect.any(Number),
        unknown: expect.any(Number),
        onBackup: expect.any(Number),
        linksWatched: expect.any(Number),
        activeAlerts: { critical: expect.any(Number), warning: expect.any(Number) },
      });
      const { total, online, degraded, offline, unknown } = response.body;
      expect(online + degraded + offline + unknown).toBe(total);
      expectError(await api.anonymous.get('/dashboard/summary'), 401);
    });

    it('has no live updates stream when realtime is off (404)', async () => {
      expectError(await api.as('viewer').get('/events'), 404);
    });

    it(`allows ${RATE_LIMITS.liveConnectionsPerUser} live update streams per person (429)`, async () => {
      const app = createApp(api.db, { ...testConfig(), realtimeEnabled: true }).app;
      const server = app.listen(0);
      const { port } = server.address();
      const openStreams = [];
      const openStream = () =>
        new Promise((resolve, reject) => {
          const req = get(
            { port, path: `${API}/events`, headers: { Cookie: api.cookiesOf('viewer').join('; ') } },
            (res) => {
              if (res.statusCode === 200) return resolve({ status: 200, body: '' });
              let body = '';
              res.on('data', (chunk) => (body += chunk));
              res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
            },
          );
          req.on('error', reject);
          openStreams.push(req);
        });
      try {
        for (let i = 0; i < RATE_LIMITS.liveConnectionsPerUser; i += 1) expect((await openStream()).status).toBe(200);
        const blocked = await openStream();
        expect(blocked.status).toBe(429);
        expect(JSON.parse(blocked.body).error.message).toBe(
          'Live updates are already open in 3 tabs. Close one and try again.',
        );
      } finally {
        for (const req of openStreams) req.destroy();
        server.closeAllConnections();
        await new Promise((resolve) => server.close(resolve));
      }
    });
  });
});
