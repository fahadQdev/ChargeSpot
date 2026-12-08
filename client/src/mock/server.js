/**
 * In-browser demo backend. Used only by the demo build (VITE_DEMO=1) so the app can be
 * tried from a link without installing Node.js or PostgreSQL. It follows the same rules
 * as the real server (no double booking, opening hours, no-show release, cost, roles),
 * but keeps data in this browser only.
 */
const UI2 = import.meta.env.VITE_UI !== '1';
const KEY = UI2 ? 'chargespot_demo_v2c' : 'chargespot_demo_v1';
// The second design uses its own demo logins.
const ADMIN_LOGIN = UI2 ? ['network.admin@chargespot.sa', 'Network@2026'] : ['admin@chargespot.sa', 'Admin@123'];
const DRIVER_LOGIN = UI2 ? ['ahmed.driver@chargespot.sa', 'Charge@2026'] : ['driver@chargespot.sa', 'Driver@123'];
const TZ = 'Asia/Riyadh';
const GRACE_MIN = 15;
const REMINDER_MIN = 30;
const SPEED = 60; // charging runs 60x faster than real time in the demo

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = (m) => new HttpError(400, m);
const forbidden = (m = 'This action is not allowed for your role') => new HttpError(403, m);
const notFound = (m = 'Not found') => new HttpError(404, m);
const conflict = (m) => new HttpError(409, m);

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const now = () => new Date();
const iso = (d) => new Date(d).toISOString();
const code = (prefix, len = 8) => {
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < len; i++) s += a[Math.floor(Math.random() * a.length)];
  return prefix + s;
};
const riyadhDay = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: TZ });
const riyadhTime = (d) => new Date(d).toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });
function haversine(lat1, lng1, lat2, lng2) {
  const r = (x) => (x * Math.PI) / 180;
  const a = Math.sin(r(lat2 - lat1) / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lng2 - lng1) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
}

/* ---------------- seed ---------------- */
function seed() {
  let s = 42;
  const rnd = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  const db = { seq: {}, users: [], vehicles: [], payment_methods: [], stations: [], chargers: [], reservations: [], sessions: [],
    payments: [], notifications: [], audit: [], alerts: [], sensor_log: [], backups: [], resets: [] };
  db.next = (t) => (db.seq[t] = (db.seq[t] || 0) + 1);
  const add = (t, row) => { const r = { id: db.next(t), ...row }; db[t].push(r); return r; };
  const created = iso(new Date(Date.now() - 40 * 86400000));
  [['Moaid Ajlan', ADMIN_LOGIN[0], '0550000001', ADMIN_LOGIN[1], 'admin'], ['Operations Admin', 'ops@chargespot.sa', '0550000002', ADMIN_LOGIN[1], 'admin'],
   [UI2 ? 'Ahmed Alqahtani' : 'Sara Alqahtani', DRIVER_LOGIN[0], '0551234567', DRIVER_LOGIN[1], 'driver'], ['Khalid Alharbi', 'khalid@example.com', '0559876543', 'Driver@123', 'driver'],
   ['Noura Alsubaie', 'noura@example.com', '0555551234', 'Driver@123', 'driver'], ['Faisal Alotaibi', 'faisal@example.com', '0554443322', 'Driver@123', 'driver']]
    .forEach(([name, email, phone, password, role]) => add('users', { name, email, phone, password, role, status: 'active', created_at: created }));
  [[3, 'ABC 1234', 'Lucid Air', 'CCS2', 112], [3, 'XYZ 5678', 'Nissan Leaf', 'CHAdeMO', 40], [4, 'KHL 2020', 'Tesla Model 3', 'CCS2', 60],
   [5, 'NRA 7777', 'Hyundai Ioniq 5', 'CCS2', 77], [6, 'FSL 3030', 'BYD Atto 3', 'Type2', 60]]
    .forEach(([user_id, plate_number, model, connector_type, battery_kwh]) => add('vehicles', { user_id, plate_number, model, connector_type, battery_kwh }));
  [[3, 'Visa', '4242'], [4, 'Mastercard', '4444'], [5, 'Visa', '1881'], [6, 'Visa', '0005']]
    .forEach(([user_id, brand, last4]) => add('payment_methods', { user_id, brand, last4, exp_month: 12, exp_year: 2029, token: 'tok_seed', is_default: true }));
  [['Imam University Charging Hub', 'Al Imam Muhammad Ibn Saud Islamic University, Othman Bin Affan Rd, Riyadh', 24.815, 46.71, '00:00:00', '23:59:00'],
   ['King Fahd Road EV Plaza', 'King Fahd Rd, Al Olaya, Riyadh', 24.7136, 46.6753, '06:00:00', '23:59:00'],
   ['Riyadh Park Fast Charge', 'Riyadh Park Mall, Northern Ring Rd, Riyadh', 24.7556, 46.6297, '09:00:00', '23:59:00'],
   ['Granada Center Station', 'Eastern Ring Rd, Granada, Riyadh', 24.7905, 46.7275, '00:00:00', '23:59:00'],
   ['Diriyah Gate Chargers', 'Diriyah, Riyadh', 24.734, 46.575, '08:00:00', '22:00:00'],
   ['King Khalid Airport EV Park', 'Terminal 5 parking, King Khalid International Airport', 24.9576, 46.6988, '00:00:00', '23:59:00']]
    .forEach(([name, address, lat, lng, open_time, close_time]) => add('stations', { name, address, lat, lng, open_time, close_time, is_deleted: false }));
  const ch = [[1, 'A1', 'CCS2', 'DC', 150, 1.05], [1, 'A2', 'CCS2', 'DC', 150, 1.05], [1, 'B1', 'Type2', 'AC', 22, 0.65], [1, 'B2', 'CHAdeMO', 'DC', 50, 0.9],
    [2, 'P1', 'CCS2', 'DC', 120, 1.1], [2, 'P2', 'Type2', 'AC', 22, 0.7], [2, 'P3', 'Type2', 'AC', 11, 0.6],
    [3, 'F1', 'CCS2', 'DC', 350, 1.35], [3, 'F2', 'CCS2', 'DC', 350, 1.35], [3, 'F3', 'CHAdeMO', 'DC', 50, 0.95],
    [4, 'G1', 'Type2', 'AC', 22, 0.6], [4, 'G2', 'CCS2', 'DC', 60, 0.85], [4, 'G3', 'GB/T', 'DC', 60, 0.85],
    [5, 'D1', 'CCS2', 'DC', 180, 1.2], [5, 'D2', 'Type2', 'AC', 22, 0.75],
    [6, 'K1', 'CCS2', 'DC', 150, 1.15], [6, 'K2', 'CCS2', 'DC', 150, 1.15], [6, 'K3', 'Type2', 'AC', 22, 0.7], [6, 'K4', 'CHAdeMO', 'DC', 50, 0.95], [6, 'K5', 'Type2', 'AC', 7.4, 0.55]];
  ch.forEach(([station_id, label, connector_type, current_type, power_kw, price_per_kwh]) =>
    add('chargers', { station_id, label, connector_type, current_type, power_kw, price_per_kwh, status: 'Available', is_deleted: false, last_seen: iso(now()) }));
  db.chargers[12].status = 'Out of Service';
  add('alerts', { charger_id: 13, type: 'fault', message: 'Charger G3 (#13) reported a fault: Ground fault detected', status: 'Open', created_at: iso(new Date(Date.now() - 3600000)) });
  [1, 5, 8, 16].forEach((id) => add('audit', { entity: 'charger', entity_id: id, action: 'create', changed_by: 1, old_value: null, new_value: { label: ch[id - 1][1] }, created_at: created }));

  // 30 days of history
  const vByUser = { 3: 1, 4: 3, 5: 4, 6: 5 };
  const conn = { 1: 'CCS2', 3: 'CCS2', 4: 'CCS2', 5: 'Type2' };
  for (let day = 30; day >= 1; day--) {
    const count = 3 + Math.floor(rnd() * 6);
    for (let k = 0; k < count; k++) {
      const uid = 3 + Math.floor(rnd() * 4);
      const vid = vByUser[uid];
      const opts = db.chargers.filter((c) => c.connector_type === conn[vid] && c.id !== 13);
      const c = opts[Math.floor(rnd() * opts.length)];
      const d = new Date(); d.setUTCHours(0, 0, 0, 0);
      const start = new Date(d.getTime() - day * 86400000 + (5 + Math.floor(rnd() * 12)) * 3600000 + k * 7 * 60000);
      const dur = [30, 45, 60, 90][Math.floor(rnd() * 4)];
      const roll = rnd();
      const status = roll < 0.08 ? 'Cancelled' : roll < 0.13 ? 'Expired' : 'Completed';
      const r = add('reservations', { reference: code('CS-'), user_id: uid, vehicle_id: vid, charger_id: c.id, start_time: iso(start),
        end_time: iso(start.getTime() + dur * 60000), status, reminder_sent: true, created_at: iso(start.getTime() - 86400000) });
      if (status !== 'Completed') continue;
      const energy = round2(Math.min(c.power_kw, 120) * (dur / 60) * (0.35 + rnd() * 0.3));
      const cost = round2(energy * c.price_per_kwh);
      const ended = iso(start.getTime() + (dur - 5) * 60000);
      const sess = add('sessions', { reservation_id: r.id, user_id: uid, charger_id: c.id, started_at: iso(start.getTime() + 180000), ended_at: ended,
        energy_kwh: energy, price_per_kwh: c.price_per_kwh, cost, status: 'Completed' });
      add('payments', { session_id: sess.id, user_id: uid, payment_method_id: uid - 2, amount: cost, status: 'Paid', gateway_ref: code('GW-'), receipt_no: code('RC-'), created_at: ended });
    }
  }
  add('notifications', { user_id: 3, type: 'welcome', message: 'Welcome to ChargeSpot! This is the demo version: your data stays in this browser.', is_read: false, created_at: iso(now()) });
  delete db.next;
  return db;
}

