import { describe, expect, it } from 'vitest';
import { VESSEL_SORTS } from '@fleet/contracts';
import request from 'supertest';
import {
  API,
  UNKNOWN_ID,
  activeLinkIds,
  backupLink,
  expectError,
  expectPage,
  expectValidationError,
  hasTestDatabase,
  mainLink,
  openAlert,
  retiredVesselId,
  uniqueImo,
  useTestApi,
  vesselBody,
  vesselIdByName,
} from './helpers.js';

const SEED_ACTIVE_VESSELS = 50;
const thirdLink = { provider: 'MARLINK_VSAT', technology: 'GEO_VSAT', role: 'BACKUP', expectedReportIntervalSec: 60 };

describe.skipIf(!hasTestDatabase)('vessels (integration)', () => {
  const api = useTestApi('fleetwatch_test_vessels');

  async function createVessel(overrides = {}) {
    const response = await api.as('admin').post('/vessels', vesselBody(overrides));
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    return response.body;
  }

  const listAll = async (query = {}) => (await api.as('viewer').get('/vessels', { pageSize: 100, ...query })).body.data;

  describe('GET /vessels', () => {
    it('lists active vessels 25 at a time by default, problems first', async () => {
      const response = await api.as('viewer').get('/vessels');
      const data = expectPage(response, { page: 1, pageSize: 25, totalItems: SEED_ACTIVE_VESSELS, totalPages: 2 });
      expect(data).toHaveLength(25);
      expect(data[0]).toMatchObject({
        id: expect.any(String),
        name: expect.any(String),
        imo: expect.stringMatching(/^\d{7}$/),
        status: expect.any(String),
      });
    });

    it('pages past the end return an empty page with the real total', async () => {
      const response = await api.as('viewer').get('/vessels', { page: 5, pageSize: 25 });
      expect(expectPage(response, { page: 5, pageSize: 25, totalItems: SEED_ACTIVE_VESSELS, totalPages: 2 })).toEqual(
        [],
      );
    });

    it('refuses page sizes above 100 and bad page numbers', async () => {
      expectValidationError(await api.as('viewer').get('/vessels', { pageSize: 101 }), 'pageSize');
      expectValidationError(await api.as('viewer').get('/vessels', { pageSize: -5 }), 'pageSize');
      expectValidationError(await api.as('viewer').get('/vessels', { page: 1.5 }), 'page');
      expect((await api.as('viewer').get('/vessels', { pageSize: 100 })).body.data).toHaveLength(SEED_ACTIVE_VESSELS);
    });

    it('needs sign-in', async () => {
      expectError(await api.anonymous.get('/vessels'), 401, 'UNAUTHORIZED');
    });

    it('leaves retired vessels out unless includeDecommissioned=true', async () => {
      const retiredId = await retiredVesselId(api.db);
      expect((await listAll()).some((vessel) => vessel.id === retiredId)).toBe(false);
      const withRetired = await api.as('viewer').get('/vessels', { includeDecommissioned: true, pageSize: 100 });
      const retired = withRetired.body.data.find((vessel) => vessel.id === retiredId);
      expect(retired?.decommissionedAt).toEqual(expect.any(String));
      expect(withRetired.body.page.totalItems).toBe(SEED_ACTIVE_VESSELS + 1);
    });

    it('filters by status and "using backup"', async () => {
      const offlineId = await vesselIdByName(api.db, 'Tug Al Hamriya');
      await api.db.query("UPDATE vessel_status SET status = 'OFFLINE', cause = 'OFFLINE' WHERE vessel_id = $1", [
        offlineId,
      ]);
      const offline = await listAll({ status: 'OFFLINE' });
      expect(offline.map((vessel) => vessel.id)).toContain(offlineId);
      expect(offline.every((vessel) => vessel.status === 'OFFLINE')).toBe(true);

      await api.db.query(
        "UPDATE vessel_status SET status = 'DEGRADED', cause = 'FAILOVER', on_backup = true WHERE vessel_id = $1",
        [offlineId],
      );
      const onBackup = await listAll({ onBackup: true });
      expect(onBackup.length).toBeGreaterThan(0);
      expect(onBackup.every((vessel) => vessel.onBackup)).toBe(true);
      expect(onBackup.map((vessel) => vessel.id)).toContain(offlineId);
      // onBackup=false means "no filter", not "only ships on their main internet".
      expect(await listAll({ onBackup: false })).toHaveLength(SEED_ACTIVE_VESSELS);
    });

    it('filters by vessel type, provider and internet type', async () => {
      const tugs = await listAll({ type: 'TUG' });
      expect(tugs.length).toBeGreaterThan(0);
      expect(tugs.every((vessel) => vessel.vesselType === 'TUG')).toBe(true);

      const withIridium = await listAll({ provider: 'IRIDIUM_CERTUS' });
      const { rows } = await api.db.query(
        `SELECT DISTINCT v.id FROM vessels v JOIN links l ON l.vessel_id = v.id
         WHERE l.is_active AND l.provider = 'IRIDIUM_CERTUS' AND v.decommissioned_at IS NULL`,
      );
      expect(withIridium.map((vessel) => vessel.id).sort()).toEqual(rows.map((row) => row.id).sort());

      const leo = await listAll({ technology: 'LEO' });
      expect(leo.length).toBeGreaterThan(0);
      expect(leo.length).toBeLessThanOrEqual(SEED_ACTIVE_VESSELS);
    });

    it('searches by part of the name (any case) or the IMO number', async () => {
      const byName = await listAll({ search: 'al hamriya' });
      expect(byName.map((vessel) => vessel.name)).toContain('Tug Al Hamriya');
      const target = byName.find((vessel) => vessel.name === 'Tug Al Hamriya');
      const byImo = await listAll({ search: target.imo.slice(0, 5) });
      expect(byImo.map((vessel) => vessel.id)).toContain(target.id);
      expect(await listAll({ search: 'no such ship anywhere' })).toEqual([]);
      // Blank search means "no search".
      expect(await listAll({ search: '   ' })).toHaveLength(SEED_ACTIVE_VESSELS);
    });

    it('treats % and _ in the search as normal characters, not wildcards', async () => {
      expect(await listAll({ search: '%' })).toEqual([]);
      expect(await listAll({ search: '_' })).toEqual([]);
      expect(await listAll({ search: 'Tug%Hamriya' })).toEqual([]);
      expect(await listAll({ search: '\\' })).toEqual([]);
    });

    it('accepts every sort and orders by name both ways', async () => {
      for (const sort of VESSEL_SORTS) expect((await api.as('viewer').get('/vessels', { sort })).status).toBe(200);
      const names = (await listAll({ sort: 'name' })).map((vessel) => vessel.name);
      expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' })));
      const reversed = (await listAll({ sort: '-name' })).map((vessel) => vessel.name);
      expect(reversed).toEqual([...names].reverse());
    });

    it('rejects unknown filters, sorts, enum values and over-long searches in plain words', async () => {
      expect(
        expectValidationError(await api.as('viewer').get('/vessels', { status: 'SINKING' }), 'status').message,
      ).toBe('Pick one of the options.');
      expectValidationError(await api.as('viewer').get('/vessels', { sort: 'price' }), 'sort');
      expectValidationError(await api.as('viewer').get('/vessels', { provider: 'STARLINKS' }), 'provider');
      expectValidationError(await api.as('viewer').get('/vessels', { technology: '5G' }), 'technology');
      expectValidationError(await api.as('viewer').get('/vessels', { type: 'YACHT' }), 'type');
      expectValidationError(await api.as('viewer').get('/vessels', { search: 'x'.repeat(101) }), 'search');
      const unknown = expectValidationError(await api.as('viewer').get('/vessels', { color: 'red' }), 'color');
      expect(unknown.message).toBe("This request has a field we don't recognise: color.");
    });
  });

  describe('GET /vessels/suggest', () => {
    it('suggests vessels by name and by IMO digits, at most 6, never retired ones', async () => {
      const byName = await api.as('viewer').get('/vessels/suggest', { q: 'tug' });
      expect(byName.status).toBe(200);
      expect(byName.body.length).toBeGreaterThan(0);
      expect(byName.body.length).toBeLessThanOrEqual(6);
      for (const suggestion of byName.body) expect(suggestion.name.toLowerCase()).toContain('tug');

      const vessel = (await listAll({ search: 'Tug Al Hamriya' }))[0];
      const byImo = await api.as('viewer').get('/vessels/suggest', { q: vessel.imo });
      expect(byImo.body).toEqual([{ id: vessel.id, name: vessel.name, imo: vessel.imo, status: expect.any(String) }]);

      const retiredId = await retiredVesselId(api.db);
      const { rows } = await api.db.query('SELECT name FROM vessels WHERE id = $1', [retiredId]);
      expect((await api.as('viewer').get('/vessels/suggest', { q: rows[0].name })).body).toEqual([]);
    });

    it('gives no false matches', async () => {
      expect((await api.as('viewer').get('/vessels/suggest', { q: 'zzzz' })).body).toEqual([]);
      expect((await api.as('viewer').get('/vessels/suggest', { q: '%' })).body).toEqual([]);
      expect((await api.as('viewer').get('/vessels/suggest', { q: '_' })).body).toEqual([]);
      expect((await api.as('viewer').get('/vessels/suggest', { q: '0000000' })).body).toEqual([]);
    });

    it('needs some text to search for', async () => {
      const empty = expectValidationError(await api.as('viewer').get('/vessels/suggest', { q: '' }), 'q');
      expect(empty.message).toBe('Type a vessel name or IMO number to search.');
      expectValidationError(await api.as('viewer').get('/vessels/suggest', { q: '   ' }), 'q');
      expectValidationError(await api.as('viewer').get('/vessels/suggest'), 'q');
      expectValidationError(await api.as('viewer').get('/vessels/suggest', { q: 'x'.repeat(101) }), 'q');
      expectError(await api.anonymous.get('/vessels/suggest', { q: 'tug' }), 401);
    });
  });

  describe('GET /vessels/:id', () => {
    it('returns details with links, effective rules and alerts', async () => {
      const id = await vesselIdByName(api.db, 'Tug Al Hamriya');
      const response = await api.as('viewer').get(`/vessels/${id}`);
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        id,
        name: 'Tug Al Hamriya',
        effectiveMissedUpdates: { value: expect.any(Number), source: expect.any(String) },
        activeAlertCount: expect.any(Number),
      });
      expect(response.body.links.length).toBeGreaterThanOrEqual(1);
      expect(response.body.links.filter((link) => link.role === 'PRIMARY')).toHaveLength(1);
      for (const link of response.body.links) {
        expect(link.effectiveQualityRule.rule).not.toBeNull();
        expect(link.offlineAfterSeconds).toBeGreaterThan(0);
      }
    });

    it('404 for an unknown id, 422 for a broken one, 401 when signed out', async () => {
      expect(expectError(await api.as('viewer').get(`/vessels/${UNKNOWN_ID}`), 404, 'NOT_FOUND').message).toBe(
        "We couldn't find this vessel. It may have been removed.",
      );
      expect(expectValidationError(await api.as('viewer').get('/vessels/123'), 'id').message).toBe(
        'This link looks broken. Go back and try again.',
      );
      expectError(await api.anonymous.get(`/vessels/${UNKNOWN_ID}`), 401);
    });

    it('still shows a retired vessel', async () => {
      const response = await api.as('viewer').get(`/vessels/${await retiredVesselId(api.db)}`);
      expect(response.status).toBe(200);
      expect(response.body.decommissionedAt).toEqual(expect.any(String));
    });
  });

  describe('POST /vessels', () => {
    it('creates a vessel with one, two or three internet connections (201 + Location)', async () => {
      for (const links of [[mainLink], [mainLink, backupLink], [mainLink, backupLink, thirdLink]]) {
        const response = await api.as('admin').post('/vessels', vesselBody({ links }));
        expect(response.status, JSON.stringify(response.body)).toBe(201);
        expect(response.headers.location).toBe(`/api/v1/vessels/${response.body.id}`);
        expect(response.body.links).toHaveLength(links.length);
        expect(response.body).toMatchObject({
          status: 'UNKNOWN',
          decommissionedAt: null,
          missedReportsOverride: null,
          effectiveMissedUpdates: { source: 'GLOBAL_DEFAULT' },
        });
      }
    });

    it('trims text and accepts letters from any language in the name', async () => {
      const vessel = await createVessel({ name: "  MV Ñandú-O'Brien 2.0 ", homePort: '  Dubai  ' });
      expect(vessel.name).toBe("MV Ñandú-O'Brien 2.0");
      expect(vessel.homePort).toBe('Dubai');
    });

    it('needs one to three connections with exactly one main (one message each time)', async () => {
      const none = expectValidationError(await api.as('admin').post('/vessels', vesselBody({ links: [] })), 'links');
      expect(none.details).toEqual([{ field: 'links', message: 'Add at least one internet connection.' }]);

      const four = [mainLink, backupLink, thirdLink, { ...thirdLink, provider: 'SPEEDCAST_VSAT' }];
      const tooMany = expectValidationError(
        await api.as('admin').post('/vessels', vesselBody({ links: four })),
        'links',
      );
      expect(tooMany.details).toEqual([{ field: 'links', message: 'A vessel can have up to 3 internet connections.' }]);

      const twoMains = expectValidationError(
        await api.as('admin').post('/vessels', vesselBody({ links: [mainLink, { ...backupLink, role: 'PRIMARY' }] })),
      );
      expect(twoMains.message).toBe('Pick exactly one main internet.');
      const noMain = expectValidationError(await api.as('admin').post('/vessels', vesselBody({ links: [backupLink] })));
      expect(noMain.message).toBe('Pick exactly one main internet.');
      expect(
        expectValidationError(await api.as('admin').post('/vessels', vesselBody({ links: undefined })), 'links')
          .message,
      ).toBe('Fill in this field.');
    });

    it('checks the IMO number: 7 digits, a matching check digit, and not used by another vessel', async () => {
      const sevenDigits = 'The IMO number must be exactly 7 digits.';
      for (const imo of ['123456', '12345678', 'ABCDEFG', '907472 ', '９０７４７２９']) {
        expect(expectValidationError(await api.as('admin').post('/vessels', vesselBody({ imo })), 'imo').message).toBe(
          sevenDigits,
        );
      }
      const badCheckDigit = expectValidationError(
        await api.as('admin').post('/vessels', vesselBody({ imo: '9074728' })),
        'imo',
      );
      expect(badCheckDigit.message).toContain('check digit');
      expect(badCheckDigit.details).toHaveLength(1);
      expect(
        expectValidationError(await api.as('admin').post('/vessels', vesselBody({ imo: '' })), 'imo').message,
      ).toBe('Enter the IMO number.');
      expect(
        expectValidationError(await api.as('admin').post('/vessels', vesselBody({ imo: 9074729 })), 'imo').message,
      ).toBe('Enter the IMO number.');

      const existing = await createVessel({ name: 'MV Original Owner' });
      const duplicate = expectError(
        await api.as('admin').post('/vessels', vesselBody({ imo: existing.imo })),
        409,
        'CONFLICT',
      );
      expect(duplicate.message).toBe(
        'This IMO number is already used by MV Original Owner. Check the number, or edit that vessel instead.',
      );
      expect(duplicate.details?.[0].field).toBe('imo');
    });

    it('refuses the IMO number of a retired vessel too (IMO numbers stay unique)', async () => {
      const { rows } = await api.db.query('SELECT imo, name FROM vessels WHERE decommissioned_at IS NOT NULL LIMIT 1');
      const error = expectError(await api.as('admin').post('/vessels', vesselBody({ imo: rows[0].imo })), 409);
      expect(error.message).toContain(rows[0].name);
    });

    it('checks the vessel name', async () => {
      const empty = expectValidationError(await api.as('admin').post('/vessels', vesselBody({ name: '' })), 'name');
      expect(empty.details).toEqual([{ field: 'name', message: 'Enter the vessel name.' }]);
      expect(
        expectValidationError(await api.as('admin').post('/vessels', vesselBody({ name: '   ' })), 'name').message,
      ).toBe('Enter the vessel name.');
      expect(
        expectValidationError(await api.as('admin').post('/vessels', vesselBody({ name: 'M' })), 'name').message,
      ).toBe('The vessel name must be at least 2 characters.');
      expectValidationError(await api.as('admin').post('/vessels', vesselBody({ name: 'M'.repeat(81) })), 'name');
      for (const name of ['MV <script>', 'MV Ocean; DROP TABLE', 'MV Ocean/Pearl', 'MV Pearl 🚢']) {
        const error = expectValidationError(await api.as('admin').post('/vessels', vesselBody({ name })), 'name');
        expect(error.message).toBe("Use only letters, numbers, spaces and . - ' in the vessel name.");
        expect(error.details).toHaveLength(1);
      }
      expect(
        expectValidationError(await api.as('admin').post('/vessels', vesselBody({ flag: '' })), 'flag').message,
      ).toBe('Enter the flag.');
      expectValidationError(
        await api.as('admin').post('/vessels', vesselBody({ homePort: 'X'.repeat(61) })),
        'homePort',
      );
    });

    it('accepts missed updates from 2 to 20 only', async () => {
      for (const value of [2, 20, null])
        expect((await createVessel({ missedReportsOverride: value })).missedReportsOverride).toBe(value);
      const message = 'Enter a whole number from 2 to 20.';
      for (const value of [1, 21, 0, -3, 2.5, 'lots']) {
        expect(
          expectValidationError(
            await api.as('admin').post('/vessels', vesselBody({ missedReportsOverride: value })),
            'missedReportsOverride',
          ).message,
        ).toBe(message);
      }
      const vessel = await createVessel({ missedReportsOverride: 6 });
      expect(vessel.effectiveMissedUpdates).toEqual({ value: 6, source: 'VESSEL_OVERRIDE' });
    });

    it('checks each internet connection: provider, type, role, update interval and quality rule', async () => {
      const withLink = (link) => vesselBody({ links: [{ ...mainLink, ...link }] });
      expect(
        expectValidationError(
          await api.as('admin').post('/vessels', withLink({ provider: 'VIASAT' })),
          'links.0.provider',
        ).message,
      ).toBe('Pick an internet provider.');
      expectValidationError(
        await api.as('admin').post('/vessels', withLink({ technology: '5G' })),
        'links.0.technology',
      );
      expectValidationError(await api.as('admin').post('/vessels', withLink({ role: 'MAIN' })), 'links.0.role');
      for (const interval of [45, 0, 'fast', null]) {
        expect(
          expectValidationError(
            await api.as('admin').post('/vessels', withLink({ expectedReportIntervalSec: interval })),
            'links.0.expectedReportIntervalSec',
          ).message,
        ).toBe('Pick 5, 10, 15, 20, 25 or 30 seconds, 1 minute or 2 minutes.');
      }
      const unknownRule = expectValidationError(
        await api.as('admin').post('/vessels', withLink({ healthProfileId: UNKNOWN_ID })),
        'links.0.healthProfileId',
      );
      expect(unknownRule.message).toBe('This quality rule no longer exists. Pick another one.');
      expectValidationError(
        await api.as('admin').post('/vessels', withLink({ healthProfileId: 'abc' })),
        'links.0.healthProfileId',
      );
      expectValidationError(await api.as('admin').post('/vessels', withLink({ speed: 100 })), 'links.0.speed');
      const linkWithId = expectValidationError(await api.as('admin').post('/vessels', withLink({ id: UNKNOWN_ID })));
      expect(linkWithId.message).toBe(
        'One of the internet connections no longer exists. Reload the page and try again.',
      );
    });

    it('uses an assigned quality rule when one is picked', async () => {
      const { rows } = await api.db.query("SELECT id FROM health_profiles WHERE name = 'Fast internet: small plan'");
      const vessel = await createVessel({ links: [{ ...mainLink, healthProfileId: rows[0].id }] });
      expect(vessel.links[0].effectiveQualityRule).toMatchObject({ source: 'ASSIGNED', rule: { id: rows[0].id } });
    });

    it('rejects a wrong vessel type, unknown fields and a non-object body', async () => {
      expect(
        expectValidationError(await api.as('admin').post('/vessels', vesselBody({ vesselType: 'YACHT' })), 'vesselType')
          .message,
      ).toBe('Pick a vessel type.');
      expect(
        expectValidationError(
          await api.as('admin').post('/vessels', vesselBody({ vesselType: undefined })),
          'vesselType',
        ).message,
      ).toBe('Pick a vessel type.');
      const unknown = expectValidationError(
        await api.as('admin').post('/vessels', vesselBody({ hacker: true })),
        'hacker',
      );
      expect(unknown.message).toBe("This request has a field we don't recognise: hacker.");
      expectValidationError(
        await api.as('admin').post('/vessels', vesselBody({ id: UNKNOWN_ID, decommissionedAt: null })),
      );
      const notAnObject = await request(api.app)
        .post(`${API}/vessels`)
        .set('Cookie', api.cookiesOf('admin'))
        .send([1, 2]);
      expect(expectValidationError(notAnObject).message).toBe('This request is not in the expected format.');
    });

    it('only admins create vessels', async () => {
      expectError(await api.as('operator').post('/vessels', vesselBody()), 403, 'FORBIDDEN');
      expectError(await api.as('viewer').post('/vessels', vesselBody()), 403, 'FORBIDDEN');
      expectError(await api.anonymous.post('/vessels', vesselBody()), 401);
    });
  });

  describe('PATCH /vessels/:id', () => {
    it('edits fields, keeping the rest, and clears the missed-updates override with null', async () => {
      const vessel = await createVessel({ missedReportsOverride: 5 });
      const renamed = await api
        .as('admin')
        .patch(`/vessels/${vessel.id}`, { name: 'MV Renamed', homePort: 'Fujairah' });
      expect(renamed.status).toBe(200);
      expect(renamed.body).toMatchObject({
        name: 'MV Renamed',
        homePort: 'Fujairah',
        imo: vessel.imo,
        missedReportsOverride: 5,
      });
      expect(
        (await api.as('admin').patch(`/vessels/${vessel.id}`, { missedReportsOverride: null })).body
          .missedReportsOverride,
      ).toBeNull();
      expect((await api.as('admin').patch(`/vessels/${vessel.id}`, {})).status).toBe(200);
      // Saving its own IMO number again is not a duplicate.
      expect((await api.as('admin').patch(`/vessels/${vessel.id}`, { imo: vessel.imo })).status).toBe(200);
    });

    it('swaps main and backup', async () => {
      const vessel = await createVessel({ links: [mainLink, backupLink] });
      const [main, backup] = [
        vessel.links.find((l) => l.role === 'PRIMARY'),
        vessel.links.find((l) => l.role === 'BACKUP'),
      ];
      const response = await api.as('admin').patch(`/vessels/${vessel.id}`, {
        links: [
          { ...mainLink, id: main.id, role: 'BACKUP' },
          { ...backupLink, id: backup.id, role: 'PRIMARY' },
        ],
      });
      expect(response.status, JSON.stringify(response.body)).toBe(200);
      const roles = Object.fromEntries(response.body.links.map((link) => [link.id, link.role]));
      expect(roles).toEqual({ [main.id]: 'BACKUP', [backup.id]: 'PRIMARY' });
    });

    it('removing a connection switches it off but keeps its history', async () => {
      const vessel = await createVessel({ links: [mainLink, backupLink] });
      const main = vessel.links.find((l) => l.role === 'PRIMARY');
      const response = await api.as('admin').patch(`/vessels/${vessel.id}`, { links: [{ ...mainLink, id: main.id }] });
      expect(response.body.links.map((link) => link.id)).toEqual([main.id]);
      const { rows } = await api.db.query(
        'SELECT count(*) AS count FROM links WHERE vessel_id = $1 AND NOT is_active',
        [vessel.id],
      );
      expect(rows[0].count).toBe(1);
    });

    it('adds a new connection next to the existing ones', async () => {
      const vessel = await createVessel();
      const response = await api
        .as('admin')
        .patch(`/vessels/${vessel.id}`, { links: [{ ...mainLink, id: vessel.links[0].id }, backupLink] });
      expect(response.body.links).toHaveLength(2);
    });

    it('rejects connections from another vessel, a connection listed twice and a duplicate IMO', async () => {
      const vessel = await createVessel({ links: [mainLink, backupLink] });
      const other = await createVessel({ name: 'MV Somebody Else' });
      const foreignLink = { ...mainLink, id: other.links[0].id };
      expectValidationError(await api.as('admin').patch(`/vessels/${vessel.id}`, { links: [foreignLink] }));

      const main = vessel.links[0];
      const twice = expectValidationError(
        await api.as('admin').patch(`/vessels/${vessel.id}`, {
          links: [
            { ...mainLink, id: main.id },
            { ...backupLink, id: main.id },
          ],
        }),
      );
      expect(twice.message).toBe('Each internet connection can only be listed once.');
      expect((await activeLinkIds(api.db, vessel.id)).filter((link) => link.role === 'PRIMARY')).toHaveLength(1);

      const duplicate = expectError(await api.as('admin').patch(`/vessels/${vessel.id}`, { imo: other.imo }), 409);
      expect(duplicate.message).toContain('MV Somebody Else');
      expectValidationError(await api.as('admin').patch(`/vessels/${vessel.id}`, { links: [] }), 'links');
      expectValidationError(await api.as('admin').patch(`/vessels/${vessel.id}`, { name: '' }), 'name');
      expectValidationError(
        await api.as('admin').patch(`/vessels/${vessel.id}`, { missedReportsOverride: 21 }),
        'missedReportsOverride',
      );
    });

    it('404 for an unknown vessel, 422 for a broken id, 403 for non-admins', async () => {
      expectError(await api.as('admin').patch(`/vessels/${UNKNOWN_ID}`, { name: 'MV Ghost' }), 404, 'NOT_FOUND');
      expectValidationError(await api.as('admin').patch('/vessels/not-an-id', { name: 'MV Ghost' }), 'id');
      const vessel = await createVessel();
      expectError(await api.as('operator').patch(`/vessels/${vessel.id}`, { name: 'MV Mine' }), 403);
      expectError(await api.anonymous.patch(`/vessels/${vessel.id}`, { name: 'MV Mine' }), 401);
    });

    it('refuses to edit a retired vessel (409)', async () => {
      const error = expectError(
        await api.as('admin').patch(`/vessels/${await retiredVesselId(api.db)}`, { name: 'MV Back Again' }),
        409,
        'CONFLICT',
      );
      expect(error.message).toBe('This vessel is retired and can no longer be changed.');
    });
  });

  describe('POST /vessels/:id/retire', () => {
    it('retires a vessel once: it leaves the list, closes its alert and cancels its waiting emails', async () => {
      const vessel = await createVessel();
      const alertId = await openAlert(api.db, { vesselId: vessel.id });
      await api.db.query(
        `INSERT INTO notifications (alert_id, recipient, kind, subject, body_text, body_html)
         VALUES ($1, 'ops@fleet.local', 'OPENED', 's', 't', 'h')`,
        [alertId],
      );

      const first = await api.as('admin').post(`/vessels/${vessel.id}/retire`);
      expect(first.status).toBe(200);
      expect(first.body.decommissionedAt).toEqual(expect.any(String));
      expect(first.body.activeAlert).toBeNull();

      const second = await api.as('admin').post(`/vessels/${vessel.id}/retire`);
      expect(second.status).toBe(200);
      expect(second.body.decommissionedAt).toBe(first.body.decommissionedAt);

      expect((await listAll()).some((listed) => listed.id === vessel.id)).toBe(false);
      const alert = (await api.db.query('SELECT state FROM alerts WHERE id = $1', [alertId])).rows[0];
      expect(alert.state).toBe('RESOLVED');
      const email = (await api.db.query('SELECT status FROM notifications WHERE alert_id = $1', [alertId])).rows[0];
      expect(email.status).toBe('CANCELLED');
      const events = (
        await api.db.query("SELECT data FROM alert_events WHERE alert_id = $1 AND kind = 'RESOLVED'", [alertId])
      ).rows;
      expect(events).toEqual([{ data: { reason: 'retired' } }]);
    });

    it('404, 422, 403 and 401 like every other action', async () => {
      expectError(await api.as('admin').post(`/vessels/${UNKNOWN_ID}/retire`), 404);
      expectValidationError(await api.as('admin').post('/vessels/xyz/retire'), 'id');
      const vessel = await createVessel();
      expectError(await api.as('operator').post(`/vessels/${vessel.id}/retire`), 403);
      expectError(await api.anonymous.post(`/vessels/${vessel.id}/retire`), 401);
    });

    it('lets a new vessel be created after a retired vessel without reusing its IMO', async () => {
      expect((await createVessel({ imo: uniqueImo() })).decommissionedAt).toBeNull();
    });
  });
});
