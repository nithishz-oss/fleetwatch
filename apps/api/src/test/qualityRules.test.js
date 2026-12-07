import { describe, expect, it } from 'vitest';
import { LIMITS } from '@fleet/contracts';
import {
  UNKNOWN_ID,
  expectError,
  expectPage,
  expectValidationError,
  hasTestDatabase,
  mainLink,
  retiredVesselId,
  uniqueName,
  useTestApi,
  vesselBody,
} from './helpers.js';

const ruleBody = (overrides = {}) => ({
  name: uniqueName('Quality'),
  latencyMaxMs: 500,
  ...overrides,
});

describe.skipIf(!hasTestDatabase)('quality rules (integration)', () => {
  const api = useTestApi('fleetwatch_test_quality_rules');

  async function createRule(overrides = {}) {
    const response = await api.as('admin').post('/quality-rules', ruleBody(overrides));
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    return response.body;
  }

  const allRules = async () => (await api.as('admin').get('/quality-rules', { pageSize: 100 })).body.data;
  const ruleByName = async (name) => (await allRules()).find((rule) => rule.name === name);

  describe('GET /quality-rules', () => {
    it('lists rules with how many links and ships use them (any signed-in user)', async () => {
      const data = expectPage(await api.as('viewer').get('/quality-rules'), { page: 1, pageSize: 25, totalItems: 5 });
      const fast = data.find((rule) => rule.name === 'Fast internet: standard');
      expect(fast).toMatchObject({
        defaultForTechnology: 'LEO',
        usedByLinks: expect.any(Number),
        usedByVessels: expect.any(Number),
      });
      expect(fast.usedByLinks).toBeGreaterThan(0);
      expectError(await api.anonymous.get('/quality-rules'), 401);
      expectValidationError(await api.as('viewer').get('/quality-rules', { pageSize: 1000 }), 'pageSize');
      expect((await api.as('viewer').get('/quality-rules', { page: 3 })).body.page.totalItems).toBe(5);
    });
  });

  describe('POST /quality-rules', () => {
    it('creates a rule with defaults (201 + Location)', async () => {
      const response = await api
        .as('admin')
        .post('/quality-rules', { name: 'Crew wifi', downloadMinMbps: 5, description: '' });
      expect(response.status).toBe(201);
      expect(response.headers.location).toBe(`/api/v1/quality-rules/${response.body.id}`);
      expect(response.body).toMatchObject({
        name: 'Crew wifi',
        description: null,
        latencyMaxMs: null,
        downloadMinMbps: 5,
        matchMode: 'ANY',
        sustainSeconds: 120,
        recoverySeconds: 120,
        defaultForTechnology: null,
        usedByLinks: 0,
        usedByVessels: 0,
      });
    });

    it('needs at least one check switched on', async () => {
      const error = expectValidationError(
        await api.as('admin').post('/quality-rules', { name: 'Nothing checked' }),
        'latencyMaxMs',
      );
      expect(error.message).toBe('Turn on at least one check.');
      const nulls = {
        name: 'All off',
        latencyMaxMs: null,
        packetLossMaxPct: null,
        downloadMinMbps: null,
        uploadMinMbps: null,
      };
      expectValidationError(await api.as('admin').post('/quality-rules', nulls), 'latencyMaxMs');
    });

    it('keeps each limit inside its range', async () => {
      const cases = [
        ['latencyMaxMs', 0, 'Latency limit must be between 1 and 10000.'],
        ['latencyMaxMs', 10_001, 'Latency limit must be between 1 and 10000.'],
        ['latencyMaxMs', 'fast', 'Latency limit must be between 1 and 10000.'],
        ['packetLossMaxPct', 0.05, 'Packet loss limit must be between 0.1 and 100.'],
        ['packetLossMaxPct', 101, 'Packet loss limit must be between 0.1 and 100.'],
        ['downloadMinMbps', 0.001, 'Download limit must be between 0.01 and 10000.'],
        ['uploadMinMbps', 10_001, 'Upload limit must be between 0.01 and 10000.'],
      ];
      for (const [field, value, message] of cases) {
        expect(
          expectValidationError(await api.as('admin').post('/quality-rules', ruleBody({ [field]: value })), field)
            .message,
        ).toBe(message);
      }
      const edges = await createRule({
        latencyMaxMs: 10_000,
        packetLossMaxPct: 0.1,
        downloadMinMbps: 0.01,
        uploadMinMbps: 10_000,
      });
      expect(edges).toMatchObject({ latencyMaxMs: 10_000, uploadMinMbps: 10_000 });
    });

    it('accepts must-last and back-to-normal times from 30 seconds to 30 minutes', async () => {
      for (const field of ['sustainSeconds', 'recoverySeconds']) {
        for (const value of [10, 29, 1801, 45.5, 'long']) {
          expect(
            expectValidationError(await api.as('admin').post('/quality-rules', ruleBody({ [field]: value })), field)
              .message,
          ).toBe('Pick between 30 seconds and 30 minutes.');
        }
      }
      expect(await createRule({ sustainSeconds: 30, recoverySeconds: 1800 })).toMatchObject({
        sustainSeconds: 30,
        recoverySeconds: 1800,
      });
    });

    it('checks the name, description, match mode and unknown fields', async () => {
      expect(
        expectValidationError(await api.as('admin').post('/quality-rules', ruleBody({ name: '  ' })), 'name').message,
      ).toBe('Enter a rule name.');
      expectValidationError(await api.as('admin').post('/quality-rules', ruleBody({ name: 'ab' })), 'name');
      expectValidationError(
        await api.as('admin').post('/quality-rules', ruleBody({ description: 'x'.repeat(121) })),
        'description',
      );
      expect(
        expectValidationError(
          await api.as('admin').post('/quality-rules', ruleBody({ matchMode: 'SOME' })),
          'matchMode',
        ).message,
      ).toBe('Pick whether any check or all checks must fail.');
      expect(
        expectValidationError(
          await api.as('admin').post('/quality-rules', ruleBody({ defaultForTechnology: '5G' })),
          'defaultForTechnology',
        ).message,
      ).toBe('Pick an internet type.');
      expectValidationError(await api.as('admin').post('/quality-rules', ruleBody({ jitterMaxMs: 5 })), 'jitterMaxMs');
    });

    it('refuses a name already used (any letter case)', async () => {
      const error = expectError(
        await api.as('admin').post('/quality-rules', ruleBody({ name: 'FAST INTERNET: STANDARD' })),
        409,
        'CONFLICT',
      );
      expect(error.message).toBe('Another quality rule already has this name.');
    });

    it('making a rule the standard for an internet type moves the standard from the old one', async () => {
      const oldStandard = await ruleByName('Slow internet: standard');
      const linksUsingOld = oldStandard.usedByLinks;
      const newStandard = await createRule({
        name: 'Slow internet: strict',
        defaultForTechnology: 'L_BAND',
        latencyMaxMs: 1200,
      });
      expect(newStandard.defaultForTechnology).toBe('L_BAND');
      expect(newStandard.usedByLinks).toBeGreaterThan(0);
      const old = await ruleByName('Slow internet: standard');
      expect(old.defaultForTechnology).toBeNull();
      expect(old.usedByLinks).toBeLessThan(linksUsingOld);
      expect((await allRules()).filter((rule) => rule.defaultForTechnology === 'L_BAND')).toHaveLength(1);
    });

    it('only admins create rules', async () => {
      expectError(await api.as('operator').post('/quality-rules', ruleBody()), 403);
      expectError(await api.as('viewer').post('/quality-rules', ruleBody()), 403);
      expectError(await api.anonymous.post('/quality-rules', ruleBody()), 401);
    });
  });

  describe('PATCH /quality-rules/:id', () => {
    it('saves the whole rule', async () => {
      const rule = await createRule({ latencyMaxMs: 400 });
      const response = await api
        .as('admin')
        .patch(`/quality-rules/${rule.id}`, { name: 'Edited rule', packetLossMaxPct: 4, matchMode: 'ALL' });
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        name: 'Edited rule',
        latencyMaxMs: null,
        packetLossMaxPct: 4,
        matchMode: 'ALL',
      });
      // Keeping its own name is fine.
      expect(
        (await api.as('admin').patch(`/quality-rules/${rule.id}`, { name: 'EDITED rule', packetLossMaxPct: 4 })).status,
      ).toBe(200);
    });

    it('cannot stop being the standard while links rely on it', async () => {
      const fast = await ruleByName('Fast internet: standard');
      const body = { name: fast.name, latencyMaxMs: 150, defaultForTechnology: null };
      const error = expectError(await api.as('admin').patch(`/quality-rules/${fast.id}`, body), 409, 'CONFLICT');
      expect(error.message).toBe(
        'Every fast internet needs a standard rule. Make another rule the standard for fast internet first.',
      );
      expectError(
        await api.as('admin').patch(`/quality-rules/${fast.id}`, { ...body, defaultForTechnology: 'GEO_VSAT' }),
        409,
      );
      expect((await ruleByName('Fast internet: standard')).defaultForTechnology).toBe('LEO');
    });

    it('refuses another rule name, invalid values, unknown and broken ids, and non-admins', async () => {
      const rule = await createRule();
      expectError(
        await api.as('admin').patch(`/quality-rules/${rule.id}`, ruleBody({ name: 'Medium internet: standard' })),
        409,
      );
      expectValidationError(
        await api.as('admin').patch(`/quality-rules/${rule.id}`, { name: rule.name }),
        'latencyMaxMs',
      );
      expectValidationError(
        await api.as('admin').patch(`/quality-rules/${rule.id}`, ruleBody({ sustainSeconds: 10 })),
        'sustainSeconds',
      );
      expect(expectError(await api.as('admin').patch(`/quality-rules/${UNKNOWN_ID}`, ruleBody()), 404).message).toBe(
        "We couldn't find this quality rule. It may have been removed.",
      );
      expectValidationError(await api.as('admin').patch('/quality-rules/abc', ruleBody()), 'id');
      expectError(await api.as('operator').patch(`/quality-rules/${rule.id}`, ruleBody()), 403);
    });
  });

  describe('DELETE /quality-rules/:id', () => {
    it('deletes an unused rule (204)', async () => {
      const rule = await createRule();
      const response = await api.as('admin').delete(`/quality-rules/${rule.id}`);
      expect(response.status).toBe(204);
      expectError(await api.as('admin').delete(`/quality-rules/${rule.id}`), 404);
    });

    it('refuses while ships use it (409)', async () => {
      const rule = await createRule();
      const vessel = await api
        .as('admin')
        .post('/vessels', vesselBody({ links: [{ ...mainLink, healthProfileId: rule.id }] }));
      expect(vessel.status).toBe(201);
      const error = expectError(await api.as('admin').delete(`/quality-rules/${rule.id}`), 409, 'CONFLICT');
      expect(error.message).toBe("Can't delete while 1 ship uses this rule. Give them another rule first.");
      const standard = expectError(
        await api.as('admin').delete(`/quality-rules/${(await ruleByName('Fast internet: standard')).id}`),
        409,
      );
      expect(standard.message).toMatch(/^Can't delete while \d+ ships use this rule/);
    });

    it('refuses to delete a standard rule even when no link uses it right now', async () => {
      const lBandLinks = await api.db.query(
        "UPDATE links SET is_active = false WHERE technology = 'L_BAND' AND is_active RETURNING id",
      );
      try {
        const standard = (await allRules()).find((rule) => rule.defaultForTechnology === 'L_BAND');
        expect(standard.usedByVessels).toBe(0);
        const error = expectError(await api.as('admin').delete(`/quality-rules/${standard.id}`), 409);
        expect(error.message).toBe(
          'This is a standard rule for an internet type. Make another rule the standard first.',
        );
      } finally {
        await api.db.query('UPDATE links SET is_active = true WHERE id = ANY($1)', [
          lBandLinks.rows.map((row) => row.id),
        ]);
      }
    });

    it('deletes a rule only a retired ship or a switched-off connection used', async () => {
      const rule = await createRule();
      const retiredId = await retiredVesselId(api.db);
      await api.db.query('UPDATE links SET health_profile_id = $1 WHERE vessel_id = $2', [rule.id, retiredId]);
      expect((await ruleByName(rule.name)).usedByVessels).toBe(0);
      expect((await api.as('admin').delete(`/quality-rules/${rule.id}`)).status).toBe(204);
      const { rows } = await api.db.query('SELECT health_profile_id FROM links WHERE vessel_id = $1', [retiredId]);
      expect(rows.every((row) => row.health_profile_id === null)).toBe(true);
    });

    it('422, 403 and 401', async () => {
      const rule = await createRule();
      expectValidationError(await api.as('admin').delete('/quality-rules/1'), 'id');
      expectError(await api.as('operator').delete(`/quality-rules/${rule.id}`), 403);
      expectError(await api.anonymous.delete(`/quality-rules/${rule.id}`), 401);
    });
  });

  it(`allows at most ${LIMITS.maxQualityRules} quality rules (409 LIMIT_REACHED)`, async () => {
    await api.db.query(
      `INSERT INTO health_profiles (name, latency_max_ms)
       SELECT 'Filler ' || n, 500 FROM generate_series(1, $1::int - (SELECT count(*) FROM health_profiles)::int) n`,
      [LIMITS.maxQualityRules],
    );
    const error = expectError(await api.as('admin').post('/quality-rules', ruleBody()), 409, 'LIMIT_REACHED');
    expect(error.message).toBe('You can have up to 30 quality rules.');
  });
});