let db;
function load() {
  try { const raw = localStorage.getItem(KEY); if (raw) { db = JSON.parse(raw); return; } } catch { /* no storage */ }
  db = seed();
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* ignore */ } }
const nextId = (t) => (db.seq[t] = (db.seq[t] || 0) + 1);
const insert = (t, row) => { const r = { id: nextId(t), ...row }; db[t].push(r); return r; };
export function resetDemo() { db = seed(); save(); }

/* ---------------- helpers ---------------- */
const pubUser = (u) => ({ id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role, status: u.status });
const notify = (user_id, type, message) => insert('notifications', { user_id, type, message, is_read: false, created_at: iso(now()) });
const notifyAdmins = (type, message) => db.users.filter((u) => u.role === 'admin' && u.status === 'active').forEach((u) => notify(u.id, type, message));
const audit = (entity, entity_id, action, by, oldV, newV) => insert('audit', { entity, entity_id, action, changed_by: by, old_value: oldV, new_value: newV, created_at: iso(now()) });
const station = (id) => db.stations.find((s) => s.id === id && !s.is_deleted);
const charger = (id) => db.chargers.find((c) => c.id === id && !c.is_deleted);
const active = (r) => ['Confirmed', 'CheckedIn'].includes(r.status);
const overlaps = (a1, a2, b1, b2) => new Date(a1) < new Date(b2) && new Date(b1) < new Date(a2);

function refreshCharger(c) {
  if (!c || c.status === 'Out of Service') return;
  const t = now();
  if (db.sessions.some((s) => s.charger_id === c.id && s.status === 'Active')) c.status = 'Occupied';
  else if (db.reservations.some((r) => r.charger_id === c.id && r.status === 'Confirmed'
    && new Date(r.start_time) <= new Date(t.getTime() + 15 * 60000) && new Date(r.start_time).getTime() + GRACE_MIN * 60000 > t)) c.status = 'Reserved';
  else c.status = 'Available';
}

function logSensor(charger_ref, payload, accepted, reason) {
  insert('sensor_log', { charger_ref: String(charger_ref), payload: JSON.stringify(payload), accepted, reason: reason || null, created_at: iso(now()) });
  if (db.sensor_log.length > 300) db.sensor_log.splice(0, db.sensor_log.length - 300);
}

function pay(sess, pmId) {
  const pm = pmId ? db.payment_methods.find((p) => p.id === pmId && p.user_id === sess.user_id)
    : db.payment_methods.filter((p) => p.user_id === sess.user_id).sort((a, b) => b.is_default - a.is_default)[0];
  if (pmId && !pm) throw notFound('Payment method not found');
  if (!pm) {
    notify(sess.user_id, 'payment', `Session cost ${sess.cost.toFixed(2)} SAR is waiting for payment. Please add a payment method.`);
    return insert('payments', { session_id: sess.id, user_id: sess.user_id, payment_method_id: null, amount: sess.cost, status: 'Pending', gateway_ref: null, receipt_no: null, created_at: iso(now()) });
  }
  const ok = !pm.token.startsWith('tok_fail');
  const p = insert('payments', { session_id: sess.id, user_id: sess.user_id, payment_method_id: pm.id, amount: sess.cost, status: ok ? 'Paid' : 'Failed',
    gateway_ref: ok ? code('GW-') : null, receipt_no: ok ? code('RC-') : null, created_at: iso(now()) });
  notify(sess.user_id, 'payment', ok ? `Payment of ${sess.cost.toFixed(2)} SAR received. Receipt ${p.receipt_no}.`
    : `Payment of ${sess.cost.toFixed(2)} SAR failed: Card declined by issuer. Please try another card.`);
  return p;
}

