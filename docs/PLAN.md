# Vessel Connectivity Monitoring Dashboard — Implementation Plan

> Take-home assessment for **DP World**. This file is the source of truth for the build.
> Read it fully before writing code. Build in the phase order at the bottom; each phase must
> leave the app runnable. UI mockups are provided as exported images in `docs/mockups/`
> (17 screens: Login, Dashboard, Vessels, Vessel Overview, Vessel History, Vessel form, Alerts + drawer,
> Alert Rules, Quality Rules, Users, Email History, Settings, Test Data, Viewer + fallback
> states, Mobile dashboard, Sidebar, Top bar). Match their layout, information, role differences and
> states. Visual tokens: navy sidebar `#0B1F33`, page `#F4F6F9`, primary `#1D5FBF`, Online `#16A34A`
> (pill `#DCFCE7`/`#166534`), Degraded `#D97706` (pill `#FEF3C7`/`#92400E`), Offline `#DC2626`
> (pill `#FEE2E2`/`#991B1B`), backup badge `#E0ECFB`/`#1D4F91`; fonts Inter (UI) + JetBrains Mono (numbers).

---

## 1. What we are building

A web dashboard that lets a shore-side operations team centrally monitor the internet
connectivity of a fleet of ships (vessels). Ships connect via satellite providers (Starlink,
VSAT, Inmarsat…). Connectivity is unreliable, so the team needs to see, per ship and fleet-wide:
is it **Online**, **Degraded** or **Offline**, what are its network metrics, what alerts are
open, and how has it performed over time. Provider integrations are **not** required — a
**simulator** generates realistic connectivity data.

### Original assignment requirements (must all be visibly covered)
1. Vessel master — vessel details, connectivity provider and technology
2. Dashboard — total vessels, Online, Offline and Degraded counts
3. Network metrics — latency, download/upload speed, packet loss
4. Alerts — identify offline vessels and degraded connectivity
5. Connectivity history — basic historical trends and availability
6. Backend — REST APIs and relational database
7. Frontend — responsive dashboard with search and filtering
8. Data simulation — automatically generated connectivity updates

Submission: source code, local setup instructions, README (architecture, tech stack, setup),
5–10 min demo video. Optional/bonus: Docker, Azure deployment, real-time updates.

---

## 2. Domain glossary

| Term | Meaning |
|---|---|
| Vessel | A ship. Identified by a unique 7-digit **IMO number** |
| Link | One connectivity terminal on a vessel (e.g. its Starlink). A vessel has 1..n links, exactly one **PRIMARY**, others **BACKUP** |
| Technology | `LEO` (Starlink, OneWeb), `GEO_VSAT` (Ku/Ka-band VSAT), `L_BAND` (Inmarsat FleetBroadband, Iridium Certus) |
| Report | One metrics sample sent by a link: latency, download, upload, packet loss, timestamp |
| Health profile | Admin-defined rule set deciding when a link is Degraded |
| Failover | Primary link down, vessel running on a backup link |

---

## 3. Key decisions & assumptions (put these in the README "Assumptions" section)

1. **Degraded thresholds are per technology**, defined in admin-editable **health profiles**.
   Seeded defaults (illustrative, configurable):

   | Profile (default for) | Latency > | Packet loss > | Download < | Upload < |
   |---|---|---|---|---|
   | Fast internet: standard (LEO) | 150 ms | 2 % | 10 Mbps | 2 Mbps |
   | Medium internet: standard (GEO_VSAT) | 1000 ms | 3 % | 2 Mbps | 0.5 Mbps |
   | Slow internet: standard (L_BAND) | 1500 ms | 5 % | 0.1 Mbps | 0.05 Mbps |
   | Fast internet: small plan (none — assign manually) | 200 ms | 3 % | 2 Mbps | 0.5 Mbps |
   | Fast internet: high demand (none) | 120 ms | 1 % | 50 Mbps | 10 Mbps |

   Each condition can be enabled/disabled. **Match mode**: `ANY` (one breach ⇒ degraded) or `ALL`.
2. **Health profile is chosen per link** (`null` = use the technology default). Never per vessel —
   a vessel's links have different technologies.
3. **Offline = missed heartbeats**, not fixed minutes. Each link has
   `expected_report_interval_sec` (30 / 60 / 120). Link is OFFLINE when
   `now - last_seen_at > interval × missed_reports`. `missed_reports` resolves
   **vessel override → global setting (default 4)**.
4. **Sustained conditions + hysteresis.** A link becomes DEGRADED only if *every* reading in the
   window `max(profile.sustain_seconds, 3 × interval)` breaches the profile (and there are ≥3
   readings). It returns to ONLINE only if every reading in `max(profile.recovery_seconds, 3 × interval)`
   is healthy. Defaults: sustain 120 s, recovery 120 s. Prevents flapping.
5. **Vessel status derives from links**:
   - primary ONLINE → vessel **ONLINE**
   - primary DEGRADED → vessel **DEGRADED** (cause `DEGRADED`)
   - primary OFFLINE/UNKNOWN and any backup ONLINE/DEGRADED → vessel **DEGRADED**, `on_backup = true` (cause `FAILOVER`)
   - all links OFFLINE/UNKNOWN → vessel **OFFLINE**
   - no links → **UNKNOWN**
6. **Alerts** — one active alert per vessel at a time, derived from the vessel's condition:
   `OFFLINE` (severity CRITICAL), `FAILOVER` (WARNING), `DEGRADED` (WARNING).
   When the condition changes, the current alert is resolved and a new one opened. When the vessel
   returns to ONLINE, the alert is resolved. Alert states: `OPEN → ACKNOWLEDGED → RESOLVED`.
   Alerts are always stored and shown in the UI regardless of alert rules. Severity per type is fixed (not configurable).
7. **Alert rules (who is told, and when)** — global, managed by ADMIN on one "Alert Rules" page; everyone else can view
   them read-only. Three separate concepts, never mixed:
   (1) *quality rules + offline setting* decide a ship's **status**; (2) an **alert** is opened automatically when the
   status turns bad (always visible in the app); (3) **alert rules** decide **who gets emailed and when**.
   An alert rule = **When** (event types: OFFLINE / FAILOVER / DEGRADED, plus optional "also when back to normal")
   · **Which ships** (all / ship types / chosen ships) · **Wait** (`min_duration_minutes`: 0, 5, 15, 30 — only email if the
   problem lasts that long; if it's fixed sooner nobody is emailed) · **Who** (one or more email addresses, typically team
   mailboxes) · **Reminders** (off / every 30 min / 1 h / 4 h while OPEN and nobody is on it). Email is the only channel
   now, behind a `NotificationChannel` interface (no other channels shown in the UI; Slack/Teams are README future work). Seed 3 example rules:
   "Offline: night desk" (OFFLINE, all ships, straight away, ops-desk@, remind hourly), "Tug team: everything"
   (all types, tugs, straight away, tug-team@, back-to-normal on), "Slow internet: fleet managers" (DEGRADED, all ships,
   15 min, fleet-managers@ + an admin, back-to-normal on).
   Delivery uses an **outbox table** with retries (exponential backoff, max 5 attempts).
8. **Roles (RBAC)**: `ADMIN`, `OPERATOR`, `VIEWER`. Enforced in backend middleware (403), and the UI hides
   disallowed actions.

   | Action | ADMIN | OPERATOR | VIEWER |
   |---|---|---|---|
   | View dashboard, vessels, history, alerts; search/filter | ✅ | ✅ | ✅ |
   | View alert rules | ✅ | ✅ | ✅ |
   | Acknowledge alerts ("I'm on it"), add notes | ✅ | ✅ | ❌ |
   | Create/edit/decommission vessels & links | ✅ | ❌ | ❌ |
   | Health profiles, settings, users, notification log, simulator | ✅ | ❌ | ❌ |
   | Create / edit / delete alert rules | ✅ | ❌ | ❌ |
