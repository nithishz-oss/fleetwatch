import { SEVERITY_FOR_ALERT_TYPE } from '@fleet/contracts';
import { buildAlertEmail, describeAlertIssue, planRecipients, ruleMatchesAlert } from '@fleet/core';
import { withTransaction } from '../pool.js';
import { CREEPING_DELAY_VESSEL, EVENING_SLOW_VESSEL } from './fleetData.js';

const MINUTE = 60_000;
const DAY = 86_400_000;

/** Small deterministic random generator so every fresh install tells the same stories. */
function createRandom(seed) {
  let state = seed;
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) % 4_294_967_296;
    return state / 4_294_967_296;
  };
}

const BASELINES = {
  LEO: { latency: 42, down: 150, up: 20, loss: 0.2 },
  GEO_VSAT: { latency: 650, down: 10, up: 2.2, loss: 0.5 },
  L_BAND: { latency: 880, down: 0.32, up: 0.15, loss: 1 },
};

async function loadLinks(client) {
  const { rows } = await client.query(`
    SELECT l.id, l.vessel_id, v.name AS vessel_name, v.vessel_type, v.imo, l.provider, l.technology, l.role,
           coalesce(hp.latency_max_ms, d.latency_max_ms) AS latency_max_ms,
           coalesce(hp.download_min_mbps, d.download_min_mbps) AS download_min_mbps
    FROM links l
    JOIN vessels v ON v.id = l.vessel_id AND v.decommissioned_at IS NULL
    LEFT JOIN health_profiles hp ON hp.id = l.health_profile_id
    LEFT JOIN health_profiles d ON d.default_for_technology = l.technology
    WHERE l.is_active`);
  return rows.map((row) => ({
    id: row.id,
    vesselId: row.vessel_id,
    vesselName: row.vessel_name,
    vesselType: row.vessel_type,
    imo: row.imo,
    provider: row.provider,
    technology: row.technology,
    role: row.role,
    latencyMaxMs: row.latency_max_ms,
    downloadMinMbps: row.download_min_mbps,
  }));
}

/** Download baseline that stays comfortably inside the link's own quality rule (small plans are slower). */
function downloadBaseline(link) {
  const isSmallPlan = link.technology === 'LEO' && link.downloadMinMbps != null && link.downloadMinMbps < 5;
  if (isSmallPlan) return 5;
  return BASELINES[link.technology].down;
}

async function createBaselineTable(client, links, random) {
  await client.query(`CREATE TEMP TABLE backfill_links (
    link_id uuid, lat real, down real, up real, loss real, phase real, period real, creep real) ON COMMIT DROP`);
  for (const link of links) {
    const base = BASELINES[link.technology];
    const creepPerDay = link.vesselName === CREEPING_DELAY_VESSEL && link.role === 'PRIMARY' ? 3 : 0;
    const down = downloadBaseline(link);
    await client.query('INSERT INTO backfill_links VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [
      link.id,
      base.latency * (0.9 + random() * 0.2),
      down * (0.85 + random() * 0.3),
      Math.min(base.up, down / 4) * (0.85 + random() * 0.3),
      base.loss,
      random() * Math.PI * 2,
      4 + random() * 8,
      creepPerDay,
    ]);
  }
}

/** Raw readings for 30 days: every minute for the last 7 days, every 5 minutes before that. */
async function insertBaselineReadings(client, now, days) {
  const result = await client.query(
    `INSERT INTO metrics_raw (link_id, recorded_at, received_at, latency_ms, download_mbps, upload_mbps, packet_loss_pct)
     SELECT b.link_id, t, t,
            b.lat * (1 + 0.12 * sin(extract(epoch FROM t) / (3600 * b.period) + b.phase) + 0.15 * random())
              + b.creep * extract(epoch FROM t - $1::timestamptz) / 86400,
            b.down * (0.8 + 0.4 * random()),
            b.up * (0.8 + 0.4 * random()),
            b.loss * (0.5 + random())
     FROM backfill_links b
     CROSS JOIN (
       SELECT generate_series($1::timestamptz, $2::timestamptz - interval '7 days', interval '5 minutes') AS t
       UNION ALL
       SELECT generate_series($2::timestamptz - interval '7 days' + interval '1 minute', $2::timestamptz, interval '1 minute')
     ) series
     ON CONFLICT DO NOTHING`,
    [new Date(now.getTime() - days * DAY), now],
  );
  return result.rowCount ?? 0;
}

