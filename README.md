# FleetWatch — Centralised Vessel Connectivity Monitoring

A web dashboard that lets a shore-side operations team monitor the internet connectivity of a fleet of ships in one place:
which ships are **Online**, **Degraded** (connected, but slow or unstable) or **Offline**, their network metrics
(latency, download/upload speed, packet loss), open alerts, who is handling them, and 30 days of history per ship.
Provider integrations are not required, so a **simulator** generates realistic connectivity data, and the database is
pre-filled with 30 days of history containing realistic incidents.

---

## 1. Run it locally (one command)

**Requirements:** Docker Desktop (or Docker Engine + Compose v2). Nothing else — no Node or Postgres on your machine.

```bash
git clone <this repo> fleetwatch && cd fleetwatch
docker compose up --build
```

The first start takes 2–4 minutes (image builds + ~20 s to create 30 days of demo history). When you see
`FleetWatch API listening` and `FleetWatch simulator starting`, open:

| What | URL |
|---|---|
| **The app** | http://localhost:8080 |
| **Emails sent by alerts** (Mailpit inbox) | http://localhost:8025 |
| API health | http://localhost:8080/api/v1/... (via nginx), `docker compose exec api wget -qO- localhost:3000/readyz` |

**Demo logins** (password `Passw0rd!` for all):

| Email | Role | Can |
|---|---|---|
| `admin@demo.com` | Admin | everything: vessels, quality rules, alert rules, users, settings, email history, test data |
| `operator@demo.com` | Operator | view everything, say "I'm on it" on alerts, add notes |
| `viewer@demo.com` | Viewer | view only |

Optional: `cp .env.example .env` to change settings (ports, secrets, timings). Compose works without a `.env` file —
the defaults are the same.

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

**Ports already in use?** Change `WEB_PORT`, `MAILPIT_PORT` or `POSTGRES_PORT` in `.env`.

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
docker run -d --name fw-db -e POSTGRES_USER=vessel -e POSTGRES_PASSWORD=vessel -e POSTGRES_DB=vessel -p 5433:5432 postgres:16-alpine
docker run -d --name fw-mail -p 8025:8025 -p 1025:1025 axllent/mailpit:v1.20
export DATABASE_URL=postgres://vessel:vessel@localhost:5433/vessel SMTP_HOST=localhost
export EXTRA_ALLOWED_ORIGINS=http://localhost:5173   # let the Vite dev server send changes
npm run db:reset          # drop, migrate, seed, 30-day backfill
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
| **API** (`apps/api`) | REST API. Ingestion only *stores* readings (idempotent, validated) and moves "last seen" forward — it never decides status, so ingestion stays fast. Auth (JWT in httpOnly cookie), RBAC, validation (shared Zod schemas), rate limits, pagination. Optional SSE stream fed by Postgres `LISTEN/NOTIFY`. |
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

## 4. Tech stack — and why

| Layer | Choice | Why |
|---|---|---|
| Backend | **Node 20, TypeScript, Express 4** | Requested stack; small, well-known, easy to review. Async errors handled by one wrapper + one error mapper. |
| Validation | **Zod** (shared package) | Same schemas validate API input and web forms → one source of truth for limits and messages. |
| Database | **PostgreSQL 16** with raw, parameterised SQL via **`pg`** | Partitioned time-series table, `date_bin` grouping, `FOR UPDATE SKIP LOCKED`, advisory locks and `LISTEN/NOTIFY` — Postgres does it all, no extra broker or time-series DB. Repositories keep SQL in one place per feature. |
| Migrations | Plain SQL files + a tiny runner (`packages/db/src/migrate.ts`) | Partition functions need raw SQL anyway; the runner is ~30 lines, transactional and lock-protected. |
| Frontend | **React 18 + Vite + TypeScript**, **TanStack Query**, React Router, **Tailwind**, **Recharts**, date-fns | Fast builds, caching/polling/retries out of the box, simple charts. |
| Auth | Email + password (bcrypt cost 12), **JWT in an httpOnly, SameSite=Strict cookie** (8 h) | No tokens in JS; CSRF covered by SameSite + Origin check on writes. |
| Email | **nodemailer → Mailpit** locally | Real SMTP flow you can inspect at :8025. |
| Tests | **Vitest** + supertest | Unit tests for the status engine; integration tests against a real Postgres. |
| Infra | **Docker Compose** + nginx | One command; nginx serves the app and proxies `/api` (works with `--scale api=2`). |