9. **Soft delete** — vessels are *decommissioned* (`decommissioned_at`), never hard-deleted; history kept;
   IMO stays unique. Decommissioned vessels are excluded from monitoring and counts.
10. **History & retention**: every raw reading is kept for **30 days** (daily partitions; the oldest partition is dropped).
    No summary/rollup tables — history charts group raw readings on the fly. History is limited to the last 30 days
    (custom ranges allowed inside that window, max 30 days long). Alerts / status changes kept 90 days.
11. **Freshness**: **polling every 30 s is the default** (`REALTIME_ENABLED=false`). Live updates via **SSE** are an
    optional server setting (`REALTIME_ENABLED=true`, restart the API); the client then uses SSE and falls back to
    polling automatically if it drops. Settings › System info shows "Pages refresh: Every 30 seconds" and
    "Live updates (instant): Off/On", with a plain note to ask the tech team to turn it on. No UI toggle for it.
12. **Time**: store UTC (`timestamptz`), display in viewer's local time with UTC on hover.
13. **Scale target**: ~500 vessels × 2 links, reports every 30 s worst case ⇒ ~33 writes/s, ~5 reads/s,
    ~0.3 GB raw/day, ~8.6 GB for 30 days of raw readings, ~20–25 GB disk with headroom. Seed/demo with ~50 vessels.
14. **Out of scope (README "Future work")**: history beyond 30 days (5-min/hourly summary tables), drag-to-zoom on charts, real provider integrations, Slack/Teams/SMS channels,
    maintenance mode, per-vessel map/GPS, multi-tenancy, Redis pub/sub for many API instances,
    TimescaleDB, SSO.

---

## 4. Tech stack

(Keep unless there is a strong reason; document any change in README.)

- **Backend**: Node 20, TypeScript, **Fastify**, **Zod** (validation), **Kysely** + `pg` (typed SQL),
  SQL migrations with **node-pg-migrate** (raw SQL needed for partitions), **pino** logging
- **DB**: PostgreSQL 16
- **Frontend**: React 18 + Vite + TypeScript, **TanStack Query**, React Router, **Tailwind + shadcn/ui**,
  **Recharts**, date-fns
- **Auth**: email+password (bcrypt), JWT in httpOnly cookie
- **Email (dev)**: **Mailpit** (SMTP on 1025, UI on 8025) via nodemailer
- **Tests**: Vitest (unit, especially the status engine) + a few API integration tests against a test DB
- **Infra**: Docker Compose (postgres, api, worker, simulator, web/nginx, mailpit). `docker compose up` must
  start everything. nginx serves the web build and proxies `/api` → api (supports `--scale api=2`)

---

## 5. Repository structure (feature-wise, for both backend and UI)

```
/
├─ docker-compose.yml · .env.example · README.md · PLAN.md
├─ infra/nginx/nginx.conf
├─ packages/
│  ├─ core/        # pure domain logic: status engine, vessel aggregation, alert-type mapping (unit-tested)
│  ├─ contracts/   # Zod schemas + TS types shared by API and web: request/response DTOs, limits (one source of truth)
│  └─ db/          # Kysely types, SQL migrations, seed + 30-day backfill
├─ apps/
│  ├─ api/src/
│  │  ├─ app.ts · server.ts · config.ts
│  │  ├─ shared/            # db client, auth & RBAC middleware, error handler, pagination, rate limiting,
│  │  │                     # validation hook, security headers, request-id, logger
│  │  └─ features/          # one folder per feature, each with the same files:
│  │     ├─ auth/           #   <feature>.routes.ts   HTTP layer only (parse → validate → call service → respond)
│  │     ├─ users/          #   <feature>.service.ts  business rules, permissions, limits
│  │     ├─ vessels/        #   <feature>.repo.ts     SQL (Kysely), no business logic
│  │     ├─ quality-rules/  #   <feature>.test.ts     integration tests
│  │     ├─ history/        #   (schemas come from packages/contracts)
│  │     ├─ dashboard/
│  │     ├─ alerts/         # incl. notes and "I'm on it"
│  │     ├─ alert-rules/
│  │     ├─ email-history/
│  │     ├─ settings/
│  │     ├─ ingest/
│  │     ├─ test-data/      # simulator controls
│  │     └─ live-updates/   # SSE
│  ├─ worker/src/
│  │  ├─ shared/            # db, locks, job runner, NotificationChannel + EmailChannel
│  │  └─ jobs/              # status-evaluator/ · alert-rule-matching/ · email-sender/ · reminders/ · partitions/ · retention/
│  ├─ simulator/src/
│  └─ web/src/
│     ├─ app/               # router, providers (TanStack Query), layout (Sidebar, TopBar), route guards by role
│     ├─ shared/            # api client, UI kit (Table, Pagination, StatusPill, Tooltip, Toast, EmptyState, ErrorCard),
│     │                     # hooks (usePagedQuery, useLiveUpdates, useUrlState), formatters, wording.ts (UI copy)
│     └─ features/          # one folder per feature: pages/, components/, api.ts (query hooks), form schemas from contracts
│        ├─ auth/ · dashboard/ · vessels/ (list, form, details: overview + history) · alerts/ · alert-rules/
│        └─ quality-rules/ · users/ · email-history/ · settings/ · test-data/
```

Rules: features never import another feature's internals (only its public `index.ts`); shared code lives in `shared/`
or `packages/`. `packages/core` holds the status/aggregation logic as **pure, unit-tested functions** used by the worker.

---

## 6. Data model (PostgreSQL)

All timestamps `timestamptz`. IDs: `bigserial`/`uuid` — be consistent (use `uuid` for entities,
`bigint` identity for metrics/events).

### Config
- **users**: id, name, email (unique), password_hash, role (`ADMIN|OPERATOR|VIEWER`), is_active, timezone (nullable), last_login_at, created_at
- **health_profiles**: id, name (unique), latency_max_ms (nullable), packet_loss_max_pct (nullable), download_min_mbps (nullable), upload_min_mbps (nullable), match_mode (`ANY|ALL`), sustain_seconds (default 120), recovery_seconds (default 120), default_for_technology (nullable, unique where not null), created_at, updated_at. Constraint: at least one condition non-null.
- **vessels**: id, name, imo (char(7), unique), vessel_type (`CONTAINER_FEEDER|TUG|FERRY|OFFSHORE_SUPPORT|TANKER|DREDGER`), flag, home_port, missed_reports_override (nullable int 2..20), decommissioned_at (nullable), created_at, updated_at
- **links**: id, vessel_id, provider (`STARLINK|ONEWEB|MARLINK_VSAT|SPEEDCAST_VSAT|INMARSAT_FBB|IRIDIUM_CERTUS`), technology, role (`PRIMARY|BACKUP`), expected_report_interval_sec (30|60|120), health_profile_id (nullable), is_active, created_at, updated_at. Partial unique index: one PRIMARY per vessel among active links.
- **settings**: key (pk), value (jsonb), updated_by, updated_at. Keys: `missed_reports_default` (4), `poll_interval_seconds` (30) (email delays and reminders live on each alert rule)
- **alert_rules**: id, name, events (text[] of `OFFLINE|FAILOVER|DEGRADED`), notify_on_recovery (bool), scope (`ALL|VESSELS|VESSEL_TYPES`), vessel_ids (uuid[]), vessel_types (text[]), min_duration_minutes (0|5|15|30), recipients (text[] of emails, 1–2, validated), channel (`EMAIL`), reminder_minutes (nullable: 30|60|240), enabled, created_by, created_at, updated_at

### Time series
- **metrics_raw** — `PARTITION BY RANGE (recorded_at)`, daily partitions: link_id, recorded_at, received_at, latency_ms real, download_mbps real, upload_mbps real, packet_loss_pct real. PK/unique (link_id, recorded_at). Worker pre-creates partitions for today + next 2 days.
- *(No summary tables: history is grouped from metrics_raw at query time. Future work: 5-min/hourly rollups for >30-day history.)*