function overlaps(incidents, candidate, gapMs) {
  return incidents.some(
    (other) =>
      other.vesselId === candidate.vesselId &&
      candidate.startsAt.getTime() < other.endsAt.getTime() + gapMs &&
      other.startsAt.getTime() < candidate.endsAt.getTime() + gapMs,
  );
}

function eveningSlowdowns(vesselId, now, days) {
  const incidents = [];
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  for (let day = days - 1; day >= 0; day--) {
    const startsAt = new Date(today - day * DAY + 18 * 3_600_000);
    const endsAt = new Date(startsAt.getTime() + 2 * 3_600_000);
    if (endsAt.getTime() < now.getTime() - 15 * MINUTE)
      incidents.push({ vesselId, type: 'DEGRADED', startsAt, endsAt });
  }
  return incidents;
}

function pickRandomIncidents(plan, now, days, random) {
  const wanted = [
    { type: 'DEGRADED', minMinutes: 8, maxMinutes: 50, count: Math.floor(random() * 4) },
    { type: 'FAILOVER', minMinutes: 10, maxMinutes: 100, count: plan.hasBackup ? Math.floor(random() * 3) : 0 },
    { type: 'OFFLINE', minMinutes: 5, maxMinutes: 35, count: random() < 0.25 ? 1 : 0 },
  ];
  const incidents = [];
  for (const kind of wanted) {
    for (let i = 0; i < kind.count; i++) {
      const durationMs = (kind.minMinutes + random() * (kind.maxMinutes - kind.minMinutes)) * MINUTE;
      const startsAt = new Date(now.getTime() - days * DAY + random() * (days * DAY - durationMs - 30 * MINUTE));
      const candidate = {
        vesselId: plan.vesselId,
        type: kind.type,
        startsAt,
        endsAt: new Date(startsAt.getTime() + durationMs),
      };
      if (!overlaps(incidents, candidate, 30 * MINUTE)) incidents.push(candidate);
    }
  }
  return incidents;
}

function planIncidents(links, now, days, random) {
  const vessels = new Map();
  for (const link of links) {
    const current = vessels.get(link.vesselId) ?? { vesselId: link.vesselId, name: link.vesselName, hasBackup: false };
    if (link.role === 'BACKUP') current.hasBackup = true;
    vessels.set(link.vesselId, current);
  }
  const incidents = [];
  for (const vessel of vessels.values()) {
    const planned =
      vessel.name === EVENING_SLOW_VESSEL
        ? eveningSlowdowns(vessel.vesselId, now, days)
        : pickRandomIncidents(vessel, now, days, random);
    incidents.push(...planned);
  }
  return incidents.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}

async function applyIncidentsToReadings(client, incidents, links) {
  for (const incident of incidents) {
    const vesselLinks = links.filter((link) => link.vesselId === incident.vesselId);
    const primary = vesselLinks.find((link) => link.role === 'PRIMARY');
    const range = [incident.startsAt, incident.endsAt];
    if (incident.type === 'OFFLINE') {
      await client.query('DELETE FROM metrics_raw WHERE link_id = ANY($1) AND recorded_at BETWEEN $2 AND $3', [
        vesselLinks.map((link) => link.id),
        ...range,
      ]);
    } else if (incident.type === 'FAILOVER' && primary) {
      await client.query('DELETE FROM metrics_raw WHERE link_id = $1 AND recorded_at BETWEEN $2 AND $3', [
        primary.id,
        ...range,
      ]);
    } else if (incident.type === 'DEGRADED' && primary?.latencyMaxMs) {
      await client.query(
        `UPDATE metrics_raw SET latency_ms = $4 * (1.3 + 0.9 * random())
         WHERE link_id = $1 AND recorded_at BETWEEN $2 AND $3`,
        [primary.id, ...range, primary.latencyMaxMs],
      );
    }
  }
}

const STATUS_FOR_TYPE = {
  OFFLINE: { status: 'OFFLINE', cause: 'OFFLINE' },
  FAILOVER: { status: 'DEGRADED', cause: 'FAILOVER' },
  DEGRADED: { status: 'DEGRADED', cause: 'DEGRADED' },
};

