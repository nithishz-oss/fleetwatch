# FleetWatch — 10-minute demo script

Each section lists **what you do** on screen and **what you say** (just a guide, use your own words).

---

## Before you record (5 minutes of setup)

1. **Start with fresh data**, with live updates on so changes appear instantly on camera:
   ```bash
   docker compose down -v
   echo "REALTIME_ENABLED=true" > .env
   docker compose up --build -d
   ```
   Wait about 2 minutes, then open http://localhost:8080. The top bar should show a green **Live**.
2. **Open three separate browser sessions.** Tabs in the same browser share one sign-in, so three tabs in one window would all be the same user:
   - **Admin:** normal Chrome window → `admin@demo.com`
   - **Operator:** Chrome Incognito window → `operator@demo.com`
   - **Viewer:** Safari / Firefox / a second Chrome profile → `viewer@demo.com`
   - (password: the `DEMO_USER_PASSWORD` from `.env`, for all)
3. In the admin window, open a 2nd tab with **Mailpit**: http://localhost:8025 (empty inbox; user `admin`, password `MAILPIT_UI_PASSWORD` from `.env`).
4. In the admin window, open the **README** architecture diagram, or have the PLAN open, for the architecture part.
5. Browser zoom 90–100 %, hide bookmarks bar, close other tabs, turn notifications off.
6. Do one dry run. Then reset with step 1 again so the recording starts clean.

**Ships used in this demo** (all in the demo data):

| Ship | What you do | What happens |
|---|---|---|
| **Tug Al Hamriya** | Cut the main internet | Switched to backup → alert → *Tug team* rule emails **straight away** |
| **MV Mundra Express** | Make it slow (high delay) | Degraded → alert → *fleet managers* rule **waits 15 min** (shows "Waiting") |
| **MV Arabian King** | Cut all internet | Switched to backup after ~2 min, then **Offline (Critical)** after ~4 min → *night desk* email |
| **MV Sokhna Express** | Nothing | Already in the history: slow every evening 18:00–20:00 UTC (great History tab story) |

> Detection is deliberately not instant (a ship is Offline only after it misses updates, and slowness must last 2 min so a
> single spike never raises an alert). That's why you **cause the problems at the very start** and explain the app while
> the system notices them.

---

## 0:00 – 0:45 · Intro + break three ships

**Do (admin window → Admin › Test Data):** pick *Tug Al Hamriya* → **Cut the main internet**; *MV Mundra Express* →
**Make it slow**; *MV Arabian King* → **Cut all internet**. Show the three rows under "Problems running now".

**Say:**
> "This is FleetWatch, a dashboard that lets a shore team watch the internet connection of every ship in a fleet: is it
> Online, Degraded or Offline, what are its speeds and delays, which alerts are open and who is handling them.
> Real satellite providers aren't connected, so a simulator plays the ships. Before I explain anything, I'm going to
> break three ships on purpose. We'll come back and watch the system notice it on its own."

## 0:45 – 2:00 · What it is built with (architecture)

**Do:** show the architecture diagram (README §3).

**Say:**
> "Simulated ships send a small update every 30 seconds to 2 minutes: delay, download, upload and packet loss.
> The API, Node + Express + TypeScript, only stores those readings in PostgreSQL.
> A separate worker checks every ship every 30 seconds, decides its status, opens or closes alerts, and puts emails in
> an outbox. A sender delivers them with retries. Here Mailpit catches them.
> The web app is React with Vite, TanStack Query and Recharts. It refreshes every 30 seconds, or instantly with live
> updates, which are on right now.
> The rules for deciding a status sit in one shared package with unit tests, and the same validation rules are used by the API
> and the forms. Everything runs with one `docker compose up`."

**Key rules to mention (one sentence each):**
- **Offline** = a ship missed 4 updates in a row (2 min for a 30-second ship).
- **Degraded** = slow or unstable *for 2 minutes*, using a quality rule for its internet type, **or** it switched to its backup internet.

## 2:00 – 2:45 · Three roles, three windows

**Do:** put the three windows side by side (or switch between them); point at the sidebar.

**Say:**
> "There are three roles. **Admin**, on the left, sees the Admin section: quality rules, users, email history, settings
> and test data, and can add or change vessels and alert rules.
> **Operator**, in the middle, sees everything and can say *I'm on it* on an alert and add notes, but can't change setup.
> **Viewer**, on the right, can only look. The server checks the role on every request, so hiding buttons isn't the only
> protection."

## 2:45 – 4:30 · Dashboard (admin window)

**Do & say, top to bottom:**
1. **Go to vessel** (top bar): press `/`, type `mund` → dropdown → Enter opens *MV Mundra Express*. Come back.
   > "This search *navigates*: from any page, press slash, type part of a name or IMO number and jump to that ship."
2. **Live indicator:** "Green means live updates. If the connection drops it turns yellow and pages keep refreshing every 30 seconds by themselves."
3. **Bell + Alerts badge:** "The count of open alerts. Click for the latest five. More on alerts in a minute."
4. **Status cards:** by now the numbers have changed (Degraded 2–3, "1 using backup").
   > "Total, Online, Degraded and Offline. The ships we broke two minutes ago are already counted."
   Click **Degraded** → it opens the Vessels list already filtered. Go back.
5. **Fleet connected time, last 24h:** one line, the fleet's average.
6. **Active alerts panel:** Critical first, live duration, "Nobody on it yet".
7. **Fleet status table → Filter this table:** type `tug` → rows narrow, "Showing X of Y". Switch the status dropdown to Offline / back.
   > "This is a different search on purpose: it narrows *this table* and never leaves the page. Problems are listed first."