### Current state (small, what the dashboard reads)
- **link_status**: link_id (pk), status (`ONLINE|DEGRADED|OFFLINE|UNKNOWN`), since, last_seen_at, latest_latency_ms, latest_download_mbps, latest_upload_mbps, latest_packet_loss_pct, breaches (jsonb, e.g. `[{"metric":"latency","value":920,"threshold":150,"op":">"}]`), evaluated_at
- **vessel_status**: vessel_id (pk), status, cause (`NONE|DEGRADED|FAILOVER|OFFLINE`), on_backup bool, active_link_id, since, evaluated_at

### History & events
- **status_changes**: id, subject_type (`VESSEL|LINK`), subject_id, from_status, to_status, cause, changed_at. Index (subject_id, changed_at). Used for status timeline and availability.
- **alerts**: id, vessel_id, type (`OFFLINE|FAILOVER|DEGRADED`), severity (`CRITICAL|WARNING`), state (`OPEN|ACKNOWLEDGED|RESOLVED`), opened_at, acknowledged_at, acknowledged_by, resolved_at, summary text. Partial unique index on (vessel_id) where state <> 'RESOLVED'.
- **alert_events**: id, alert_id, kind (`OPENED|NOTIFIED|REMINDER|ACKNOWLEDGED|NOTE|RESOLVED|NOTIFY_FAILED`), actor_user_id (nullable), data jsonb, created_at
- **alert_notes**: id, alert_id, user_id, body, created_at

### Outbox
- **notifications**: id, alert_id (nullable for TEST), rule_id (nullable), channel, recipient, kind (`OPENED|REMINDER|RESOLVED|TEST`), subject, body, status (`PENDING|SENT|RETRYING|FAILED|CANCELLED`), attempts, next_attempt_at, last_error, created_at, sent_at. Index (status, next_attempt_at). Rows older than 30 days deleted by retention job.

### Simulator control
- **sim_scenarios**: id, vessel_id, scenario (`PRIMARY_OFFLINE|ALL_OFFLINE|DEGRADE_LATENCY|DEGRADE_THROUGHPUT|PACKET_LOSS`), started_at, ends_at (nullable), created_by. Restore = delete/end the row.
- **sim_state** (single row in settings is fine): running bool, speed multiplier.

---

## 7. Status engine (packages/core — pure functions, fully unit tested)

```
evaluateLink(input) -> { status, breaches }
  input: link, profile, missedReports, now, lastSeenAt, readings (asc, within max window), currentStatus
  1. if lastSeenAt is null: return UNKNOWN (becomes OFFLINE once link age > interval × missed)
  2. if now - lastSeenAt > interval × missedReports: return OFFLINE
  3. breach(reading) = conditions enabled in profile evaluated with matchMode (ANY/ALL)
  4. degradeWindow = max(profile.sustain_seconds, 3 × interval)
     recoverWindow = max(profile.recovery_seconds, 3 × interval)
  5. if currentStatus in (ONLINE, UNKNOWN, OFFLINE→just-reconnected):
        if readings in degradeWindow count >= 3 and all breach: DEGRADED else ONLINE
     if currentStatus == DEGRADED:
        if readings in recoverWindow count >= 3 and none breach: ONLINE else DEGRADED
  6. breaches = breached conditions of the latest reading (for the "why degraded" UI)

aggregateVessel(links with statuses) -> { status, cause, onBackup, activeLinkId }   (rules in §3.5)

alertTypeFor(vesselState) -> OFFLINE | FAILOVER | DEGRADED | null
```

Unit tests must cover: flapping spike (one 900 ms reading → still ONLINE), sustained breach →
DEGRADED, recovery needs full window, ANY vs ALL, 30 s vs 120 s intervals (offline at 2 min vs 8 min),
vessel override of missed reports, failover aggregation, all-links-down, no links.

---

## 8. Backend API (all under `/api/v1`; follow §18 for validation, limits, pagination and REST conventions)

### Auth
- `POST /auth/login` → sets cookie, returns user
- `POST /auth/logout`
- `GET /auth/me`
- `PATCH /auth/me` (name, timezone)

