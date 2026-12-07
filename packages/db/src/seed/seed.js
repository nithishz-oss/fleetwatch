import bcrypt from 'bcryptjs';
import { withTransaction } from '../pool.js';
import { SEED_ALERT_RULES, SEED_QUALITY_RULES, SEED_USERS, SEED_VESSELS } from './fleetData.js';

const BCRYPT_COST = 12;

/** The demo users' password comes from DEMO_USER_PASSWORD in .env; nothing is built in or published. */
export const DEMO_PASSWORD_MIN_LENGTH = 12;
const PUBLISHED_PASSWORDS = new Set(['passw0rd!', 'password', 'change-me', 'changeme']);

/** Why the demo password can't be used ("is not set", ...), or null when it is fine. */
export function demoPasswordProblem(password) {
  if (typeof password !== 'string' || password.trim() === '') return 'is not set';
  if (PUBLISHED_PASSWORDS.has(password.trim().toLowerCase())) return 'is a published example password';
  if (password.length < DEMO_PASSWORD_MIN_LENGTH) return `is shorter than ${DEMO_PASSWORD_MIN_LENGTH} characters`;
  return null;
}

/** Reads DEMO_USER_PASSWORD, or throws a plain-English error saying how to set it. */
export function demoPasswordFromEnv(env = process.env) {
  const password = env.DEMO_USER_PASSWORD;
  const problem = demoPasswordProblem(password);
  if (problem) {
    throw new Error(
      `DEMO_USER_PASSWORD ${problem}. The demo users need a password: add DEMO_USER_PASSWORD=<at least ${DEMO_PASSWORD_MIN_LENGTH} characters> to .env, then start again.`,
    );
  }
  return password;
}

async function insertUsers(client, password) {
  const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
  const ids = new Map();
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

async function insertQualityRules(client) {
  const ids = new Map();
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

async function insertSettings(client) {
  await client.query(
    `INSERT INTO settings (key, value) VALUES
       ('missed_reports_default', '4'),
       ('poll_interval_seconds', '30'),
       ('sim_state', '{"running": true, "speed": 1}'),
       ('sim_stats', '{"rejected": 0, "duplicates": 0}')
     ON CONFLICT (key) DO NOTHING`,
  );
}

async function insertVessel(client, vessel, adminId, profileIds) {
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
  const vesselId = rows[0].id;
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

async function insertAlertRules(client, adminId) {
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
export async function isDatabaseEmpty(db) {
  const { rows } = await db.query('SELECT count(*) AS count FROM users');
  return rows[0].count === 0;
}

/** Inserts demo users (all with the given password), quality rules, settings, ~50 vessels and 3 alert rules. */
export async function seedDemoData(db, { password, log = console.log }) {
  if (typeof password !== 'string' || password === '')
    throw new Error('seedDemoData needs a password for the demo users');
  await withTransaction(db, async (client) => {
    const userIds = await insertUsers(client, password);
    const adminId = userIds.get('admin@demo.com');
    const profileIds = await insertQualityRules(client);
    await insertSettings(client);
    for (const vessel of SEED_VESSELS) await insertVessel(client, vessel, adminId, profileIds);
    await insertAlertRules(client, adminId);
  });
  log(`seeded ${SEED_USERS.length} users, ${SEED_VESSELS.length} vessels, ${SEED_ALERT_RULES.length} alert rules`);
}
