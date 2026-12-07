import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFreshTestDatabase } from '@fleet/db';
import { handleClosedAlertEmails } from '../../shared/alertEmails.js';
import { createReminderChecker } from '../reminders/reminders.js';
import { createEmailSender } from './emailSender.js';

/** Set TEST_DATABASE_URL to run this integration test against a real Postgres. */
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const APP_URL = 'http://localhost:8080';
const KEPT = 'kept@fleet.local';
const REMOVED = 'removed@fleet.local';

describe.skipIf(!TEST_DATABASE_URL)('alert emails and alert-rule recipients (integration)', () => {
  let db;
  let vesselOffset = 0;

  beforeAll(async () => {
    db = await createFreshTestDatabase(TEST_DATABASE_URL, 'fleetwatch_test_email_sender');
  }, 60_000);

  afterAll(async () => {
    await db?.end();
  });

  /** A rule that (now) lists only KEPT, with reminders and "email when it's over". */
  async function ruleWithKeptOnly() {
    const { rows } = await db.query(
      `INSERT INTO alert_rules (name, events, recipients, reminder_minutes, notify_on_recovery)
       VALUES ($1, ARRAY['OFFLINE'], ARRAY[$2], 30, true) RETURNING id`,
      [`Rule ${Math.random().toString(36).slice(2, 8)}`, KEPT],
    );
    return rows[0].id;
  }

  async function openAlert() {
    const { rows: vessels } = await db.query(
      'SELECT id FROM vessels WHERE decommissioned_at IS NULL ORDER BY name OFFSET $1 LIMIT 1',
      [vesselOffset++],
    );
    const { rows } = await db.query(
      `INSERT INTO alerts (vessel_id, type, severity, state, summary) VALUES ($1, 'OFFLINE', 'CRITICAL', 'OPEN', 'test')
       RETURNING id`,
      [vessels[0].id],
    );
    return rows[0].id;
  }

  async function addEmail({ alertId = null, ruleId, recipient, kind = 'OPENED', status = 'PENDING', attempts = 0 }) {
    const { rows } = await db.query(
      `INSERT INTO notifications (alert_id, rule_id, recipient, kind, subject, body_text, body_html, status, attempts,
                                  sent_at)
       VALUES ($1, $2, $3, $4, 's', 't', 'h', $5, $6, CASE WHEN $5 = 'SENT' THEN now() - interval '2 hours' END)
       RETURNING id`,
      [alertId, ruleId, recipient, kind, status, attempts],
    );
    return rows[0].id;
  }

  function sender(send) {
    return createEmailSender({
      db,
      channel: { send },
      appBaseUrl: APP_URL,
      capPerAddressPerHour: 100,
      capGlobalPerHour: 1000,
      isAllowedRecipient: () => true,
    });
  }

  const emailOf = async (id) =>
    (await db.query('SELECT status, last_error FROM notifications WHERE id = $1', [id])).rows[0];

  it('does not send a waiting email to an address that was removed from its rule', async () => {
    const ruleId = await ruleWithKeptOnly();
    const toRemoved = await addEmail({ ruleId, recipient: REMOVED });
    const toKept = await addEmail({ ruleId, recipient: KEPT });
    const sent = [];
    await sender(async (message) => sent.push(message.to)).sendDueEmails();
    expect(sent).toEqual([KEPT]);
    expect(await emailOf(toRemoved)).toEqual({
      status: 'CANCELLED',
      last_error: 'Address was removed from the alert rule',
    });
    expect((await emailOf(toKept)).status).toBe('SENT');
  });

  it('keeps the raw delivery error out of the alert timeline (it stays in Email History)', async () => {
    const ruleId = await ruleWithKeptOnly();
    const alertId = await openAlert();
    const id = await addEmail({ alertId, ruleId, recipient: KEPT, attempts: 4 });
    await sender(async () => {
      throw new Error('connect ECONNREFUSED 10.9.8.7:2525');
    }).sendDueEmails();
    expect(await emailOf(id)).toEqual({ status: 'FAILED', last_error: 'connect ECONNREFUSED 10.9.8.7:2525' });
    const { rows } = await db.query("SELECT data FROM alert_events WHERE alert_id = $1 AND kind = 'NOTIFY_FAILED'", [
      alertId,
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0].data).toEqual({ recipient: KEPT, emailKind: 'OPENED', ruleName: expect.any(String) });
  });

  it('sends reminders only to addresses still on the rule', async () => {
    const ruleId = await ruleWithKeptOnly();
    const alertId = await openAlert();
    await addEmail({ alertId, ruleId, recipient: KEPT, status: 'SENT' });
    await addEmail({ alertId, ruleId, recipient: REMOVED, status: 'SENT' });
    await createReminderChecker({ db, appBaseUrl: APP_URL }).queueDueReminders();
    const { rows } = await db.query(
      "SELECT recipient FROM notifications WHERE alert_id = $1 AND kind = 'REMINDER' ORDER BY recipient",
      [alertId],
    );
    expect(rows.map((row) => row.recipient)).toEqual([KEPT]);
  });

  it('sends the "problem is over" email only to addresses still on the rule', async () => {
    const ruleId = await ruleWithKeptOnly();
    const alertId = await openAlert();
    await addEmail({ alertId, ruleId, recipient: KEPT, status: 'SENT' });
    await addEmail({ alertId, ruleId, recipient: REMOVED, status: 'SENT' });
    await handleClosedAlertEmails(db, alertId, true, APP_URL);
    const { rows } = await db.query(
      "SELECT recipient FROM notifications WHERE alert_id = $1 AND kind = 'RESOLVED' ORDER BY recipient",
      [alertId],
    );
    expect(rows.map((row) => row.recipient)).toEqual([KEPT]);
  });
});