**Changes from the original plan (`docs/PLAN.md`):** Express instead of Fastify (requested), plain `pg` +
SQL instead of Kysely/node-pg-migrate (fewer moving parts; all SQL is still parameterised), custom Tailwind components
instead of shadcn/ui (to match the mockups exactly), and the backfill stores 1-minute readings for the last 7 days and
5-minute readings for days 8–30 (first start in ~20 s instead of minutes; charts for those ranges group by 15 min / 1 h anyway).

---

## 5. Status rules (how a ship's status is decided)

**Per internet link** (`packages/core/src/status.ts`, 100 % unit-tested):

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
small state machine (`packages/core/src/alertLifecycle.ts`).

**Alert rules** decide **who is emailed and when** (alerts are always shown in the app regardless): which problems,
which ships (all / ship types / picked ships), how long to wait (0/5/15/30 min — fixed sooner = no email, row shows
"Not needed"), who (1–2 addresses), reminders (off / 30 min / 1 h / 4 h until someone says "I'm on it"), and optionally a
"problem is over" email (only to people who got the first one).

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
| Auth | `POST /auth/login` · `POST /auth/logout` · `GET/PATCH /auth/me` |
| Dashboard | `GET /dashboard/summary` |
| Vessels | `GET /vessels?search=&status=&onBackup=&provider=&technology=&type=&includeDecommissioned=&sort=&page=&pageSize=` · `GET /vessels/suggest?q=` · `GET /vessels/:id` · `POST /vessels` · `PATCH /vessels/:id` (incl. its internet links) · `POST /vessels/:id/retire` |
| History | `GET /vessels/:id/metrics?from=&to=&linkId=` (grouped with `date_bin`: ≤6 h → 30 s, ≤1 d → 1 min, ≤7 d → 15 min, ≤30 d → 1 h; avg + max/min) · `GET /vessels/:id/history?from=&to=` |
| Alerts | `GET /alerts?state=open\|closed&type=&vesselId=&page=` · `GET /alerts/counts` · `GET /alerts/:id` · `POST /alerts/:id/acknowledge` · `POST /alerts/:id/notes` |
| Alert rules | `GET /alert-rules` · `POST` · `PATCH /:id` · `DELETE /:id` · `POST /:id/test` |
| Admin | `GET/POST /quality-rules`, `PATCH/DELETE /quality-rules/:id` · `GET/POST /users`, `PATCH /users/:id` · `GET/PATCH /settings` · `GET /system/info` · `GET /email-history`, `GET /email-history/stats`, `POST /email-history/:id/retry` · `GET /test-data`, `POST /test-data/start\|stop`, `PATCH /test-data/speed`, `GET/POST /test-data/problems`, `DELETE /test-data/problems/:id` |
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

## 10. Fault tolerance

| Failure | What happens |
|---|---|
| API down | Simulator buffers up to 5,000 reports and retries with exponential backoff; UI keeps the last data on screen with a yellow "Can't reach the server. Showing data from hh:mm. Retrying…" banner. |
| Mail server down | Emails stay in the outbox; retried after 1, 2, 4, 8 min; marked **Failed** after 5 tries (Email History → Retry now). Alerts are never blocked or lost (transactional outbox). |
| Worker restarts / two workers | Every job takes a Postgres advisory lock; status changes are applied in one transaction per ship; email rows are claimed with `FOR UPDATE SKIP LOCKED`. |
| Duplicate / late / bad readings | Idempotent PK; late data stored but doesn't move "last seen" back; invalid reports rejected individually. |
| Data feed stops (API/ingestion/simulator down, network cut) | If **no ship at all** sends anything for 3 minutes, the worker treats it as a data-feed problem — not 50 ships failing at once — and pauses status changes (no fleet-wide "Offline" alerts or email storm). The app shows "No updates are arriving from any ship"; Settings › System info shows "Updates from ships: Not arriving". The simulator replays its buffered readings when the API is back. |
| Flapping connectivity | Must-last / back-to-normal windows (≥ 3 updates) + one active alert per ship. |
| Email floods | Wait time per rule, one email per address per alert event (merged across rules), max 20 emails/address/hour (then one "too many alerts" notice), global 500/hour, test emails rate-limited. |
| Live updates drop | Browser falls back to polling every 30 s and refreshes everything when the stream comes back. |
| Bad settings stored | The worker validates stored settings and falls back to safe defaults. |

---

## 11. Security

