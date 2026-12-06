// Automated tests for the developed use cases. Each test maps to a backlog item and to a test case
// in the Phase 3 test plan. Run with: npm test
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../server/app');
const { seed } = require('../server/seed');

let now = Date.now();
const clock = () => now;
const MIN = 60 * 1000;
let server, base, db, tick;

before(async () => {
  const app = createApp({ dbPath: ':memory:', secret: 'test-secret', clock });
  db = app.db; tick = app.tick;
  seed(db);
  await new Promise((r) => { server = app.app.listen(0, r); });
  base = `http://localhost:${server.address().port}/api`;
});
after(() => server.close());

async function call(method, path, body, token) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
}
const login = async (email, password) => (await call('POST', '/auth/login', { email, password })).body.token;
const firstFree = (connector) =>
  db.prepare("SELECT * FROM chargers WHERE connector_type = ? AND status = 'Available' ORDER BY id").all(connector);
const keyOf = (id) => db.prepare('SELECT device_key FROM chargers WHERE id = ?').get(id).device_key;

test('TC-01 AUTH-01: a new driver can register and log in', async () => {
  const r = await call('POST', '/auth/register', { name: 'Test Driver', email: 'new@test.sa', password: 'Passw0rd!' });
  assert.equal(r.status, 201);
  assert.equal(r.body.user.role, 'driver');
  assert.ok(await login('new@test.sa', 'Passw0rd!'));
});

test('TC-02 AUTH-01: wrong password and duplicate email are refused', async () => {
  assert.equal((await call('POST', '/auth/login', { email: 'driver@chargespot.sa', password: 'wrong' })).status, 401);
  assert.equal((await call('POST', '/auth/register', { name: 'Again', email: 'driver@chargespot.sa', password: 'Passw0rd!' })).status, 409);
});

test('TC-03 SEC-02: passwords are stored as bcrypt hashes, never as plain text', () => {
  const u = db.prepare("SELECT password_hash FROM users WHERE email = 'driver@chargespot.sa'").get();
  assert.notEqual(u.password_hash, 'Driver@123');
  assert.match(u.password_hash, /^\$2[aby]\$/);
});

test('TC-04 AUTH-03: a driver cannot open admin pages; the role is checked on the server', async () => {
  const t = await login('driver@chargespot.sa', 'Driver@123');
  assert.equal((await call('GET', '/admin/dashboard', null, t)).status, 403);
  assert.equal((await call('GET', '/admin/dashboard')).status, 401);
});

test('TC-05 SEC-01: invalid input is rejected with a clear message', async () => {
  const t = await login('driver@chargespot.sa', 'Driver@123');
  const r = await call('POST', '/me/vehicles', { plate: '', make_model: 'X', connector_type: 'USB', battery_kwh: -5 }, t);
  assert.equal(r.status, 400);
  assert.match(r.body.error, /Invalid input/);
});

test('TC-06 DRV-01/DRV-02: a driver adds a vehicle and saves a card (only the last 4 digits are kept)', async () => {
  const t = await login('driver2@chargespot.sa', 'Driver@123');
  const v = await call('POST', '/me/vehicles', { plate: 'TST 100', make_model: 'BYD Atto 3', connector_type: 'CCS2', battery_kwh: 60 }, t);
  assert.equal(v.status, 201);
  const c = await call('PUT', '/me/payment-method', { card_number: '4242 4242 4242 4242', exp_month: 12, exp_year: new Date().getFullYear() + 1, cvv: '123' }, t);
  assert.equal(c.status, 200);
  assert.equal(c.body.last4, '4242');
  const stored = db.prepare('SELECT * FROM payment_methods WHERE user_id = (SELECT id FROM users WHERE email = ?)').get('driver2@chargespot.sa');
  assert.ok(!JSON.stringify(stored).includes('4242424242424242'));
});

test('TC-07 SRCH-01/02/03: search returns nearby stations sorted by distance and filtered by connector', async () => {
  const t = await login('driver@chargespot.sa', 'Driver@123');
  const r = await call('GET', '/stations?lat=24.7136&lng=46.6753&connector=CHAdeMO', null, t);
  assert.equal(r.status, 200);
  assert.ok(r.body.length > 0);
  for (let i = 1; i < r.body.length; i++) assert.ok(r.body[i].distance_km >= r.body[i - 1].distance_km);
  assert.ok(r.body.every((s) => s.connectors.includes('CHAdeMO')));
  const page = await call('GET', '/stations/' + r.body[0].id, null, t);
  assert.ok(page.body.chargers.length > 0);
});

test('TC-08 RES-01: a driver reserves a compatible charger and gets a reference number', async () => {
  const t = await login('driver@chargespot.sa', 'Driver@123');
  const ch = firstFree('CCS2')[0];
  const start = now + 60 * MIN;
  const r = await call('POST', '/reservations', { charger_id: ch.id, vehicle_id: 1, start_ts: start, end_ts: start + 60 * MIN }, t);
  assert.equal(r.status, 201);
  assert.match(r.body.ref, /^CS-[A-Z0-9]{6}$/);
  assert.equal(r.body.status, 'Confirmed');
});

