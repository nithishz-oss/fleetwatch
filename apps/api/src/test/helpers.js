import { afterAll, beforeAll, beforeEach, expect } from 'vitest';
import request from 'supertest';
import { imoWithCheckDigit } from '@fleet/contracts';
import { TEST_USER_PASSWORD, createFreshTestDatabase } from '@fleet/db';
import { createApp } from '../app.js';
import { loadConfig } from '../config.js';

/** Set TEST_DATABASE_URL (e.g. postgres://vessel@localhost:5433/fleetwatch_test with PGPASSWORD=$POSTGRES_PASSWORD; the owner, since tests create databases) to run the integration tests. */
export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
export const hasTestDatabase = Boolean(TEST_DATABASE_URL);

export const PASSWORD = TEST_USER_PASSWORD;
export const API = '/api/v1';
/** The ingest key the test app expects (a test-only value unless INGEST_API_KEY is set). */
export const INGEST_KEY = loadConfig().ingestApiKey;
/** A well-formed UUID that no row uses. */
export const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

export const DEMO_USERS = {
  admin: 'admin@demo.com',
  operator: 'operator@demo.com',
  ahmed: 'ahmed@demo.com',
  viewer: 'viewer@demo.com',
};

export function testConfig() {
  return { ...loadConfig(), databaseUrl: TEST_DATABASE_URL, realtimeEnabled: false };
}

/** A new app instance: each one has its own in-memory rate limiters. */
export function buildApp(db) {
  return createApp(db, testConfig()).app;
}

export async function signIn(app, email, password = PASSWORD) {
  const response = await request(app).post(`${API}/auth/login`).send({ email, password });
  expect(response.status).toBe(200);
  return response.get('Set-Cookie') ?? [];
}

function clientFor(app, cookies) {
  const withCookies = (test) => (cookies().length ? test.set('Cookie', cookies()) : test);
  return {
    get: (path, query = {}) => withCookies(request(app()).get(`${API}${path}`).query(query)),
    post: (path, body = {}) => withCookies(request(app()).post(`${API}${path}`)).send(body),
    patch: (path, body = {}) => withCookies(request(app()).patch(`${API}${path}`)).send(body),
    delete: (path) => withCookies(request(app()).delete(`${API}${path}`)),
  };
}

/**
 * Creates a fresh, seeded database for one test file and signs in every demo user once.
 * A new app instance is built before every test, so the per-minute rate limiters never leak between tests.
 */
export function useTestApi(databaseName) {
  let db;
  let app;
  const cookies = new Map();

  beforeAll(async () => {
    db = await createFreshTestDatabase(TEST_DATABASE_URL, databaseName);
    app = buildApp(db);
    for (const user of Object.keys(DEMO_USERS)) cookies.set(user, await signIn(app, DEMO_USERS[user]));
  }, 60_000);

  beforeEach(() => {
    app = buildApp(db);
  });

  afterAll(async () => {
    await db?.end();
  });

  return {
    get db() {
      return db;
    },
    get app() {
      return app;
    },
    as: (user) =>
      clientFor(
        () => app,
        () => cookies.get(user) ?? [],
      ),
    anonymous: clientFor(
      () => app,
      () => [],
    ),
    cookiesOf: (user) => cookies.get(user) ?? [],
  };
}

// ---------- error shape and wording ----------

/** Words that mean Zod, SQL or a stack trace leaked into a message a person reads. */
const TECHNICAL_WORDING = [
  /Expected .*received/i,
  /^Required$/,
  /Invalid enum value/i,
  /Invalid input/i,
  /Invalid uuid/i,
  /Invalid datetime/i,
  /Unrecognized key/i,
  /^(String|Number|Array) must (contain|be)/,
  /\bundefined\b|\bNaN\b/,
  /\bnull\b/,
  /zod/i,
  /\bSQL\b|syntax error|violates|constraint|duplicate key|relation "|column "/i,
  /\bat .+\.(ts|js):\d+/,
  /\{|\}/,
];

/** Fails when a message is empty or reads like an internal error instead of plain English. */
export function expectPlainEnglish(message) {
  expect(typeof message).toBe('string');
  const text = message;
  expect(text.trim().length).toBeGreaterThan(3);
  expect(text[0]).toBe(text[0].toUpperCase());
  for (const pattern of TECHNICAL_WORDING) expect(text, `"${text}" should be plain English`).not.toMatch(pattern);
}

