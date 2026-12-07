# FleetWatch — Centralised Vessel Connectivity Monitoring

A web dashboard that lets a shore-side operations team monitor the internet connectivity of a fleet of ships in one place:
which ships are **Online**, **Degraded** (connected, but slow or unstable) or **Offline**, their network metrics
(latency, download/upload speed, packet loss), open alerts, who is handling them, and 30 days of history per ship.
Provider integrations are not required, so a **simulator** generates realistic connectivity data, and the database is
pre-filled with 30 days of history containing realistic incidents.

---

## 1. Run it locally

**Requirements:** Docker Desktop (or Docker Engine + Compose v2). Nothing else — no Node or Postgres on your machine.

```bash
git clone <this repo> fleetwatch && cd fleetwatch
sh scripts/create-env.sh      # creates .env with fresh random secrets (never overwrites an existing one)
docker compose up --build
```

Nothing secret ships with the code. `scripts/create-env.sh` copies `.env.example` to `.env` (readable by you only)
and fills each security value with a random one. To do it by hand instead, `cp .env.example .env` and fill in:

| Value | What it is |
|---|---|
| `JWT_SECRET`, `INGEST_API_KEY` | signs sign-in sessions / lets the simulator send readings (32+ random characters each) |
| `POSTGRES_PASSWORD` | database owner, used only by the migrate step to change the schema (32+) |
| `APP_DB_PASSWORD` | the limited `fleetwatch_app` database user the API and worker sign in as (32+) |
| `SMTP_PASSWORD` | the worker signs in to the mail server with it (locally Mailpit is set up with the same value) |
| `MAILPIT_UI_PASSWORD` | protects the Mailpit inbox page (user `admin`) |
| `DEMO_USER_PASSWORD` | password of the demo logins below (12+ characters) |

Compose refuses to start until they are set. The API, the simulator and the migrate step also refuse values shorter
than required, or published examples such as `change-me` or `vessel`, with a message naming the value.

The first start takes 2–4 minutes (image builds + ~20 s to create 30 days of demo history). When you see
`FleetWatch API listening` and `FleetWatch simulator starting`, open:

| What | URL |
|---|---|
| **The app** | http://localhost:8080 |
| **Emails sent by alerts** (Mailpit inbox; user `admin`, password `MAILPIT_UI_PASSWORD` from `.env`) | http://localhost:8025 |
| API health | http://localhost:8080/api/v1/... (via nginx), `docker compose exec api wget -qO- localhost:3000/readyz` |

**Demo logins** (password: the `DEMO_USER_PASSWORD` you set in `.env`, for all of them). Each person can change their
own password from the user menu (top right → Change password), and an admin can set a new temporary password for
anyone on the Users page.

| Email | Role | Can |
|---|---|---|
| `admin@demo.com` | Admin | everything: vessels, quality rules, alert rules, users, settings, email history, test data |
| `operator@demo.com` | Operator | view everything, say "I'm on it" on alerts, add notes |
| `viewer@demo.com` | Viewer | view only |

`.env` also holds the other settings (ports, timings, email). Everything except the security values has a
working default.

**Started FleetWatch before these security values existed?** The database volume still has the old built-in
password. Either start fresh with `docker compose down -v` (deletes the demo data; it is re-created on the next
start), or keep the data by setting the new password first:
`docker compose exec postgres psql -U vessel -d vessel -c "ALTER USER vessel PASSWORD '<POSTGRES_PASSWORD from .env>'"`.
Everyone signs in again after the update. When you keep the data, the demo users also keep their old password
(`DEMO_USER_PASSWORD` is only used when the database is first filled): sign in as admin, change it from the user menu
(Change password), then use **Set new password** on the Users page for the others.

### Useful commands

```bash
docker compose up -d --build          # start in the background
docker compose logs -f worker         # watch statuses change / emails being sent
docker compose down                   # stop (data is kept in a volume)
docker compose down -v                # stop and delete all data → next start re-seeds 30 days of history
docker compose --profile test run --rm test   # run the full test suite inside Docker (unit + integration)
```