test('TC-09 RES-02: overlapping bookings on the same charger are refused (no double booking)', async () => {
  const t1 = await login('driver@chargespot.sa', 'Driver@123');
  const t2 = await login('driver2@chargespot.sa', 'Driver@123');
  const ch = firstFree('CCS2')[1];
  const start = now + 3 * 60 * MIN;
  const a = await call('POST', '/reservations', { charger_id: ch.id, vehicle_id: 1, start_ts: start, end_ts: start + 60 * MIN }, t1);
  assert.equal(a.status, 201);
  const b = await call('POST', '/reservations', { charger_id: ch.id, vehicle_id: 3, start_ts: start + 30 * MIN, end_ts: start + 90 * MIN }, t2);
  assert.equal(b.status, 409);
  const back = await call('POST', '/reservations', { charger_id: ch.id, vehicle_id: 3, start_ts: start + 60 * MIN, end_ts: start + 120 * MIN }, t2);
  assert.equal(back.status, 201, 'a booking that starts when the other ends is allowed');
});

test('TC-10 RES-01: a charger with a different connector is refused', async () => {
  const t = await login('driver@chargespot.sa', 'Driver@123'); // vehicle 2 uses Type 2
  const ch = firstFree('CCS2')[2];
  const start = now + 5 * 60 * MIN;
  const r = await call('POST', '/reservations', { charger_id: ch.id, vehicle_id: 2, start_ts: start, end_ts: start + 60 * MIN }, t);
  assert.equal(r.status, 400);
  assert.match(r.body.error, /connector/);
});

test('TC-11 RES-04: a driver can modify and cancel a booking', async () => {
  const t = await login('driver@chargespot.sa', 'Driver@123');
  const ch = firstFree('Type 2')[0];
  const start = now + 24 * 60 * MIN;
  const r = await call('POST', '/reservations', { charger_id: ch.id, vehicle_id: 2, start_ts: start, end_ts: start + 60 * MIN }, t);
  const m = await call('PUT', '/reservations/' + r.body.id, { start_ts: start + 60 * MIN, end_ts: start + 150 * MIN }, t);
  assert.equal(m.status, 200);
  assert.equal(m.body.start_ts, start + 60 * MIN);
  const c = await call('POST', `/reservations/${r.body.id}/cancel`, null, t);
  assert.equal(c.body.status, 'Cancelled');
});

test('TC-12 RES-03: a booking is released when the driver does not check in within 15 minutes', async () => {
  const t = await login('driver2@chargespot.sa', 'Driver@123');
  const ch = firstFree('CCS2')[3];
  const start = now + 2 * MIN;
  const r = await call('POST', '/reservations', { charger_id: ch.id, vehicle_id: 3, start_ts: start, end_ts: start + 60 * MIN }, t);
  assert.equal(db.prepare('SELECT status FROM chargers WHERE id = ?').get(ch.id).status, 'Reserved');
  const saved = now;
  now = start + 16 * MIN; // 16 minutes after the start time
  tick();
  assert.equal(db.prepare('SELECT status FROM reservations WHERE id = ?').get(r.body.id).status, 'Expired');
  assert.equal(db.prepare('SELECT status FROM chargers WHERE id = ?').get(ch.id).status, 'Available');
  const late = await call('POST', '/sessions/check-in', { ref: r.body.ref }, t);
  assert.equal(late.status, 409);
  now = saved;
});

test('TC-13 SES-01..04: check in, sensor readings, automatic end, cost and payment with receipt', async () => {
  const t = await login('driver@chargespot.sa', 'Driver@123');
  const ch = firstFree('CCS2')[4];
  const start = now + 5 * MIN; // ends before this driver's booking from TC-08 starts
  const r = await call('POST', '/reservations', { charger_id: ch.id, vehicle_id: 1, start_ts: start, end_ts: start + 30 * MIN }, t);
  assert.equal(r.status, 201, r.body.error);
  const ci = await call('POST', '/sessions/check-in', { ref: r.body.ref.toLowerCase() }, t);
  assert.equal(ci.status, 201);
  assert.equal(db.prepare('SELECT status FROM chargers WHERE id = ?').get(ch.id).status, 'Occupied');
  const key = keyOf(ch.id);
  await call('POST', '/iot/messages', { charger_id: ch.id, device_key: key, event: 'charging', energy_kwh: 10 });
  await call('POST', '/iot/messages', { charger_id: ch.id, device_key: key, event: 'charging', energy_kwh: 7 }); // lower reading ignored
  const end = await call('POST', '/iot/messages', { charger_id: ch.id, device_key: key, event: 'charging_complete', energy_kwh: 23.456 });
  assert.equal(end.body.status, 'Available');
  const s = db.prepare('SELECT * FROM sessions WHERE id = ?').get(ci.body.id);
  assert.equal(s.status, 'Completed');
  assert.equal(s.cost, Math.round(23.456 * s.price_per_kwh * 100) / 100);
  const p = db.prepare('SELECT * FROM payments WHERE session_id = ?').get(s.id);
  assert.equal(p.status, 'Approved');
  assert.match(p.receipt_no, /^RCPT-\d{6}$/);
});