function finish(sess, energy) {
  if (sess.status !== 'Active') throw conflict('Session already completed');
  sess.energy_kwh = round2(Math.max(sess.energy_kwh, energy ?? 0) * 1000) / 1000;
  sess.cost = round2(sess.energy_kwh * sess.price_per_kwh);
  sess.status = 'Completed'; sess.ended_at = iso(now());
  const r = db.reservations.find((x) => x.id === sess.reservation_id);
  if (r) r.status = 'Completed';
  notify(sess.user_id, 'session_ended', `Charging finished: ${sess.energy_kwh.toFixed(2)} kWh delivered, cost ${sess.cost.toFixed(2)} SAR.`);
  const p = pay(sess);
  refreshCharger(charger(sess.charger_id));
  return { session: sess, payment: p };
}

/** Time-based jobs: simulated sensor readings, no-show release, reminders. */
function tick() {
  const t = now();
  db.sessions.filter((s) => s.status === 'Active').forEach((s) => {
    const c = charger(s.charger_id);
    const r = db.reservations.find((x) => x.id === s.reservation_id);
    const v = r && db.vehicles.find((x) => x.id === r.vehicle_id);
    const hours = ((t - new Date(s.started_at)) / 3600000) * SPEED;
    const energy = Math.round(c.power_kw * Math.min(hours, 10) * 1000) / 1000;
    const target = (v?.battery_kwh || 60) * 0.7;
    if (energy >= target) { logSensor(c.id, { event: 'charging_complete', energy_kwh: round2(target) }, true); finish(s, round2(target)); }
    else if (energy > s.energy_kwh + 0.5) { s.energy_kwh = energy; logSensor(c.id, { event: 'charging', energy_kwh: energy }, true); }
  });
  db.reservations.filter((r) => r.status === 'Confirmed' && new Date(r.start_time).getTime() + GRACE_MIN * 60000 < t).forEach((r) => {
    r.status = 'Expired';
    notify(r.user_id, 'booking_expired', `Booking ${r.reference} expired because there was no check-in within ${GRACE_MIN} minutes.`);
    refreshCharger(charger(r.charger_id));
  });
  db.reservations.filter((r) => r.status === 'Confirmed' && !r.reminder_sent && new Date(r.start_time) > t
    && new Date(r.start_time) <= new Date(t.getTime() + REMINDER_MIN * 60000)).forEach((r) => {
    r.reminder_sent = true;
    notify(r.user_id, 'reminder', `Reminder: booking ${r.reference} starts in ${Math.max(1, Math.round((new Date(r.start_time) - t) / 60000))} minutes.`);
  });
  db.chargers.forEach(refreshCharger);
}

/* ---------------- validation helpers ---------------- */
const pwRule = (p) => {
  if (!p || p.length < 8 || !/[A-Z]/.test(p) || !/[a-z]/.test(p) || !/[0-9]/.test(p)) {
    throw bad('Invalid input: password - at least 8 characters with an upper-case letter, a lower-case letter and a digit');
  }
};
const phoneRule = (p) => { if (!/^05\d{8}$/.test(p || '')) throw bad('Invalid input: phone - must be a Saudi mobile number like 05XXXXXXXX'); };
const emailRule = (e) => { if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e || '')) throw bad('Invalid input: email - Invalid email address'); };
const CONNECTORS = ['Type2', 'CCS2', 'CHAdeMO', 'GB/T'];
function luhn(n) { let s = 0, d = false; for (let i = n.length - 1; i >= 0; i--) { let x = +n[i]; if (d) { x *= 2; if (x > 9) x -= 9; } s += x; d = !d; } return s % 10 === 0; }

function checkWindow(start, end) {
  const m = (end - start) / 60000;
  if (Number.isNaN(m)) throw bad('Invalid input: start_time - must be a valid date-time');
  if (m < 15 || m > 240) throw bad('Reservation length must be between 15 and 240 minutes');
  if (start < new Date(Date.now() - 5 * 60000)) throw bad('Reservation cannot start in the past');
  if (start > new Date(Date.now() + 30 * 86400000)) throw bad('Reservations can be made up to 30 days ahead');
}
function checkHours(st, start, end) {
  if (st.open_time === '00:00:00' && st.close_time >= '23:59:00') return;
  const s = riyadhTime(start), e = riyadhTime(end);
  if (riyadhDay(start) !== riyadhDay(end) || s < st.open_time.slice(0, 5) || e > st.close_time.slice(0, 5)) {
    throw bad(`Station is open ${st.open_time.slice(0, 5)}-${st.close_time.slice(0, 5)}; choose a time inside opening hours`);
  }
}
const OVERLAP = 'This charger is already booked for part of that time. Please choose another time or charger.';

/* ---------------- reports ---------------- */
function isoWeek(dstr) {
  const d = new Date(dstr + 'T00:00:00Z');
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  const first = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const w = 1 + Math.round(((d - first) / 86400000 - 3 + ((first.getUTCDay() + 6) % 7)) / 7);
  return `${d.getUTCFullYear()}-W${String(w).padStart(2, '0')}`;
}
function bucketOf(period, dstr) { return period === 'daily' ? dstr : period === 'weekly' ? isoWeek(dstr) : dstr.slice(0, 7); }
function usageReport(period = 'daily', from, to) {
  const today = riyadhDay(now());
  const back = period === 'daily' ? 13 : period === 'weekly' ? 83 : 160;
  const f = from || riyadhDay(Date.now() - back * 86400000);
  const tt = to || today;
  const labels = [];
  for (let d = new Date(f + 'T12:00:00Z'); riyadhDay(d) <= tt; d = new Date(d.getTime() + 86400000)) {
    const b = bucketOf(period, riyadhDay(d));
    if (!labels.includes(b)) labels.push(b);
  }
  const rows = labels.map((l) => ({ period_label: l, reservations: 0, cancelled: 0, no_shows: 0, sessions: 0, energy_kwh: 0, revenue_sar: 0 }));
  const byL = Object.fromEntries(rows.map((r) => [r.period_label, r]));
  const inRange = (d) => { const x = riyadhDay(d); return x >= f && x <= tt; };
  db.reservations.forEach((r) => { if (!inRange(r.start_time)) return; const row = byL[bucketOf(period, riyadhDay(r.start_time))]; if (!row) return;
    row.reservations++; if (r.status === 'Cancelled') row.cancelled++; if (r.status === 'Expired') row.no_shows++; });
  db.sessions.filter((s) => s.status === 'Completed').forEach((s) => { if (!inRange(s.started_at)) return; const row = byL[bucketOf(period, riyadhDay(s.started_at))]; if (!row) return;
    row.sessions++; row.energy_kwh = round2(row.energy_kwh + s.energy_kwh); });
  db.payments.filter((p) => p.status === 'Paid').forEach((p) => { if (!inRange(p.created_at)) return; const row = byL[bucketOf(period, riyadhDay(p.created_at))]; if (!row) return;
    row.revenue_sar = round2(row.revenue_sar + p.amount); });
  const totals = rows.reduce((t, r) => ({ reservations: t.reservations + r.reservations, cancelled: t.cancelled + r.cancelled, no_shows: t.no_shows + r.no_shows,
    sessions: t.sessions + r.sessions, energy_kwh: round2(t.energy_kwh + r.energy_kwh), revenue_sar: round2(t.revenue_sar + r.revenue_sar) }),
  { reservations: 0, cancelled: 0, no_shows: 0, sessions: 0, energy_kwh: 0, revenue_sar: 0 });
  return { period, generated_at: iso(now()), rows, totals };
}
export function reportCsv(path) {
  load(); const q = new URLSearchParams(path.split('?')[1] || '');
  const r = usageReport(q.get('period') || 'daily', q.get('from') || undefined, q.get('to') || undefined);
  const cols = ['period_label', 'reservations', 'cancelled', 'no_shows', 'sessions', 'energy_kwh', 'revenue_sar'];
  const lines = ['Period,Reservations,Cancelled,No-shows,Sessions,Energy (kWh),Revenue (SAR)', ...r.rows.map((x) => cols.map((c) => x[c]).join(',')),
    ['TOTAL', ...cols.slice(1).map((c) => r.totals[c])].join(',')];
  return lines.join('\n') + '\n';
}