/** Checks the one error shape `{ error: { code, message, details? } }`, the status, and plain wording everywhere. */
export function expectError(response, status, code) {
  expect(response.status, JSON.stringify(response.body)).toBe(status);
  expect(response.headers['content-type']).toMatch(/application\/json/);
  const error = response.body.error;
  expect(error).toBeDefined();
  expect(Object.keys(response.body)).toEqual(['error']);
  if (code) expect(error.code).toBe(code);
  expectPlainEnglish(error.message);
  for (const detail of error.details ?? []) {
    expect(typeof detail.field).toBe('string');
    expectPlainEnglish(detail.message);
  }
  return error;
}

export const expectValidationError = (response, field) => {
  const error = expectError(response, 422, 'VALIDATION_FAILED');
  if (field) expect(error.details?.map((detail) => detail.field)).toContain(field);
  return error;
};

/** Checks the standard list shape `{ data, page: { page, pageSize, totalItems, totalPages } }`. */
export function expectPage(response, page) {
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  expect(Array.isArray(response.body.data)).toBe(true);
  expect(response.body.page).toMatchObject(page);
  const { totalItems, pageSize, totalPages } = response.body.page;
  expect(totalPages).toBe(Math.max(1, Math.ceil(totalItems / pageSize)));
  expect(response.body.data.length).toBeLessThanOrEqual(pageSize);
  return response.body.data;
}

// ---------- test data ----------

let sequence = 0;

/** A name nobody else uses in this test run. */
export function uniqueName(prefix) {
  sequence += 1;
  return `${prefix} ${String.fromCharCode(65 + (sequence % 26))}${sequence}`;
}

/** A valid IMO number outside the seed's 900000–999999 range. */
export function uniqueImo() {
  sequence += 1;
  return imoWithCheckDigit(String(100_000 + sequence * 13));
}

export const mainLink = { provider: 'STARLINK', technology: 'LEO', role: 'PRIMARY', expectedReportIntervalSec: 30 };
export const backupLink = {
  provider: 'INMARSAT_FBB',
  technology: 'L_BAND',
  role: 'BACKUP',
  expectedReportIntervalSec: 120,
};

export function vesselBody(overrides = {}) {
  return {
    name: uniqueName('MV Test'),
    imo: uniqueImo(),
    vesselType: 'TUG',
    flag: 'UAE',
    homePort: 'Jebel Ali',
    links: [mainLink],
    ...overrides,
  };
}

export async function vesselIdByName(db, name) {
  const { rows } = await db.query('SELECT id FROM vessels WHERE name = $1', [name]);
  expect(rows[0], `seed vessel ${name}`).toBeDefined();
  return rows[0].id;
}

export async function retiredVesselId(db) {
  const { rows } = await db.query('SELECT id FROM vessels WHERE decommissioned_at IS NOT NULL LIMIT 1');
  return rows[0].id;
}

/** An active vessel with no open alert (alerts allow one active per vessel). */
export async function vesselWithoutOpenAlert(db) {
  const { rows } = await db.query(
    `SELECT v.id FROM vessels v WHERE v.decommissioned_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM alerts a WHERE a.vessel_id = v.id AND a.state <> 'RESOLVED')
     ORDER BY v.name LIMIT 1`,
  );
  return rows[0].id;
}

export async function openAlert(db, options = {}) {
  const vesselId = options.vesselId ?? (await vesselWithoutOpenAlert(db));
  const type = options.type ?? 'OFFLINE';
  const severity = type === 'OFFLINE' ? 'CRITICAL' : 'WARNING';
  const state = options.state ?? 'OPEN';
  const { rows } = await db.query(
    `INSERT INTO alerts (vessel_id, type, severity, state, summary, resolved_at)
     VALUES ($1, $2, $3, $4, $5, CASE WHEN $4 = 'RESOLVED' THEN now() END) RETURNING id`,
    [vesselId, type, severity, state, `${type} · test`],
  );
  await db.query("INSERT INTO alert_events (alert_id, kind) VALUES ($1, 'OPENED')", [rows[0].id]);
  return rows[0].id;
}

export async function activeLinkIds(db, vesselId) {
  const { rows } = await db.query('SELECT id, role FROM links WHERE vessel_id = $1 AND is_active ORDER BY role DESC', [
    vesselId,
  ]);
  return rows;
}

export async function userIdByEmail(db, email) {
  const { rows } = await db.query('SELECT id FROM users WHERE email = $1', [email]);
  return rows[0].id;
}
