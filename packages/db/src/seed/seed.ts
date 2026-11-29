import bcrypt from 'bcryptjs';
import type { Db, DbClient } from '../pool';
import { withTransaction } from '../pool';
import { SEED_ALERT_RULES, SEED_PASSWORD, SEED_QUALITY_RULES, SEED_USERS, SEED_VESSELS, type SeedVessel } from './fleetData';

const BCRYPT_COST = 12;

async function insertUsers(client: DbClient): Promise<Map<string, string>> {
  const passwordHash = await bcrypt.hash(SEED_PASSWORD, BCRYPT_COST);
  const ids = new Map<string, string>();
  for (const user of SEED_USERS) {
    const { rows } = await client.query(
      `INSERT INTO users (name, email, password_hash, role, last_login_at)
       VALUES ($1, $2, $3, $4, now() - interval '1 day') RETURNING id`,
      [user.name, user.email, passwordHash, user.role],
    );
    ids.set(user.email, rows[0].id);
  }
  return ids;
}

async function insertQualityRules(client: DbClient): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  for (const rule of SEED_QUALITY_RULES) {
    const { rows } = await client.query(
      `INSERT INTO health_profiles
         (name, description, latency_max_ms, packet_loss_max_pct, download_min_mbps, upload_min_mbps, default_for_technology)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [rule.name, rule.description, rule.latency, rule.loss, rule.down, rule.up, rule.technology],
    );
    ids.set(rule.name, rows[0].id);
  }
  return ids;
}

async function insertSettings(client: DbClient): Promise<void> {
  await client.query(
    `INSERT INTO settings (key, value) VALUES
       ('missed_reports_default', '4'),
       ('poll_interval_seconds', '30'),
       ('sim_state', '{"running": true, "speed": 1}'),
       ('sim_stats', '{"rejected": 0, "duplicates": 0}')
     ON CONFLICT (key) DO NOTHING`,
  );
}

async function insertVessel(client: DbClient, vessel: SeedVessel, adminId: string, profileIds: Map<string, string>) {
  const createdAt = vessel.retired ? "now() - interval '120 days'" : "now() - interval '60 days'";
  const { rows } = await client.query(
    `INSERT INTO vessels (name, imo, vessel_type, flag, home_port, missed_reports_override, decommissioned_at,
                          created_by, updated_by, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8, ${createdAt}, now()) RETURNING id`,
    [
      vessel.name,
      vessel.imo,
      vessel.type,
      vessel.flag,
      vessel.homePort,
      vessel.missedReportsOverride ?? null,
      vessel.retired ? new Date(Date.now() - 40 * 86_400_000) : null,
      adminId,
    ],
  );
  const vesselId: string = rows[0].id;
  for (const link of vessel.links) {
    const profileId = link.profileName ? profileIds.get(link.profileName) : null;
    const inserted = await client.query(
      `INSERT INTO links (vessel_id, provider, technology, role, expected_report_interval_sec, health_profile_id, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, now() - interval '60 days') RETURNING id`,
      [vesselId, link.provider, link.technology, link.role, link.intervalSeconds, profileId ?? null],
    );
    await client.query('INSERT INTO link_status (link_id, since) VALUES ($1, now())', [inserted.rows[0].id]);
  }
  await client.query('INSERT INTO vessel_status (vessel_id) VALUES ($1)', [vesselId]);
}

async function insertAlertRules(client: DbClient, adminId: string): Promise<void> {
  for (const rule of SEED_ALERT_RULES) {
    await client.query(
      `INSERT INTO alert_rules (name, events, notify_on_recovery, scope, vessel_types, min_duration_minutes,
                                recipients, reminder_minutes, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9)`,
      [
        rule.name,
        rule.events,
        rule.notifyOnRecovery,
        rule.scope,
        rule.vesselTypes,
        rule.minDurationMinutes,
        rule.recipients,
        rule.reminderMinutes,
        adminId,
      ],
    );
  }
}

/** True when the database has no users yet (first start). */
export async function isDatabaseEmpty(db: Db): Promise<boolean> {
  const { rows } = await db.query('SELECT count(*) AS count FROM users');
  return rows[0].count === 0;
}

/** Inserts demo users, quality rules, settings, ~50 vessels and 3 alert rules. */
export async function seedDemoData(db: Db, log: (message: string) => void = console.log): Promise<void> {
  await withTransaction(db, async (client) => {
    const userIds = await insertUsers(client);
    const adminId = userIds.get('admin@demo.com') as string;
    const profileIds = await insertQualityRules(client);
    await insertSettings(client);
    for (const vessel of SEED_VESSELS) await insertVessel(client, vessel, adminId, profileIds);
    await insertAlertRules(client, adminId);
  });
  log(`seeded ${SEED_USERS.length} users, ${SEED_VESSELS.length} vessels, ${SEED_ALERT_RULES.length} alert rules`);
}