**Turn on live updates (instant, via Server-Sent Events):** set `REALTIME_ENABLED=true` in `.env`, then
`docker compose up -d api`. The top-bar indicator changes from "Updating every 30s" to "Live". If the live connection
drops, pages fall back to refreshing every 30 seconds by themselves.

**Ports already in use?** Change `WEB_PORT`, `MAILPIT_PORT` or `POSTGRES_PORT` in `.env`. Postgres and the Mailpit
inbox listen on this computer only (`127.0.0.1`); only the web app is reachable from other machines.

### A 3-minute tour

1. Sign in as **admin** → Dashboard: counts, active alerts, the fleet table ("Filter this table"), top-bar "Go to vessel" (press `/`).
2. Open a vessel → **Overview** (each internet's numbers, "Why is it Degraded?", "Rules used for this ship") →
   **History** (Last 24 hours / 7 days / 30 days / Custom; chart tabs; "What happened").
3. **Admin › Test Data** → pick a vessel → **Cut the main internet**. Within ~2 minutes it shows *Degraded · Using backup*,
   a "Switched to backup" alert opens and the matching alert-rule email lands in Mailpit. Press **Undo** → it recovers and
   the alert closes ("problem is over" email for rules that ask for it).
4. Sign in as **operator** → Alerts → open an alert → **I'm on it** + add a note. Sign in as **viewer** → everything is read-only.

### Running without Docker (development)

```bash
npm install
[ -e .env ] || sh scripts/create-env.sh; set -a; . ./.env; set +a     # load the secrets into this shell
docker run -d --name fw-db -e POSTGRES_USER=vessel -e POSTGRES_PASSWORD="$POSTGRES_PASSWORD" -e POSTGRES_DB=vessel \
  -p 127.0.0.1:5433:5432 postgres:16-alpine
docker run -d --name fw-mail -e MP_UI_AUTH="admin:$MAILPIT_UI_PASSWORD" -e MP_SMTP_AUTH="fleetwatch:$SMTP_PASSWORD" \
  -e MP_SMTP_AUTH_ALLOW_INSECURE=true -p 127.0.0.1:8025:8025 -p 127.0.0.1:1025:1025 axllent/mailpit:v1.20
export SMTP_HOST=localhost EXTRA_ALLOWED_ORIGINS=http://localhost:5173   # let the Vite dev server send changes
DATABASE_URL=postgres://vessel@localhost:5433/vessel PGPASSWORD="$POSTGRES_PASSWORD" npm run db:reset   # as the owner
export DATABASE_URL=postgres://fleetwatch_app@localhost:5433/vessel PGPASSWORD="$APP_DB_PASSWORD"      # app user
npm run dev:api           # :3000
npm run dev:worker
SIM_API_URL=http://localhost:3000/api/v1 npm run dev:simulator
npm run dev:web           # http://localhost:5173 (proxies /api to :3000)
```

---

## 2. Requirements coverage

| # | Requirement | Where |
|---|---|---|
| 1 | Vessel master — details, provider, technology | Vessels list, Add/Edit vessel (1–3 internet connections per ship: provider, internet type, main/backup, update interval, quality rule), Retire vessel (soft delete) |
| 2 | Dashboard — total, Online, Offline, Degraded | Dashboard status cards (click → filtered Vessels list), "N using backup", fleet connected time (24h) |
| 3 | Network metrics — latency, download/upload, packet loss | Fleet table, Vessels list (values that break the ship's rule are red), vessel Overview cards |
| 4 | Alerts — offline vessels and degraded connectivity | Alerts page (Open / Closed, type chips), drawer with timeline, notes, "I'm on it"; Alert Rules (who is emailed, when); Mailpit |
| 5 | Connectivity history — trends and availability | Vessel › History: Had internet %, Good internet %, times switched to backup, status-over-time bar, latency/speed/packet-loss chart with limit lines, "What happened" list; presets + custom range (30 days kept) |
| 6 | Backend — REST APIs + relational DB | Express + PostgreSQL 16, `/api/v1/...` (see §8), migrations, partitioned readings table |
| 7 | Frontend — responsive, search & filtering | React + Vite + Tailwind; "Go to vessel" typeahead + "Filter this table"; filters kept in the URL; phone layout (menu drawer, tables → cards) |
| 8 | Data simulation | `apps/simulator` (realistic per-technology numbers, random spikes/slowdowns/outages, "cause a problem on purpose" from the UI) + 30-day backfill with stories |
| Bonus | Docker, real-time updates | `docker compose up`; optional SSE live updates with automatic fallback to polling |

---

## 3. Architecture

```mermaid
flowchart LR
  subgraph Ships["Ships (simulated)"]
    SIM["Simulator<br/>apps/simulator"]
  end
  subgraph Server["Docker Compose"]
    NGINX["nginx<br/>web app + /api proxy"]
    API["API (Express)<br/>apps/api"]
    WORKER["Worker<br/>apps/worker"]
    PG[("PostgreSQL 16")]
    MAIL["Mailpit<br/>(SMTP + inbox UI)"]
  end
  USER["Browser<br/>React app"] -->|HTTPS| NGINX
  NGINX -->|/api/v1| API
  SIM -->|POST /ingest/metrics<br/>X-Ingest-Key| API
  API -->|readings, last seen| PG
  WORKER -->|every 30 s: evaluate status,<br/>open/close alerts, queue emails| PG
  WORKER -->|SMTP| MAIL
  PG -.->|LISTEN/NOTIFY| API
  API -.->|SSE live updates<br/>optional| USER
```

| Component | Responsibility |
|---|---|
| **Simulator** (`apps/simulator`) | Pretends to be the ships: each internet link sends an update every 30 s / 1 min / 2 min with realistic numbers for its technology. Random spikes, 3–10 min slowdowns, 2–20 min main-internet outages, rare full outages. Applies "cause a problem on purpose" scenarios from the Test Data page. Retries with backoff when the API is down. |
| **API** (`apps/api`) | REST API. Ingestion only *stores* readings (idempotent, validated) and moves "last seen" forward — it never decides status, so ingestion stays fast. Auth (JWT in httpOnly cookie, backed by a server-side session that sign-out ends), RBAC, validation (shared Zod schemas), rate limits, pagination. Optional SSE stream fed by Postgres `LISTEN/NOTIFY`. |
| **Worker** (`apps/worker`) | Background jobs, each under a Postgres advisory lock (safe with several workers): **status evaluator** (30 s), **email sender** (10 s, outbox with retries), **reminders** (60 s), **uptime** (5 min), **partitions** (hourly), **retention** (6 h). |
| **PostgreSQL** | Source of truth. Raw readings in a table partitioned by day (30 days kept by dropping old partitions). Small "current state" tables (`link_status`, `vessel_status`) that the dashboard reads. |
| **Web** (`apps/web`) | React 18 + Vite + TanStack Query + Tailwind + Recharts, served by nginx. |
| **Shared packages** | `packages/contracts` — Zod schemas, DTO types, limits, enums, permissions (one source of truth for API and UI). `packages/core` — pure, unit-tested domain logic (status engine, aggregation, alert lifecycle, rule matching, history maths, email content). `packages/db` — migrations, seed, 30-day backfill. |

### Data flow: ingest → evaluate → alert → notify → UI

1. **Ingest** — `POST /api/v1/ingest/metrics` (≤ 500 reports, ≤ 1 MB). Each report is validated on its own; bad ones are
   returned in `rejected` without failing the batch. `INSERT … ON CONFLICT (link_id, recorded_at) DO NOTHING` makes
   retries safe. `link_status.last_seen_at` only moves forward (late data is stored but never becomes "latest").
2. **Evaluate** (worker, every 30 s) — for every active link: load its recent readings, resolve its quality rule
   ("most specific wins": assigned to the link → standard for its internet type) and missed-updates limit (ship override →
   global setting), run the pure `evaluateLink()`; then `aggregateVessel()` per ship.
3. **Alert** — for each ship whose state changed, **one transaction** saves the new state, a `status_changes` row, closes
   the old alert / opens the new one (`alert_events`), and inserts email rows into the `notifications` **outbox**.
   Then `NOTIFY vessel_status_changed / alert_changed`.
4. **Notify** — the email sender picks due rows (`FOR UPDATE SKIP LOCKED`), applies caps and the domain check, sends via
   the `NotificationChannel` (email/SMTP today), retries after 1, 2, 4, 8 min and gives up after 5 tries.
5. **UI** — pages poll every 30 s (TanStack Query, previous data kept on screen). With live updates on, the API forwards
   `NOTIFY` events over SSE and the browser refreshes the affected data immediately.

---

## 4. Tech stack

| Layer | Choice |
|---|---|
| Backend | **Node 20, JavaScript (ES modules), Express 4** |
| Validation | **Zod** (shared package) |
| Database | **PostgreSQL 16** with raw, parameterised SQL via **`pg`** |
| Migrations | Plain SQL files + a tiny runner (`packages/db/src/migrate.js`) |
| Frontend | **React 18 + Vite (JavaScript)**, **TanStack Query**, React Router, **Tailwind**, **Recharts**, date-fns |
| Auth | Email + password (bcrypt cost 12), **JWT (HS256) in an httpOnly, SameSite=Strict cookie** (8 h), tied to a row in `user_sessions`: signing out ends that session; a password change, an admin password reset or disabling a user ends that user's other sessions |
| Email | **nodemailer → Mailpit** locally (worker signs in; TLS settings ready for a real provider) |
| Tests | **Vitest** + supertest |
| Infra | **Docker Compose** + nginx |


---

## 5. Status rules (how a ship's status is decided)

**Per internet link** (`packages/core/src/status.js`, 100 % unit-tested):

1. **Offline = missed updates**, not fixed minutes. A link is OFFLINE when `now − last update > interval × missed updates`.
   Missed updates = the ship's own setting if set, else the global setting (default **4**) → a 30-second link is offline
   after 2 min, a 2-minute link after 8 min.
2. **Degraded** uses the link's **quality rule** (per internet type, editable by admins; a link can be given a different one):

   | Quality rule (standard for) | Latency > | Packet loss > | Download < | Upload < |
   |---|---|---|---|---|
   | Fast internet: standard (Starlink, OneWeb) | 150 ms | 2 % | 10 Mbps | 2 Mbps |
   | Medium internet: standard (VSAT) | 1000 ms | 3 % | 2 Mbps | 0.5 Mbps |
   | Slow internet: standard (Inmarsat, Iridium) | 1500 ms | 5 % | 0.1 Mbps | 0.05 Mbps |
   | Fast internet: small plan (assign per ship) | 200 ms | 3 % | 2 Mbps | 0.5 Mbps |
   | Fast internet: high demand (assign per ship) | 120 ms | 1 % | 50 Mbps | 10 Mbps |

   Each check can be switched off; **ANY** (one failed check = poor) or **ALL** (every enabled check fails).
3. **Sustained + hysteresis (no flapping):** a link becomes DEGRADED only if *every* reading in the last
   `max(must-last time, 3 updates)` is poor, and returns to ONLINE only if every reading in
   `max(back-to-normal time, 3 updates)` is good. One 900 ms spike never changes the status.

**Per ship** (`aggregateVessel`): main internet Online → **Online** · main Degraded → **Degraded** · main down but a backup
works → **Degraded + "Using backup"** ("Switched to backup") · every link down → **Offline** · nothing reported yet → No data.

**Alerts:** one active alert per ship (DB-enforced), type follows the ship's condition: Offline (Critical),
Switched to backup (Warning), Degraded (Warning). When the condition changes the old alert closes and a new one opens; when
the ship is back to normal the alert closes by itself. Lifecycle `OPEN → ACKNOWLEDGED ("I'm on it") → RESOLVED` is a
small state machine (`packages/core/src/alertLifecycle.js`).

**Alert rules** decide **who is emailed and when** (alerts are always shown in the app regardless): which problems,
which ships (all / ship types / picked ships), how long to wait (0/5/15/30 min — fixed sooner = no email, row shows
"Not needed"), who (1–2 addresses), reminders (off / 30 min / 1 h / 4 h until someone says "I'm on it"), and optionally a
"problem is over" email (only to people who got the first one). Taking an address off a rule stops all further emails to it
for that rule: its waiting emails are cancelled, and it gets no more reminders or "problem is over" emails.

---

## 6. Assumptions

- Thresholds are per **internet type** (technology), not per ship; a quality rule is chosen **per link** (a ship's links have different technologies).
- Offline is based on **missed heartbeats** relative to each link's own update interval.
- History: raw readings are kept **30 days** (daily partitions; the oldest is dropped). History charts group raw readings on the fly — no summary tables. Alerts and status changes are kept 90 days, emails 30 days.
- Vessels are **retired** (soft delete), never hard-deleted; IMO numbers stay unique; retired ships are excluded from monitoring and counts.
- **Polling every 30 s is the default**; live updates (SSE) are an opt-in server setting with automatic fallback.
- Times are stored in UTC and shown in the viewer's local time (hover shows UTC).
- IMO numbers are validated with the real IMO check digit; the seed generates valid ones.
- Email domain check is **off for the demo** (any valid address); turn on `EMAIL_DOMAIN_CHECK_ENABLED` in production.
- A brand-new link is "No data yet" until its first update; it becomes Offline once it has been silent longer than its offline limit.

---

## 7. Data model (PostgreSQL)

| Table | Purpose |
|---|---|
| `users` | name, email (unique), bcrypt hash, role `ADMIN/OPERATOR/VIEWER`, active flag |
| `user_sessions` | one row per sign-in (its id is the JWT `jti`), with an expiry; deleted on sign-out, password change or reset, and when a user is disabled; expired rows are removed by the daily maintenance job |
| `vessels` | name, IMO (unique, check digit), type, flag, home port, missed-updates override, `decommissioned_at` |
| `links` | provider, technology, role `PRIMARY/BACKUP`, update interval (30/60/120 s), optional quality rule; partial unique index = one active main per ship |
| `health_profiles` | quality rules: 4 optional limits, ANY/ALL, must-last / back-to-normal seconds, `default_for_technology` (unique) |
| `settings` | key/value JSON: missed updates default, refresh interval, simulator state, worker heartbeat |
| `metrics_raw` | **partitioned by day** on `recorded_at`; PK `(link_id, recorded_at)` (idempotent ingest) |
| `link_status`, `vessel_status` | current state the dashboard reads (status, cause, using backup, latest numbers, breaches, 24h uptime) |
| `status_changes` | every ship/link status change (history bar, availability %, "What happened") |
| `alerts`, `alert_events`, `alert_notes` | alerts (one active per ship), their timeline, notes |
| `alert_rules` | who is emailed and when |
| `notifications` | **outbox**: one row = one email to one person; status `PENDING/SENT/RETRYING/FAILED/CANCELLED`, attempts, next try |
| `sim_scenarios` | "problems caused on purpose" for the simulator |

Indexes cover the hot paths: `(link_id, recorded_at)`, `(vessel_id, state)`, `(subject_id, changed_at)`, `(status, next_attempt_at)`.

---

## 8. API overview (`/api/v1`, JSON, camelCase, ISO-8601 UTC)

| Area | Endpoints |
|---|---|
| Auth | `POST /auth/login` · `POST /auth/logout` · `GET/PATCH /auth/me` · `POST /auth/me/password` |
| Dashboard | `GET /dashboard/summary` |
| Vessels | `GET /vessels?search=&status=&onBackup=&provider=&technology=&type=&includeDecommissioned=&sort=&page=&pageSize=` · `GET /vessels/suggest?q=` · `GET /vessels/:id` · `POST /vessels` · `PATCH /vessels/:id` (incl. its internet links) · `POST /vessels/:id/retire` |
| History | `GET /vessels/:id/metrics?from=&to=&linkId=` (grouped with `date_bin`: ≤6 h → 30 s, ≤1 d → 1 min, ≤7 d → 15 min, ≤30 d → 1 h; avg + max/min) · `GET /vessels/:id/history?from=&to=` |
| Alerts | `GET /alerts?state=open\|closed&type=&vesselId=&page=` · `GET /alerts/counts` · `GET /alerts/:id` · `POST /alerts/:id/acknowledge` · `POST /alerts/:id/notes` |
| Alert rules | `GET /alert-rules` · `POST` · `PATCH /:id` · `DELETE /:id` · `POST /:id/test` |
| Admin | `GET/POST /quality-rules`, `PATCH/DELETE /quality-rules/:id` · `GET/POST /users`, `PATCH /users/:id`, `POST /users/:id/password` · `GET/PATCH /settings` · `GET /system/info` · `GET /email-history`, `GET /email-history/stats`, `POST /email-history/:id/retry` · `GET /test-data`, `POST /test-data/start\|stop`, `PATCH /test-data/speed`, `GET/POST /test-data/problems`, `DELETE /test-data/problems/:id` |
| Ingestion (`X-Ingest-Key`) | `POST /ingest/metrics` · `GET /ingest/links` · `GET /ingest/scenarios` |
| Live updates | `GET /events` (SSE; 404 unless `REALTIME_ENABLED=true`) |
| Health | `GET /healthz` · `GET /readyz` |

Conventions: every list is paginated (`?page=&pageSize=`, max 100) and returns `{ data, page: { page, pageSize, totalItems, totalPages } }`;
`POST` creates → `201` + `Location`; `DELETE` → `204`; one error shape `{ error: { code, message, details? } }` with a
plain-English message; `422` validation (per-field details), `409` business rules (duplicate IMO, last admin, rule in use),
`403` role, `429` rate limit (+ `Retry-After`). Lists support `ETag` / `304`.

---

## 9. Capacity estimate

Target: ~500 vessels × 2 links = 1,000 links, worst case one update every 30 s.

- **Writes:** 1,000 / 30 s ≈ **33 readings/s** (batched by the sender; ~1–2 INSERT statements/s).
- **Reads:** ~50 users × 3 queries / 30 s ≈ **5 req/s** — the dashboard reads the small `vessel_status`/`link_status` tables, not raw readings.
- **Storage:** 33/s × 86,400 ≈ 2.9 M rows/day × ~100 B (row + PK index) ≈ **0.3 GB/day → ~8.6 GB for 30 days**; ~20–25 GB disk with headroom.
- **Evaluator:** reads the last ~12 min of readings for 1,000 links (~24 k rows) every 30 s — milliseconds on one partition.
- Retention is `DROP TABLE` on a whole day partition — no slow `DELETE`, no bloat.
- The demo runs ~50 vessels / 96 links (~190 readings/min).

---

## 10. Trade-offs & future work

- **Longer history** (> 30 days) needs 5-min / hourly summary tables (or TimescaleDB continuous aggregates).
- **Real provider integrations** (Starlink, VSAT NMS APIs) would post to the same ingest endpoint.
- **More channels** (Slack, Teams, SMS) = new `NotificationChannel` implementations; alert rules already have a `channel` column.
- **Several API instances**: rate limits and SSE fan-out are in-memory per instance → move to Redis.
- Drag-to-zoom on charts, maintenance windows (mute alerts), map/GPS view, full audit log, SSO, multi-tenancy, OpenAPI document.
- Reminders could show their next due time in the Alerts table ("reminder 11:01").

---

## 11. Security: what is in place, and what changes in production

This is a demo that runs on one machine, so a few production services are stood in for. Each stand-in is set up the
way the real service would be, so moving to production is a configuration change, not a code change.

**In place now**

- **No built-in secrets.** Every secret comes from `.env` (`scripts/create-env.sh` generates them). Compose refuses to
  start without them, and the API, the simulator and the migrate step refuse short or published values at startup.
- **Sessions:** short-lived JWT in an httpOnly, SameSite=Strict cookie, backed by a server-side session row, so
  sign-out, a password change, an admin reset or disabling a user takes effect at once. Tokens and passwords are
  redacted from logs.
- **Sign-in limits:** failed sign-ins are counted per account (10 per 15 minutes), so guessing is slowed for that
  account without locking out colleagues who share an office network or VPN; a looser per-address limit
  (60 a minute) only stops floods. Unknown emails get the same answers, so they don't reveal who has an account.
- **Least-privilege database access:** the API and worker sign in as `fleetwatch_app`, which can read and write rows
  but cannot create, change or drop tables, create users or read the migration history. Only the migrate step uses
  the owner. The worker's daily partition jobs go through two owner-rights SQL functions that accept only the date
  ranges the app uses. Integration tests run as such a limited user too, so a missing permission fails a test.
- **Nothing extra exposed:** only the web app's port is published to the network. Postgres and the Mailpit inbox
  listen on `127.0.0.1`; the SMTP port is not published at all. The simulator gets only the ingest key and the API
  address, not database or session secrets.
- **Mail like a real mail server:** the Mailpit inbox page needs a password and the worker must sign in to send.
- **Ingest checks:** a constant-time key check, a per-request rate limit, readings only from the last 24 hours (and
  at most 60 s ahead), and at least 0.5 s between readings of one connection (the fastest real connection reports
  every 5 s), so one sender can't flood the history.

**What changes in production**

| Area | Demo | Production |
|---|---|---|
| Email | Mailpit catches every email; SMTP sign-in without TLS, allowed only because it stays on the private Docker network | A real provider (Amazon SES, SendGrid, Office 365): set `SMTP_HOST`, `SMTP_PORT=587`, `SMTP_USER`, `SMTP_PASSWORD` and `SMTP_REQUIRE_TLS=true` (or port 465 with `SMTP_SECURE=true`). No code change. Turn on `EMAIL_DOMAIN_CHECK_ENABLED` |
| Secrets | `.env` file, readable by its owner only | A secrets manager (AWS Secrets Manager, Vault) injecting the same variables; rotated on a schedule |
| Ingest | One shared `INGEST_API_KEY`, used only by the simulator; `/api/v1/ingest` is reachable through nginx like the rest of the API | Ingest on the internal network only: nginx refuses `/api/v1/ingest` from outside (`location /api/v1/ingest { return 404; }`) and senders reach the API directly or over a VPN. One key per vessel or device, stored hashed and bound to that vessel's links, so a leaked key can only report for its own ship and can be revoked alone |
| HTTPS | Plain HTTP on localhost | TLS at nginx or the load balancer; `APP_BASE_URL=https://…` turns on `Secure` cookies |
| Database | One Postgres container; the owner is the bootstrap superuser | Managed Postgres with TLS, backups and encryption at rest; a separate non-superuser schema owner for migrations |
| Rate limits | In memory in one API process | A shared store (Redis) so limits hold across several API instances; per-address limits also at the edge (WAF) |
| Monitoring | JSON logs to stdout | Central logging with alerts on repeated 401/429s, failed emails and worker errors |