/* ---------------- router ---------------- */
function enrichRes(r) {
  const c = db.chargers.find((x) => x.id === r.charger_id);
  const st = db.stations.find((x) => x.id === c.station_id);
  const v = db.vehicles.find((x) => x.id === r.vehicle_id) || {};
  return { ...r, station_name: st.name, address: st.address, charger_label: c.label, connector_type: c.connector_type, power_kw: c.power_kw,
    price_per_kwh: c.price_per_kwh, plate_number: v.plate_number, vehicle_model: v.model };
}
function enrichSession(s) {
  const c = db.chargers.find((x) => x.id === s.charger_id);
  const st = db.stations.find((x) => x.id === c.station_id);
  const r = db.reservations.find((x) => x.id === s.reservation_id);
  const p = db.payments.filter((x) => x.session_id === s.id).at(-1);
  const pm = p && db.payment_methods.find((x) => x.id === p.payment_method_id);
  return { ...s, station_name: st.name, charger_label: c.label, power_kw: c.power_kw, reference: r?.reference, payment_id: p?.id, payment_status: p?.status,
    receipt_no: p?.receipt_no, paid_amount: p?.amount, paid_at: p?.created_at, card_brand: pm?.brand, card_last4: pm?.last4 };
}

function handle(method, path, body, user) {
  const [p, qs] = path.split('?');
  const q = new URLSearchParams(qs || '');
  const seg = p.split('/').filter(Boolean);
  const is = (m, pattern) => {
    if (m !== method) return null;
    const ps = pattern.split('/').filter(Boolean);
    if (ps.length !== seg.length) return null;
    const params = {};
    for (let i = 0; i < ps.length; i++) {
      if (ps[i].startsWith(':')) params[ps[i].slice(1)] = decodeURIComponent(seg[i]);
      else if (ps[i] !== seg[i]) return null;
    }
    return params;
  };
  const needUser = () => { if (!user) throw new HttpError(401, 'Authentication required'); return user; };
  const driver = () => { const u = needUser(); if (u.role !== 'driver') throw forbidden(); return u; };
  const admin = () => { const u = needUser(); if (u.role !== 'admin') throw forbidden(); return u; };
  let m;

  /* auth */
  if (is('POST', 'auth/login')) {
    const u = db.users.find((x) => x.email === String(body.email || '').trim().toLowerCase());
    if (!u || u.password !== body.password) throw new HttpError(401, 'Incorrect email or password');
    if (u.status !== 'active') throw forbidden('Account is suspended. Please contact support.');
    return { token: 'demo-' + u.id, user: pubUser(u) };
  }
  if (is('POST', 'auth/register')) {
    const email = String(body.email || '').trim().toLowerCase();
    if (!body.name || body.name.trim().length < 2) throw bad('Invalid input: name - Too small');
    emailRule(email); phoneRule(body.phone); pwRule(body.password);
    if (db.users.some((u) => u.email === email)) throw conflict('An account with this email already exists');
    const u = insert('users', { name: body.name.trim(), email, phone: body.phone, password: body.password, role: 'driver', status: 'active', created_at: iso(now()) });
    notify(u.id, 'welcome', 'Welcome to ChargeSpot! Add your vehicle to see compatible chargers.');
    return { token: 'demo-' + u.id, user: pubUser(u) };
  }
  if (is('GET', 'auth/me')) return pubUser(needUser());
  if (is('POST', 'auth/forgot-password')) {
    const u = db.users.find((x) => x.email === String(body.email || '').trim().toLowerCase());
    const out = { message: 'If this email is registered, a reset code has been sent.' };
    if (u) { const otp = String(Math.floor(100000 + Math.random() * 900000)); db.resets = db.resets.filter((r) => r.user_id !== u.id);
      db.resets.push({ user_id: u.id, otp, expires: Date.now() + 600000 }); out.demo_otp = otp; }
    return out;
  }
  if (is('POST', 'auth/reset-password')) {
    const u = db.users.find((x) => x.email === String(body.email || '').trim().toLowerCase());
    const r = u && db.resets.find((x) => x.user_id === u.id && x.otp === body.otp && x.expires > Date.now());
    if (!r) throw bad('Reset code is invalid or expired');
    pwRule(body.new_password); u.password = body.new_password; db.resets = db.resets.filter((x) => x !== r);
    return { message: 'Password updated. You can now log in.' };
  }

  /* stations */
  if (is('GET', 'stations')) {
    const lat = q.has('lat') ? +q.get('lat') : undefined, lng = q.has('lng') ? +q.get('lng') : undefined;
    const conn = q.get('connector'), maxP = q.has('max_price') ? +q.get('max_price') : undefined, radius = q.has('radius_km') ? +q.get('radius_km') : undefined;
    const term = (q.get('q') || '').trim().toLowerCase();
    let list = db.stations.filter((s) => !s.is_deleted && (!term || s.name.toLowerCase().includes(term) || s.address.toLowerCase().includes(term))).map((s) => {
      let cs = db.chargers.filter((c) => c.station_id === s.id && !c.is_deleted);
      if (conn) cs = cs.filter((c) => c.connector_type === conn);
      if (maxP !== undefined) cs = cs.filter((c) => c.price_per_kwh <= maxP);
      return { ...s, distance_km: lat !== undefined ? round2(haversine(lat, lng, s.lat, s.lng)) : null, matching_chargers: cs.length,
        available_chargers: cs.filter((c) => c.status === 'Available').length, min_price: cs.length ? Math.min(...cs.map((c) => c.price_per_kwh)) : null,
        connectors: [...new Set(cs.map((c) => c.connector_type))], max_power_kw: cs.length ? Math.max(...cs.map((c) => c.power_kw)) : null };
    });
    list = list.filter((s) => s.matching_chargers > 0 || (!conn && maxP === undefined));
    if (q.get('available_only') === 'true') list = list.filter((s) => s.available_chargers > 0);
    if (radius && lat !== undefined) list = list.filter((s) => s.distance_km <= radius);
    const sort = q.get('sort') || (lat !== undefined ? 'distance' : 'name');
    list.sort((a, b) => sort === 'distance' ? a.distance_km - b.distance_km : sort === 'price' ? (a.min_price ?? 1e9) - (b.min_price ?? 1e9) : a.name.localeCompare(b.name));
    return list;
  }
  if ((m = is('GET', 'stations/chargers/:id/schedule'))) {
    return db.reservations.filter((r) => r.charger_id === +m.id && active(r) && new Date(r.end_time) > now())
      .sort((a, b) => new Date(a.start_time) - new Date(b.start_time)).map((r) => ({ start_time: r.start_time, end_time: r.end_time }));
  }
  if ((m = is('GET', 'stations/:id'))) {
    const s = station(+m.id); if (!s) throw notFound('Station not found');
    return { ...s, chargers: db.chargers.filter((c) => c.station_id === s.id && !c.is_deleted).sort((a, b) => a.label.localeCompare(b.label)) };
  }

  /* driver profile */
  if (is('PATCH', 'me/profile')) {
    const u = needUser(); if (body.phone) phoneRule(body.phone);
    if (body.name !== undefined && body.name.trim().length < 2) throw bad('Invalid input: name - Too small');
    if (body.name) u.name = body.name.trim(); if (body.phone) u.phone = body.phone; return pubUser(u);
  }
  const vehicleCheck = (v) => {
    const plate = String(v.plate_number || '').trim().toUpperCase();
    if (!/^[A-Z0-9 -]{3,10}$/.test(plate)) throw bad('Invalid input: plate_number - letters, digits and spaces only (3-10)');
    if (!v.model || v.model.trim().length < 2) throw bad('Invalid input: model - Too small');
    if (!CONNECTORS.includes(v.connector_type)) throw bad('Invalid input: connector_type - Invalid option');
    const b = +v.battery_kwh; if (!(b > 0 && b <= 250)) throw bad('Invalid input: battery_kwh - must be between 0 and 250');
    return { plate_number: plate, model: v.model.trim(), connector_type: v.connector_type, battery_kwh: b };
  };
  if (is('GET', 'me/vehicles')) { const u = driver(); return db.vehicles.filter((v) => v.user_id === u.id); }
  if (is('POST', 'me/vehicles')) {
    const u = driver(); const v = vehicleCheck(body);
    if (db.vehicles.some((x) => x.user_id === u.id && x.plate_number === v.plate_number)) throw conflict('You already added a vehicle with this plate number');
    return insert('vehicles', { user_id: u.id, ...v });
  }
  if ((m = is('PUT', 'me/vehicles/:id'))) {
    const u = driver(); const x = db.vehicles.find((v) => v.id === +m.id && v.user_id === u.id); if (!x) throw notFound('Vehicle not found');
    Object.assign(x, vehicleCheck(body)); return x;
  }
  if ((m = is('DELETE', 'me/vehicles/:id'))) {
    const u = driver(); const x = db.vehicles.find((v) => v.id === +m.id && v.user_id === u.id); if (!x) throw notFound('Vehicle not found');
    if (db.reservations.some((r) => r.vehicle_id === x.id && active(r))) throw conflict('This vehicle has an active reservation');
    if (db.reservations.some((r) => r.vehicle_id === x.id)) throw conflict('This vehicle is linked to past bookings and is kept for your history');
    db.vehicles = db.vehicles.filter((v) => v !== x); return null;
  }
  const pmOut = (p) => ({ id: p.id, brand: p.brand, last4: p.last4, exp_month: p.exp_month, exp_year: p.exp_year, is_default: p.is_default });
  if (is('GET', 'me/payment-methods')) { const u = driver(); return db.payment_methods.filter((p) => p.user_id === u.id).map(pmOut); }
  if (is('POST', 'me/payment-methods')) {
    const u = driver(); const num = String(body.card_number || '').replace(/[\s-]/g, '');
    if (!/^\d{13,19}$/.test(num)) throw bad('Invalid input: card_number - must be 13-19 digits');
    if (!/^\d{3,4}$/.test(String(body.cvc || ''))) throw bad('Invalid input: cvc - must be 3 or 4 digits');
    const mm = +body.exp_month, yy = +body.exp_year;
    if (!(mm >= 1 && mm <= 12) || !(yy >= 2024)) throw bad('Invalid input: expiry - use MM/YY');
    if (!luhn(num)) throw bad('Card number is not valid');
    const t = now(); if (yy < t.getFullYear() || (yy === t.getFullYear() && mm < t.getMonth() + 1)) throw bad('Card has expired');
    const mine = db.payment_methods.filter((p) => p.user_id === u.id);
    const def = body.make_default || mine.length === 0;
    if (def) mine.forEach((p) => { p.is_default = false; });
    return pmOut(insert('payment_methods', { user_id: u.id, brand: /^4/.test(num) ? 'Visa' : /^(5[1-5]|2[2-7])/.test(num) ? 'Mastercard' : 'Card', last4: num.slice(-4),
      exp_month: mm, exp_year: yy, token: num === '4000000000000002' ? 'tok_fail' : 'tok_ok', is_default: def }));
  }
  if ((m = is('POST', 'me/payment-methods/:id/default'))) {
    const u = driver(); const x = db.payment_methods.find((p) => p.id === +m.id && p.user_id === u.id); if (!x) throw notFound('Payment method not found');
    db.payment_methods.filter((p) => p.user_id === u.id).forEach((p) => { p.is_default = p === x; }); return { ok: true };
  }
  if ((m = is('DELETE', 'me/payment-methods/:id'))) {
    const u = driver(); const before = db.payment_methods.length;
    db.payment_methods = db.payment_methods.filter((p) => !(p.id === +m.id && p.user_id === u.id));
    if (before === db.payment_methods.length) throw notFound('Payment method not found'); return null;
  }
  if (is('GET', 'me/reservations')) {
    const u = driver(); return db.reservations.filter((r) => r.user_id === u.id).sort((a, b) => new Date(b.start_time) - new Date(a.start_time)).map(enrichRes);
  }
  if (is('GET', 'me/sessions')) {
    const u = driver(); return db.sessions.filter((s) => s.user_id === u.id).sort((a, b) => new Date(b.started_at) - new Date(a.started_at)).map(enrichSession);
  }
  if (is('GET', 'me/notifications')) {
    const u = needUser(); return db.notifications.filter((n) => n.user_id === u.id).sort((a, b) => b.id - a.id).slice(0, 100);
  }
  if (is('POST', 'me/notifications/read-all')) { const u = needUser(); db.notifications.forEach((n) => { if (n.user_id === u.id) n.is_read = true; }); return { ok: true }; }

  /* reservations */
  if (is('POST', 'reservations')) {
    const u = driver(); const start = new Date(body.start_time), end = new Date(body.end_time);
    checkWindow(start, end);
    const c = charger(+body.charger_id); if (!c || !station(c.station_id)) throw notFound('Charger not found');
    if (c.status === 'Out of Service') throw conflict('Charger is out of service');
    const v = db.vehicles.find((x) => x.id === +body.vehicle_id && x.user_id === u.id); if (!v) throw notFound('Vehicle not found in your profile');
    if (v.connector_type !== c.connector_type) throw bad(`Your vehicle uses ${v.connector_type} but this charger is ${c.connector_type}`);
    const st = station(c.station_id); checkHours(st, start, end);
    if (db.reservations.some((r) => r.user_id === u.id && active(r) && overlaps(r.start_time, r.end_time, start, end))) throw conflict('You already have a reservation during this time');
    if (db.reservations.some((r) => r.charger_id === c.id && active(r) && overlaps(r.start_time, r.end_time, start, end))) throw conflict(OVERLAP);
    const r = insert('reservations', { reference: code('CS-'), user_id: u.id, vehicle_id: v.id, charger_id: c.id, start_time: iso(start), end_time: iso(end),
      status: 'Confirmed', reminder_sent: false, created_at: iso(now()) });
    notify(u.id, 'booking_confirmed', `Booking ${r.reference} confirmed at ${st.name} (${c.label}).`);
    refreshCharger(c); return enrichRes(r);
  }
  const own = (id, u) => { const r = db.reservations.find((x) => x.id === +id); if (!r || r.user_id !== u.id) throw notFound('Reservation not found'); return r; };
  if ((m = is('GET', 'reservations/:id'))) return enrichRes(own(m.id, driver()));
  if ((m = is('PATCH', 'reservations/:id'))) {
    const u = driver(); const r = own(m.id, u); const start = new Date(body.start_time), end = new Date(body.end_time);
    checkWindow(start, end);
    if (r.status !== 'Confirmed') throw conflict(`A ${r.status} reservation cannot be changed`);
    const c = charger(r.charger_id); checkHours(station(c.station_id), start, end);
    if (db.reservations.some((x) => x !== r && x.charger_id === c.id && active(x) && overlaps(x.start_time, x.end_time, start, end))) throw conflict(OVERLAP);
    r.start_time = iso(start); r.end_time = iso(end); r.reminder_sent = false;
    notify(u.id, 'booking_changed', `Booking ${r.reference} moved to a new time.`); refreshCharger(c); return r;
  }
  if ((m = is('POST', 'reservations/:id/cancel'))) {
    const u = driver(); const r = own(m.id, u);
    if (r.status !== 'Confirmed') throw conflict(`A ${r.status} reservation cannot be cancelled`);
    r.status = 'Cancelled'; notify(u.id, 'booking_cancelled', `Booking ${r.reference} was cancelled.`); refreshCharger(charger(r.charger_id)); return r;
  }

  /* sessions */
  if (is('POST', 'sessions/start')) {
    const u = driver(); const ref = String(body.reference || '').trim().toUpperCase();
    const r = db.reservations.find((x) => x.reference === ref);
    if (!r) throw notFound('No reservation found with this booking reference');
    if (r.user_id !== u.id) throw forbidden('This booking belongs to another driver');
    if (r.status !== 'Confirmed') throw conflict(`Reservation is ${r.status}, it cannot be checked in`);
    const c = charger(r.charger_id);
    if (c.status === 'Out of Service') throw conflict('Charger is out of service, please contact support');
    const start = new Date(r.start_time).getTime();
    if (Date.now() < start - 15 * 60000) throw bad('Check-in opens 15 minutes before your reservation starts');
    if (Date.now() > start + GRACE_MIN * 60000) throw conflict('The check-in grace period has passed');
    if (db.sessions.some((s) => s.charger_id === c.id && s.status === 'Active')) throw conflict('Charger is still in use by another session');
    const s = insert('sessions', { reservation_id: r.id, user_id: u.id, charger_id: c.id, started_at: iso(now()), ended_at: null, energy_kwh: 0,
      price_per_kwh: c.price_per_kwh, cost: null, status: 'Active' });
    r.status = 'CheckedIn'; c.status = 'Occupied'; logSensor(c.id, { event: 'plugged_in' }, true);
    notify(u.id, 'session_started', `Charging started for booking ${r.reference}.`); return s;
  }
  if (is('GET', 'sessions/active')) {
    const u = driver(); const s = db.sessions.find((x) => x.user_id === u.id && x.status === 'Active'); return s ? enrichSession(s) : null;
  }
  const ownS = (id, u) => { const s = db.sessions.find((x) => x.id === +id); if (!s) throw notFound('Session not found');
    if (s.user_id !== u.id) throw forbidden('This session belongs to another driver'); return s; };
  if ((m = is('POST', 'sessions/:id/stop'))) { const s = ownS(m.id, driver()); return finish(s, s.energy_kwh); }
  if ((m = is('POST', 'sessions/:id/pay'))) {
    const s = ownS(m.id, driver());
    if (s.status !== 'Completed') throw conflict('Session is still active');
    if (db.payments.some((p) => p.session_id === s.id && p.status === 'Paid')) throw conflict('This session is already paid');
    return pay(s, body.payment_method_id ? +body.payment_method_id : undefined);
  }

  /* admin */
  if (is('GET', 'admin/dashboard')) {
    admin(); const today = riyadhDay(now());
    const sToday = db.sessions.filter((s) => riyadhDay(s.started_at) === today);
    const byStatus = { Available: 0, Reserved: 0, Occupied: 0, 'Out of Service': 0 };
    const live = db.chargers.filter((c) => !c.is_deleted); live.forEach((c) => { byStatus[c.status]++; });
    const inService = live.length - byStatus['Out of Service'];
    return { active_stations: db.stations.filter((s) => !s.is_deleted).length, total_chargers: live.length, sessions_today: sToday.length,
      active_sessions: db.sessions.filter((s) => s.status === 'Active').length, energy_today: round2(sToday.reduce((t, s) => t + s.energy_kwh, 0)),
      revenue_today: round2(db.payments.filter((p) => p.status === 'Paid' && riyadhDay(p.created_at) === today).reduce((t, p) => t + p.amount, 0)),
      revenue_30d: round2(db.payments.filter((p) => p.status === 'Paid' && new Date(p.created_at) > Date.now() - 30 * 86400000).reduce((t, p) => t + p.amount, 0)),
      upcoming_reservations: db.reservations.filter((r) => r.status === 'Confirmed' && new Date(r.start_time) > now()).length,
      open_alerts: db.alerts.filter((a) => a.status === 'Open').length, active_drivers: db.users.filter((u) => u.role === 'driver' && u.status === 'active').length,
      chargers_by_status: byStatus, occupancy_pct: inService ? Math.round(((byStatus.Occupied + byStatus.Reserved) / inService) * 100) : 0 };
  }
  if (is('GET', 'admin/trends')) {
    admin(); const days = Math.min(90, +q.get('days') || 14); const out = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = riyadhDay(Date.now() - i * 86400000);
      out.push({ day: d, reservations: db.reservations.filter((r) => riyadhDay(r.created_at) === d).length,
        cancellations: db.reservations.filter((r) => r.status === 'Cancelled' && riyadhDay(r.start_time) === d).length,
        no_shows: db.reservations.filter((r) => r.status === 'Expired' && riyadhDay(r.start_time) === d).length,
        sessions: db.sessions.filter((s) => riyadhDay(s.started_at) === d).length,
        revenue: round2(db.payments.filter((p) => p.status === 'Paid' && riyadhDay(p.created_at) === d).reduce((t, p) => t + p.amount, 0)) });
    }
    const since = Date.now() - days * 86400000;
    const top = db.chargers.filter((c) => !c.is_deleted).map((c) => {
      const ss = db.sessions.filter((s) => s.charger_id === c.id && new Date(s.started_at) > since);
      return { id: c.id, label: c.label, station_name: db.stations.find((s) => s.id === c.station_id).name, sessions: ss.length, energy_kwh: round2(ss.reduce((t, s) => t + s.energy_kwh, 0)) };
    }).sort((a, b) => b.sessions - a.sessions || a.id - b.id).slice(0, 5);
    return { days: out, top_chargers: top };
  }
  const stationCheck = (s) => {
    if (!s.name || s.name.trim().length < 3) throw bad('Invalid input: name - Too small');
    if (!s.address || s.address.trim().length < 5) throw bad('Invalid input: address - Too small');
    const lat = +s.lat, lng = +s.lng;
    if (!(lat >= -90 && lat <= 90) || s.lat === '') throw bad('Invalid input: lat - must be between -90 and 90');
    if (!(lng >= -180 && lng <= 180) || s.lng === '') throw bad('Invalid input: lng - must be between -180 and 180');
    const o = s.open_time || '00:00', c = s.close_time || '23:59';
    if (!(o < c)) throw bad('Invalid input: close_time - open_time must be before close_time');
    return { name: s.name.trim(), address: s.address.trim(), lat, lng, open_time: o + ':00', close_time: c + ':00' };
  };
  if (is('GET', 'admin/stations')) {
    admin(); return db.stations.filter((s) => !s.is_deleted).map((s) => ({ ...s, charger_count: db.chargers.filter((c) => c.station_id === s.id && !c.is_deleted).length }));
  }
  if (is('POST', 'admin/stations')) { const u = admin(); const s = insert('stations', { ...stationCheck(body), is_deleted: false }); audit('station', s.id, 'create', u.id, null, s); return s; }
  if ((m = is('PUT', 'admin/stations/:id'))) {
    const u = admin(); const s = station(+m.id); if (!s) throw notFound('Station not found');
    const old = { ...s }; Object.assign(s, stationCheck(body)); audit('station', s.id, 'update', u.id, old, { ...s }); return s;
  }
  if ((m = is('DELETE', 'admin/stations/:id'))) {
    const u = admin(); const s = station(+m.id); if (!s) throw notFound('Station not found');
    const ids = db.chargers.filter((c) => c.station_id === s.id).map((c) => c.id);
    if (db.reservations.some((r) => ids.includes(r.charger_id) && active(r))) throw conflict('Station has active reservations; cancel or finish them first');
    s.is_deleted = true; db.chargers.forEach((c) => { if (c.station_id === s.id) c.is_deleted = true; }); audit('station', s.id, 'delete', u.id, { ...s }, null); return null;
  }
  const chargerCheck = (c) => {
    if (!c.label || !String(c.label).trim()) throw bad('Invalid input: label - Too small');
    if (!CONNECTORS.includes(c.connector_type)) throw bad('Invalid input: connector_type - Invalid option');
    if (!['AC', 'DC'].includes(c.current_type)) throw bad('Invalid input: current_type - Invalid option');
    const pw = +c.power_kw, pr = +c.price_per_kwh;
    if (!(pw > 0 && pw <= 400)) throw bad('Invalid input: power_kw - must be between 0 and 400');
    if (!(pr >= 0 && pr <= 10) || c.price_per_kwh === '') throw bad('Invalid input: price_per_kwh - must be between 0 and 10');
    if (c.current_type === 'AC' && pw > 43) throw bad('Invalid input: power_kw - AC chargers cannot exceed 43 kW');
    return { label: String(c.label).trim(), connector_type: c.connector_type, current_type: c.current_type, power_kw: pw, price_per_kwh: pr };
  };
  if ((m = is('GET', 'admin/stations/:id/chargers'))) { admin(); return db.chargers.filter((c) => c.station_id === +m.id && !c.is_deleted).sort((a, b) => a.label.localeCompare(b.label)); }
  if ((m = is('POST', 'admin/stations/:id/chargers'))) {
    const u = admin(); if (!station(+m.id)) throw notFound('Station not found');
    const c = insert('chargers', { station_id: +m.id, ...chargerCheck(body), status: 'Available', is_deleted: false, last_seen: iso(now()) });
    audit('charger', c.id, 'create', u.id, null, c); return c;
  }
  if ((m = is('PUT', 'admin/chargers/:id'))) {
    const u = admin(); const c = charger(+m.id); if (!c) throw notFound('Charger not found');
    const old = { ...c }; Object.assign(c, chargerCheck(body)); audit('charger', c.id, 'update', u.id, old, { ...c }); return c;
  }
  if ((m = is('PATCH', 'admin/chargers/:id/status'))) {
    const u = admin(); const c = charger(+m.id); if (!c) throw notFound('Charger not found');
    if (!['Available', 'Reserved', 'Occupied', 'Out of Service'].includes(body.status)) throw bad('Invalid input: status - Invalid option');
    audit('charger', c.id, 'status', u.id, { status: c.status }, { status: body.status }); c.status = body.status; return c;
  }
  if ((m = is('DELETE', 'admin/chargers/:id'))) {
    const u = admin(); const c = charger(+m.id); if (!c) throw notFound('Charger not found');
    if (db.reservations.some((r) => r.charger_id === c.id && active(r))) throw conflict('Charger has active reservations');
    c.is_deleted = true; audit('charger', c.id, 'delete', u.id, { ...c }, null); return null;
  }
  if (is('GET', 'admin/audit')) {
    admin(); return [...db.audit].reverse().slice(0, 200).map((a) => ({ ...a, changed_by_name: db.users.find((u) => u.id === a.changed_by)?.name }));
  }
  if (is('GET', 'admin/alerts')) {
    admin(); const st = q.get('status');
    return db.alerts.filter((a) => st === 'all' || a.status === (st === 'Resolved' ? 'Resolved' : 'Open')).slice().reverse().map((a) => {
      const c = db.chargers.find((x) => x.id === a.charger_id);
      return { ...a, charger_label: c.label, station_name: db.stations.find((s) => s.id === c.station_id).name };
    });
  }
  if ((m = is('POST', 'admin/alerts/:id/resolve'))) {
    const u = admin(); const a = db.alerts.find((x) => x.id === +m.id && x.status === 'Open'); if (!a) throw notFound('Open alert not found');
    a.status = 'Resolved'; a.resolved_at = iso(now()); a.resolved_by = u.id;
    const c = charger(a.charger_id);
    if (c && !db.alerts.some((x) => x.charger_id === c.id && x.status === 'Open' && x.type === 'fault') && c.status === 'Out of Service') {
      c.status = 'Available'; refreshCharger(c); audit('charger', c.id, 'status', u.id, { status: 'Out of Service' }, { status: 'Available' });
    }
    return a;
  }
  if ((m = is('POST', 'admin/simulate-fault'))) {
    admin(); const c = charger(+body.charger_id); if (!c) { logSensor(body.charger_id, { event: 'fault' }, false, 'Unknown charger ID'); throw notFound('Unknown charger ID'); }
    const text = `Charger ${c.label} (#${c.id}) reported a fault: ${body.message || 'Overheating'}`;
    c.status = 'Out of Service'; insert('alerts', { charger_id: c.id, type: 'fault', message: text, status: 'Open', created_at: iso(now()) });
    notifyAdmins('charger_fault', text); logSensor(c.id, { event: 'fault', message: body.message || 'Overheating' }, true);
    const s = db.sessions.find((x) => x.charger_id === c.id && x.status === 'Active'); if (s) finish(s, s.energy_kwh);
    return { ok: true };
  }
  if (is('GET', 'admin/sensor-log')) { admin(); return [...db.sensor_log].reverse().slice(0, 100); }
  if (is('GET', 'admin/users')) {
    admin(); const term = (q.get('q') || '').toLowerCase();
    return db.users.filter((u) => !term || u.name.toLowerCase().includes(term) || u.email.toLowerCase().includes(term))
      .map((u) => ({ ...pubUser(u), created_at: u.created_at, reservations: db.reservations.filter((r) => r.user_id === u.id).length }));
  }
  if (is('POST', 'admin/users')) {
    admin(); const email = String(body.email || '').trim().toLowerCase(); emailRule(email); phoneRule(body.phone); pwRule(body.password);
    if (!body.name || body.name.trim().length < 2) throw bad('Invalid input: name - Too small');
    if (db.users.some((u) => u.email === email)) throw conflict('An account with this email already exists');
    return pubUser(insert('users', { name: body.name.trim(), email, phone: body.phone, password: body.password, role: body.role === 'admin' ? 'admin' : 'driver', status: 'active', created_at: iso(now()) }));
  }
  const target = (id, u) => { if (+id === u.id) throw bad('You cannot change the status of your own account'); const x = db.users.find((y) => y.id === +id); if (!x) throw notFound('User not found'); return x; };
  if ((m = is('POST', 'admin/users/:id/suspend'))) {
    const x = target(m.id, admin()); x.status = 'suspended';
    db.reservations.filter((r) => r.user_id === x.id && r.status === 'Confirmed').forEach((r) => { r.status = 'Cancelled'; refreshCharger(charger(r.charger_id)); });
    return pubUser(x);
  }
  if ((m = is('POST', 'admin/users/:id/reactivate'))) { const x = target(m.id, admin()); x.status = 'active'; notify(x.id, 'account', 'Your account has been reactivated.'); return pubUser(x); }
  if ((m = is('DELETE', 'admin/users/:id'))) {
    const u = admin(); if (+m.id === u.id) throw bad('You cannot delete your own account');
    const x = db.users.find((y) => y.id === +m.id); if (!x) throw notFound('User not found');
    if (db.reservations.some((r) => r.user_id === x.id) || db.sessions.some((s) => s.user_id === x.id)) {
      Object.assign(x, { name: 'Deleted user', email: `deleted-${x.id}@chargespot.invalid`, phone: null, status: 'suspended', password: '!' });
      db.reservations.filter((r) => r.user_id === x.id && r.status === 'Confirmed').forEach((r) => { r.status = 'Cancelled'; });
      db.payment_methods = db.payment_methods.filter((p) => p.user_id !== x.id); return { anonymised: true };
    }
    db.users = db.users.filter((y) => y !== x); return null;
  }
  if (is('GET', 'admin/reports')) {
    admin(); if (q.get('format') === 'pdf') throw bad('PDF export works in the full version. Use CSV in this demo.');
    return usageReport(q.get('period') || 'daily', q.get('from') || undefined, q.get('to') || undefined);
  }
  if (is('GET', 'admin/backups')) { admin(); return db.backups; }
  if (is('POST', 'admin/backups')) {
    admin(); const f = { file: `chargespot-${iso(now()).replace(/[:.]/g, '-')}.sql`, size: JSON.stringify(db).length, created_at: iso(now()) };
    db.backups.unshift(f); return f;
  }
  throw notFound('API route not found');
}

/** Same contract as fetch('/api' + path): resolves with data or rejects with {status, message}. */
export async function mockApi(path, { method = 'GET', body } = {}, token) {
  if (!db) load();
  await new Promise((r) => setTimeout(r, 120)); // feel like a network call
  const uid = token && token.startsWith('demo-') ? +token.slice(5) : null;
  const user = uid ? db.users.find((u) => u.id === uid) : null;
  if (token && !user) throw new HttpError(401, 'Invalid or expired token');
  if (user && user.status !== 'active') throw new HttpError(403, 'Account is suspended');
  try {
    tick();
    const out = handle(method, path.replace(/^\//, ''), body || {}, user);
    return JSON.parse(JSON.stringify(out ?? null));
  } finally {
    save();
  }
}
