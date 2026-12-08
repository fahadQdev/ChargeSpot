# ChargeSpot – Electric Vehicle Charging Station Management System

First release (v1.0) of the CS 1350 Software Engineering 1 project, Group 2, Imam Mohammad Ibn Saud Islamic University.

ChargeSpot helps EV drivers find compatible charging stations, reserve a charger, check in with a QR code / booking reference, charge, and pay afterwards. Administrators manage stations, chargers and users, watch a live dashboard, handle charger alerts and export reports.

| Team member | Student ID | Main area in Sprint 3 |
|---|---|---|
| Moaid Abdu Ajlan (Team Leader) | 446016875 | Reservations, auto-release, booking confirmation, notifications, sessions & cost, release |
| Fahad Abdullah Almousa | 446002045 | Payments, password reset, history pages, security, backups, CI, test plan and testing |
| Abdulrahman Fahd Al-Otaibi | 445012568 | IoT broker & simulator, alerts, admin dashboard, reports, driver screens and mobile layout |
| Omar Saqer Alanazi | 445009610 | No Sprint 3 tasks |

## Architecture

Layered client–server (as designed in Phase 2):

```
 Driver web app ─┐                         ┌─ PostgreSQL (transactions + exclusion constraint against double booking)
 (responsive)    ├─ HTTPS/JSON ─ REST API ─┤
 Admin dashboard ┘   (Express, JWT, RBAC)  ├─ Services: auth, stations, search, reservations, sessions & payment,
                                           │            IoT, notifications, reports, scheduler, backups
 Charger sensors ── MQTT ── embedded broker┘
 (simulated)                               └─ Simulated payment gateway (tokens only, no card numbers stored)
```

| Part | Technology |
|---|---|
| Web app (driver + admin) | React 19, Vite, React Router, Leaflet (OpenStreetMap), lucide icons |
| Server | Node.js 22, Express 5, Zod validation, JWT, bcrypt |
| Database | PostgreSQL 14+ (tested on 16) |
| Sensor messages | MQTT (Aedes embedded broker, mqtt.js simulator) |
| Reports | CSV and PDF (PDFKit) |
| Tests | Vitest + Supertest (91 automated tests) |
| CI | GitHub Actions |

> The driver app is delivered as a responsive web app that works in mobile browsers. Packaging it with React Native is planned future work.

## Try it online
**Live system:** https://chargespot-p5qo.onrender.com (hosted on Render with HTTPS; the free plan sleeps after 15 idle minutes, so the first visit can take about a minute).

**Online demo without a server (GitHub Pages):** https://fahadqdev.github.io/ChargeSpot/ (the same web app with an in-browser demo backend and sample data). Rebuild it with `npm run build:pages` after changing the client, then commit `docs/`.

## Run it

### Requirements
- Node.js 22.12 or newer
- PostgreSQL 14+ (local install, or Docker: `docker compose up -d`)

### Steps
```bash
# 1. Database (skip if you already have PostgreSQL with user postgres/postgres)
docker compose up -d

# 2. Settings (only needed if your database URL is different)
cp server/.env.example server/.env

# 3. Install, build the web app, create tables and demo data
npm run setup

# 4. Start
npm start
```
Open **http://localhost:4000**. The start page asks whether you are a driver or an administrator, then shows the matching login.

| Role | Email | Password |
|---|---|---|
| Driver | ahmed.driver@chargespot.sa | Charge@2026 |
| Admin | network.admin@chargespot.sa | Network@2026 |

Other demo drivers: khalid@example.com, noura@example.com, faisal@example.com (password `Driver@123`).
Test cards: `4242 4242 4242 4242` is approved, `4000 0000 0000 0002` is declined.

### Demo script (5 minutes)
1. Choose **I am a driver** and log in → **Find & book** shows CCS2 stations nearest to Imam University.
2. Press **View & book** on *Imam University Charging Hub* → reserve charger A1 starting in a few minutes.
3. On the confirmation page, the action list shows what you can do. Press **Check in and start charging** (or type the reference on **Charge now**). A booking far in the future shows check-in locked, with the reason.
4. Watch live kWh rise (the built-in sensor simulator charges 60× faster than real time) → **Stop charging** → receipt.
5. Log out, choose **I am an administrator** → network overview, stations, alerts, people, reports (export CSV/PDF), history and backups.
6. Simulate a charger fault from a terminal and watch it appear under **Alerts**:
   ```bash
   npm run simulate -- --charger 5 --event fault --message "Overheating"
   ```

## Builds of the web app
- `npm run build --prefix client`: the release design (scarlet, start page with role choice, action lists).
- `VITE_UI=1 npm run build --prefix client`: the first design (teal, top menu).
- `npx vite build --config vite.demo2.config.js` in `client/`: a single-file demo that runs in the browser with sample data and no server.

## Tests
```bash
createdb -U postgres chargespot_test   # once (docker compose creates it for you)
npm test
```
The suite covers every use case developed in Sprints 1–3 (91 tests). The test plan and its results are in the project report (section 17).

## Backups and recovery (SEC-03)
- Automatic backup every 24 hours while the server runs, plus **Run backup now** in *Admin → Audit & backups*, or `npm run backup --prefix server`.
- Files are written to `server/backups/`. Restore with:
  ```bash
  psql postgres://postgres:postgres@localhost:5432/chargespot -f server/backups/<file>.sql
  ```

## Configuration (`server/.env`)
| Variable | Default | Meaning |
|---|---|---|
| `DATABASE_URL` | postgres://postgres:postgres@localhost:5432/chargespot | Main database |
| `PORT` | 4000 | Web/API port |
| `JWT_SECRET` | (dev value) | **Change in production** |
| `GRACE_MINUTES` | 15 | Check-in grace period before a booking is released |
| `REMINDER_MINUTES` | 30 | Reminder before the booking starts |
| `OFFLINE_MINUTES` | 10 | Silence after which a charger is flagged offline |
| `MQTT_PORT` | 1883 | Sensor broker port |
| `AUTO_SIMULATE` | true | Built-in sensor simulator for demos |

## Project structure
```
client/            React web app (driver and admin)
server/src/        API, services, IoT broker, scheduler
server/tests/      Automated tests (Vitest + Supertest)
server/scripts/    Database setup, backup
```

## Known limitations of this release
- On the free hosting plan the site sleeps when idle, demo data is reloaded when it wakes, and **Run backup now** is not available there (it works when the system runs on a computer).
- Email/SMS delivery is simulated: notifications appear in the app, and the password-reset code is shown on screen outside production.
- Map tiles come from OpenStreetMap and need an internet connection.
