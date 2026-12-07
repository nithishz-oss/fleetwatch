import { describe, expect, it } from 'vitest';
import { LIMITS, RATE_LIMITS } from '@fleet/contracts';
import {
  UNKNOWN_ID,
  expectError,
  expectPage,
  expectValidationError,
  hasTestDatabase,
  uniqueName,
  useTestApi,
  vesselIdByName,
} from './helpers.js';

const ruleBody = (overrides = {}) => ({
  name: uniqueName('Rule'),
  events: ['OFFLINE'],
  recipients: ['ops@fleet.local'],
  ...overrides,
});

describe.skipIf(!hasTestDatabase)('alert rules (integration)', () => {
  const api = useTestApi('fleetwatch_test_alert_rules');

  async function createRule(overrides = {}) {
    const response = await api.as('admin').post('/alert-rules', ruleBody(overrides));
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    return response.body;
  }

  async function queueEmails(ruleId, statuses) {
    for (const status of statuses) {
      await api.db.query(
        `INSERT INTO notifications (rule_id, recipient, kind, subject, body_text, body_html, status)
         VALUES ($1, 'ops@fleet.local', 'OPENED', 's', 't', 'h', $2)`,
        [ruleId, status],
      );
    }
  }

  const emailStatuses = async (ruleId) =>
    (await api.db.query('SELECT status FROM notifications WHERE rule_id = $1 ORDER BY id', [ruleId])).rows.map(
      (row) => row.status,
    );

  describe('GET /alert-rules', () => {
    it('everyone signed in can read the rules (paged)', async () => {
      for (const user of ['admin', 'operator', 'viewer']) {
        const data = expectPage(await api.as(user).get('/alert-rules'), { page: 1, pageSize: 25 });
        expect(data.length).toBeGreaterThanOrEqual(3);
      }
      expectError(await api.anonymous.get('/alert-rules'), 401);
      expectValidationError(await api.as('viewer').get('/alert-rules', { pageSize: 500 }), 'pageSize');
      const beyond = await api.as('viewer').get('/alert-rules', { page: 9 });
      expect(beyond.body.data).toEqual([]);
      expect(beyond.body.page.totalItems).toBeGreaterThanOrEqual(3);
    });
  });

  describe('POST /alert-rules', () => {
    it('creates a rule with sensible defaults (201 + Location)', async () => {
      const response = await api
        .as('admin')
        .post('/alert-rules', ruleBody({ name: 'Night desk extra', recipients: [' Night.Desk@Fleet.local '] }));
      expect(response.status).toBe(201);
      expect(response.headers.location).toBe(`/api/v1/alert-rules/${response.body.id}`);
      expect(response.body).toMatchObject({
        name: 'Night desk extra',
        events: ['OFFLINE'],
        notifyOnRecovery: false,
        scope: 'ALL',
        vesselIds: [],
        vesselTypes: [],
        minDurationMinutes: 0,
        recipients: ['night.desk@fleet.local'],
        reminderMinutes: null,
        enabled: true,
      });
    });

    it('covers picked ships or ship types, and ignores lists that do not apply to the scope', async () => {
      const vesselId = await vesselIdByName(api.db, 'Tug Al Hamriya');
      expect(await createRule({ scope: 'VESSELS', vesselIds: [vesselId] })).toMatchObject({
        scope: 'VESSELS',
        vesselIds: [vesselId],
      });
      expect(await createRule({ scope: 'VESSEL_TYPES', vesselTypes: ['TUG', 'FERRY'] })).toMatchObject({
        vesselTypes: ['TUG', 'FERRY'],
      });
      expect(await createRule({ scope: 'ALL', vesselIds: [vesselId], vesselTypes: ['TUG'] })).toMatchObject({
        vesselIds: [],
        vesselTypes: [],
      });
    });

    it('needs at least one ship or ship type for those scopes, and real ships', async () => {
      expect(
        expectValidationError(await api.as('admin').post('/alert-rules', ruleBody({ scope: 'VESSELS' })), 'scope')
          .message,
      ).toBe('Pick at least one ship.');
      expect(
        expectValidationError(
          await api.as('admin').post('/alert-rules', ruleBody({ scope: 'VESSEL_TYPES', vesselTypes: [] })),
          'scope',
        ).message,
      ).toBe('Pick at least one ship type.');
      const unknownShip = expectValidationError(
        await api.as('admin').post('/alert-rules', ruleBody({ scope: 'VESSELS', vesselIds: [UNKNOWN_ID] })),
        'vesselIds',
      );
      expect(unknownShip.message).toBe('One of the chosen ships could not be found. Pick the ships again.');
      expectValidationError(
        await api.as('admin').post('/alert-rules', ruleBody({ scope: 'VESSELS', vesselIds: ['ship-1'] })),
        'vesselIds.0',
      );
      expectValidationError(
        await api.as('admin').post('/alert-rules', ruleBody({ scope: 'VESSEL_TYPES', vesselTypes: ['YACHT'] })),
        'vesselTypes.0',
      );
      expect(
        expectValidationError(await api.as('admin').post('/alert-rules', ruleBody({ scope: 'FLEET' })), 'scope')
          .message,
      ).toBe('Pick which ships this rule covers.');
    });

    it('checks the problems to watch', async () => {
      for (const events of [[], undefined]) {
        expect(
          expectValidationError(await api.as('admin').post('/alert-rules', ruleBody({ events })), 'events').message,
        ).toBe('Pick at least one problem.');
      }
      expect(
        expectValidationError(await api.as('admin').post('/alert-rules', ruleBody({ events: ['FIRE'] })), 'events.0')
          .message,
      ).toBe('Pick Offline, Switched to backup or Degraded.');
      expect(
        expectValidationError(
          await api.as('admin').post('/alert-rules', ruleBody({ events: ['OFFLINE', 'OFFLINE'] })),
          'events',
        ).message,
      ).toBe('Pick each problem only once.');
      expect((await createRule({ events: ['OFFLINE', 'FAILOVER', 'DEGRADED'] })).name).toBeTruthy();
    });

    it(`allows ${LIMITS.recipientsPerRule.min}–${LIMITS.recipientsPerRule.max} valid, different email addresses`, async () => {
      const post = (recipients) => api.as('admin').post('/alert-rules', ruleBody({ recipients }));
      expect(
        expectValidationError(await post(['a@fleet.local', 'b@fleet.local', 'c@fleet.local']), 'recipients').message,
      ).toBe('Up to 2 email addresses per rule.');
      expect(expectValidationError(await post([]), 'recipients').message).toBe('Add at least one email address.');
      expect(expectValidationError(await post(undefined), 'recipients').message).toBe(
        'Add at least one email address.',
      );
      expect(expectValidationError(await post(['a@fleet.local', 'A@Fleet.Local']), 'recipients').message).toBe(
        'This email address is already on the list.',
      );
      expect(expectValidationError(await post(['a@fleet.local', 'not-an-email']), 'recipients.1').message).toBe(
        'Enter a valid email address, like name@company.com.',
      );
      expect(expectValidationError(await post(['']), 'recipients.0').message).toBe('Enter an email address.');
      expect(expectValidationError(await post([`${'x'.repeat(250)}@fleet.local`]), 'recipients.0').message).toBe(
        'This email address is too long.',
      );
      expect(expectValidationError(await post('a@fleet.local'), 'recipients').message).toBe(
        'Add at least one email address.',
      );
      expect((await createRule({ recipients: ['a@fleet.local', 'b@fleet.local'] })).recipients).toEqual([
        'a@fleet.local',
        'b@fleet.local',
      ]);
    });

    it('only offers the fixed wait and reminder times', async () => {
      expect(
        expectValidationError(
          await api.as('admin').post('/alert-rules', ruleBody({ minDurationMinutes: 7 })),
          'minDurationMinutes',
        ).message,
      ).toBe('Pick how long to wait.');
      expectValidationError(
        await api.as('admin').post('/alert-rules', ruleBody({ minDurationMinutes: 'soon' })),
        'minDurationMinutes',
      );
      expect(
        expectValidationError(
          await api.as('admin').post('/alert-rules', ruleBody({ reminderMinutes: 45 })),
          'reminderMinutes',
        ).message,
      ).toBe('Pick how often to remind.');
      expectValidationError(
        await api.as('admin').post('/alert-rules', ruleBody({ reminderMinutes: 10 })),
        'reminderMinutes',
      );
      expect(await createRule({ minDurationMinutes: 30, reminderMinutes: 240 })).toMatchObject({
        minDurationMinutes: 30,
        reminderMinutes: 240,
      });
      expectValidationError(await api.as('admin').post('/alert-rules', ruleBody({ enabled: 'yes' })), 'enabled');
      expectValidationError(await api.as('admin').post('/alert-rules', ruleBody({ channel: 'SMS' })), 'channel');
    });

    it('checks the name, and refuses a name already used (any letter case)', async () => {
      expect(
        expectValidationError(await api.as('admin').post('/alert-rules', ruleBody({ name: '' })), 'name').message,
      ).toBe('Enter a rule name.');
      expect(
        expectValidationError(await api.as('admin').post('/alert-rules', ruleBody({ name: 'ab' })), 'name').message,
      ).toBe('A rule name must be at least 3 characters.');
      expectValidationError(await api.as('admin').post('/alert-rules', ruleBody({ name: 'x'.repeat(61) })), 'name');
      await createRule({ name: 'Bridge team' });
      const duplicate = expectError(
        await api.as('admin').post('/alert-rules', ruleBody({ name: '  BRIDGE TEAM ' })),
        409,
        'CONFLICT',
      );
      expect(duplicate.message).toBe('Another alert rule already has this name.');
      expect(duplicate.details?.[0].field).toBe('name');
    });

    it('only admins create rules', async () => {
      expectError(await api.as('operator').post('/alert-rules', ruleBody()), 403);
      expectError(await api.as('viewer').post('/alert-rules', ruleBody()), 403);
      expectError(await api.anonymous.post('/alert-rules', ruleBody()), 401);
    });
  });

  describe('PATCH /alert-rules/:id', () => {
    it('changes only what is sent', async () => {
      const rule = await createRule({ recipients: ['a@fleet.local'] });
      const response = await api
        .as('admin')
        .patch(`/alert-rules/${rule.id}`, { name: 'Renamed rule', reminderMinutes: 60 });
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        name: 'Renamed rule',
        reminderMinutes: 60,
        recipients: ['a@fleet.local'],
        enabled: true,
      });
      expect((await api.as('admin').patch(`/alert-rules/${rule.id}`, { name: 'renamed RULE' })).status).toBe(200);
    });

    it('turning a rule off cancels its waiting emails but not the sent ones', async () => {
      const rule = await createRule();
      await queueEmails(rule.id, ['PENDING', 'RETRYING', 'SENT']);
      const response = await api.as('admin').patch(`/alert-rules/${rule.id}`, { enabled: false });
      expect(response.body.enabled).toBe(false);
      expect(await emailStatuses(rule.id)).toEqual(['CANCELLED', 'CANCELLED', 'SENT']);
      const { rows } = await api.db.query(
        "SELECT DISTINCT last_error FROM notifications WHERE rule_id = $1 AND status = 'CANCELLED'",
        [rule.id],
      );
      expect(rows).toEqual([{ last_error: 'Alert rule was turned off' }]);
      // Turning it back on does not bring cancelled emails back.
      await api.as('admin').patch(`/alert-rules/${rule.id}`, { enabled: true });
      expect(await emailStatuses(rule.id)).toEqual(['CANCELLED', 'CANCELLED', 'SENT']);
    });

    it('removing an address cancels the emails still waiting for it, and only for it', async () => {
      const rule = await createRule({ recipients: ['stays@fleet.local', 'leaves@fleet.local'] });
      const queue = async (recipient, status) => {
        const { rows } = await api.db.query(
          `INSERT INTO notifications (rule_id, recipient, kind, subject, body_text, body_html, status)
           VALUES ($1, $2, 'OPENED', 's', 't', 'h', $3) RETURNING id`,
          [rule.id, recipient, status],
        );
        return rows[0].id;
      };
      const leavesWaiting = await queue('leaves@fleet.local', 'PENDING');
      const leavesRetrying = await queue('leaves@fleet.local', 'RETRYING');
      const leavesSent = await queue('leaves@fleet.local', 'SENT');
      const staysWaiting = await queue('stays@fleet.local', 'PENDING');
      const response = await api.as('admin').patch(`/alert-rules/${rule.id}`, { recipients: ['stays@fleet.local'] });
      expect(response.status).toBe(200);
      const { rows } = await api.db.query('SELECT id, status, last_error FROM notifications WHERE rule_id = $1', [
        rule.id,
      ]);
      const byId = Object.fromEntries(rows.map((row) => [row.id, row]));
      expect(byId[leavesWaiting]).toMatchObject({
        status: 'CANCELLED',
        last_error: 'Address was removed from the alert rule',
      });
      expect(byId[leavesRetrying].status).toBe('CANCELLED');
      expect(byId[leavesSent].status).toBe('SENT');
      expect(byId[staysWaiting].status).toBe('PENDING');
    });

    it('checks the merged rule: a scope needs its ships or types even when sent separately', async () => {
      const allShips = await createRule();
      expect(
        expectValidationError(await api.as('admin').patch(`/alert-rules/${allShips.id}`, { scope: 'VESSELS' }), 'scope')
          .message,
      ).toBe('Pick at least one ship.');
      const vesselId = await vesselIdByName(api.db, 'Tug Al Hamriya');
      const someShips = await createRule({ scope: 'VESSELS', vesselIds: [vesselId] });
      expect(
        expectValidationError(await api.as('admin').patch(`/alert-rules/${someShips.id}`, { vesselIds: [] }), 'scope')
          .message,
      ).toBe('Pick at least one ship.');
      expect(
        (await api.as('admin').get('/alert-rules', { pageSize: 100 })).body.data.find(
          (rule) => rule.id === someShips.id,
        ).vesselIds,
      ).toEqual([vesselId]);
      expectValidationError(
        await api.as('admin').patch(`/alert-rules/${someShips.id}`, { vesselIds: [UNKNOWN_ID] }),
        'vesselIds',
      );
      const types = await api
        .as('admin')
        .patch(`/alert-rules/${someShips.id}`, { scope: 'VESSEL_TYPES', vesselTypes: ['TANKER'] });
      expect(types.body).toMatchObject({ scope: 'VESSEL_TYPES', vesselTypes: ['TANKER'], vesselIds: [] });
    });

    it('refuses a name another rule has, and invalid values', async () => {
      const first = await createRule({ name: 'Harbour watch' });
      const second = await createRule();
      expectError(await api.as('admin').patch(`/alert-rules/${second.id}`, { name: 'HARBOUR WATCH' }), 409);
      expectValidationError(
        await api.as('admin').patch(`/alert-rules/${first.id}`, { recipients: ['a@x.io', 'b@x.io', 'c@x.io'] }),
        'recipients',
      );
      expectValidationError(
        await api.as('admin').patch(`/alert-rules/${first.id}`, { minDurationMinutes: 7 }),
        'minDurationMinutes',
      );
      expectValidationError(await api.as('admin').patch(`/alert-rules/${first.id}`, { id: UNKNOWN_ID }), 'id');
    });

    it('404, 422, 403 and 401', async () => {
      const rule = await createRule();
      expect(
        expectError(await api.as('admin').patch(`/alert-rules/${UNKNOWN_ID}`, { enabled: false }), 404).message,
      ).toBe("We couldn't find this alert rule. It may have been removed.");
      expectValidationError(await api.as('admin').patch('/alert-rules/rule-1', { enabled: false }), 'id');
      expectError(await api.as('operator').patch(`/alert-rules/${rule.id}`, { enabled: false }), 403);
      expectError(await api.as('viewer').patch(`/alert-rules/${rule.id}`, { enabled: false }), 403);
      expectError(await api.anonymous.patch(`/alert-rules/${rule.id}`, { enabled: false }), 401);
    });
  });

  describe('DELETE /alert-rules/:id', () => {
    it('deletes (204), cancels waiting emails and keeps the sent ones in the history', async () => {
      const rule = await createRule();
      await queueEmails(rule.id, ['PENDING', 'SENT']);
      const ids = (
        await api.db.query('SELECT id FROM notifications WHERE rule_id = $1 ORDER BY id', [rule.id])
      ).rows.map((row) => row.id);
      const response = await api.as('admin').delete(`/alert-rules/${rule.id}`);
      expect(response.status).toBe(204);
      expect(response.text).toBe('');
      const emails = (
        await api.db.query('SELECT status, rule_id FROM notifications WHERE id = ANY($1) ORDER BY id', [ids])
      ).rows;
      expect(emails).toEqual([
        { status: 'CANCELLED', rule_id: null },
        { status: 'SENT', rule_id: null },
      ]);
      expectError(await api.as('admin').delete(`/alert-rules/${rule.id}`), 404);
    });

    it('422, 403 and 401', async () => {
      const rule = await createRule();
      expectValidationError(await api.as('admin').delete('/alert-rules/42'), 'id');
      expectError(await api.as('operator').delete(`/alert-rules/${rule.id}`), 403);
      expectError(await api.anonymous.delete(`/alert-rules/${rule.id}`), 401);
    });
  });

  describe('POST /alert-rules/:id/test', () => {
    it('queues one test email per recipient (202)', async () => {
      const rule = await createRule({ recipients: ['a@fleet.local', 'b@fleet.local'] });
      const response = await api.as('admin').post(`/alert-rules/${rule.id}/test`);
      expect(response.status).toBe(202);
      expect(response.body).toEqual({ queued: 2 });
      const { rows } = await api.db.query(
        'SELECT recipient, kind, status FROM notifications WHERE rule_id = $1 ORDER BY recipient',
        [rule.id],
      );
      expect(rows).toEqual([
        { recipient: 'a@fleet.local', kind: 'TEST', status: 'PENDING' },
        { recipient: 'b@fleet.local', kind: 'TEST', status: 'PENDING' },
      ]);
    });

    it(`allows ${RATE_LIMITS.testEmailsPerRulePerHour} test emails per rule per hour`, async () => {
      const rule = await createRule();
      for (let i = 0; i < RATE_LIMITS.testEmailsPerRulePerHour; i += 1)
        expect((await api.as('admin').post(`/alert-rules/${rule.id}/test`)).status).toBe(202);
      const blocked = await api.as('admin').post(`/alert-rules/${rule.id}/test`);
      expect(expectError(blocked, 429, 'TOO_MANY_REQUESTS').message).toBe(
        "You've sent 5 test emails for this rule in the last hour. Try again later.",
      );
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(60);
      expect(Number(blocked.headers['retry-after'])).toBeLessThanOrEqual(3600);
    });

    it(`allows ${RATE_LIMITS.testEmailsPerAdminPerHour} test emails per admin per hour across rules`, async () => {
      const rules = [];
      for (let i = 0; i < 5; i += 1) rules.push(await createRule());
      for (const rule of rules.slice(0, 4)) {
        for (let i = 0; i < RATE_LIMITS.testEmailsPerRulePerHour; i += 1)
          expect((await api.as('admin').post(`/alert-rules/${rule.id}/test`)).status).toBe(202);
      }
      const blocked = await api.as('admin').post(`/alert-rules/${rules[4].id}/test`);
      expect(expectError(blocked, 429).message).toBe("You've sent 20 test emails in the last hour. Try again later.");
    });

    it('404 for an unknown rule; admins only', async () => {
      const rule = await createRule();
      expectError(await api.as('admin').post(`/alert-rules/${UNKNOWN_ID}/test`), 404);
      expectValidationError(await api.as('admin').post('/alert-rules/x/test'), 'id');
      expectError(await api.as('operator').post(`/alert-rules/${rule.id}/test`), 403);
      expectError(await api.anonymous.post(`/alert-rules/${rule.id}/test`), 401);
    });
  });

  it(`allows at most ${LIMITS.maxAlertRules} alert rules (409 LIMIT_REACHED)`, async () => {
    await api.db.query(
      `INSERT INTO alert_rules (name, events, recipients)
       SELECT 'Filler rule ' || n, '{OFFLINE}', '{filler@fleet.local}'
       FROM generate_series(1, $1::int - (SELECT count(*) FROM alert_rules)::int) n`,
      [LIMITS.maxAlertRules],
    );
    const error = expectError(await api.as('admin').post('/alert-rules', ruleBody()), 409, 'LIMIT_REACHED');
    expect(error.message).toBe('You can have up to 50 alert rules.');
  });
});
