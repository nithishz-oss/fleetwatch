import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../config.js';

const STRONG = 'a'.repeat(40);
const NAMES = ['NODE_ENV', 'JWT_SECRET', 'INGEST_API_KEY', 'DATABASE_URL'];
const saved = Object.fromEntries(NAMES.map((name) => [name, process.env[name]]));

afterEach(() => {
  for (const name of NAMES) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
});

/** loadConfig outside tests, with the given values (undefined = not set). DATABASE_URL is set unless overridden. */
function loadAsProduction(secrets) {
  process.env.NODE_ENV = 'production';
  const values = { DATABASE_URL: 'postgres://fleetwatch_app@postgres:5432/vessel', ...secrets };
  for (const [name, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  return loadConfig();
}

describe('secrets in the API configuration', () => {
  it('refuses to start without JWT_SECRET or INGEST_API_KEY', () => {
    expect(() => loadAsProduction({ JWT_SECRET: undefined, INGEST_API_KEY: STRONG })).toThrow(/JWT_SECRET is not set/);
    expect(() => loadAsProduction({ JWT_SECRET: STRONG, INGEST_API_KEY: '' })).toThrow(/INGEST_API_KEY is not set/);
  });

  it('refuses the old published defaults and short values', () => {
    expect(() => loadAsProduction({ JWT_SECRET: 'change-me', INGEST_API_KEY: STRONG })).toThrow(
      /JWT_SECRET is a published example value/,
    );
    expect(() => loadAsProduction({ JWT_SECRET: STRONG, INGEST_API_KEY: 'dev-ingest-key' })).toThrow(
      /INGEST_API_KEY is a published example value/,
    );
    expect(() => loadAsProduction({ JWT_SECRET: 'short-secret', INGEST_API_KEY: STRONG })).toThrow(
      /shorter than 32 characters/,
    );
  });

  it('starts with strong secrets', () => {
    const config = loadAsProduction({ JWT_SECRET: STRONG, INGEST_API_KEY: `${STRONG}b` });
    expect(config.jwtSecret).toBe(STRONG);
    expect(config.ingestApiKey).toBe(`${STRONG}b`);
  });

  it('has no built-in database address or password', () => {
    expect(() => loadAsProduction({ JWT_SECRET: STRONG, INGEST_API_KEY: STRONG, DATABASE_URL: undefined })).toThrow(
      /^DATABASE_URL is not set/,
    );
  });
});
