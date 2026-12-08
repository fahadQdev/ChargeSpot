-- ChargeSpot database schema (PostgreSQL 14+)
-- Re-runnable: drops and recreates all objects.

CREATE EXTENSION IF NOT EXISTS btree_gist;

DROP TABLE IF EXISTS sensor_log, charger_alerts, audit_log, notifications, payments,
  charging_sessions, reservations, chargers, stations, payment_methods, vehicles,
  password_resets, users CASCADE;

CREATE TABLE users (
  id            SERIAL PRIMARY KEY,
  name          VARCHAR(100) NOT NULL,
  email         VARCHAR(150) NOT NULL UNIQUE,
  phone         VARCHAR(20),
  password_hash TEXT NOT NULL,
  role          VARCHAR(10) NOT NULL CHECK (role IN ('driver','admin')),
  status        VARCHAR(10) NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE password_resets (
  id         SERIAL PRIMARY KEY,
  user_id    INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  otp_hash   TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used       BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE vehicles (
  id             SERIAL PRIMARY KEY,
  user_id        INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plate_number   VARCHAR(20) NOT NULL,
  model          VARCHAR(80) NOT NULL,
  connector_type VARCHAR(20) NOT NULL CHECK (connector_type IN ('Type2','CCS2','CHAdeMO','GB/T')),
  battery_kwh    NUMERIC(6,1) NOT NULL CHECK (battery_kwh > 0 AND battery_kwh <= 250),
  UNIQUE (user_id, plate_number)
);

-- Only a gateway token and the last 4 digits are stored, never the card number.
CREATE TABLE payment_methods (
  id         SERIAL PRIMARY KEY,
  user_id    INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  brand      VARCHAR(20) NOT NULL,
  last4      CHAR(4) NOT NULL,
  exp_month  INT NOT NULL CHECK (exp_month BETWEEN 1 AND 12),
  exp_year   INT NOT NULL,
  token      TEXT NOT NULL,
  is_default BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE stations (
  id         SERIAL PRIMARY KEY,
  name       VARCHAR(120) NOT NULL,
  address    VARCHAR(250) NOT NULL,
  lat        DOUBLE PRECISION NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng        DOUBLE PRECISION NOT NULL CHECK (lng BETWEEN -180 AND 180),
  open_time  TIME NOT NULL DEFAULT '00:00',
  close_time TIME NOT NULL DEFAULT '23:59',
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE chargers (
  id             SERIAL PRIMARY KEY,
  station_id     INT NOT NULL REFERENCES stations(id),
  label          VARCHAR(30) NOT NULL,
  connector_type VARCHAR(20) NOT NULL CHECK (connector_type IN ('Type2','CCS2','CHAdeMO','GB/T')),
  current_type   VARCHAR(2) NOT NULL CHECK (current_type IN ('AC','DC')),
  power_kw       NUMERIC(6,1) NOT NULL CHECK (power_kw > 0),
  price_per_kwh  NUMERIC(6,2) NOT NULL CHECK (price_per_kwh >= 0),
  status         VARCHAR(20) NOT NULL DEFAULT 'Available'
                 CHECK (status IN ('Available','Reserved','Occupied','Out of Service')),
  last_seen      TIMESTAMPTZ,
  is_deleted     BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE reservations (
  id             SERIAL PRIMARY KEY,
  reference      VARCHAR(12) NOT NULL UNIQUE,
  user_id        INT NOT NULL REFERENCES users(id),
  vehicle_id     INT NOT NULL REFERENCES vehicles(id),
  charger_id     INT NOT NULL REFERENCES chargers(id),
  start_time     TIMESTAMPTZ NOT NULL,
  end_time       TIMESTAMPTZ NOT NULL,
  status         VARCHAR(12) NOT NULL DEFAULT 'Confirmed'
                 CHECK (status IN ('Confirmed','CheckedIn','Completed','Cancelled','Expired')),
  reminder_sent  BOOLEAN NOT NULL DEFAULT false,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_time > start_time),
  -- RES-02: the database itself refuses overlapping active bookings on one charger.
  CONSTRAINT no_double_booking EXCLUDE USING gist (
    charger_id WITH =,
    tstzrange(start_time, end_time) WITH &&
  ) WHERE (status IN ('Confirmed','CheckedIn'))
);

CREATE TABLE charging_sessions (
  id             SERIAL PRIMARY KEY,
  reservation_id INT UNIQUE REFERENCES reservations(id),
  user_id        INT NOT NULL REFERENCES users(id),
  charger_id     INT NOT NULL REFERENCES chargers(id),
  started_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at       TIMESTAMPTZ,
  energy_kwh     NUMERIC(8,3) NOT NULL DEFAULT 0,
  price_per_kwh  NUMERIC(6,2) NOT NULL,
  cost           NUMERIC(10,2),
  status         VARCHAR(10) NOT NULL DEFAULT 'Active' CHECK (status IN ('Active','Completed'))
);

CREATE TABLE payments (
  id                SERIAL PRIMARY KEY,
  session_id        INT NOT NULL REFERENCES charging_sessions(id),
  user_id           INT NOT NULL REFERENCES users(id),
  payment_method_id INT REFERENCES payment_methods(id) ON DELETE SET NULL,
  amount            NUMERIC(10,2) NOT NULL CHECK (amount >= 0),
  status            VARCHAR(10) NOT NULL CHECK (status IN ('Paid','Failed','Pending')),
  gateway_ref       VARCHAR(40),
  receipt_no        VARCHAR(20) UNIQUE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE notifications (
  id         SERIAL PRIMARY KEY,
  user_id    INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type       VARCHAR(30) NOT NULL,
  message    TEXT NOT NULL,
  is_read    BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE audit_log (
  id         SERIAL PRIMARY KEY,
  entity     VARCHAR(20) NOT NULL,
  entity_id  INT NOT NULL,
  action     VARCHAR(20) NOT NULL,
  changed_by INT REFERENCES users(id) ON DELETE SET NULL,
  old_value  JSONB,
  new_value  JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE charger_alerts (
  id          SERIAL PRIMARY KEY,
  charger_id  INT NOT NULL REFERENCES chargers(id),
  type        VARCHAR(10) NOT NULL CHECK (type IN ('fault','offline')),
  message     TEXT NOT NULL,
  status      VARCHAR(10) NOT NULL DEFAULT 'Open' CHECK (status IN ('Open','Resolved')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ,
  resolved_by INT REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE sensor_log (
  id          SERIAL PRIMARY KEY,
  charger_ref TEXT,
  payload     TEXT,
  accepted    BOOLEAN NOT NULL,
  reason      TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_res_user ON reservations(user_id);
CREATE INDEX idx_res_charger ON reservations(charger_id, start_time);
CREATE INDEX idx_sessions_started ON charging_sessions(started_at);
CREATE INDEX idx_chargers_station ON chargers(station_id);
