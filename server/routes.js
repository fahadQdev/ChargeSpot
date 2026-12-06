// API layer (REST): every request is authenticated and its role checked before it reaches a service.
const express = require('express');
const crypto = require('crypto');
const { ApiError, validate, EMAIL, CONNECTORS, CHARGER_STATUSES, round2, distanceKm } = require('./util');
const { hashPassword, checkPassword } = require('./auth');
const { refreshCharger } = require('./services/chargers');

const PASSWORD = { type: 'password', required: true, min: 8, max: 72, pattern: /^(?=.*[A-Za-z])(?=.*\d).+$/, message: 'must contain letters and numbers' };

function luhn(num) {
  let sum = 0;
  let dbl = false;
  for (let i = num.length - 1; i >= 0; i--) {
    let d = Number(num[i]);
    if (dbl) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
    dbl = !dbl;
  }
  return sum % 10 === 0;
}
const brandOf = (n) => (/^4/.test(n) ? 'Visa' : /^(5[1-5]|2[2-7])/.test(n) ? 'Mastercard' : /^3[47]/.test(n) ? 'Amex' : 'Card');

function buildRouter({ db, clock, auth, reservations, sessions, iot }) {
  const r = express.Router();
  const { requireAuth, requireRole } = auth;
  const driver = [requireAuth, requireRole('driver')];
  const admin = [requireAuth, requireRole('admin')];
  const id = (req, name = 'id') => {
    const n = Number(req.params[name]);
    if (!Number.isInteger(n) || n < 1) throw new ApiError(400, 'Invalid ID.');
    return n;
  };
  const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role, status: u.status });

  // ---------- Authentication (AUTH-01) ----------
  r.post('/auth/register', (req, res) => {
    const b = validate(req.body, {
      name: { type: 'string', required: true, min: 2, max: 80 },
      email: { type: 'string', required: true, max: 120, pattern: EMAIL, message: 'is not a valid email' },
      phone: { type: 'string', max: 20, pattern: /^\+?[0-9 ]{8,20}$/, message: 'is not a valid phone number' },
      password: PASSWORD,
    });
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(b.email)) throw new ApiError(409, 'An account with this email already exists.');
    // Self-registration always creates a driver; admins are created by the system (AUTH-03).
    const info = db.prepare("INSERT INTO users (name, email, phone, password_hash, role, status, created_at) VALUES (?, ?, ?, ?, 'driver', 'active', ?)")
      .run(b.name, b.email.toLowerCase(), b.phone || null, hashPassword(b.password), clock());
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ token: auth.sign(user), user: publicUser(user) });
  });

  r.post('/auth/login', (req, res) => {
    const b = validate(req.body, { email: { type: 'string', required: true, max: 120 }, password: { type: 'password', required: true, max: 72 } });
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(b.email);
    if (!user || !checkPassword(b.password, user.password_hash)) throw new ApiError(401, 'Wrong email or password.');
    if (user.status !== 'active') throw new ApiError(403, 'This account is suspended. Please contact the administrator.');
    res.json({ token: auth.sign(user), user: publicUser(user) });
  });

  r.get('/auth/me', requireAuth, (req, res) => res.json({ user: req.user }));

  // ---------- Driver profile, vehicles and payment method (DRV-01, DRV-02) ----------
  r.put('/me', requireAuth, (req, res) => {
    const b = validate(req.body, {
      name: { type: 'string', required: true, min: 2, max: 80 },
      phone: { type: 'string', max: 20, pattern: /^\+?[0-9 ]{8,20}$/, message: 'is not a valid phone number' },
    });
    db.prepare('UPDATE users SET name = ?, phone = ? WHERE id = ?').run(b.name, b.phone || null, req.user.id);
    res.json({ user: publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id)) });
  });

  r.put('/me/password', requireAuth, (req, res) => {
    const b = validate(req.body, { current_password: { type: 'password', required: true, max: 72 }, new_password: PASSWORD });
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (!checkPassword(b.current_password, u.password_hash)) throw new ApiError(400, 'Your current password is wrong.');
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(b.new_password), u.id);
    res.json({ ok: true });
  });

  const vehicleRules = {
    plate: { type: 'string', required: true, min: 2, max: 12, pattern: /^[A-Za-z0-9 \-]+$/, message: 'may contain letters, numbers and spaces only' },
    make_model: { type: 'string', required: true, min: 2, max: 60 },
    connector_type: { type: 'string', required: true, oneOf: CONNECTORS },
    battery_kwh: { type: 'number', required: true, min: 5, max: 250 },
  };
  r.get('/me/vehicles', ...driver, (req, res) => res.json(db.prepare('SELECT * FROM vehicles WHERE user_id = ? ORDER BY id').all(req.user.id)));
  r.post('/me/vehicles', ...driver, (req, res) => {
    const b = validate(req.body, vehicleRules);
    if (db.prepare('SELECT 1 FROM vehicles WHERE plate = ?').get(b.plate)) throw new ApiError(409, 'A vehicle with this plate number is already registered.');
    const info = db.prepare('INSERT INTO vehicles (user_id, plate, make_model, connector_type, battery_kwh) VALUES (?, ?, ?, ?, ?)')
      .run(req.user.id, b.plate.toUpperCase(), b.make_model, b.connector_type, b.battery_kwh);
    res.status(201).json(db.prepare('SELECT * FROM vehicles WHERE id = ?').get(info.lastInsertRowid));
  });
  r.put('/me/vehicles/:id', ...driver, (req, res) => {
    const vid = id(req);
    const b = validate(req.body, vehicleRules);
    const v = db.prepare('SELECT * FROM vehicles WHERE id = ? AND user_id = ?').get(vid, req.user.id);
    if (!v) throw new ApiError(404, 'Vehicle not found.');
    if (db.prepare('SELECT 1 FROM vehicles WHERE plate = ? AND id <> ?').get(b.plate, vid)) throw new ApiError(409, 'A vehicle with this plate number is already registered.');
    db.prepare('UPDATE vehicles SET plate = ?, make_model = ?, connector_type = ?, battery_kwh = ? WHERE id = ?')
      .run(b.plate.toUpperCase(), b.make_model, b.connector_type, b.battery_kwh, vid);
    res.json(db.prepare('SELECT * FROM vehicles WHERE id = ?').get(vid));
  });
  r.delete('/me/vehicles/:id', ...driver, (req, res) => {
    const vid = id(req);
    const v = db.prepare('SELECT * FROM vehicles WHERE id = ? AND user_id = ?').get(vid, req.user.id);
    if (!v) throw new ApiError(404, 'Vehicle not found.');
    if (db.prepare("SELECT 1 FROM reservations WHERE vehicle_id = ? AND status IN ('Confirmed','CheckedIn')").get(vid))
      throw new ApiError(409, 'This vehicle has an upcoming booking. Cancel the booking first.');
    if (db.prepare('SELECT 1 FROM reservations WHERE vehicle_id = ?').get(vid))
      throw new ApiError(409, 'This vehicle is used in your booking history and cannot be deleted.');
    db.prepare('DELETE FROM vehicles WHERE id = ?').run(vid);
    res.json({ ok: true });
  });

  // Only a token, the brand, the last 4 digits and the expiry are stored; never the full card number or CVV.
  r.get('/me/payment-method', ...driver, (req, res) => {
    const m = db.prepare('SELECT id, brand, last4, exp_month, exp_year FROM payment_methods WHERE user_id = ?').get(req.user.id);
    res.json(m || null);
  });
  r.put('/me/payment-method', ...driver, (req, res) => {
    const b = validate(req.body, {
      card_number: { type: 'string', required: true, max: 23 },
      exp_month: { type: 'int', required: true, min: 1, max: 12 },
      exp_year: { type: 'int', required: true, min: 2000, max: 2100 },
      cvv: { type: 'string', required: true, pattern: /^\d{3,4}$/, message: 'must be 3 or 4 digits' },
    });
    const num = b.card_number.replace(/[\s-]/g, '');
    if (!/^\d{13,19}$/.test(num) || !luhn(num)) throw new ApiError(400, 'The card number is not valid.');
    const d = new Date(clock());
    if (b.exp_year < d.getFullYear() || (b.exp_year === d.getFullYear() && b.exp_month < d.getMonth() + 1)) throw new ApiError(400, 'This card has expired.');
    const token = 'tok_' + crypto.randomBytes(12).toString('hex');
    db.prepare('DELETE FROM payment_methods WHERE user_id = ?').run(req.user.id);
    db.prepare('INSERT INTO payment_methods (user_id, brand, last4, exp_month, exp_year, token, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(req.user.id, brandOf(num), num.slice(-4), b.exp_month, b.exp_year, token, clock());
    res.json(db.prepare('SELECT id, brand, last4, exp_month, exp_year FROM payment_methods WHERE user_id = ?').get(req.user.id));
  });
  r.delete('/me/payment-method', ...driver, (req, res) => {
    db.prepare('DELETE FROM payment_methods WHERE user_id = ?').run(req.user.id);
    res.json({ ok: true });
  });

  // ---------- Station search and details (SRCH-01, SRCH-02, SRCH-03) ----------
  r.get('/stations', requireAuth, (req, res) => {
    const q = validate(req.query, {
      lat: { type: 'number', min: -90, max: 90 },
      lng: { type: 'number', min: -180, max: 180 },
      radius_km: { type: 'number', min: 1, max: 500 },
      connector: { type: 'string', oneOf: CONNECTORS },
      max_price: { type: 'number', min: 0, max: 100 },
      available: { type: 'string', oneOf: ['1', '0', 'true', 'false'] },
      q: { type: 'string', max: 60 },
    });
    const lat = q.lat ?? 24.7136;
    const lng = q.lng ?? 46.6753; // default: central Riyadh
    const onlyAvailable = q.available === '1' || q.available === 'true';
    const stations = db.prepare('SELECT * FROM stations ORDER BY name').all();
    const chargers = db.prepare('SELECT id, station_id, label, connector_type, current_type, power_kw, price_per_kwh, status FROM chargers').all();
    const out = [];
    for (const s of stations) {
      if (q.q && !(`${s.name} ${s.address}`.toLowerCase().includes(q.q.toLowerCase()))) continue;
      let list = chargers.filter((c) => c.station_id === s.id);
      if (q.connector) list = list.filter((c) => c.connector_type === q.connector);
      if (q.max_price !== undefined) list = list.filter((c) => c.price_per_kwh <= q.max_price);
      if (onlyAvailable) list = list.filter((c) => c.status === 'Available');
      if (!list.length) continue;
      const distance = round2(distanceKm(lat, lng, s.lat, s.lng));
      if (q.radius_km !== undefined && distance > q.radius_km) continue;
      out.push({
        ...s, distance_km: distance,
        chargers_total: chargers.filter((c) => c.station_id === s.id).length,
        matching_chargers: list.length,
        available_now: list.filter((c) => c.status === 'Available').length,
        min_price: Math.min(...list.map((c) => c.price_per_kwh)),
        connectors: [...new Set(list.map((c) => c.connector_type))],
        max_power_kw: Math.max(...list.map((c) => c.power_kw)),
      });
    }
    out.sort((a, b) => a.distance_km - b.distance_km);
    res.json(out);
  });

  r.get('/stations/:id', requireAuth, (req, res) => {
    const s = db.prepare('SELECT * FROM stations WHERE id = ?').get(id(req));
    if (!s) throw new ApiError(404, 'Station not found.');
    const now = clock();
    s.chargers = db.prepare('SELECT id, label, connector_type, current_type, power_kw, price_per_kwh, status, updated_at FROM chargers WHERE station_id = ? ORDER BY label').all(s.id);
    // Booked time slots for the next 7 days, so the driver can see when each charger is free.
    for (const c of s.chargers) {
      c.booked = db.prepare("SELECT start_ts, end_ts FROM reservations WHERE charger_id = ? AND status IN ('Confirmed','CheckedIn') AND end_ts > ? ORDER BY start_ts LIMIT 20")
        .all(c.id, now);
    }
    res.json(s);
  });

  // ---------- Reservations (RES-01 to RES-04) ----------
  const resRules = {
    charger_id: { type: 'int', required: true, min: 1 },
    vehicle_id: { type: 'int', required: true, min: 1 },
    start_ts: { type: 'int', required: true, min: 0 },
    end_ts: { type: 'int', required: true, min: 0 },
  };
  r.get('/reservations', ...driver, (req, res) => res.json(reservations.listForUser(req.user.id)));
  r.post('/reservations', ...driver, (req, res) => res.status(201).json(reservations.create(req.user.id, validate(req.body, resRules))));
  r.put('/reservations/:id', ...driver, (req, res) => {
    const b = validate(req.body, { vehicle_id: { type: 'int', min: 1 }, start_ts: { type: 'int', min: 0 }, end_ts: { type: 'int', min: 0 } });
    res.json(reservations.modify(req.user.id, id(req), b));
  });
  r.post('/reservations/:id/cancel', ...driver, (req, res) => res.json(reservations.cancel(req.user.id, id(req))));

  // ---------- Sessions and payments (SES-01 to SES-04) ----------
  r.post('/sessions/check-in', ...driver, (req, res) => {
    const b = validate(req.body, { ref: { type: 'string', required: true, max: 20 } });
    res.status(201).json(sessions.checkIn(req.user.id, b.ref));
  });
  r.get('/sessions/active', ...driver, (req, res) => res.json(sessions.activeFor(req.user.id)));
  r.get('/sessions', ...driver, (req, res) => res.json(sessions.listForUser(req.user.id)));
  r.get('/sessions/:id', requireAuth, (req, res) => {
    const s = sessions.detail(id(req));
    if (!s || (req.user.role !== 'admin' && s.user_id !== req.user.id)) throw new ApiError(404, 'Session not found.');
    res.json(s);
  });
  r.post('/sessions/:id/pay', ...driver, (req, res) => res.json(sessions.payNow(req.user.id, id(req))));
  // Lets the driver stop charging from the app; the result is the same as an "unplugged" sensor message.
  r.post('/sessions/:id/stop', ...driver, (req, res) => {
    const s = sessions.detail(id(req));
    if (!s || s.user_id !== req.user.id) throw new ApiError(404, 'Session not found.');
    if (s.status !== 'Active') throw new ApiError(409, 'This session has already ended.');
    res.json(sessions.endSession(s.id));
  });

  // ---------- Admin: stations and chargers (STN-01, STN-02, STN-03) ----------
  const stationRules = {
    name: { type: 'string', required: true, min: 3, max: 80 },
    address: { type: 'string', required: true, min: 5, max: 160 },
    lat: { type: 'number', required: true, min: -90, max: 90 },
    lng: { type: 'number', required: true, min: -180, max: 180 },
    open_hours: { type: 'string', max: 40 },
  };
  r.get('/admin/stations', ...admin, (req, res) => {
    const stations = db.prepare('SELECT * FROM stations ORDER BY name').all();
    for (const s of stations) s.chargers = db.prepare('SELECT * FROM chargers WHERE station_id = ? ORDER BY label').all(s.id);
    res.json(stations);
  });
  r.post('/admin/stations', ...admin, (req, res) => {
    const b = validate(req.body, stationRules);
    if (db.prepare('SELECT 1 FROM stations WHERE name = ?').get(b.name)) throw new ApiError(409, 'A station with this name already exists.');
    const info = db.prepare('INSERT INTO stations (name, address, lat, lng, open_hours, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(b.name, b.address, b.lat, b.lng, b.open_hours || '24/7', clock());
    res.status(201).json(db.prepare('SELECT * FROM stations WHERE id = ?').get(info.lastInsertRowid));
  });
  r.put('/admin/stations/:id', ...admin, (req, res) => {
    const sid = id(req);
    const b = validate(req.body, stationRules);
    if (!db.prepare('SELECT 1 FROM stations WHERE id = ?').get(sid)) throw new ApiError(404, 'Station not found.');
    if (db.prepare('SELECT 1 FROM stations WHERE name = ? AND id <> ?').get(b.name, sid)) throw new ApiError(409, 'A station with this name already exists.');
    db.prepare('UPDATE stations SET name = ?, address = ?, lat = ?, lng = ?, open_hours = ? WHERE id = ?').run(b.name, b.address, b.lat, b.lng, b.open_hours || '24/7', sid);
    res.json(db.prepare('SELECT * FROM stations WHERE id = ?').get(sid));
  });
  r.delete('/admin/stations/:id', ...admin, (req, res) => {
    const sid = id(req);
    if (!db.prepare('SELECT 1 FROM stations WHERE id = ?').get(sid)) throw new ApiError(404, 'Station not found.');
    const busy = db.prepare(`SELECT 1 FROM reservations r JOIN chargers c ON c.id = r.charger_id
                             WHERE c.station_id = ? AND r.status IN ('Confirmed','CheckedIn')`).get(sid);
    if (busy) throw new ApiError(409, 'This station has upcoming bookings or an active session and cannot be deleted.');
    db.prepare('DELETE FROM stations WHERE id = ?').run(sid);
    res.json({ ok: true });
  });

  const chargerRules = {
    label: { type: 'string', required: true, min: 1, max: 20 },
    connector_type: { type: 'string', required: true, oneOf: CONNECTORS },
    current_type: { type: 'string', required: true, oneOf: ['AC', 'DC'] },
    power_kw: { type: 'number', required: true, min: 1, max: 400 },
    price_per_kwh: { type: 'number', required: true, min: 0.01, max: 20 },
  };
  r.post('/admin/stations/:id/chargers', ...admin, (req, res) => {
    const sid = id(req);
    const b = validate(req.body, chargerRules);
    if (!db.prepare('SELECT 1 FROM stations WHERE id = ?').get(sid)) throw new ApiError(404, 'Station not found.');
    if (db.prepare('SELECT 1 FROM chargers WHERE station_id = ? AND label = ?').get(sid, b.label)) throw new ApiError(409, 'This station already has a charger with this label.');
    const info = db.prepare(`INSERT INTO chargers (station_id, label, connector_type, current_type, power_kw, price_per_kwh, status, device_key, updated_at)
                             VALUES (?, ?, ?, ?, ?, ?, 'Available', ?, ?)`)
      .run(sid, b.label, b.connector_type, b.current_type, b.power_kw, b.price_per_kwh, 'dev-' + crypto.randomBytes(6).toString('hex'), clock());
    res.status(201).json(db.prepare('SELECT * FROM chargers WHERE id = ?').get(info.lastInsertRowid));
  });
  r.put('/admin/chargers/:id', ...admin, (req, res) => {
    const cid = id(req);
    const b = validate(req.body, chargerRules);
    const c = db.prepare('SELECT * FROM chargers WHERE id = ?').get(cid);
    if (!c) throw new ApiError(404, 'Charger not found.');
    if (db.prepare('SELECT 1 FROM chargers WHERE station_id = ? AND label = ? AND id <> ?').get(c.station_id, b.label, cid)) throw new ApiError(409, 'This station already has a charger with this label.');
    db.prepare('UPDATE chargers SET label = ?, connector_type = ?, current_type = ?, power_kw = ?, price_per_kwh = ?, updated_at = ? WHERE id = ?')
      .run(b.label, b.connector_type, b.current_type, b.power_kw, b.price_per_kwh, clock(), cid);
    res.json(db.prepare('SELECT * FROM chargers WHERE id = ?').get(cid));
  });
  // STN-03: the admin can set Available or Out of Service. Reserved and Occupied follow the bookings and sessions.
  r.put('/admin/chargers/:id/status', ...admin, (req, res) => {
    const cid = id(req);
    const b = validate(req.body, { status: { type: 'string', required: true, oneOf: CHARGER_STATUSES } });
    const c = db.prepare('SELECT * FROM chargers WHERE id = ?').get(cid);
    if (!c) throw new ApiError(404, 'Charger not found.');
    if (b.status === 'Reserved' || b.status === 'Occupied') throw new ApiError(400, 'Reserved and Occupied are set automatically by bookings and sessions. Choose Available or Out of Service.');
    if (b.status === 'Out of Service' && sessions.activeOnCharger(cid)) throw new ApiError(409, 'This charger has an active session. Wait until it ends.');
    db.prepare('UPDATE chargers SET status = ?, updated_at = ? WHERE id = ?').run(b.status === 'Out of Service' ? 'Out of Service' : 'Available', clock(), cid);
    refreshCharger(db, cid, clock());
    res.json(db.prepare('SELECT * FROM chargers WHERE id = ?').get(cid));
  });
  r.delete('/admin/chargers/:id', ...admin, (req, res) => {
    const cid = id(req);
    if (!db.prepare('SELECT 1 FROM chargers WHERE id = ?').get(cid)) throw new ApiError(404, 'Charger not found.');
    if (db.prepare("SELECT 1 FROM reservations WHERE charger_id = ? AND status IN ('Confirmed','CheckedIn')").get(cid))
      throw new ApiError(409, 'This charger has upcoming bookings or an active session and cannot be deleted.');
    db.prepare('DELETE FROM chargers WHERE id = ?').run(cid);
    res.json({ ok: true });
  });

  // ---------- Admin: users (ADM-03) ----------
  r.get('/admin/users', ...admin, (req, res) => {
    res.json(db.prepare(`SELECT u.id, u.name, u.email, u.phone, u.role, u.status, u.created_at,
                                (SELECT COUNT(*) FROM reservations r WHERE r.user_id = u.id) AS reservations,
                                (SELECT COUNT(*) FROM vehicles v WHERE v.user_id = u.id) AS vehicles
                         FROM users u ORDER BY u.role, u.name`).all());
  });
  r.put('/admin/users/:id/status', ...admin, (req, res) => {
    const uid = id(req);
    const b = validate(req.body, { status: { type: 'string', required: true, oneOf: ['active', 'suspended'] } });
    if (uid === req.user.id) throw new ApiError(400, 'You cannot suspend your own account.');
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(uid);
    if (!u) throw new ApiError(404, 'User not found.');
    db.prepare('UPDATE users SET status = ? WHERE id = ?').run(b.status, uid);
    if (b.status === 'suspended') {
      // A suspended driver's upcoming bookings are cancelled so the chargers are freed.
      const upcoming = db.prepare("SELECT id, charger_id FROM reservations WHERE user_id = ? AND status = 'Confirmed'").all(uid);
      for (const x of upcoming) { db.prepare("UPDATE reservations SET status = 'Cancelled' WHERE id = ?").run(x.id); refreshCharger(db, x.charger_id, clock()); }
    }
    res.json(publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(uid)));
  });
  r.delete('/admin/users/:id', ...admin, (req, res) => {
    const uid = id(req);
    if (uid === req.user.id) throw new ApiError(400, 'You cannot delete your own account.');
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(uid);
    if (!u) throw new ApiError(404, 'User not found.');
    if (db.prepare("SELECT 1 FROM sessions WHERE user_id = ? AND status = 'Active'").get(uid)) throw new ApiError(409, 'This user has an active charging session.');
    const chargers = db.prepare("SELECT DISTINCT charger_id FROM reservations WHERE user_id = ? AND status = 'Confirmed'").all(uid);
    db.prepare('DELETE FROM users WHERE id = ?').run(uid);
    for (const c of chargers) refreshCharger(db, c.charger_id, clock());
    res.json({ ok: true });
  });

  // ---------- Admin: dashboard (ADM-01) ----------
  r.get('/admin/dashboard', ...admin, (req, res) => {
    const now = clock();
    const d = new Date(now);
    const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const one = (sql, ...p) => db.prepare(sql).get(...p);
    const byStatus = Object.fromEntries(CHARGER_STATUSES.map((s) => [s, 0]));
    for (const row of db.prepare('SELECT status, COUNT(*) AS n FROM chargers GROUP BY status').all()) byStatus[row.status] = row.n;
    res.json({
      active_stations: one(`SELECT COUNT(DISTINCT station_id) AS n FROM chargers WHERE status <> 'Out of Service'`).n,
      total_stations: one('SELECT COUNT(*) AS n FROM stations').n,
      total_chargers: one('SELECT COUNT(*) AS n FROM chargers').n,
      chargers_by_status: byStatus,
      sessions_today: one('SELECT COUNT(*) AS n FROM sessions WHERE started_at >= ?', dayStart).n,
      active_sessions: one("SELECT COUNT(*) AS n FROM sessions WHERE status = 'Active'").n,
      energy_today_kwh: round2(one('SELECT COALESCE(SUM(energy_kwh),0) AS n FROM sessions WHERE started_at >= ?', dayStart).n),
      revenue_today: round2(one("SELECT COALESCE(SUM(amount),0) AS n FROM payments WHERE status = 'Approved' AND updated_at >= ?", dayStart).n),
      revenue_total: round2(one("SELECT COALESCE(SUM(amount),0) AS n FROM payments WHERE status = 'Approved'").n),
      pending_payments: one("SELECT COUNT(*) AS n FROM payments WHERE status <> 'Approved'").n,
      upcoming_reservations: one("SELECT COUNT(*) AS n FROM reservations WHERE status = 'Confirmed'").n,
      drivers: one("SELECT COUNT(*) AS n FROM users WHERE role = 'driver'").n,
      recent_sessions: db.prepare('SELECT id FROM sessions ORDER BY started_at DESC LIMIT 8').all().map((x) => sessions.detail(x.id)),
      out_of_service: db.prepare(`SELECT c.id, c.label, s.name AS station_name, c.updated_at FROM chargers c JOIN stations s ON s.id = c.station_id
                                  WHERE c.status = 'Out of Service' ORDER BY c.updated_at DESC`).all(),
    });
  });

  // ---------- IoT sensor messages (IOT-01) ----------
  // Sensors authenticate with their own device key instead of a user login.
  r.post('/iot/messages', (req, res) => res.json(iot.handle(req.body)));
  r.get('/admin/iot/log', ...admin, (req, res) => res.json(iot.recent(40)));
  r.get('/admin/iot/devices', ...admin, (req, res) => {
    res.json(db.prepare(`SELECT c.id, c.label, c.status, c.device_key, s.name AS station_name,
                                (SELECT se.id FROM sessions se WHERE se.charger_id = c.id AND se.status = 'Active') AS active_session_id,
                                (SELECT se.energy_kwh FROM sessions se WHERE se.charger_id = c.id AND se.status = 'Active') AS energy_kwh
                         FROM chargers c JOIN stations s ON s.id = c.station_id ORDER BY s.name, c.label`).all());
  });

  return r;
}

module.exports = { buildRouter };