## 4:30 – 5:15 · Vessels list

**Do:** Vessels → filter *Internet type: Fast*, *Type: Tug*; click a quick filter (**Using backup · 1**); sort by
**Connected (24h)**; copy the URL and paste it in a new tab: same view.

**Say:**
> "The full list has filters by status, provider, internet type and ship type, and quick filters. Red numbers are values that break
> that ship's quality rule. Every filter is kept in the address, so you can share exactly this view. Retired ships are hidden unless you tick this box."

## 5:15 – 6:45 · One vessel: Overview + History

**Do (Overview):** open **Tug Al Hamriya**.
> "Degraded, Using backup. The yellow box explains *why* in plain words: the main internet stopped sending updates and
> the ship is on its VSAT backup. Each internet connection has its own card. At the bottom, *Rules used for this ship*: which
> quality rule applies and when it counts as Offline, and where each rule comes from: the standard for its internet type, or set just for this ship."

**Do (History):** go to **MV Sokhna Express → History → Last 7 days**.
> "History is kept for 30 days. Had internet means it could connect, Good internet means it was also fast. The status bar
> shows amber every evening, and the chart shows why: the delay jumps over the dashed line, the limit from its quality rule, every
> evening between six and eight."
- Hover a spike → tooltip "average … · highest …".
- Click **Speed** and **Packet loss** tabs; **Main / Backup / Both**.
- **Last 30 days**: the *Dredger Chennai Pride* is a nice extra story (delay slowly creeping up), optional.
- **Custom** → pick yesterday 14:00–18:00 → chip appears → ✕ back to 24 hours. (Optionally show the error "Pick an end time after the start time".)
- Scroll to **What happened**: newest first, with how long each problem lasted.

## 6:45 – 8:00 · Alerts, I'm on it, notes, emails

**Do (admin):** Alerts → Open tab. Type chips (All · Offline · Switched to backup · Degraded). Point at **Emailed** column:
"Sent · 1 person" for the tug, **"Waiting · emails at 15 min"** for Mundra Express.
> "There's one alert per ship problem. It opens by itself and closes by itself when the ship recovers. Who gets an email is set
> by alert rules. This slow-internet rule waits 15 minutes, so if the problem fixes itself sooner nobody is bothered."

By now **MV Arabian King** should have become **Offline · Critical**.
> "Arabian King first switched to its backup, and when the backup went silent too it became Offline, Critical. The
> old alert closed and a critical one opened."

**Do (operator window):** Alerts → open the Arabian King alert → add note *"Calling the master on the sat phone"* → **I'm on it**.
**Do (admin window):** the row changes to "Ravi Kumar is on it" by itself (live).
**Do (viewer window):** open the same alert: no *I'm on it* button, no note box.
**Do (Mailpit tab):** show the emails: `[WARNING] Tug Al Hamriya switched to backup internet`, `[CRITICAL] MV Arabian King is OFFLINE`; open one: vessel, IMO, problem, last readings, "Open this alert" link.

## 8:00 – 9:15 · Admin setup (quick tour)

**Do first (Test Data):** **Undo** the problem on *Tug Al Hamriya* (it recovers in ~30–60 s while you continue).

1. **Alert Rules:** the three cards at the top ("What counts as slow internet? / When is a ship Offline? / Who gets an
   email?"). Click **+ Add a rule**: tick *Ship switched to backup*, *Only some ship types → Ferry*, wait 5 min, add an
   email. Show the **"This rule will: …"** sentence update live → **Save rule** → toast. (Show the "2 of 2" limit if quick.)
2. **Quality Rules:** open *Fast internet: standard*. Toggle **ANY / ALL** and change *Must last for*; the **Preview**
   sentence changes as you edit. Point at "Can't delete while N ships use this rule". (Don't save.)
3. **Add vessel** (Vessels → + Add vessel): type a name, IMO `9202649` → **Add vessel** → error *"This IMO number is
   already used by MV Ocean Pearl…"*. Change IMO to `9074729` → save → toast, lands on the new ship ("No data yet").
4. **Users:** roles, *Remove access*, "The only admin: role can't be changed".
5. **Email History / Settings:** one row = one email to one person; statuses Sent / Waiting / Not needed; retries.
   Settings: "Mark offline after N missed updates", system info.

## 9:15 – 9:45 · Recovery

**Do:** Dashboard / Alerts → *Tug Al Hamriya* is **Online** again, its alert moved to **Closed**; Mailpit has
**`[RESOLVED] Tug Al Hamriya recovered after …`** (the tug rule asks for a "problem is over" email).
> "I undid the problem a minute ago. Its main internet came back, the alert closed by itself, and the team got a 'problem is over' email."

## 9:45 – 10:00 · Wrap-up

> "To recap: all eight requirements are covered, it runs locally with one command, there are 241 automated tests,
> and the README covers architecture, assumptions, capacity and what I'd do next: longer history, real provider
> integrations and Slack or Teams alerts. Thank you."

---

## If something doesn't go to plan

- **A status hasn't changed yet:** say "the ship must miss 4 updates first, so it isn't marked Offline by one hiccup",
  and come back to it later. Nothing needs restarting.
- **Arabian King still "Switched to backup" at the Alerts step:** good moment to explain the two steps, then show it again in the recovery section.
- **Random problems appear on other ships:** that's the simulator's built-in realism. Mention it ("small problems also
  happen on their own").
- **Optional 30 s extra, if time:** `docker compose stop api`: the app shows *"Can't reach the server. Showing data from
  …"* and keeps the data on screen; `docker compose start api`: back to normal.