### Ingestion (simulator / future providers; header `X-Ingest-Key`)
- `POST /ingest/metrics` body `{ reports: [{ linkId, recordedAt, latencyMs, downloadMbps, uploadMbps, packetLossPct }] }` (max 500)
  - validate ranges (latency 0–10000, speeds ≥0, loss 0–100); reject recordedAt > now+60s
  - batch insert with `ON CONFLICT (link_id, recorded_at) DO NOTHING` (idempotent)
  - update `link_status.last_seen_at` + latest values only if recordedAt > current last_seen_at (late data stored, doesn't move "latest")
  - return `202 { accepted, duplicates, rejected: [...] }`. No status evaluation here.
- `GET /ingest/links` → active links with interval (simulator uses this)
- `GET /ingest/scenarios` → active scenarios + sim state

### Dashboard
- `GET /dashboard/summary` → `{ total, online, degraded, offline, unknown, onBackup, activeAlerts:{critical,warning}, fleetUptime24h }`
  (`fleetUptime24h` is a single number, the average of vessel uptime over 24h; no fleet-wide time series)
- The dashboard's fleet table reuses `GET /vessels` (sort `problems_first` = Offline, then Degraded, then Online)

### Vessels (write = ADMIN)
- `GET /vessels?search=&status=&provider=&technology=&type=&includeDecommissioned=&sort=&page=&pageSize=` → rows include status, cause, onBackup, active link, latest metrics, lastSeenAt, uptime24h. Support ETag / 304.
- `GET /vessels/:id` → details + links with link_status + effective rules (with source: "technology default" / "assigned" / "vessel override" / "global default")
- `POST /vessels` (with links array) · `PATCH /vessels/:id` · `POST /vessels/:id/retire`
- `POST /vessels/:id/links` · `PATCH /links/:id` · `DELETE /links/:id` (soft: is_active=false)
- `GET /vessels/:id/metrics?from=&to=&linkId=` → readings grouped on the fly with Postgres `date_bin` (or `time_bucket`-style
  SQL). Group size chosen by range length: ≤ 6 h → 30 s (raw), ≤ 1 day → 1 min, ≤ 7 days → 15 min, ≤ 30 days → 1 h.
  Each group returns `avg` + `max` latency/loss and `avg` + `min` speeds. Response:
  `{ bucketSeconds, from, to, points:[{t, latencyAvg, latencyMax, downloadAvg, downloadMin, uploadAvg, uploadMin, lossAvg, lossMax}], thresholds }`.
  Validation (400 with plain message): `to` ≤ now, `from` ≥ now − 30 days, `from` < `to`, range ≥ 15 min and ≤ 30 days.
  The UI presets (Last 24 hours / 7 days / 30 days) simply send their own `from`/`to` — one code path.
- `GET /vessels/:id/history?from=&to=` → one call for the History tab's non-chart parts, computed from `status_changes`:
  `{ hadInternetPct, goodInternetPct, switchedToBackupCount, segments:[{from,to,status,cause}], events:[{at, kind, label, durationSeconds, ongoing}] }`
  (hadInternet = ONLINE+DEGRADED time; goodInternet = ONLINE time; events newest first). Same validation as above.

### Alerts
- `GET /alerts?state=active|acknowledged|resolved&severity=&type=&vesselId=&from=&to=&page=`
- `GET /alerts/:id` → alert + events timeline + notes
- `POST /alerts/:id/acknowledge` (ADMIN, OPERATOR) · `POST /alerts/:id/notes` (ADMIN, OPERATOR)

### Alert rules
- `GET /alert-rules` (all roles, read-only) · `POST /alert-rules`, `PATCH /alert-rules/:id`, `DELETE /alert-rules/:id` (ADMIN)
  (`PATCH` with `enabled:false` and `DELETE` cancel that rule's waiting emails in the same transaction)
- `POST /alert-rules/:id/test` (ADMIN) → queues a TEST email to the rule's recipients
- Alerts list: `GET /alerts?state=open|closed&type=&vesselId=&page=` (`vesselId` used by the vessel's Alerts tab; Closed = last 30 days). Sort: open → severity desc, opened_at asc; closed → resolved_at desc

### Admin
- `GET/POST /quality-rules` · `PATCH /quality-rules/:id` · `DELETE /quality-rules/:id` (409 if in use) — response includes `usedByLinks`
- `GET/POST /users` · `PATCH /users/:id` (role, active). Guard: cannot demote/deactivate last active ADMIN.
- `GET /settings` · `PATCH /settings` (validated; invalid → 400, worker falls back to defaults if a stored value is invalid)
- `GET /email-history?status=&page=` (outbox) · `POST /email-history/:id/retry`
- `GET /test-data` · `POST /test-data/start|stop` · `PATCH /test-data/speed` · `POST /test-data/problems` · `DELETE /test-data/problems/:id`
- `GET /system/info` → `{ realtimeEnabled, pollIntervalSeconds, retention:{readingsDays:30} }`

### Realtime
- `GET /events` (SSE) only if `REALTIME_ENABLED=true` (else 404). API process `LISTEN`s on Postgres
  channels `vessel_status_changed`, `alert_changed`; forwards as SSE events. Heartbeat comment every 15 s.

### Health
- `GET /healthz` (process up) · `GET /readyz` (DB reachable)

---

## 9. Worker jobs (apps/worker)

Every job wrapped in a Postgres **advisory lock** (one runner even if 2 workers), try/catch + log,
never crashes the process. Configurable intervals via env.

| Job | Every | Work |
|---|---|---|
| status-evaluator | 30 s | Load settings + profiles (cache, reload on `settings_changed` NOTIFY or every 60 s). For active links of non-decommissioned vessels: load last_seen + readings in window, run `evaluateLink`, write `link_status`. Aggregate per vessel. In **one transaction per changed vessel**: upsert `vessel_status`, insert `status_changes`, open/resolve alerts + `alert_events`, enqueue `notifications` for matching rules, then `NOTIFY vessel_status_changed` / `alert_changed`. |
| email-sender | 10 s | Pick `PENDING/RETRYING` with `next_attempt_at <= now` (`FOR UPDATE SKIP LOCKED`, batch 50). Send via channel. Success → SENT + alert_event NOTIFIED. Failure → attempts++, backoff 1,2,4,8 min, FAILED after 5 + alert_event NOTIFY_FAILED. |
| reminder-checker | 60 s | For OPEN (not acknowledged) alerts and rules with reminder_minutes: enqueue REMINDER when due. |
| alert-rule matching | (part of evaluator) | On alert OPENED: for each matching enabled rule, enqueue one OPENED notification per recipient with `next_attempt_at = opened_at + min_duration_minutes`. On RESOLVED: cancel still-pending OPENED rows (status CANCELLED = "Not needed"); if the OPENED email was sent and `notify_on_recovery`, enqueue RESOLVED. |

| partitions | 1 h | Ensure partitions exist for today..+2 days. |
| retention | daily 02:00 UTC | Drop raw partitions older than 30 days; delete status_changes/alerts/alert_events > 90 d, notifications > 30 d. |

Alert rule matching: rule.enabled AND alert.type in rule.events AND (scope ALL | vessel in vessel_ids |
vessel.type in vessel_types). Reminders: for OPEN alerts with nobody on it, a rule with reminder_minutes enqueues REMINDER
every N minutes after its OPENED email was sent; acknowledging ("I'm on it") stops them.
Turning a rule off (`enabled=false`) or deleting it immediately cancels that rule's still-waiting emails
(`PENDING`/`RETRYING` rows for that rule → `CANCELLED`, shown as "Not needed") and stops its future emails and reminders.
There is no manual "cancel email" button in the UI.

Email content: subject `[CRITICAL] MV Ocean Pearl is OFFLINE` / `[RESOLVED] MV Ocean Pearl recovered after 1h 30m`;
body with vessel, IMO, cause, active link, last metrics, link to `/vessels/:id`.

---

## 10. Simulator (apps/simulator)

- Every tick (1 s), for each active link whose interval has elapsed, generate a report and `POST /ingest/metrics`
  in batches. Fetch links from `/ingest/links` every 60 s (picks up new vessels).
- Baselines per technology (random-walk around them, per-link jitter):
  LEO ~ 40 ms, 80–200 Mbps down, 10–30 up, 0.2 % loss · GEO_VSAT ~ 650 ms, 5–20 down, 1–4 up, 0.5 % loss ·
  L_BAND ~ 900 ms, 0.2–0.4 down, 0.1–0.2 up, 1 % loss.
- Random events (low probability, configurable): latency spike (single reading), sustained degradation 3–10 min,
  primary link outage 2–20 min (stop sending), rare full outage.
- Backup links report normally but with standby-level numbers.
- Applies active `sim_scenarios` (polled every 5 s): PRIMARY_OFFLINE = stop sending primary; ALL_OFFLINE = stop all;
  DEGRADE_* = push the metric past thresholds.
- Respects running/stopped and speed. Retries with backoff if API is down (doesn't crash).

---

## 11. Seed & backfill (packages/db)

- Seed: 3 users (`admin@demo.com`, `operator@demo.com`, `viewer@demo.com`, password from `DEMO_USER_PASSWORD` in `.env`), 5 health profiles (§3.1),
  settings defaults, **~50 vessels** with realistic names (e.g. "MV Jebel Ali Trader"), valid-looking IMO numbers,
  mixed types/flags/home ports (Jebel Ali, Southampton, Rotterdam, Mundra, Chennai, Sokhna…), mostly PRIMARY LEO + BACKUP GEO_VSAT,
  some L_BAND, intervals mixed 30/60/120 s, a couple of links on "Fast internet: small plan" / "Fast internet: high demand", one vessel with missed_reports_override.
  The 3 example alert rules from §3.7.
- Backfill: **30 days** of history at 1-min resolution per link (generate_series SQL; ~4.3M rows for 100 links), with
  realistic stories baked in — short outages, a ship that is slow every evening 18:00–20:00, a dredger whose delay slowly
  creeps up over the month, a few switches to backup — plus matching status_changes and resolved alerts, so every range
  looks real on first run.
- `npm run db:reset` = drop, migrate, seed, backfill.

---

## 12. Frontend (apps/web) — match the mockups

### UI wording (plain English — mandatory)
Everything a user sees must be understandable without technical knowledge. Internal names (`link`, `health_profile`,
`failover`, `decommissioned_at`, `acknowledge`…) stay in code, DB and API only. Keep the assignment's own terms
(Online, Offline, Degraded, latency, packet loss) but explain them in plain words; replace our own jargon:

| Internal / technical | Shown in the UI |
|---|---|
| link / primary link / backup link | internet / main internet / backup internet (e.g. "Main internet: Starlink") |
| on backup link | Using backup |
| failover | Switched to backup |
| Degraded | Degraded — explained as "connected, but slow or unstable" (ⓘ tooltip) |
| latency | Latency (delay) — ⓘ "How long data takes to reach the ship and come back. Lower is better." |
| packet loss | Packet loss (data dropped) — ⓘ "Share of data that never arrives. Lower is better." |
| down / up | Download / Upload speed |
| report, reports every 30s | update, "Sends an update every 30 seconds" |
| missed reports before offline | "Mark offline after ___ missed updates" |
| health profile | Quality rule(s): "decide when a ship's internet counts as poor (Degraded)" |
| sustained / recovery window | "must last 2 min" / "Back to normal after 2 min" |
| effective rules, technology default, global default | "Rules used for this ship", "standard for this internet type" / "same for all fast internet", "same for all ships" |
| technology LEO / GEO VSAT / L-band | Internet type: Fast (e.g. Starlink) / Medium (e.g. VSAT) / Slow (e.g. Inmarsat) |
| uptime / healthy % | Connected time / Good-internet time |
| acknowledge / acknowledged | "I'm on it" / "X is on it" (column "Who's on it") |
| notification rule | Alert rule ("who is told, and when") |
| resolved | Closed / Back to normal |
| decommission / decommissioned | Retire vessel / retired |
| deactivate user | Remove access |
| notification log / outbox | Email history |
| simulator / scenario / restore | Test data / "cause a problem on purpose" / Undo |
| SSE / polling | Live updates: On / "Refresh every 30s" |
| vessel override (missed reports) | "Settings for this ship only" → tag "set for this ship only" |
| link-level profile assignment | tag "set for this ship's main internet only" |
| seeded profile names | Fast internet: standard / small plan / high demand · Medium internet: standard · Slow internet: standard |

Rules: buttons say what will happen ("Save changes", "Remove access"), never "Submit"/"OK"; error messages say what
went wrong **and** what to do ("This IMO number is already used by MV Ocean Pearl. Check the number, or edit that
vessel instead."); no HTTP codes, API paths or config names in the UI.

**Two different searches, deliberately distinct (keep this UX):**
- **Top bar "Go to vessel"** (every page) = *navigation*. Arrow icon, visible label "Go to vessel", placeholder
  "name or IMO…", `/` shortcut chip (pressing `/` focuses it, unless typing in another field). Shows a typeahead
  dropdown (max 6, status dot + name + IMO + "Open →", header "Opens the vessel's page"); ↑↓/Enter/Esc keyboard
  support; choosing one routes to `/vessels/:id`. Never filters the current page.
- **Table "Filter this table"** (dashboard fleet table, Vessels page) = *narrowing rows in place*. Funnel icon,
  sits inside a grey filter bar attached to the table, label "Filter this table", placeholder
  "Type to narrow rows…" / "Filter list by name or IMO…", debounced 300 ms, shows "Showing X of Y", stored in URL
  on the Vessels page. Never navigates.

Layout: top bar ("Go to vessel" search, connection indicator, alerts bell with count + latest 5,
user menu with role badge/timezone/logout) + left sidebar (Dashboard, Vessels, Alerts [badge], Alert Rules (view-only unless ADMIN);
Admin section only for ADMIN: Quality Rules, Users, Email History, Settings, Test Data). App name: **FleetWatch**.
Mobile: sidebar → drawer, tables → cards, charts stack.

Pages:
1. **Login**
2. **Dashboard** — kept deliberately focused on requirements 2, 4 and 7:
   status cards (Total / Online / Degraded with "N on backup" / Offline) clickable → Vessels filtered;
   one line under the cards "Fleet uptime last 24h: 98.7%"; active alerts panel (critical first, live duration,
   ack state); fleet status table with a "Filter this table" bar (text filter + status filter, default
   "Problems first", "Showing X of Y") and "View all".
   **No** recent-changes feed and **no** fleet availability chart — per-vessel trends/availability live on the
   vessel History tab (requirement 5); status history lives in the timeline and Resolved alerts.
3. **Vessels** — search, filters (status, provider, technology, type, show decommissioned), sortable paginated table
   (name, IMO, type, active link + "On backup" badge, status pill, latency/down/up/loss with breached values red,
   last seen (red when overdue), uptime 24h), filters kept in URL. ADMIN: "+ Add vessel", row menu Edit/Decommission.
4. **Vessel form** (ADMIN) — basic details; repeatable links (provider, technology, role, interval, health profile
   dropdown labelled "Quality rule" showing "Standard for this internet type (Fast internet: standard)"); collapsible "Settings for this ship only" (missed updates).
   Validation: IMO 7 digits + unique, exactly one primary. Keeps input on error.
5. **Vessel details** — header (status pill, on-backup badge, last seen, ADMIN actions, decommissioned banner);
   tabs: **Overview** (per-internet cards, "Why is it Degraded?" text, and a read-only **"Rules used for this ship"** section
   with two blocks — "When is internet counted as poor (Degraded)?" per internet, and "When is the ship counted as Offline?" —
   each line tagged with where the rule comes from: "same for all fast internet" / "set for this ship's main internet only"
   (Degraded: link profile → technology default) and "same for all ships" / "set for this ship only" (Offline: vessel
   override → global setting). ADMIN sees a "Change" link per block),
   **History** (see "History tab" below),
   **Alerts**, **Settings** (read-only for non-admin).
6. **Alerts** — kept minimal (requirement 4: identify offline vessels and degraded connectivity): tabs **Open** /
   **Closed (last 30 days)**; **one** filter row of type chips with counts: All · Offline · Switched to backup · Degraded.
   No severity / vessel / date / "mine" filters (severity follows type; a single vessel's alerts are on its own Alerts tab).
   Fixed sort: Critical first, then longest running (Closed: newest first); columns severity, vessel, issue (plain words),
   started, live duration, **Who's on it**, Emailed (e.g. "Sent · 3 people", "Waiting · emails at 15 min"); header link
   "Who gets emailed? See Alert Rules"; side drawer with timeline (incl. which alert rule emailed whom), notes,
   "I'm on it" button (= acknowledge; hidden for VIEWER), View vessel.
7. **Alert Rules** — three link cards at the top explaining the split (When is internet bad? → Quality Rules · When is a
   ship Offline? → Settings · Who is told, and when? → this page); list of rules with on/off toggle and a one-line plain
   summary; rule form in 4 numbered steps (1 When, 2 Which ships, 3 Wait, 4 Who + send by + reminders), live
   "This rule will: …" sentence, Send test email, Delete rule, Save rule. Non-admins see everything read-only.
   Wording is plain questions: "Which problems?", "Which ships?", "How long to wait?", "Who should get the email?",
   "Send reminders?". No channel picker (email only). "Who" takes up to 2 email addresses, shown as "2 of 2"; when full, the
   add box is disabled with "Remove one to add another". Rule summaries are sentences, e.g. "Email ops-desk@… as soon as any
   ship goes Offline. Remind every hour until someone is on it."
8. **Admin › Quality Rules** (health profiles) — list (rule summary, default-for, used by N links); form with condition toggles,
   ANY/ALL, sustain, recovery, default-for-technology; live preview sentence; delete blocked if in use.
9. **Admin › Users** — table, add, change role, "Remove access" (deactivate; last-admin guard).
10. **Admin › Email History** — one row = one email to one person (one alert can create several rows: one per recipient,
   plus reminders and the "problem is over" email). A legend explains the statuses in plain words:
   Waiting (queued, or waiting for the rule's wait time) · Sent · Trying again (temporary failure, automatic retry) ·
   Failed (gave up after 5 tries; fix and press Retry) · Not needed (problem fixed before the wait ended, so cancelled).
   UI status names map to DB: PENDING→Waiting, SENT→Sent, RETRYING→Trying again, FAILED→Failed, CANCELLED→Not needed. Outbox with status/attempts/error, Retry.
11. **Admin › Settings** — "same for all ships" settings + read-only system info (live updates on/off, refresh interval, "Readings kept for 30 days").
12. **Admin › Test Data** (simulator) — start/stop, speed, per-vessel "cause a problem" buttons, "Problems running now" list with Undo.

### History tab (vessel details)
- Range buttons: **Last 24 hours** (default) · **Last 7 days** · **Last 30 days** · **Custom**. Custom opens a small picker
  (From date+time, To date+time, "Show this range"); dates older than 30 days are disabled with the hint "History is kept
  for 30 days"; plain errors ("Pick an end time after the start time", "Choose a range of 30 days or less"). After applying,
  a chip shows the range (e.g. "Tue 24 Nov, 14:00 – 18:00 ✕"; ✕ returns to Last 24 hours). Range is stored in the URL.
- "Which internet": Main · Backup · Both (default Both).
- Three cards: **Had internet %** (Online + Degraded), **Good internet %** (Online only), **Times switched to backup**.
- **Status over time** bar (green / amber / red segments) with axis labels.
- **One chart with tabs**: Latency (delay) · Speed · Packet loss; dashed line = limit from the internet's quality rule.
  Hover shows the slot and value; when a point covers more than one reading it also shows the highest (latency/loss) or
  lowest (speed) value, e.g. "Tue 24 Nov 15:00–15:15 · average 455 ms · highest 690 ms". No text about averages/point
  sizes anywhere in the UI.
- **What happened** list (newest first), e.g. "Today 10:19 · Switched to backup: main internet stopped sending updates ·
  23 min · still going". Footer: "History is kept for 30 days." A vessel younger than the range shows
  "History starts <date>, when this vessel was added".
- Everything on the tab (cards, bar, chart, list) follows the selected range.

Data/fallback behaviour:
- TanStack Query, `refetchInterval` = poll interval (30 s), retry with backoff, `keepPreviousData`.
- If `system/info.realtimeEnabled`, open `EventSource('/api/v1/events')`; on events invalidate related queries.
  On error → indicator 🟡 "Updating every 30s", polling continues; on reconnect → invalidate all.
- Indicator states: 🟢 Live · 🟡 Polling · 🔴 Reconnecting/“Last updated hh:mm:ss”.
- API unreachable → yellow banner "Can't reach server. Showing data from hh:mm. Retrying…", keep stale data visible.
- Per-widget error boundaries ("Couldn't load · Retry"), skeleton loaders, empty states.
- 401 → redirect to login with return URL. 403 → toast "You don't have permission".
- Colors: Online green, Degraded amber, Offline red, Unknown grey. Times local, UTC tooltip.

---

## 13. Config (.env.example)

```
# sh scripts/create-env.sh fills every required value with a fresh random one
JWT_SECRET=          # required, 32+ random characters (openssl rand -hex 32)
INGEST_API_KEY=      # required, 32+ random characters
POSTGRES_PASSWORD=   # required, 32+: database owner, used only by the migrate step
APP_DB_PASSWORD=     # required, 32+: limited fleetwatch_app user for the API and worker
SMTP_PASSWORD=       # required: the worker signs in to the mail server (Mailpit uses the same value)
MAILPIT_UI_PASSWORD= # required: protects the Mailpit inbox page
DEMO_USER_PASSWORD=  # required on first seed, 12+ characters
REALTIME_ENABLED=false   # set to true to turn on live updates (used in the demo)
SMTP_HOST=mailpit
SMTP_PORT=1025
SMTP_USER=fleetwatch
SMTP_SECURE=false        # true: TLS from the start (port 465)
SMTP_REQUIRE_TLS=false   # true: insist on STARTTLS (port 587), for a real provider
EMAIL_FROM="FleetWatch Alerts <alerts@fleet.local>"
EMAIL_DOMAIN_CHECK_ENABLED=false   # true in production: only allow ALLOWED_EMAIL_DOMAINS (off for the demo)
ALLOWED_EMAIL_DOMAINS=fleet.local
EMAIL_CAP_PER_ADDRESS_PER_HOUR=20
EMAIL_CAP_GLOBAL_PER_HOUR=500
APP_BASE_URL=http://localhost:8080
EVALUATOR_INTERVAL_SEC=30
DISPATCHER_INTERVAL_SEC=10
SIM_API_URL=http://api:3000/api/v1
```

---

## 14. Build phases (each ends runnable + committed)

**Phase 0 — Skeleton**: workspaces, TS config, lint/format, docker-compose with postgres + mailpit, api `/healthz`, web hello page via nginx.
✅ `docker compose up` works.

**Phase 1 — DB & core**: migrations for all tables (with partitions), seed (no backfill yet), status engine + aggregation in `packages/core` with unit tests.
✅ `npm test` green; `db:reset` works.

**Phase 2 — Ingestion + simulator + evaluator** (the heart): ingest endpoint, simulator, worker status-evaluator writing link/vessel status, status_changes, alerts.
✅ With simulator running, `vessel_status` shows a realistic mix; forcing a scenario via SQL flips status within ~2 min.

**Phase 3 — Read APIs + auth/RBAC**: login, vessels list/details, dashboard summary, metrics history (`from`/`to`, on-the-fly grouping), history summary (cards, status bar, events), alerts, acknowledge/notes.
✅ Integration tests for RBAC (VIEWER cannot ack; OPERATOR cannot POST /vessels).

**Phase 4 — Frontend core**: layout, login, dashboard, vessels list (search/filter/URL state), vessel details with charts & timeline, alerts page + drawer, polling + stale banner.
✅ Covers all 8 original requirements end-to-end. **This is the minimum submittable product — get here first.**

**Phase 5 — Admin & config**: vessel/link forms, health profiles, settings, users, effective-rules display.

**Phase 6 — Alert rules & emails**: Alert Rules page (admin edit, others view), rule matching with "wait" delay + cancel, outbox, dispatcher, reminders, back-to-normal emails, Mailpit, Email History + retry, test email; Alerts screen "Who's on it" column + type chips.

**Phase 7 — Retention + backfill**: partition/retention jobs (30-day readings), 30-day backfill with the demo stories, custom range verified.

**Phase 8 — Realtime & resilience polish**: SSE + LISTEN/NOTIFY, connection indicator, fallback, error boundaries, simulator admin page, responsive pass.

**Phase 9 — Docs & demo**: README, architecture diagram (Mermaid), screenshots, demo script dry-run.

If time runs short, ship after Phase 4/5 and list remaining phases in README "Future work".

---

## 15. README must contain
Overview · screenshots · architecture diagram (Mermaid) + component explanation · data flow (ingest → evaluate → alert → notify → UI) ·
tech stack & why · data model summary · status rules (§3) · assumptions · capacity estimate (§3.13 with the maths) ·
setup (`sh scripts/create-env.sh && docker compose up`, URLs: app :8080, Mailpit :8025 (password); demo logins) · running tests ·
API overview · fault tolerance table · trade-offs & future work.

## 16. Demo video script (5–10 min)
1. Problem in one line + architecture diagram (1 min)
2. Login as Admin → dashboard counts, active alerts, search/filter the fleet table (1 min)
3. Vessels search/filter → vessel details: link cards, why-degraded, effective rules, History tab: presets, custom range, chart tabs, "What happened" (2 min)
4. Simulator: force PRIMARY_OFFLINE on a vessel → watch failover (Degraded + On backup) → alert → email in Mailpit (2 min)
5. Login as Operator → acknowledge + note; Viewer → read-only (1 min)
6. Admin: add vessel, edit health profile (show preview), restore scenario → recovery email (1 min)
7. Live updates: show the default "Updating every 30s" indicator, then set `REALTIME_ENABLED=true`, restart the API →
   indicator turns "Live" and a forced scenario shows up instantly; stop the API briefly → stale banner, then recovery;
   README & future work (1 min)

## 17. Quality bar
- Code style, naming, SOLID/KISS rules and design patterns per §19 (readability first); strict TypeScript, no `any`; Zod at every boundary
- Status engine 100 % branch-covered by unit tests
- Every list endpoint and every UI table paginated (§18.7); every input validated with shared Zod schemas and capped (§18.1–18.2); rate limits and email caps in place (§18.3–18.4); indexes on (link_id, recorded_at), (vessel_id, state), (subject_id, changed_at)
- No secrets committed; `.env.example` only
- Small, meaningful commits per phase

---

## 18. Validation, limits, abuse protection & API conventions (mandatory)

### 18.1 Input validation — everywhere
- Every request body, query string and path param is validated with **Zod schemas from `packages/contracts`**; the
  same schemas drive the web forms (inline errors) — but **the server is the source of truth**.
- Schemas are `.strict()` (unknown fields rejected), strings are trimmed, empty strings become missing, numbers are
  range-checked, enums are closed lists, IDs must be UUIDs, dates must be ISO-8601 UTC.
- Validation failure → **422** with `{error:{code:"VALIDATION_FAILED", message, details:[{field, message}]}}`;
  the UI shows the plain message next to the field and keeps everything the user typed.
- Uniqueness and business rules (duplicate IMO, last admin, rule in use, exactly one main internet) → **409** with a
  plain message ("This IMO number is already used by MV Ocean Pearl.").
- Output is never trusted either: React escapes text (no `dangerouslySetInnerHTML`); emails HTML-escape every value.

### 18.2 Field limits and caps
| Where | Field / thing | Rule |
|---|---|---|
| Vessel | name | 2–80 chars, letters/digits/space/`.-'` |
| Vessel | IMO number | exactly 7 digits **with valid IMO check digit**; unique (seed generates valid ones) |
| Vessel | flag, home port | 2–60 chars |
| Vessel | internet connections | 1–3 per vessel, exactly one main |
| Vessel | missed updates override | 2–20 |
| Vessels | total active vessels | max 1,000 (config) |
| Internet | update interval | one of 30 / 60 / 120 s |
| Quality rule | name | 3–60 chars, unique; max 30 rules |
| Quality rule | limits | latency 1–10,000 ms · packet loss 0.1–100 % · speeds 0.01–10,000 Mbps; at least one check on |
| Quality rule | must last / back to normal | 30–1,800 s |
| Alert rule | name | 3–60 chars, unique; **max 50 rules** |
| Alert rule | recipients | **1–2 per rule**, valid email (≤ 254 chars), no duplicates; if `EMAIL_DOMAIN_CHECK_ENABLED=true`, domain must be in `ALLOWED_EMAIL_DOMAINS` |
| Alert rule | chosen ships / ship types | max 200 ships / all types |
| Alert rule | wait, reminders | closed lists (0/5/15/30 min · off/30/60/240 min); reminders never more often than 30 min |
| Alert | notes | **max 10 notes per person per alert, 50 per alert**; 1–1,000 chars; plain text only |
| Users | count / name / email | max 200 users · name 2–80 · unique valid email (domain check only when the flag is on) |
| Users | password | 10–128 chars; bcrypt cost 12; never logged or returned |
| Search / filter | text | max 100 chars |
| History | custom range | inside last 30 days, 15 min – 30 days long, `from` < `to` ≤ now |
| Ingestion | batch | max 500 reports per request, body ≤ 1 MB, `recordedAt` ≤ now + 60 s and ≥ now − 24 h |
| Any request | body size | ≤ 100 KB (ingest: 1 MB) |

Limits live in `packages/contracts/limits.ts` (one place) and are shown in the UI where helpful
("2 of 2 email addresses", "Notes: 4 of 10").

### 18.3 Rate limits (per endpoint group)
| Group | Limit | Key |
|---|---|---|
| Reads (GET) | 120 / min | user |
| Writes (POST/PATCH/DELETE) | 30 / min | user |
| Notes | 10 / min | user |
| Test email | 5 / hour per rule, 20 / hour per admin | rule / user |
| Sign-in | 10 failed attempts / 15 min per account; 60 attempts / min per address (flood guard) | account / address |
| Password change | 10 / min | user |
| Ingestion | 600 requests / min; readings of one connection at least 0.5 s apart | ingest key / connection |
| Live updates (SSE) | max 3 open connections | user |
Exceeded → **429** with `Retry-After`; UI toast "Too many requests — please wait a moment and try again."
(In-memory limiter for one API instance; Redis-backed limiter listed as future work for multiple instances.)

### 18.4 Email spam protection
- One alert per vessel problem (dedupe) + "must last" / "back to normal" windows stop flapping alerts.
- Each alert rule emails a recipient **at most once per alert opening**, plus reminders (≥ 30 min apart, only while
  nobody is on it) and one "problem is over" email (only if the opening email was actually sent).
- **Per-address cap: max 20 emails per hour.** Above that, further emails to that address are marked
  "Not needed (too many emails)" and one notice is sent: "You're getting a lot of alerts — open the Alerts page for
  the full list." **Global cap: 500 emails per hour** (config); above it, emails wait for the next hour.
- Duplicate recipients across rules for the same alert are merged (one email per address per alert event).
- Turning a rule off / deleting it cancels its waiting emails (see §9).
- Test emails are rate-limited (above) and only go to the rule's own recipients.

### 18.5 Phishing and email safety
- **Domain check (server flag):** when `EMAIL_DOMAIN_CHECK_ENABLED=true`, emails only go to `ALLOWED_EMAIL_DOMAINS`, so rules
  can't be used to email outsiders. It is **off for the demo** (any valid address works) and recommended on in production;
  the README says so. Checked when saving a rule and again just before sending.
- Fixed sender (`EMAIL_FROM`), consistent subject format (`[CRITICAL] MV Ocean Pearl is Offline`), plain-text +
  simple HTML, **no attachments, no images from external hosts, no scripts**.
- Links point **only** to `APP_BASE_URL` (validated absolute https URL in production): "Open this alert" →
  `/alerts/:id`, "View vessel" → `/vessels/:id`. **Links never contain tokens or passwords**; the app always asks
  the user to sign in, then returns them to the alert.
- User-entered text (notes, rule names) is **not** put into emails, except escaped vessel names from the database.
- README notes SPF/DKIM/DMARC for the sending domain in production.

### 18.6 General security
- Auth cookie: `HttpOnly`, `Secure` (prod), `SameSite=Strict`, 8-hour expiry; CSRF protected by SameSite + Origin check
  on writes. CORS limited to `APP_BASE_URL`.
- RBAC checked in the service layer for every endpoint (not just hidden buttons); 403 with a plain message.
- Security headers (`@fastify/helmet`): CSP, X-Content-Type-Options, frame-ancestors none, Referrer-Policy.
- SQL only through Kysely parameters; no string-built SQL.
- Ingest key compared in constant time; secrets only from env; no stack traces or SQL in error responses.
- Every request gets an `X-Request-Id`, logged with user id (never passwords/cookies).
- `created_by` / `updated_by` on vessels, rules and settings; admin changes visible in logs (full audit log = future work).

### 18.7 Pagination — every table, every list endpoint
- **Every endpoint that returns a list is paginated**: `?page=1&pageSize=25` (default 25, max 100), plus
  whitelisted `sort` (e.g. `sort=-openedAt`). Response shape:
  `{ data: [...], page: { page, pageSize, totalItems, totalPages } }`.
- **Every table in the UI is paginated** with the shared `Pagination` component and "Showing 1–25 of 50":
  Vessels, Alerts (Open and Closed), a vessel's Alerts tab, Email History, Users, Alert Rules list, Quality Rules list.
- Shorter lists use "Show more" (same paged API): alert notes (latest 20 first), alert timeline, History
  "What happened" (20 at a time), Test Data "problems running now".
- The dashboard fleet table shows the first 10 rows ("Problems first") with "View all" to the paginated Vessels page.
- Page, page size, sort and filters are kept in the URL.

### 18.8 REST conventions
- Base path `/api/v1`; plural, kebab-case nouns (`/alert-rules`, `/vessels/:id/history`); JSON in camelCase;
  timestamps ISO-8601 UTC.
- Verbs: `GET` read · `POST` create (→ **201** + `Location` header) · `PATCH` partial update · `DELETE` remove (→ **204**).
  State changes that aren't plain field edits are sub-resource actions: `POST /alerts/:id/acknowledge`,
  `POST /vessels/:id/retire`, `POST /alert-rules/:id/test`.
- Status codes: 200, 201, 204, 304 (ETag), 400 (malformed), 401, 403, 404, 409, 422, 429, 500, 503.
- One error shape everywhere: `{ error: { code, message, details? } }` with plain-English `message`.
- Filtering/sorting via query params only; no verbs in URLs except the actions above; idempotent `PATCH`/`DELETE`.
- OpenAPI spec generated from the Zod schemas (`/api/v1/docs`) — handy for reviewers.

---

## 19. Low-level design, design patterns & code style (mandatory)

### 19.1 Code style rules — readability first
The code must read like plain English. Someone new should understand a function from its name and body without
asking. Follow **KISS** (simplest thing that works), **YAGNI** (nothing "for later") and **SOLID**. Never trade
readability for cleverness or premature optimisation.

**Naming**
- Functions are verbs that say exactly what they do: `findOpenAlertForVessel`, `markLinkOffline`,
  `calculateHadInternetPercent`, `sendAlertEmail`, `cancelWaitingEmailsForRule`. No `handle`, `process`, `doStuff`,
  `util`, `manager`, `helper` without a clear noun.
- Booleans read as questions: `isOffline`, `hasBackupInternet`, `canAcknowledge`, `shouldSendReminder`.
- No abbreviations (`vessel` not `vsl`, `alertRule` not `ar`); units in names where it helps: `waitMinutes`,
  `intervalSeconds`, `latencyMs`.
- Same word for the same thing everywhere (match the glossary; UI copy uses the plain words from §12).

**Functions and files**
- Small functions doing one thing (aim ≤ 30 lines; lint warns at 40); one level of abstraction per function.
- Early returns instead of nested `if`s; no nested ternaries; no clever one-liners.
- No magic numbers — use named constants from `packages/contracts/limits.ts` / config.
- Comments explain **why**, not what. Every exported core function has a one-line doc comment.
- Prefer plain functions and plain objects; use a class only when it holds state or implements an interface.
- Strict TypeScript, no `any`; types from `packages/contracts`.
- Lint: ESLint (`complexity` ≤ 10, `max-lines-per-function` 40, `no-explicit-any`, `max-depth` 3) + Prettier.

**SOLID, concretely in this app**
- **S**ingle responsibility: routes = HTTP only, services = rules, repos = SQL only; one job = one task.
- **O**pen/closed: new email channel = new `NotificationChannel` implementation; new reaction to a status change =
  new event handler. Existing code is not edited for these.
- **L**iskov: any `NotificationChannel` (email, fake in tests) is interchangeable.
- **I**nterface segregation: small interfaces (`Clock`, `NotificationChannel`, `AlertRepo`) instead of one big
  "DataService".
- **D**ependency inversion: services receive their dependencies (repo, clock, events, channel) through simple
  factory functions — no DI framework.

**The pattern rule:** add a design pattern **only** when it removes a real problem (duplication, hard-to-test code,
tangled responsibilities, unreliable side effects). If a plain function solves it, use a plain function.

### 19.2 Patterns to use (and why)
| # | Pattern (kept light) | Where | Problem it solves |
|---|---|---|---|
| 1 | Pure functions ("functional core, imperative shell") | `packages/core`: `evaluateLink`, `aggregateVessel`, `alertTypeFor` | Riskiest logic testable without DB or time |
| 2 | State machine (transition map) | Alert lifecycle: Open → Someone on it → Closed | One place decides allowed transitions |
| 3 | Resolver functions | `resolveQualityRule(link)`, `resolveMissedUpdates(vessel)` return `{ value, source }` | "Most specific wins" logic written once; UI shows the source |
| 4 | Specification (small predicates) | `ruleMatchesAlert` = `isEnabled` && `eventMatches` && `shipMatches` | Readable, individually testable matching |
| 5 | Transactional outbox | Alert + email rows saved in one transaction; `email-sender` job delivers | Mail outages never block or lose alerts |
| 6 | Domain events (Observer) | `vesselStatusChanged`, `alertOpened`, `alertClosed` → handlers | Status checker doesn't also do emails, live updates, timelines |
| 7 | Job wrapper (higher-order function) | `runJob(name, everyMs, task)` | Lock, error handling, logging written once for all jobs |
| 8 | Retry with exponential backoff | `retry(task, { attempts, baseDelayMs })` | Email sender and simulator share one retry policy |
| 9 | Repository per feature | `vessels.repo.ts`, `alerts.repo.ts` (no generic base class) | SQL separate from rules; transactions passed in |
| 10 | Dependency injection via factories | `createAlertService({ alertRepo, clock, events })` | Fakes in tests; **injectable `Clock`** to test waits/windows instantly |
| 11 | Strategy | `NotificationChannel` (`EmailChannel`, `FakeChannel` in tests) | New channels without touching alert logic |
| 12 | Typed domain errors + one mapper | `NotFoundError`, `ConflictError`, `ForbiddenError`, `LimitReachedError` | Consistent error responses, no status codes in services |
| 13 | Test data builders (tests only) | `aVessel().withMainInternet('LEO').withBackupInternet('GEO').build()` | Short, readable tests |
| 14 | Facade (frontend data hooks) | `useVessels(filters)`, `useAcknowledgeAlert()` | Components never deal with HTTP/URLs |
| 15 | Observer hook | `useLiveUpdates()` (SSE + fallback to refresh) | Live/refresh logic in one place; drives the top-bar indicator |
| 16 | Shared paging | `usePagedQuery()` + `<Pagination/>` | All tables page the same way |
| 17 | Page vs. display components | Pages fetch and act; `StatusPill`, `AlertRow`, `RulesBlock` only render | Reusable, simple components |

**Not used on purpose (KISS):** CQRS/event sourcing, microservices, message brokers, DI container frameworks, generic
repository base classes, abstract factories, class hierarchies for statuses/alert types, provider adapters
(future work — only the simulator exists today).

### 19.3 Skeletons (shape only — keep names this readable)
```ts
// packages/core/status.ts
export function evaluateLink(input: LinkEvaluationInput): LinkEvaluation { /* pure */ }
export function aggregateVessel(links: LinkWithStatus[]): VesselStatus { /* pure */ }
export function alertTypeFor(vessel: VesselStatus): AlertType | null { /* pure */ }

// packages/core/alertLifecycle.ts
const allowedTransitions = {
  OPEN: { ACKNOWLEDGE: 'ACKNOWLEDGED', RESOLVE: 'RESOLVED' },
  ACKNOWLEDGED: { RESOLVE: 'RESOLVED' },
  RESOLVED: {},
} as const;
export function nextAlertState(current: AlertState, event: AlertEvent): AlertState { /* throws if not allowed */ }

// packages/core/effectiveSettings.ts
export function resolveMissedUpdates(vessel: Vessel, settings: Settings): Resolved<number> {
  if (vessel.missedUpdatesOverride) return { value: vessel.missedUpdatesOverride, source: 'set for this ship only' };
  return { value: settings.missedUpdatesDefault, source: 'same for all ships' };
}

// packages/core/alertRuleMatching.ts
export function ruleMatchesAlert(rule: AlertRule, alert: Alert, vessel: Vessel): boolean {
  return isEnabled(rule) && eventMatches(rule, alert) && shipMatches(rule, vessel);
}

// apps/worker/src/shared/runJob.ts
export function runJob(name: string, everyMs: number, task: () => Promise<void>): void { /* lock + try/catch + log */ }

// apps/worker/src/shared/notificationChannel.ts
export interface NotificationChannel { send(message: OutgoingMessage): Promise<void>; }

// apps/api/src/features/alerts/alerts.service.ts
export function createAlertsService(deps: { alertsRepo: AlertsRepo; clock: Clock; events: DomainEvents }) {
  return {
    acknowledgeAlert(alertId: string, user: User) { /* nextAlertState + save + publish */ },
    addNoteToAlert(alertId: string, user: User, text: string) { /* checks note limits */ },
  };
}

// shared
export interface Clock { now(): Date; }
```

### 19.4 Review checklist (Claude Code checks before finishing each phase)
- Can each function be understood from its name alone? Would a new teammate understand it in one read?
- Any function > 30 lines, nesting > 3, or duplicated logic? Split or extract.
- Any business rule in a route or SQL file? Move it to the service / core.
- Any pattern added "just in case"? Remove it.
- Tests cover the core functions, limits and permissions for the feature.