test('TC-14 SES-01: a driver cannot check in with another driver\'s booking', async () => {
  const t1 = await login('driver@chargespot.sa', 'Driver@123');
  const t2 = await login('driver2@chargespot.sa', 'Driver@123');
  const ch = firstFree('CCS2')[0];
  const start = now + 6 * 60 * MIN;
  const r = await call('POST', '/reservations', { charger_id: ch.id, vehicle_id: 1, start_ts: start, end_ts: start + 30 * MIN }, t1);
  assert.equal((await call('POST', '/sessions/check-in', { ref: r.body.ref }, t2)).status, 403);
});

test('TC-15 SES-04: a declined card leaves the payment pending until the driver pays with a valid card', async () => {
  const t = await login('driver2@chargespot.sa', 'Driver@123');
  await call('PUT', '/me/payment-method', { card_number: '4000 0000 0000 0002', exp_month: 1, exp_year: new Date().getFullYear() + 2, cvv: '123' }, t);
  const ch = firstFree('CCS2')[1];
  const start = now + 2 * MIN;
  const r = await call('POST', '/reservations', { charger_id: ch.id, vehicle_id: 3, start_ts: start, end_ts: start + 30 * MIN }, t);
  const ci = await call('POST', '/sessions/check-in', { ref: r.body.ref }, t);
  await call('POST', '/iot/messages', { charger_id: ch.id, device_key: keyOf(ch.id), event: 'unplugged', energy_kwh: 5 });
  assert.equal(db.prepare('SELECT status FROM payments WHERE session_id = ?').get(ci.body.id).status, 'Declined');
  await call('PUT', '/me/payment-method', { card_number: '4242 4242 4242 4242', exp_month: 1, exp_year: new Date().getFullYear() + 2, cvv: '123' }, t);
  const pay = await call('POST', `/sessions/${ci.body.id}/pay`, null, t);
  assert.equal(pay.status, 200);
  assert.equal(pay.body.payment.status, 'Approved');
});

test('TC-16 IOT-01: messages from unknown chargers or with a wrong key are rejected and logged', async () => {
  const before = db.prepare('SELECT COUNT(*) AS n FROM iot_log WHERE accepted = 0').get().n;
  assert.equal((await call('POST', '/iot/messages', { charger_id: 9999, device_key: 'x', event: 'fault' })).status, 404);
  assert.equal((await call('POST', '/iot/messages', { charger_id: 1, device_key: 'wrong', event: 'fault' })).status, 401);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM iot_log WHERE accepted = 0').get().n, before + 2);
});

test('TC-17 IOT-01/STN-03: a fault message marks the charger Out of Service; the admin can set it back', async () => {
  const ch = firstFree('Type 2')[1];
  await call('POST', '/iot/messages', { charger_id: ch.id, device_key: keyOf(ch.id), event: 'fault' });
  assert.equal(db.prepare('SELECT status FROM chargers WHERE id = ?').get(ch.id).status, 'Out of Service');
  const a = await login('admin@chargespot.sa', 'Admin@123');
  const r = await call('PUT', `/admin/chargers/${ch.id}/status`, { status: 'Available' }, a);
  assert.equal(r.body.status, 'Available');
});

test('TC-18 STN-01/STN-02: the admin creates a station and adds a charger', async () => {
  const a = await login('admin@chargespot.sa', 'Admin@123');
  const s = await call('POST', '/admin/stations', { name: 'Test Station', address: 'Test Street, Riyadh', lat: 24.7, lng: 46.7 }, a);
  assert.equal(s.status, 201);
  const c = await call('POST', `/admin/stations/${s.body.id}/chargers`, { label: 'T1', connector_type: 'CCS2', current_type: 'DC', power_kw: 60, price_per_kwh: 1.1 }, a);
  assert.equal(c.status, 201);
  assert.equal(c.body.status, 'Available');
});

test('TC-19 ADM-03: a suspended user cannot log in or use an old token', async () => {
  const a = await login('admin@chargespot.sa', 'Admin@123');
  const t = await login('new@test.sa', 'Passw0rd!');
  const u = db.prepare("SELECT id FROM users WHERE email = 'new@test.sa'").get();
  await call('PUT', `/admin/users/${u.id}/status`, { status: 'suspended' }, a);
  assert.equal((await call('POST', '/auth/login', { email: 'new@test.sa', password: 'Passw0rd!' })).status, 403);
  assert.equal((await call('GET', '/me/vehicles', null, t)).status, 403);
});

test('TC-20 ADM-01: the dashboard shows stations, sessions today and revenue', async () => {
  const a = await login('admin@chargespot.sa', 'Admin@123');
  const d = await call('GET', '/admin/dashboard', null, a);
  assert.equal(d.status, 200);
  for (const k of ['active_stations', 'sessions_today', 'revenue_today', 'revenue_total', 'chargers_by_status']) assert.ok(k in d.body, k);
  assert.ok(d.body.revenue_total > 0);
});
