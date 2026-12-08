# ChargeSpot – EV Charging Station Management System

ChargeSpot helps electric vehicle drivers find nearby charging stations, see live charger status, reserve a charger for a time window, check in, charge and pay. Administrators manage stations, chargers and users from a dashboard.

Course project for **CS 1350 Software Engineering 1**, Imam Mohammad Ibn Saud Islamic University, College of Computer and Information Sciences.
This repository is the **first release (Phase 3, Sprint 3)**.

| Team member | Role |
|---|---|
| Moaid Abdu Ajlan | Team leader |
| Fahad Abdullah Almousa | Developer |
| Abdulrahman Fahd Al-Otaibi | Developer |

**Live demo (GitHub Pages):** https://fahadqdev.github.io/ChargeSpot/

The online demo runs the same API code inside the browser (SQLite compiled to WebAssembly), so nothing needs to be installed. Its data is saved only in your browser; use **Reset demo data** in the yellow banner to start again. The full client-server version below runs on Node.js.

---

## 1. Run it

**Requirement:** [Node.js](https://nodejs.org) **22.13 or newer** (Node 24 LTS is recommended). Nothing else is needed: the database is a local SQLite file that is created on the first run.

```bash
git clone https://github.com/fahadQdev/ChargeSpot.git
cd ChargeSpot
npm install
npm start
```

Open **http://localhost:3000** in your browser.

| Account | Email | Password |
|---|---|---|
| Driver | `driver@chargespot.sa` | `Driver@123` |
| Second driver | `driver2@chargespot.sa` | `Driver@123` |
| Admin | `admin@chargespot.sa` | `Admin@123` |

Other commands:

| Command | What it does |
|---|---|
| `npm test` | Runs the 20 automated test cases (`tests/api.test.js`) |
| `npm run reset-db` | Deletes the database and creates it again with the demo data |
| `npm run simulate -- <chargerId>` | Runs the charger sensor simulator from the terminal (the server must be running) |
| `npm run build:pages` | Rebuilds the GitHub Pages demo in `docs/` (run it after changing the code, then commit `docs/`) |

To use another port: `PORT=4000 npm start` (macOS/Linux) or `set PORT=4000 && npm start` (Windows cmd).

---

## 2. Demo walkthrough (5 minutes)

1. Log in as the **driver**. The **Find a charger** page shows the stations on a map and in a list, sorted by distance. Try the filters (connector, price, distance, available now).
2. Open a station, press **Reserve** on a free charger, keep the suggested start time and confirm. You get a booking reference such as `CS-AB12CD`.
3. Log in as the **second driver** in another browser (or a private window) and try to book the same charger at an overlapping time: the system refuses it (no double booking).
4. Back as the first driver, go to **My bookings** and press **Check in**. The **Charging** page opens and shows the energy and the running cost live.
5. Log in as the **admin** (another browser or private window) and open **IoT Simulator**. Choose the same charger and press **Auto-charge**: the driver's screen updates every few seconds. Press **Charging complete**: the session ends, the cost is calculated and the saved card is charged. The driver sees the receipt.
6. As the admin, look at the **Dashboard** (sessions today, revenue, chargers by status), **Stations** (add/edit stations and chargers, set a charger Out of Service) and **Users** (suspend or delete accounts).

Test cards for the simulated payment gateway: `4242 4242 4242 4242` is approved, `4000 0000 0000 0002` is declined (any future expiry date and any 3-digit CVV).

---

## 3. What is implemented in this release

The release implements all **High (Must-have)** items of the product backlog: **26 of 36 items, 153 of 199 story points (77%)**.

| Backlog ID | Feature | Status |
|---|---|---|
| PLT-01 | Repository, database schema, run scripts | Done |
| AUTH-01 | Driver registration and login | Done |
| AUTH-03 | Role-based access control (Driver / Admin), checked on the server | Done |
| SEC-01 | Input validation and database integrity constraints | Done |
| SEC-02 | Hashed passwords (bcrypt); only a card token and the last 4 digits are stored | Done |
| DRV-01 | Driver profile and vehicles | Done |
| DRV-02 | Saved payment method | Done |
| SRCH-01 | Nearby stations on a map and in a list | Done |
| SRCH-02 | Filters: distance, connector, price, availability | Done |
| SRCH-03 | Station page with chargers, prices, live status and booked slots | Done |
| RES-01 | Reserve a charger for a time window (connector must match the vehicle) | Done |
| RES-02 | No double booking (database transaction + overlap check) | Done |
| RES-03 | Automatic release when the driver does not check in within 15 minutes | Done |
| RES-04 | Modify or cancel a booking | Done |
| SES-01 | Check in with the booking reference | Done |
| SES-02 | Energy tracking from sensor messages; automatic end of the session | Done |
| SES-03 | Cost = kWh × price per kWh, rounded to 2 decimals | Done |
| SES-04 | Payment with the saved card (simulated gateway) and a digital receipt | Done |
| STN-01 | Admin: create, update, delete stations | Done |
| STN-02 | Admin: register and edit charger ports | Done |
| STN-03 | Admin: set a charger Available or Out of Service | Done |
| ADM-01 | Admin dashboard: active stations, sessions today, revenue | Done |
| ADM-03 | Admin: view, suspend, reactivate and delete user accounts | Done |
| IOT-01 | Simulated sensor messages update the charger status; unknown chargers are rejected and logged | Done |
| PLT-02 | Wireframes | In the project report |
| PLT-03 | Testing | 20 automated tests + test plan in the report |

Planned for a later release (Medium/Low): password reset (AUTH-02), notifications (DRV-04), booking history filters (DRV-03), charger history (STN-04), fault alerts (IOT-02), utilization trends (ADM-02), reports and export (RPT-01, RPT-02), automatic backups (SEC-03).

---

## 4. Architecture

The code follows the **layered client-server architecture** from the Phase 2 design:

```
public/            Presentation layer  - web client (driver app + admin dashboard)
server/routes.js   Application layer   - REST API: login token, role and input checks
server/services/   Application layer   - business logic (reservations, sessions, IoT, charger status)
server/db.js       Data layer          - SQLite database, schema and integrity constraints
scripts/           Charger sensor simulator and the GitHub Pages build
web/               In-browser version of the server for the GitHub Pages demo
docs/              Built GitHub Pages site (generated by npm run build:pages)
tests/             Automated tests (node:test)
```

**Technology:** Node.js, Express, SQLite (built into Node), JSON Web Tokens, bcrypt, Leaflet + OpenStreetMap tiles for the map.

**Differences from the Phase 2 design, and why:**

* **SQLite instead of PostgreSQL**, so the client can run the release with one command and no database server. The schema uses standard SQL and the same constraints, so it can move to PostgreSQL later.
* **One responsive web app** instead of a separate mobile app: the driver pages work on a phone browser. A native app can use the same REST API later.
* **Sensors send HTTP messages** (`POST /api/iot/messages`, authenticated with a per-charger device key) instead of MQTT, because the sensors are simulated in this release.

---

## 5. Main API endpoints

| Method | Endpoint | Who |
|---|---|---|
| POST | `/api/auth/register`, `/api/auth/login` | Everyone |
| GET/PUT | `/api/me`, `/api/me/vehicles`, `/api/me/payment-method` | Driver |
| GET | `/api/stations?lat=&lng=&connector=&max_price=&radius_km=&available=1` | Logged in |
| GET | `/api/stations/:id` | Logged in |
| GET/POST | `/api/reservations` · PUT `/api/reservations/:id` · POST `/api/reservations/:id/cancel` | Driver |
| POST | `/api/sessions/check-in` · GET `/api/sessions/active` · POST `/api/sessions/:id/pay` | Driver |
| GET | `/api/admin/dashboard`, `/api/admin/stations`, `/api/admin/users` | Admin |
| POST/PUT/DELETE | `/api/admin/stations…`, `/api/admin/chargers…`, `/api/admin/users…` | Admin |
| POST | `/api/iot/messages` | Charger sensor (device key) |

---

## 6. Business rules

* A booking lasts 15 minutes to 4 hours and can be made up to 7 days ahead.
* The vehicle's connector must match the charger's connector.
* Two bookings on the same charger can never overlap, and a driver cannot hold two bookings at the same time.
* Check-in opens 15 minutes before the start time and closes 15 minutes after it. After that the booking is **Expired** and the charger is released (the scheduler runs every 15 seconds).
* Charger status: **Out of Service** (set by the admin or a sensor fault) › **Occupied** (active session) › **Reserved** (booking starts within 10 minutes or is running) › **Available**.
