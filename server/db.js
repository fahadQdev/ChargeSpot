// Data layer: opens the SQLite database and creates the schema.
// Integrity rules (SEC-01) are enforced here with CHECK, UNIQUE and FOREIGN KEY constraints.
const { DatabaseSync } = require('node:sqlite');
const fs = require('fs');
const path = require('path');

const SCHEMA = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT    NOT NULL CHECK (length(name) BETWEEN 2 AND 80),
  email         TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  phone         TEXT,
  password_hash TEXT    NOT NULL,
  role          TEXT    NOT NULL CHECK (role IN ('driver', 'admin')),
  status        TEXT    NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  created_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS vehicles (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plate          TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  make_model     TEXT    NOT NULL,
  connector_type TEXT    NOT NULL CHECK (connector_type IN ('Type 2', 'CCS2', 'CHAdeMO', 'GB/T')),
  battery_kwh    REAL    NOT NULL CHECK (battery_kwh > 0 AND battery_kwh <= 250)
);

CREATE TABLE IF NOT EXISTS payment_methods (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  brand      TEXT    NOT NULL,
  last4      TEXT    NOT NULL CHECK (length(last4) = 4),
  exp_month  INTEGER NOT NULL CHECK (exp_month BETWEEN 1 AND 12),
  exp_year   INTEGER NOT NULL,
  token      TEXT    NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS stations (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT    NOT NULL UNIQUE,
  address    TEXT    NOT NULL,
  lat        REAL    NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng        REAL    NOT NULL CHECK (lng BETWEEN -180 AND 180),
  open_hours TEXT    NOT NULL DEFAULT '24/7',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS chargers (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  station_id     INTEGER NOT NULL REFERENCES stations(id) ON DELETE CASCADE,
  label          TEXT    NOT NULL,
  connector_type TEXT    NOT NULL CHECK (connector_type IN ('Type 2', 'CCS2', 'CHAdeMO', 'GB/T')),
  current_type   TEXT    NOT NULL CHECK (current_type IN ('AC', 'DC')),
  power_kw       REAL    NOT NULL CHECK (power_kw > 0 AND power_kw <= 400),
  price_per_kwh  REAL    NOT NULL CHECK (price_per_kwh > 0),
  status         TEXT    NOT NULL DEFAULT 'Available'
                 CHECK (status IN ('Available', 'Reserved', 'Occupied', 'Out of Service')),
  device_key     TEXT    NOT NULL,
  updated_at     INTEGER NOT NULL,
  UNIQUE (station_id, label)
);

CREATE TABLE IF NOT EXISTS reservations (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  ref        TEXT    NOT NULL UNIQUE,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  charger_id INTEGER NOT NULL REFERENCES chargers(id) ON DELETE CASCADE,
  vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  start_ts   INTEGER NOT NULL,
  end_ts     INTEGER NOT NULL,
  status     TEXT    NOT NULL DEFAULT 'Confirmed'
             CHECK (status IN ('Confirmed', 'CheckedIn', 'Completed', 'Cancelled', 'Expired')),
  created_at INTEGER NOT NULL,
  CHECK (end_ts > start_ts)
);
CREATE INDEX IF NOT EXISTS idx_res_charger ON reservations (charger_id, status, start_ts, end_ts);

CREATE TABLE IF NOT EXISTS sessions (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  reservation_id INTEGER NOT NULL UNIQUE REFERENCES reservations(id) ON DELETE CASCADE,
  charger_id     INTEGER NOT NULL REFERENCES chargers(id) ON DELETE CASCADE,
  user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  started_at     INTEGER NOT NULL,
  ended_at       INTEGER,
  energy_kwh     REAL    NOT NULL DEFAULT 0 CHECK (energy_kwh >= 0),
  price_per_kwh  REAL    NOT NULL,
  cost           REAL,
  status         TEXT    NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Completed'))
);

CREATE TABLE IF NOT EXISTS payments (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id   INTEGER NOT NULL UNIQUE REFERENCES sessions(id) ON DELETE CASCADE,
  amount       REAL    NOT NULL CHECK (amount >= 0),
  status       TEXT    NOT NULL CHECK (status IN ('Approved', 'Declined', 'Pending')),
  gateway_ref  TEXT,
  method_label TEXT,
  receipt_no   TEXT    UNIQUE,
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS iot_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  charger_id INTEGER,
  event      TEXT,
  payload    TEXT    NOT NULL,
  accepted   INTEGER NOT NULL,
  reason     TEXT,
  created_at INTEGER NOT NULL
);
`;

function openDb(dbPath) {
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(SCHEMA);
  return db;
}

// Runs fn inside a write transaction. BEGIN IMMEDIATE takes the write lock at the start,
// so two requests can never check and insert overlapping reservations at the same time (RES-02).
function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

module.exports = { openDb, transaction, SCHEMA };