async function insertStatusChanges(client, incident) {
  const bad = STATUS_FOR_TYPE[incident.type];
  await client.query(
    `INSERT INTO status_changes (subject_type, subject_id, from_status, to_status, cause, changed_at)
     VALUES ('VESSEL', $1, 'ONLINE', $2, $3, $4), ('VESSEL', $1, $2, 'ONLINE', 'NONE', $5)`,
    [incident.vesselId, bad.status, bad.cause, incident.startsAt, incident.endsAt],
  );
}

async function insertResolvedAlert(context, incident) {
  const { client, random } = context;
  const vesselLinks = context.links.filter((link) => link.vesselId === incident.vesselId);
  const primary = vesselLinks.find((link) => link.role === 'PRIMARY');
  const backup = vesselLinks.find((link) => link.role === 'BACKUP');
  const summary = describeAlertIssue({
    type: incident.type,
    primaryProvider: primary?.provider ?? null,
    backupProvider: backup?.provider ?? null,
    breaches: primary?.latencyMaxMs
      ? [{ metric: 'latency', value: Math.round(primary.latencyMaxMs * 1.6), threshold: primary.latencyMaxMs, op: '>' }]
      : [],
  });
  const durationMs = incident.endsAt.getTime() - incident.startsAt.getTime();
  const acknowledged = random() < 0.6 && durationMs > 6 * MINUTE;
  const ackAt = acknowledged ? new Date(incident.startsAt.getTime() + (2 + random() * 4) * MINUTE) : null;
  const ackBy = acknowledged ? context.operatorIds[Math.floor(random() * context.operatorIds.length)] : null;
  const { rows } = await client.query(
    `INSERT INTO alerts (vessel_id, type, severity, state, summary, opened_at, acknowledged_at, acknowledged_by, resolved_at)
     VALUES ($1, $2, $3, 'RESOLVED', $4, $5, $6, $7, $8) RETURNING id`,
    [
      incident.vesselId,
      incident.type,
      SEVERITY_FOR_ALERT_TYPE[incident.type],
      summary,
      incident.startsAt,
      ackAt,
      ackBy,
      incident.endsAt,
    ],
  );
  const alertId = rows[0].id;
  await client.query(`INSERT INTO alert_events (alert_id, kind, created_at) VALUES ($1, 'OPENED', $2)`, [
    alertId,
    incident.startsAt,
  ]);
  if (ackAt) {
    await client.query(
      `INSERT INTO alert_events (alert_id, kind, actor_user_id, created_at) VALUES ($1, 'ACKNOWLEDGED', $2, $3)`,
      [alertId, ackBy, ackAt],
    );
  }
  await insertHistoricEmails(context, incident, alertId, summary, primary ?? null);
  await client.query(`INSERT INTO alert_events (alert_id, kind, created_at) VALUES ($1, 'RESOLVED', $2)`, [
    alertId,
    incident.endsAt,
  ]);
}

async function insertHistoricEmails(context, incident, alertId, summary, primary) {
  if (!primary) return;
  const vessel = { id: incident.vesselId, vesselType: primary.vesselType };
  const matching = context.rules.filter((rule) => ruleMatchesAlert(rule, { type: incident.type }, vessel));
  const durationMs = incident.endsAt.getTime() - incident.startsAt.getTime();
  for (const { recipient, rule } of planRecipients(matching)) {
    const waitMs = rule.minDurationMinutes * MINUTE;
    const sendAt = new Date(incident.startsAt.getTime() + waitMs);
    const wasSent = durationMs > waitMs;
    await insertHistoricEmail(context, {
      alertId,
      incident,
      summary,
      primary,
      recipient,
      rule,
      kind: 'OPENED',
      at: sendAt,
      wasSent,
    });
    if (wasSent) {
      await context.client.query(
        `INSERT INTO alert_events (alert_id, kind, data, created_at) VALUES ($1, 'NOTIFIED', $2, $3)`,
        [alertId, { ruleName: rule.name, recipients: [recipient] }, sendAt],
      );
    }
    if (wasSent && rule.notifyOnRecovery) {
      await insertHistoricEmail(context, {
        alertId,
        incident,
        summary,
        primary,
        recipient,
        rule,
        kind: 'RESOLVED',
        at: incident.endsAt,
        wasSent,
      });
    }
  }
}

