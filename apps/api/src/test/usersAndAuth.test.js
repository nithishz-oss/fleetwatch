import { describe, expect, it } from 'vitest';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { RATE_LIMITS } from '@fleet/contracts';
import {
  API,
  DEMO_USERS,
  PASSWORD,
  UNKNOWN_ID,
  buildApp,
  expectError,
  expectPage,
  expectValidationError,
  hasTestDatabase,
  signIn,
  testConfig,
  uniqueName,
  useTestApi,
  userIdByEmail,
} from './helpers.js';

const STRONG_PASSWORD = 'Correct-Horse-9';

describe.skipIf(!hasTestDatabase)('auth and users (integration)', () => {
  const api = useTestApi('fleetwatch_test_users_auth');
  const login = (body) => request(api.app).post(`${API}/auth/login`).send(body);

  async function createUser(overrides = {}) {
    const email = `${uniqueName('person').replace(/\s/g, '').toLowerCase()}@fleet.local`;
    const response = await api
      .as('admin')
      .post('/users', { name: 'New Person', email, role: 'VIEWER', password: STRONG_PASSWORD, ...overrides });
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    return response.body;
  }

  describe('POST /auth/login', () => {
    it('signs in, returns the user without the password, and sets a safe session cookie', async () => {
      const response = await login({ email: 'ADMIN@demo.com ', password: PASSWORD });
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        email: 'admin@demo.com',
        role: 'ADMIN',
        name: 'Priya Raman',
        isActive: true,
      });
      expect(JSON.stringify(response.body)).not.toMatch(/password|hash/i);
      const cookie = (response.get('Set-Cookie') ?? []).join(';');
      expect(cookie).toMatch(/fw_session=/);
      expect(cookie).toMatch(/HttpOnly/i);
      expect(cookie).toMatch(/SameSite=Strict/i);
    });

    it('gives the same plain message for a wrong password and an unknown email', async () => {
      const wrongPassword = expectError(
        await login({ email: 'admin@demo.com', password: 'not-the-password' }),
        401,
        'UNAUTHORIZED',
      );
      const unknownEmail = expectError(
        await login({ email: 'nobody@demo.com', password: PASSWORD }),
        401,
        'UNAUTHORIZED',
      );
      expect(wrongPassword.message).toBe('Invalid email or password');
      expect(unknownEmail.message).toBe(wrongPassword.message);
    });

    it('asks for the email and password when they are empty or missing', async () => {
      expect(expectValidationError(await login({ email: '', password: PASSWORD }), 'email').message).toBe(
        'Enter an email address.',
      );
      expect(expectValidationError(await login({ email: '   ', password: PASSWORD }), 'email').message).toBe(
        'Enter an email address.',
      );
      expect(expectValidationError(await login({ password: PASSWORD }), 'email').message).toBe(
        'Enter an email address.',
      );
      expect(expectValidationError(await login({ email: 'admin@demo.com', password: '' }), 'password').message).toBe(
        'Enter your password.',
      );
      expect(expectValidationError(await login({ email: 'admin@demo.com' }), 'password').message).toBe(
        'Enter your password.',
      );
    });

    it('gives exactly one message for an empty email', async () => {
      const error = expectValidationError(await login({ email: '', password: PASSWORD }));
      expect(error.details).toEqual([{ field: 'email', message: 'Enter an email address.' }]);
    });

    it('rejects a badly formed email, a wrong type and unknown fields in plain words', async () => {
      expect(expectValidationError(await login({ email: 'admin', password: PASSWORD }), 'email').message).toBe(
        'Enter a valid email address, like name@company.com.',
      );
      expectValidationError(await login({ email: 'admin@demo.com', password: 12345 }), 'password');
      const unknown = expectValidationError(
        await login({ email: 'admin@demo.com', password: PASSWORD, remember: true }),
        'remember',
      );
      expect(unknown.message).toBe("This request has a field we don't recognise: remember.");
    });

    it(`locks one account for ${RATE_LIMITS.loginFailureWindowMinutes} minutes after ${RATE_LIMITS.loginFailuresPerAccount} failed sign-ins, without blocking others on the same network`, async () => {
      const app = buildApp(api.db);
      const login = (email, password) => request(app).post(`${API}/auth/login`).send({ email, password });
      for (let i = 0; i < RATE_LIMITS.loginFailuresPerAccount; i += 1) {
        expect((await login('admin@demo.com', 'wrong-password')).status).toBe(401);
      }
      const blocked = await login('ADMIN@demo.com', 'wrong-password');
      expect(expectError(blocked, 429, 'TOO_MANY_REQUESTS').message).toBe(
        'Too many failed sign-ins for this account. Wait 15 minutes and try again.',
      );
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
      expect(Number(blocked.headers['retry-after'])).toBeLessThanOrEqual(RATE_LIMITS.loginFailureWindowMinutes * 60);
      // Even the right password waits, so guessing can't continue.
      expect((await login('admin@demo.com', PASSWORD)).status).toBe(429);
      // Someone else signing in from the same address is not affected.
      expect((await login('operator@demo.com', PASSWORD)).status).toBe(200);
      // (Unknown emails are counted the same way: see loginThrottle.test.js.)
    }, 30_000);

    it('starts the failure count again after a successful sign-in', async () => {
      const app = buildApp(api.db);
      const login = (password) => request(app).post(`${API}/auth/login`).send({ email: 'viewer@demo.com', password });
      for (let i = 0; i < RATE_LIMITS.loginFailuresPerAccount - 1; i += 1)
        expect((await login('nope')).status).toBe(401);
      expect((await login(PASSWORD)).status).toBe(200);
      // Without the reset this would be failure number 10 and the next attempt would be refused (429).
      expect((await login('nope')).status).toBe(401);
      expect((await login('nope')).status).toBe(401);
    }, 30_000);

    it(`stops floods from one address after ${RATE_LIMITS.loginAttemptsPerMinutePerAddress} attempts a minute (429 + Retry-After)`, async () => {
      const app = buildApp(api.db);
      // Malformed attempts count too (and skip the slow password check, which keeps this test fast).
      const attempt = () => request(app).post(`${API}/auth/login`).send({ email: 'not-an-email' });
      for (let i = 0; i < RATE_LIMITS.loginAttemptsPerMinutePerAddress; i += 1)
        expect((await attempt()).status).toBe(422);
      const blocked = await attempt();
      expect(expectError(blocked, 429, 'TOO_MANY_REQUESTS').message).toBe(
        'Too many sign-in attempts from this network. Wait a minute and try again.',
      );
      expect(Number(blocked.headers['retry-after'])).toBeLessThanOrEqual(60);
    });
  });

  describe('GET/PATCH /auth/me and logout', () => {
    it('returns the signed-in user, and 401 when signed out or with a forged cookie', async () => {
      const me = await api.as('operator').get('/auth/me');
      expect(me.status).toBe(200);
      expect(me.body).toMatchObject({ email: 'operator@demo.com', role: 'OPERATOR' });
      expectError(await api.anonymous.get('/auth/me'), 401, 'UNAUTHORIZED');
      const forged = await request(api.app).get(`${API}/auth/me`).set('Cookie', 'fw_session=not-a-real-token');
      expect(expectError(forged, 401).message).toBe('Please sign in to continue.');
    });

    it('updates the name and time zone, trimming spaces', async () => {
      const response = await api.as('ahmed').patch('/auth/me', { name: '  Ahmed M.  ', timezone: 'Asia/Dubai' });
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ name: 'Ahmed M.', timezone: 'Asia/Dubai' });
      expect((await api.as('ahmed').patch('/auth/me', {})).body.name).toBe('Ahmed M.');
    });

    it('rejects an empty or too short name, an unknown time zone, and fields people cannot change', async () => {
      expect(expectValidationError(await api.as('ahmed').patch('/auth/me', { name: '' }), 'name').message).toBe(
        'Enter a name.',
      );
      expect(expectValidationError(await api.as('ahmed').patch('/auth/me', { name: '   ' }), 'name').message).toBe(
        'Enter a name.',
      );
      expect(expectValidationError(await api.as('ahmed').patch('/auth/me', { name: 'A' }), 'name').message).toBe(
        'A name must be at least 2 characters.',
      );
      expectValidationError(await api.as('ahmed').patch('/auth/me', { name: 'x'.repeat(81) }), 'name');
      expect(
        expectValidationError(await api.as('ahmed').patch('/auth/me', { timezone: 'Mars/Olympus' }), 'timezone')
          .message,
      ).toBe('Pick a time zone from the list, like Asia/Dubai.');
      expectValidationError(await api.as('ahmed').patch('/auth/me', { role: 'ADMIN' }), 'role');
      expectValidationError(await api.as('ahmed').patch('/auth/me', { email: 'x@y.com' }), 'email');
    });

    it('needs a session to change the profile', async () => {
      expectError(await api.anonymous.patch('/auth/me', { name: 'Nobody' }), 401);
    });

    it('logout clears the session cookie (204), even when not signed in', async () => {
      // A separate sign-in: logout really ends a session, and the shared viewer session is used by other tests.
      const session = await signIn(api.app, DEMO_USERS.viewer);
      const response = await request(api.app).post(`${API}/auth/logout`).set('Cookie', session);
      expect(response.status).toBe(204);
      const cookie = (response.get('Set-Cookie') ?? []).join(';');
      expect(cookie).toMatch(/fw_session=;/);
      expect(cookie).toMatch(/Expires=Thu, 01 Jan 1970/);
      expect((await api.anonymous.post('/auth/logout')).status).toBe(204);
    });

    it('logout ends the session on the server: a copied cookie stops working, other sessions keep working', async () => {
      const copied = await signIn(api.app, DEMO_USERS.viewer);
      expect((await request(api.app).get(`${API}/auth/me`).set('Cookie', copied)).status).toBe(200);
      expect((await request(api.app).post(`${API}/auth/logout`).set('Cookie', copied)).status).toBe(204);
      const replay = expectError(await request(api.app).get(`${API}/auth/me`).set('Cookie', copied), 401);
      expect(replay.message).toBe('Your session has ended. Please sign in again.');
      expect((await api.as('viewer').get('/auth/me')).status).toBe(200);
    });

    it('rejects a correctly signed token that has no server-side session, or uses another algorithm', async () => {
      const viewerId = await userIdByEmail(api.db, DEMO_USERS.viewer);
      const { jwtSecret } = testConfig();
      const noSession = jwt.sign({ sub: viewerId, role: 'VIEWER' }, jwtSecret, { expiresIn: '1h' });
      const unknownSession = jwt.sign({ sub: viewerId, role: 'VIEWER' }, jwtSecret, {
        expiresIn: '1h',
        jwtid: UNKNOWN_ID,
      });
      const otherAlgorithm = jwt.sign({ sub: viewerId, role: 'VIEWER' }, jwtSecret, {
        expiresIn: '1h',
        jwtid: UNKNOWN_ID,
        algorithm: 'HS512',
      });
      for (const token of [noSession, unknownSession, otherAlgorithm]) {
        expectError(await request(api.app).get(`${API}/auth/me`).set('Cookie', `fw_session=${token}`), 401);
      }
    });
  });

  describe('POST /auth/me/password', () => {
    const NEW_PASSWORD = 'Brand-New-Pass-42';
    const changePassword = (session, body) =>
      request(api.app).post(`${API}/auth/me/password`).set('Cookie', session).send(body);

    it('changes the password, keeps this session and signs out the other ones', async () => {
      const user = await createUser();
      const here = await signIn(api.app, user.email, STRONG_PASSWORD);
      const elsewhere = await signIn(api.app, user.email, STRONG_PASSWORD);
      const response = await changePassword(here, { currentPassword: STRONG_PASSWORD, newPassword: NEW_PASSWORD });
      expect(response.status).toBe(204);
      expect((await request(api.app).get(`${API}/auth/me`).set('Cookie', here)).status).toBe(200);
      expectError(await request(api.app).get(`${API}/auth/me`).set('Cookie', elsewhere), 401);
      expectError(await login({ email: user.email, password: STRONG_PASSWORD }), 401);
      expect((await login({ email: user.email, password: NEW_PASSWORD })).status).toBe(200);
    });

    it('needs the right current password and a valid, different new one', async () => {
      const user = await createUser();
      const session = await signIn(api.app, user.email, STRONG_PASSWORD);
      expect(
        expectValidationError(
          await changePassword(session, { currentPassword: 'Wrong-Password-1', newPassword: NEW_PASSWORD }),
          'currentPassword',
        ).message,
      ).toBe("That isn't your current password.");
      expect(
        expectValidationError(
          await changePassword(session, { currentPassword: STRONG_PASSWORD, newPassword: 'short' }),
          'newPassword',
        ).message,
      ).toBe('Use at least 10 characters for the password.');
      expect(
        expectValidationError(
          await changePassword(session, { currentPassword: STRONG_PASSWORD, newPassword: STRONG_PASSWORD }),
          'newPassword',
        ).message,
      ).toBe('Pick a new password that is different from the current one.');
      expectValidationError(await changePassword(session, { newPassword: NEW_PASSWORD }), 'currentPassword');
      expect((await login({ email: user.email, password: STRONG_PASSWORD })).status).toBe(200);
    });

    it('needs a session', async () => {
      expectError(
        await api.anonymous.post('/auth/me/password', { currentPassword: PASSWORD, newPassword: NEW_PASSWORD }),
        401,
      );
    });
  });

  describe('POST /users/:id/password', () => {
    const TEMPORARY = 'Temporary-Pass-77';

    it('an admin sets a new password; that person is signed out everywhere and signs in with the new one', async () => {
      const user = await createUser();
      const session = await signIn(api.app, user.email, STRONG_PASSWORD);
      expect((await api.as('admin').post(`/users/${user.id}/password`, { password: TEMPORARY })).status).toBe(204);
      expectError(await request(api.app).get(`${API}/auth/me`).set('Cookie', session), 401);
      expectError(await login({ email: user.email, password: STRONG_PASSWORD }), 401);
      expect((await login({ email: user.email, password: TEMPORARY })).status).toBe(200);
    });

    it('only admins may do it, for a real user, with a valid password', async () => {
      const user = await createUser();
      expectError(await api.as('operator').post(`/users/${user.id}/password`, { password: TEMPORARY }), 403);
      expectError(await api.as('viewer').post(`/users/${user.id}/password`, { password: TEMPORARY }), 403);
      expectError(await api.as('admin').post(`/users/${UNKNOWN_ID}/password`, { password: TEMPORARY }), 404);
      expectValidationError(
        await api.as('admin').post(`/users/${user.id}/password`, { password: 'short' }),
        'password',
      );
      expect((await login({ email: user.email, password: STRONG_PASSWORD })).status).toBe(200);
    });
  });

  describe('GET /users', () => {
    it('lists users with the page shape, admins only', async () => {
      const data = expectPage(await api.as('admin').get('/users'), { page: 1, pageSize: 25 });
      expect(data.length).toBeGreaterThanOrEqual(4);
      expect(JSON.stringify(data)).not.toMatch(/password|hash/i);
      expectError(await api.as('operator').get('/users'), 403, 'FORBIDDEN');
      expectError(await api.as('viewer').get('/users'), 403, 'FORBIDDEN');
      expectError(await api.anonymous.get('/users'), 401);
    });

    it('pages: small pages, a page beyond the end, and page size limits', async () => {
      const first = await api.as('admin').get('/users', { pageSize: 2 });
      expectPage(first, { page: 1, pageSize: 2 });
      expect(first.body.data).toHaveLength(2);
      const beyond = await api.as('admin').get('/users', { page: 999, pageSize: 2 });
      expect(expectPage(beyond, { page: 999, pageSize: 2 })).toEqual([]);
      expect(beyond.body.page.totalItems).toBe(first.body.page.totalItems);
      expect(expectValidationError(await api.as('admin').get('/users', { pageSize: 101 }), 'pageSize').message).toBe(
        'Show between 1 and 100 rows per page.',
      );
      expectValidationError(await api.as('admin').get('/users', { pageSize: 0 }), 'pageSize');
      expect(expectValidationError(await api.as('admin').get('/users', { page: 0 }), 'page').message).toBe(
        'The page number must be 1 or more.',
      );
      expectValidationError(await api.as('admin').get('/users', { page: 'abc' }), 'page');
      expectValidationError(await api.as('admin').get('/users', { sort: 'name' }), 'sort');
    });
  });

  describe('POST /users', () => {
    it('creates a user (201 + Location) who can then sign in', async () => {
      const email = 'new.operator@fleet.local';
      const response = await api.as('admin').post('/users', {
        name: 'New Operator',
        email: ' New.Operator@Fleet.local ',
        role: 'OPERATOR',
        password: STRONG_PASSWORD,
      });
      expect(response.status).toBe(201);
      expect(response.headers.location).toBe(`/api/v1/users/${response.body.id}`);
      expect(response.body).toMatchObject({ email, role: 'OPERATOR', isActive: true, lastLoginAt: null });
      expect(JSON.stringify(response.body)).not.toMatch(/password|hash/i);
      await signIn(api.app, email, STRONG_PASSWORD);
    });

    it('refuses a duplicate email (409), ignoring letter case', async () => {
      const error = expectError(
        await api
          .as('admin')
          .post('/users', { name: 'Copy', email: 'Operator@Demo.com', role: 'VIEWER', password: STRONG_PASSWORD }),
        409,
        'CONFLICT',
      );
      expect(error.message).toBe('Someone already uses this email address.');
      expect(error.details?.[0].field).toBe('email');
    });

    it('rejects weak passwords, unknown roles and missing fields (422)', async () => {
      const base = { name: 'Someone', email: 'someone@fleet.local', role: 'VIEWER', password: STRONG_PASSWORD };
      expect(
        expectValidationError(await api.as('admin').post('/users', { ...base, password: 'short' }), 'password').message,
      ).toBe('Use at least 10 characters for the password.');
      expectValidationError(await api.as('admin').post('/users', { ...base, password: 'x'.repeat(129) }), 'password');
      expect(
        expectValidationError(await api.as('admin').post('/users', { ...base, role: 'SUPERUSER' }), 'role').message,
      ).toBe('Pick a role: Admin, Operator or Viewer.');
      expect(
        expectValidationError(await api.as('admin').post('/users', { ...base, role: undefined }), 'role').message,
      ).toBe('Pick a role: Admin, Operator or Viewer.');
      expect(expectValidationError(await api.as('admin').post('/users', { ...base, name: '' }), 'name').message).toBe(
        'Enter a name.',
      );
      expect(
        expectValidationError(await api.as('admin').post('/users', { ...base, password: undefined }), 'password')
          .message,
      ).toBe('Enter a password.');
      expectValidationError(await api.as('admin').post('/users', { ...base, isActive: false }), 'isActive');
    });

    it('only admins add users', async () => {
      const body = { name: 'Sneaky', email: 'sneaky@fleet.local', role: 'ADMIN', password: STRONG_PASSWORD };
      expectError(await api.as('operator').post('/users', body), 403);
      expectError(await api.as('viewer').post('/users', body), 403);
      expectError(await api.anonymous.post('/users', body), 401);
    });
  });

  describe('PATCH /users/:id', () => {
    it('changes a role, removes access and gives it back', async () => {
      const user = await createUser();
      const promoted = await api.as('admin').patch(`/users/${user.id}`, { role: 'OPERATOR' });
      expect(promoted.status).toBe(200);
      expect(promoted.body).toMatchObject({ role: 'OPERATOR', isActive: true });
      expect((await api.as('admin').patch(`/users/${user.id}`, { isActive: false })).body.isActive).toBe(false);
      expect((await api.as('admin').patch(`/users/${user.id}`, { isActive: true })).body.isActive).toBe(true);
    });

    it('a removed user cannot sign in and their open session stops working at once', async () => {
      const user = await createUser({ role: 'OPERATOR' });
      const session = await signIn(api.app, user.email, STRONG_PASSWORD);
      expect((await request(api.app).get(`${API}/vessels`).set('Cookie', session)).status).toBe(200);

      await api.as('admin').patch(`/users/${user.id}`, { isActive: false });

      const blocked = expectError(
        await request(api.app).get(`${API}/vessels`).set('Cookie', session),
        401,
        'UNAUTHORIZED',
      );
      expect(blocked.message).toBe('Your session has ended. Please sign in again.');
      const signInAgain = expectError(await login({ email: user.email, password: STRONG_PASSWORD }), 401);
      expect(signInAgain.message).toBe('Invalid email or password');
    });

    it('giving access back does not revive a session from before access was removed', async () => {
      const user = await createUser();
      const session = await signIn(api.app, user.email, STRONG_PASSWORD);
      await api.as('admin').patch(`/users/${user.id}`, { isActive: false });
      await api.as('admin').patch(`/users/${user.id}`, { isActive: true });
      expectError(await request(api.app).get(`${API}/auth/me`).set('Cookie', session), 401);
      expect((await login({ email: user.email, password: STRONG_PASSWORD })).status).toBe(200);
    });

    it('a role change takes effect on the next request', async () => {
      const user = await createUser({ role: 'ADMIN' });
      const session = await signIn(api.app, user.email, STRONG_PASSWORD);
      expect((await request(api.app).get(`${API}/users`).set('Cookie', session)).status).toBe(200);
      await api.as('admin').patch(`/users/${user.id}`, { role: 'VIEWER' });
      expectError(await request(api.app).get(`${API}/users`).set('Cookie', session), 403);
    });

    it('keeps at least one active admin: no demotion or removal of the last one', async () => {
      const adminId = await userIdByEmail(api.db, DEMO_USERS.admin);
      const { rows } = await api.db.query("SELECT count(*) AS count FROM users WHERE role = 'ADMIN' AND is_active");
      expect(rows[0].count).toBe(1);
      const demote = expectError(
        await api.as('admin').patch(`/users/${adminId}`, { role: 'OPERATOR' }),
        409,
        'CONFLICT',
      );
      expect(demote.message).toBe('This is the only admin. Make someone else an admin first, then change this person.');
      expectError(await api.as('admin').patch(`/users/${adminId}`, { isActive: false }), 409, 'CONFLICT');
      // Saving the same role again is fine.
      expect((await api.as('admin').patch(`/users/${adminId}`, { role: 'ADMIN', isActive: true })).status).toBe(200);
    });

    it('an admin may remove their own access when another admin exists', async () => {
      const second = await createUser({ role: 'ADMIN' });
      const session = await signIn(api.app, second.email, STRONG_PASSWORD);
      const removeSelf = await request(api.app)
        .patch(`${API}/users/${second.id}`)
        .set('Cookie', session)
        .send({ isActive: false });
      expect(removeSelf.status).toBe(200);
      expect(removeSelf.body.isActive).toBe(false);
      expectError(await request(api.app).get(`${API}/auth/me`).set('Cookie', session), 401);
      // The demo admin is the only active admin again.
      const adminId = await userIdByEmail(api.db, DEMO_USERS.admin);
      expectError(await api.as('admin').patch(`/users/${adminId}`, { isActive: false }), 409);
    });

    it('validates the id, the body and the caller', async () => {
      const user = await createUser();
      expect(
        expectError(await api.as('admin').patch(`/users/${UNKNOWN_ID}`, { role: 'VIEWER' }), 404, 'NOT_FOUND').message,
      ).toBe("We couldn't find this user. It may have been removed.");
      expect(
        expectValidationError(await api.as('admin').patch('/users/not-a-uuid', { role: 'VIEWER' }), 'id').message,
      ).toBe('This link looks broken. Go back and try again.');
      expectValidationError(await api.as('admin').patch(`/users/${user.id}`, { role: 'OWNER' }), 'role');
      expect(
        expectValidationError(await api.as('admin').patch(`/users/${user.id}`, { isActive: 'yes' }), 'isActive')
          .message,
      ).toBe('Choose whether this person has access.');
      expectValidationError(await api.as('admin').patch(`/users/${user.id}`, { email: 'new@fleet.local' }), 'email');
      expectValidationError(
        await api.as('admin').patch(`/users/${user.id}`, { password: STRONG_PASSWORD }),
        'password',
      );
      expectError(await api.as('operator').patch(`/users/${user.id}`, { role: 'ADMIN' }), 403);
      expectError(await api.anonymous.patch(`/users/${user.id}`, { role: 'ADMIN' }), 401);
    });
  });
});
