import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createFreshTestDatabase, type Db } from '@fleet/db';
import { createStatusEvaluator } from './statusEvaluator';

/** Set TEST_DATABASE_URL to run this integration test against a real Postgres. */
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const SECOND = 1000;

describe.skipIf(!TEST_DATABASE_URL)('status evaluator (integration)', () => {
  let db: Db;
  let now = new Date();
  let vesselId: string;
  let mainLinkId: string;
  let backupLinkId: string;
  const evaluator = () => createStatusEvaluator({ db, clock: { now: () => now }, appBaseUrl: 'http://localhost:8080' });

  /** Healthy readings for one link every `intervalSeconds` between two times. */
  async function addReadings(linkId: string, from: Date, to: Date, intervalSeconds: number) {
    await db.query(
      `INSERT INTO metrics_raw (link_id, recorded_at, received_at, latency_ms, download_mbps, upload_mbps, packet_loss_pct)
       SELECT $1, t, t, 40, 150, 20, 0.2 FROM generate_series($2::timestamptz, $3::timestamptz, make_interval(secs => $4)) t
       ON CONFLICT DO NOTHING`,
      [linkId, from, to, intervalSeconds],
    );
    await db.query('UPDATE link_status SET last_seen_at = $2 WHERE link_id = $1 AND (last_seen_at IS NULL OR last_seen_at < $2)', [linkId, to]);
  }

  const vesselState = async () => (await db.query('SELECT status, cause, on_backup FROM vessel_status WHERE vessel_id = $1', [vesselId])).rows[0];
  const alerts = async () => (await db.query('SELECT type, state FROM alerts WHERE vessel_id = $1 ORDER BY opened_at', [vesselId])).rows;
  const emails = async () => (await db.query('SELECT recipient, kind, status FROM notifications WHERE alert_id IN (SELECT id FROM alerts WHERE vessel_id = $1)', [vesselId])).rows;

  beforeAll(async () => {
    db = await createFreshTestDatabase(TEST_DATABASE_URL as string, 'fleetwatch_test_worker');
    const { rows } = await db.query(
      `SELECT v.id, l.id AS link_id, l.role FROM vessels v JOIN links l ON l.vessel_id = v.id WHERE v.name = 'Tug Al Hamriya'`,
    );
    vesselId = rows[0].id;
    mainLinkId = rows.find((row) => row.role === 'PRIMARY').link_id;
    backupLinkId = rows.find((row) => row.role === 'BACKUP').link_id;
    await addReadings(mainLinkId, new Date(now.getTime() - 10 * 60 * SECOND), now, 30);
    await addReadings(backupLinkId, new Date(now.getTime() - 10 * 60 * SECOND), now, 60);
  }, 60_000);

  afterAll(async () => {
    await db?.end();
  });

  it('keeps a healthy vessel Online without alerts', async () => {
    await evaluator().evaluateFleet();
    expect(await vesselState()).toMatchObject({ status: 'ONLINE', cause: 'NONE', on_backup: false });
    expect(await alerts()).toEqual([]);
  });

  it('switches to backup when the main internet goes silent, opening an alert and queuing emails', async () => {
    const lastMainReading = now;
    now = new Date(now.getTime() + 5 * 60 * SECOND);
    await addReadings(backupLinkId, lastMainReading, now, 60);
    await evaluator().evaluateFleet();
    expect(await vesselState()).toMatchObject({ status: 'DEGRADED', cause: 'FAILOVER', on_backup: true });
    expect(await alerts()).toEqual([{ type: 'FAILOVER', state: 'OPEN' }]);
    // "Tug team: everything" covers tugs and has no wait.
    expect(await emails()).toEqual([{ recipient: 'tug-team@fleet.local', kind: 'OPENED', status: 'PENDING' }]);
  });

  it('closes the alert when the main internet is back, cancelling emails nobody received', async () => {
    const backAt = now;
    now = new Date(now.getTime() + 3 * 60 * SECOND);
    await addReadings(mainLinkId, backAt, now, 30);
    await addReadings(backupLinkId, backAt, now, 60);
    await evaluator().evaluateFleet();
    expect(await vesselState()).toMatchObject({ status: 'ONLINE', cause: 'NONE' });
    expect(await alerts()).toEqual([{ type: 'FAILOVER', state: 'RESOLVED' }]);
    expect(await emails()).toEqual([{ recipient: 'tug-team@fleet.local', kind: 'OPENED', status: 'CANCELLED' }]);
  });

  it('pauses status changes when no ship at all has sent anything (data feed problem, not ship problem)', async () => {
    now = new Date(now.getTime() + 20 * 60 * SECOND);
    await evaluator().evaluateFleet();
    expect(await vesselState()).toMatchObject({ status: 'ONLINE', cause: 'NONE' });
    const { rows } = await db.query("SELECT value FROM settings WHERE key = 'worker_heartbeat'");
    expect(rows[0].value.dataFeedStalled).toBe(true);
  });
});
