-- FleetWatch initial schema (PLAN §6). All timestamps are timestamptz (UTC).

-- ---------- configuration ----------

CREATE TABLE users (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name           text NOT NULL,
  email          text NOT NULL UNIQUE,
  password_hash  text NOT NULL,
  role           text NOT NULL CHECK (role IN ('ADMIN', 'OPERATOR', 'VIEWER')),
  is_active      boolean NOT NULL DEFAULT true,
  timezone       text,
  last_login_at  timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE health_profiles (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name                    text NOT NULL UNIQUE,
  description             text,
  latency_max_ms          real,
  packet_loss_max_pct     real,
  download_min_mbps       real,
  upload_min_mbps         real,
  match_mode              text NOT NULL DEFAULT 'ANY' CHECK (match_mode IN ('ANY', 'ALL')),
  sustain_seconds         integer NOT NULL DEFAULT 120 CHECK (sustain_seconds BETWEEN 30 AND 1800),
  recovery_seconds        integer NOT NULL DEFAULT 120 CHECK (recovery_seconds BETWEEN 30 AND 1800),
  default_for_technology  text UNIQUE CHECK (default_for_technology IN ('LEO', 'GEO_VSAT', 'L_BAND')),
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT health_profile_has_a_check CHECK (
    latency_max_ms IS NOT NULL OR packet_loss_max_pct IS NOT NULL
    OR download_min_mbps IS NOT NULL OR upload_min_mbps IS NOT NULL
  )
);

CREATE TABLE vessels (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name                     text NOT NULL,
  imo                      char(7) NOT NULL UNIQUE,
  vessel_type              text NOT NULL CHECK (vessel_type IN ('CONTAINER_FEEDER', 'TUG', 'FERRY', 'OFFSHORE_SUPPORT', 'TANKER', 'DREDGER')),
  flag                     text NOT NULL,
  home_port                text NOT NULL,
  missed_reports_override  integer CHECK (missed_reports_override BETWEEN 2 AND 20),
  decommissioned_at        timestamptz,
  created_by               uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by               uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX vessels_name_idx ON vessels (lower(name));

CREATE TABLE links (
  id                            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vessel_id                     uuid NOT NULL REFERENCES vessels(id),
  provider                      text NOT NULL CHECK (provider IN ('STARLINK', 'ONEWEB', 'MARLINK_VSAT', 'SPEEDCAST_VSAT', 'INMARSAT_FBB', 'IRIDIUM_CERTUS')),
  technology                    text NOT NULL CHECK (technology IN ('LEO', 'GEO_VSAT', 'L_BAND')),
  role                          text NOT NULL CHECK (role IN ('PRIMARY', 'BACKUP')),
  expected_report_interval_sec  integer NOT NULL CHECK (expected_report_interval_sec IN (30, 60, 120)),
  health_profile_id             uuid REFERENCES health_profiles(id),
  is_active                     boolean NOT NULL DEFAULT true,
  created_at                    timestamptz NOT NULL DEFAULT now(),
  updated_at                    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX links_vessel_idx ON links (vessel_id) WHERE is_active;
CREATE UNIQUE INDEX links_one_primary_per_vessel ON links (vessel_id) WHERE is_active AND role = 'PRIMARY';

CREATE TABLE settings (
  key         text PRIMARY KEY,
  value       jsonb NOT NULL,
  updated_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE alert_rules (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name                  text NOT NULL UNIQUE,
  events                text[] NOT NULL,
  notify_on_recovery    boolean NOT NULL DEFAULT false,
  scope                 text NOT NULL DEFAULT 'ALL' CHECK (scope IN ('ALL', 'VESSELS', 'VESSEL_TYPES')),
  vessel_ids            uuid[] NOT NULL DEFAULT '{}',
  vessel_types          text[] NOT NULL DEFAULT '{}',
  min_duration_minutes  integer NOT NULL DEFAULT 0 CHECK (min_duration_minutes IN (0, 5, 15, 30)),
  recipients            text[] NOT NULL,
  channel               text NOT NULL DEFAULT 'EMAIL' CHECK (channel IN ('EMAIL')),
  reminder_minutes      integer CHECK (reminder_minutes IN (30, 60, 240)),
  enabled               boolean NOT NULL DEFAULT true,
  created_by            uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_by            uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);

-- ---------- time series: raw readings, daily partitions, kept 30 days ----------

CREATE TABLE metrics_raw (
  link_id          uuid NOT NULL,
  recorded_at      timestamptz NOT NULL,
  received_at      timestamptz NOT NULL DEFAULT now(),
  latency_ms       real NOT NULL,
  download_mbps    real NOT NULL,
  upload_mbps      real NOT NULL,
  packet_loss_pct  real NOT NULL,
  PRIMARY KEY (link_id, recorded_at)
) PARTITION BY RANGE (recorded_at);

-- Creates the missing daily partitions between two dates (inclusive). Safe to call repeatedly.
CREATE OR REPLACE FUNCTION ensure_metrics_partitions(first_day date, last_day date) RETURNS integer AS $$
DECLARE
  day date := first_day;
  created integer := 0;
  partition_name text;
BEGIN
  WHILE day <= last_day LOOP
    partition_name := 'metrics_raw_' || to_char(day, 'YYYYMMDD');
    IF to_regclass(partition_name) IS NULL THEN
      EXECUTE format(
        'CREATE TABLE %I PARTITION OF metrics_raw FOR VALUES FROM (%L) TO (%L)',
        partition_name, day::timestamp AT TIME ZONE 'UTC', (day + 1)::timestamp AT TIME ZONE 'UTC'
      );
      created := created + 1;
    END IF;
    day := day + 1;
  END LOOP;
  RETURN created;
END;
$$ LANGUAGE plpgsql;

-- Drops daily partitions that end before the cutoff date. Returns how many were dropped.
CREATE OR REPLACE FUNCTION drop_metrics_partitions_before(cutoff date) RETURNS integer AS $$
DECLARE
  partition record;
  dropped integer := 0;
BEGIN
  FOR partition IN
    SELECT c.relname FROM pg_inherits i
    JOIN pg_class c ON c.oid = i.inhrelid
    JOIN pg_class p ON p.oid = i.inhparent
    WHERE p.relname = 'metrics_raw'
      AND c.relname ~ '^metrics_raw_\d{8}$'
      AND to_date(substring(c.relname from 13), 'YYYYMMDD') < cutoff
  LOOP
    EXECUTE format('DROP TABLE %I', partition.relname);
    dropped := dropped + 1;
  END LOOP;
  RETURN dropped;
END;
$$ LANGUAGE plpgsql;

SELECT ensure_metrics_partitions((now() AT TIME ZONE 'UTC')::date - 31, (now() AT TIME ZONE 'UTC')::date + 2);

-- ---------- current state (what the dashboard reads) ----------

CREATE TABLE link_status (
  link_id                 uuid PRIMARY KEY REFERENCES links(id),
  status                  text NOT NULL DEFAULT 'UNKNOWN' CHECK (status IN ('ONLINE', 'DEGRADED', 'OFFLINE', 'UNKNOWN')),
  since                   timestamptz NOT NULL DEFAULT now(),
  last_seen_at            timestamptz,
  latest_latency_ms       real,
  latest_download_mbps    real,
  latest_upload_mbps      real,
  latest_packet_loss_pct  real,
  breaches                jsonb NOT NULL DEFAULT '[]',
  evaluated_at            timestamptz
);

CREATE TABLE vessel_status (
  vessel_id       uuid PRIMARY KEY REFERENCES vessels(id),
  status          text NOT NULL DEFAULT 'UNKNOWN' CHECK (status IN ('ONLINE', 'DEGRADED', 'OFFLINE', 'UNKNOWN')),
  cause           text NOT NULL DEFAULT 'NONE' CHECK (cause IN ('NONE', 'DEGRADED', 'FAILOVER', 'OFFLINE')),
  on_backup       boolean NOT NULL DEFAULT false,
  active_link_id  uuid REFERENCES links(id),
  since           timestamptz NOT NULL DEFAULT now(),
  uptime_24h      real,
  evaluated_at    timestamptz
);

-- ---------- history & events ----------

CREATE TABLE status_changes (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  subject_type  text NOT NULL CHECK (subject_type IN ('VESSEL', 'LINK')),
  subject_id    uuid NOT NULL,
  from_status   text,
  to_status     text NOT NULL,
  cause         text NOT NULL DEFAULT 'NONE',
  changed_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX status_changes_subject_time_idx ON status_changes (subject_id, changed_at);
CREATE INDEX status_changes_time_idx ON status_changes (changed_at);

CREATE TABLE alerts (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vessel_id        uuid NOT NULL REFERENCES vessels(id),
  type             text NOT NULL CHECK (type IN ('OFFLINE', 'FAILOVER', 'DEGRADED')),
  severity         text NOT NULL CHECK (severity IN ('CRITICAL', 'WARNING')),
  state            text NOT NULL DEFAULT 'OPEN' CHECK (state IN ('OPEN', 'ACKNOWLEDGED', 'RESOLVED')),
  summary          text NOT NULL,
  opened_at        timestamptz NOT NULL DEFAULT now(),
  acknowledged_at  timestamptz,
  acknowledged_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  resolved_at      timestamptz
);
CREATE UNIQUE INDEX alerts_one_active_per_vessel ON alerts (vessel_id) WHERE state <> 'RESOLVED';
CREATE INDEX alerts_vessel_state_idx ON alerts (vessel_id, state);
CREATE INDEX alerts_state_opened_idx ON alerts (state, opened_at);
CREATE INDEX alerts_resolved_idx ON alerts (resolved_at) WHERE state = 'RESOLVED';

CREATE TABLE alert_events (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  alert_id       uuid NOT NULL REFERENCES alerts(id) ON DELETE CASCADE,
  kind           text NOT NULL CHECK (kind IN ('OPENED', 'NOTIFIED', 'REMINDER', 'ACKNOWLEDGED', 'NOTE', 'RESOLVED', 'NOTIFY_FAILED')),
  actor_user_id  uuid REFERENCES users(id) ON DELETE SET NULL,
  data           jsonb NOT NULL DEFAULT '{}',
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX alert_events_alert_idx ON alert_events (alert_id, created_at);

CREATE TABLE alert_notes (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  alert_id    uuid NOT NULL REFERENCES alerts(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id),
  body        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX alert_notes_alert_idx ON alert_notes (alert_id, created_at);

-- ---------- outbox: one row = one email to one person ----------

CREATE TABLE notifications (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  alert_id         uuid REFERENCES alerts(id) ON DELETE CASCADE,
  rule_id          uuid REFERENCES alert_rules(id) ON DELETE SET NULL,
  channel          text NOT NULL DEFAULT 'EMAIL',
  recipient        text NOT NULL,
  kind             text NOT NULL CHECK (kind IN ('OPENED', 'REMINDER', 'RESOLVED', 'TEST', 'NOTICE')),
  subject          text NOT NULL,
  body_text        text NOT NULL,
  body_html        text NOT NULL,
  status           text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'SENT', 'RETRYING', 'FAILED', 'CANCELLED')),
  attempts         integer NOT NULL DEFAULT 0,
  next_attempt_at  timestamptz NOT NULL DEFAULT now(),
  last_error       text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  sent_at          timestamptz
);
CREATE INDEX notifications_due_idx ON notifications (status, next_attempt_at);
CREATE INDEX notifications_alert_idx ON notifications (alert_id);
CREATE INDEX notifications_recipient_sent_idx ON notifications (recipient, sent_at);
CREATE INDEX notifications_created_idx ON notifications (created_at);

-- ---------- simulator control ----------

CREATE TABLE sim_scenarios (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vessel_id   uuid NOT NULL REFERENCES vessels(id),
  scenario    text NOT NULL CHECK (scenario IN ('PRIMARY_OFFLINE', 'ALL_OFFLINE', 'DEGRADE_LATENCY', 'DEGRADE_THROUGHPUT', 'PACKET_LOSS', 'LATENCY_SPIKE')),
  started_at  timestamptz NOT NULL DEFAULT now(),
  ends_at     timestamptz,
  created_by  uuid REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX sim_scenarios_vessel_idx ON sim_scenarios (vessel_id);