JWT in httpOnly + SameSite=Strict cookie (Secure in production), Origin check on writes, Helmet headers + CSP, RBAC checked
in every service (hidden buttons are never the only protection), Zod `.strict()` validation on every body/query/param,
parameterised SQL only, constant-time ingest-key comparison, rate limits per user (reads 120/min, writes 30/min, notes
10/min, login 10/min), body size limits (100 KB; ingest 1 MB), request IDs in logs (no passwords/cookies logged), no stack
traces in responses. Emails: fixed sender, HTML-escaped values, no user-entered text (notes, rule names) in emails,
links only to `APP_BASE_URL` with no tokens. In production also set SPF/DKIM/DMARC for the sending domain.

---

## 12. Tests

```bash
npm test                               # unit tests (status engine, history maths, rules, emails) — no DB needed
TEST_DATABASE_URL=postgres://vessel:vessel@localhost:5433/fleetwatch_test npm test   # + API and worker integration tests
docker compose --profile test run --rm test                                         # everything, inside Docker
```

- `packages/core/src/status.test.ts` — flapping spike stays Online, sustained breach → Degraded, recovery needs the full window,
  ANY vs ALL, 30 s vs 120 s intervals (Offline at 2 min vs 8 min), ship override of missed updates, failover, all links down, no links.
**241 tests in 16 files.** Integration tests live in `apps/api/src/test/` (one file per area: auth & users, vessels, history,
alerts, alert rules, quality rules, settings & test data, email history, ingestion, cross-cutting). For every endpoint they check
success (200/201 + Location/202/204), 401 signed out, 403 wrong role, 404 unknown id, 422 bad input / unknown fields / out-of-range,
409 business rules, pagination, rate limits (429 + Retry-After with a specific message), and that every error message is plain English.

- `apps/api/src/test/api.test.ts` — smoke test; RBAC (Viewer can't acknowledge, Operator can't add vessels, admin-only pages), validation
  (422 with fields, unknown fields rejected, exactly one main internet, IMO check digit), duplicate IMO (409), 201 + Location,
  history range limits, last-admin guard, recipient cap, ingest key + idempotency.
- `apps/worker/src/jobs/status-evaluator/statusEvaluator.test.ts` — end-to-end: main internet goes silent → "Switched to
  backup" alert + queued email → main returns → alert closed, unsent email cancelled.

---

## 13. Repository layout

```
docker-compose.yml · .env.example · infra/{docker,nginx}
packages/contracts   Zod schemas, DTO types, limits, permissions, labels
packages/core        pure domain logic + unit tests
packages/db          SQL migrations, migration runner, seed + 30-day backfill
apps/api/src         app.ts · server.ts · config.ts · shared/ (auth, RBAC, errors, rate limit, validation)
                     features/<feature>/{routes,service,repo}.ts — auth, users, vessels, history, dashboard, alerts,
                     alert-rules, quality-rules, settings, email-history, test-data, ingest, live-updates
apps/worker/src      shared/ (runJob, NotificationChannel, alert emails) · jobs/ (status-evaluator, email-sender, reminders, maintenance)
apps/simulator/src   API client, reading generator, simulator loop
apps/web/src         app/ (router, layout) · shared/ (api client, hooks, UI kit, formatters, wording) · features/<feature>/
docs/PLAN.md         the implementation plan this was built from
```

---

## 14. Trade-offs & future work

- **Longer history** (> 30 days) needs 5-min / hourly summary tables (or TimescaleDB continuous aggregates).
- **Real provider integrations** (Starlink, VSAT NMS APIs) would post to the same ingest endpoint.
- **More channels** (Slack, Teams, SMS) = new `NotificationChannel` implementations; alert rules already have a `channel` column.
- **Several API instances**: rate limits and SSE fan-out are in-memory per instance → move to Redis.
- Drag-to-zoom on charts, maintenance windows (mute alerts), map/GPS view, full audit log, SSO, multi-tenancy, OpenAPI document.
- Reminders could show their next due time in the Alerts table ("reminder 11:01").

---

## 15. Demo video script (5–10 min)

1. Problem in one line + architecture diagram (1 min)
2. Admin → dashboard counts, active alerts, filter the fleet table, "Go to vessel" (1 min)
3. Vessels search/filter → vessel Overview (internet cards, why degraded, rules used) → History (presets, custom range, chart tabs, what happened) (2 min)
4. Test Data → "Cut the main internet" → failover (Degraded + Using backup) → alert → email in Mailpit (2 min)
5. Operator → "I'm on it" + note; Viewer → read-only (1 min)
6. Admin → add a vessel, edit a quality rule (preview sentence), Undo the problem → recovery email (1 min)
7. Live updates: "Updating every 30s" → set `REALTIME_ENABLED=true`, restart API → "Live"; stop the API briefly → stale banner → recovery (1 min)
