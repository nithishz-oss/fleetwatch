import { beforeAll, describe, expect, it } from 'vitest';
import { expectError, expectPage, expectValidationError, hasTestDatabase, openAlert, useTestApi } from './helpers';

interface EmailItem {
  id: string;
  recipient: string;
  kind: string;
  status: string;
  attempts: number;
  maxAttempts: number;
  alertLabel: string | null;
  ruleName: string | null;
  lastError: string | null;
}

describe.skipIf(!hasTestDatabase)('email history (integration)', () => {
  const api = useTestApi('fleetwatch_test_email_history');
  const ids: Record<string, string> = {};

  async function insertEmail(status: string, kind = 'OPENED', options: { alertId?: string; ruleId?: string } = {}): Promise<string> {
    const { rows } = await api.db.query(
      `INSERT INTO notifications (alert_id, rule_id, recipient, kind, subject, body_text, body_html, status, attempts, sent_at, last_error)
       VALUES ($1, $2, 'ops@fleet.local', $3, 's', 't', 'h', $4, CASE WHEN $4 IN ('FAILED', 'RETRYING') THEN 5 ELSE 1 END,
               CASE WHEN $4 = 'SENT' THEN now() END, CASE WHEN $4 = 'FAILED' THEN 'Mail server did not answer' END)
       RETURNING id`,
      [options.alertId ?? null, options.ruleId ?? null, kind, status],
    );
    return String(rows[0].id);
  }

  beforeAll(async () => {
    const alertId = await openAlert(api.db, { type: 'OFFLINE' });
    const { rows } = await api.db.query("SELECT id FROM alert_rules WHERE name = 'Offline: night desk'");
    for (const status of ['PENDING', 'SENT', 'RETRYING', 'FAILED', 'CANCELLED']) ids[status] = await insertEmail(status, 'OPENED', { alertId, ruleId: rows[0].id });
    ids.TEST = await insertEmail('SENT', 'TEST', { ruleId: rows[0].id });
  });

  describe('GET /email-history', () => {
    it('lists every email with its alert and rule (admins only)', async () => {
      const data = expectPage(await api.as('admin').get('/email-history'), { page: 1, pageSize: 25, totalItems: 6 }) as EmailItem[];
      const failed = data.find((email) => email.id === ids.FAILED) as EmailItem;
      expect(failed).toMatchObject({
        recipient: 'ops@fleet.local',
        kind: 'OPENED',
        status: 'FAILED',
        attempts: 5,
        maxAttempts: 5,
        ruleName: 'Offline: night desk',
        lastError: 'Mail server did not answer',
        alertLabel: expect.stringContaining('·'),
      });
      expect((data.find((email) => email.id === ids.TEST) as EmailItem).alertLabel).toBeNull();
      expectError(await api.as('operator').get('/email-history'), 403);
      expectError(await api.as('viewer').get('/email-history'), 403);
      expectError(await api.anonymous.get('/email-history'), 401);
    });

    it('filters by status and kind', async () => {
      const failed = (await api.as('admin').get('/email-history', { status: 'FAILED' })).body.data as EmailItem[];
      expect(failed.map((email) => email.id)).toEqual([ids.FAILED]);
      const tests = (await api.as('admin').get('/email-history', { kind: 'TEST' })).body.data as EmailItem[];
      expect(tests.map((email) => email.id)).toEqual([ids.TEST]);
      const sentTests = await api.as('admin').get('/email-history', { kind: 'TEST', status: 'SENT' });
      expect(sentTests.body.page.totalItems).toBe(1);
      expect((await api.as('admin').get('/email-history', { kind: 'NOTICE' })).body).toEqual({
        data: [],
        page: { page: 1, pageSize: 25, totalItems: 0, totalPages: 1 },
      });
    });

    it('pages, keeping the total past the end', async () => {
      expect(expectPage(await api.as('admin').get('/email-history', { pageSize: 2 }), { page: 1, pageSize: 2, totalItems: 6, totalPages: 3 })).toHaveLength(2);
      const beyond = await api.as('admin').get('/email-history', { page: 4, pageSize: 2 });
      expect(expectPage(beyond, { page: 4, pageSize: 2, totalItems: 6, totalPages: 3 })).toEqual([]);
      const filteredBeyond = await api.as('admin').get('/email-history', { page: 2, status: 'FAILED' });
      expect(filteredBeyond.body.page.totalItems).toBe(1);
      expectValidationError(await api.as('admin').get('/email-history', { pageSize: 101 }), 'pageSize');
    });

    it('rejects unknown statuses, kinds and filters', async () => {
      expect(expectValidationError(await api.as('admin').get('/email-history', { status: 'BOUNCED' }), 'status').message).toBe('Pick one of the options.');
      expectValidationError(await api.as('admin').get('/email-history', { kind: 'SPAM' }), 'kind');
      expectValidationError(await api.as('admin').get('/email-history', { recipient: 'ops@fleet.local' }), 'recipient');
    });
  });

  describe('GET /email-history/stats', () => {
    it('counts sent today, retrying, failed and not needed (admins only)', async () => {
      const response = await api.as('admin').get('/email-history/stats');
      expect(response.status).toBe(200);
      expect(response.body).toEqual({ sentToday: 2, retrying: 1, failed: 1, cancelled: 1 });
      expectError(await api.as('operator').get('/email-history/stats'), 403);
      expectError(await api.anonymous.get('/email-history/stats'), 401);
    });
  });

  describe('POST /email-history/:id/retry', () => {
    it('sends a failed or retrying email again with fresh tries (204)', async () => {
      for (const status of ['FAILED', 'RETRYING']) {
        const response = await api.as('admin').post(`/email-history/${ids[status]}/retry`);
        expect(response.status).toBe(204);
        const { rows } = await api.db.query('SELECT status, attempts, last_error FROM notifications WHERE id = $1', [ids[status]]);
        expect(rows[0]).toEqual({ status: 'PENDING', attempts: 0, last_error: null });
      }
    });

    it('refuses emails that are sent, waiting or not needed (409)', async () => {
      for (const status of ['SENT', 'PENDING', 'CANCELLED']) {
        const error = expectError(await api.as('admin').post(`/email-history/${ids[status]}/retry`), 409, 'CONFLICT');
        expect(error.message).toBe('Only failed emails can be retried.');
      }
    });

    it('404 for an unknown email, 422 for an id that is not a whole number', async () => {
      expect(expectError(await api.as('admin').post('/email-history/999999/retry'), 404).message).toBe(
        "We couldn't find this email. It may have been removed.",
      );
      for (const id of ['abc', '1.5', '0', '-3', '1e3', '0x10', '99999999999999999999']) {
        expect(expectValidationError(await api.as('admin').post(`/email-history/${id}/retry`), 'id').message).toBe(
          'This link looks broken. Go back and try again.',
        );
      }
    });

    it('admins only', async () => {
      expectError(await api.as('operator').post(`/email-history/${ids.SENT}/retry`), 403);
      expectError(await api.anonymous.post(`/email-history/${ids.SENT}/retry`), 401);
    });
  });
});