async function insertHistoricEmail(context, email) {
  const message = buildAlertEmail({
    kind: email.kind,
    appBaseUrl: context.appBaseUrl,
    alert: {
      id: email.alertId,
      type: email.incident.type,
      severity: SEVERITY_FOR_ALERT_TYPE[email.incident.type],
      summary: email.summary,
      openedAt: email.incident.startsAt,
      resolvedAt: email.kind === 'RESOLVED' ? email.incident.endsAt : null,
    },
    vessel: { id: email.incident.vesselId, name: email.primary.vesselName, imo: email.primary.imo },
    activeLinkLabel: null,
    latest: null,
  });
  await context.client.query(
    `INSERT INTO notifications (alert_id, rule_id, recipient, kind, subject, body_text, body_html, status, attempts,
                                next_attempt_at, created_at, sent_at, last_error)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
    [
      email.alertId,
      email.rule.id,
      email.recipient,
      email.kind,
      message.subject,
      message.text,
      message.html,
      email.wasSent ? 'SENT' : 'CANCELLED',
      email.wasSent ? 1 : 0,
      email.at,
      email.incident.startsAt,
      email.wasSent ? email.at : null,
      email.wasSent ? null : 'Problem was fixed before the wait time ended',
    ],
  );
}

async function loadRules(client) {
  const { rows } = await client.query('SELECT * FROM alert_rules');
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    enabled: row.enabled,
    events: row.events,
    scope: row.scope,
    vesselIds: row.vessel_ids,
    vesselTypes: row.vessel_types,
    recipients: row.recipients,
    minDurationMinutes: row.min_duration_minutes,
    notifyOnRecovery: row.notify_on_recovery,
  }));
}

async function refreshCurrentState(client, now, days) {
  await client.query(
    `
    UPDATE link_status ls SET
      last_seen_at = latest.recorded_at,
      latest_latency_ms = latest.latency_ms,
      latest_download_mbps = latest.download_mbps,
      latest_upload_mbps = latest.upload_mbps,
      latest_packet_loss_pct = latest.packet_loss_pct,
      status = 'ONLINE',
      since = $1
    FROM (
      SELECT DISTINCT ON (link_id) link_id, recorded_at, latency_ms, download_mbps, upload_mbps, packet_loss_pct
      FROM metrics_raw WHERE recorded_at > $2 ORDER BY link_id, recorded_at DESC
    ) latest
    WHERE ls.link_id = latest.link_id`,
    [new Date(now.getTime() - days * DAY), new Date(now.getTime() - DAY)],
  );
  await client.query(
    `
    UPDATE vessel_status vs SET status = 'ONLINE', cause = 'NONE', on_backup = false,
      active_link_id = l.id, since = coalesce(
        (SELECT max(changed_at) FROM status_changes sc WHERE sc.subject_id = vs.vessel_id), $1)
    FROM links l WHERE l.vessel_id = vs.vessel_id AND l.role = 'PRIMARY' AND l.is_active`,
    [new Date(now.getTime() - days * DAY)],
  );
}

/** Fills 30 days of readings with realistic stories, plus matching status changes, closed alerts and emails. */
export async function backfillHistory(db, options = {}) {
  const days = options.days ?? 30;
  const now = new Date(Math.floor((options.now ?? new Date()).getTime() / MINUTE) * MINUTE);
  const log = options.log ?? console.log;
  const random = createRandom(20_261_125);
  await withTransaction(db, async (client) => {
    await client.query(
      `SELECT ensure_metrics_partitions(($1::timestamptz AT TIME ZONE 'UTC')::date - $2::int, ($1::timestamptz AT TIME ZONE 'UTC')::date + 2)`,
      [now, days + 1],
    );
    const links = await loadLinks(client);
    await createBaselineTable(client, links, random);
    const inserted = await insertBaselineReadings(client, now, days);
    log(`backfill: inserted ${inserted} readings for ${links.length} internet links`);
    const incidents = planIncidents(links, now, days, random);
    await applyIncidentsToReadings(client, incidents, links);
    const { rows: operators } = await client.query(`SELECT id FROM users WHERE role IN ('OPERATOR', 'ADMIN')`);
    const context = {
      client,
      links,
      rules: await loadRules(client),
      operatorIds: operators.map((row) => row.id),
      appBaseUrl: options.appBaseUrl ?? 'http://localhost:8080',
      random,
    };
    for (const incident of incidents) {
      await insertStatusChanges(client, incident);
      await insertResolvedAlert(context, incident);
    }
    await refreshCurrentState(client, now, days);
    log(`backfill: ${incidents.length} past incidents with status history, closed alerts and emails`);
  });
}
