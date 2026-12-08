const fs = require('fs');
const path = require('path');
const { app, request, db, resetDb, tokens, login, slot, auth } = require('./helpers');
const iot = require('../src/services/iot');
const config = require('../src/config');

let t;
beforeAll(async () => { await resetDb({ history: true }); t = await tokens(); });
afterAll(() => db.pool.end());

describe('AUTH-02 Password reset with one-time code', () => {
  let otp;
  test('TC-73 Requesting a reset creates a 6-digit code valid for 10 minutes', async () => {
    const r = await request(app).post('/api/auth/forgot-password').send({ email: 'faisal@example.com' });
    expect(r.status).toBe(200);
    otp = r.body.demo_otp;
    expect(otp).toMatch(/^\d{6}$/);
    const row = (await db.query(`SELECT EXTRACT(EPOCH FROM expires_at - now())::int AS secs, otp_hash FROM password_resets WHERE user_id=6`)).rows[0];
    expect(row.otp_hash).not.toBe(otp); // stored hashed
    expect(row.secs).toBeGreaterThan(590);
    expect(row.secs).toBeLessThanOrEqual(600);
  });
  test('TC-74 Unknown email gets the same answer (no account discovery)', async () => {
    const r = await request(app).post('/api/auth/forgot-password').send({ email: 'nobody@example.com' });
    expect(r.status).toBe(200);
    expect(r.body.demo_otp).toBeUndefined();
  });
  test('TC-75 Wrong code is refused', async () => {
    const wrong = otp === '000000' ? '111111' : '000000';
    const r = await request(app).post('/api/auth/reset-password').send({ email: 'faisal@example.com', otp: wrong, new_password: 'NewPass123' });
    expect(r.status).toBe(400);
  });
  test('TC-76 Correct code sets the new password; old one stops working; code cannot be reused', async () => {
    const r = await request(app).post('/api/auth/reset-password').send({ email: 'faisal@example.com', otp, new_password: 'NewPass123' });
    expect(r.status).toBe(200);
    await expect(login('faisal@example.com', 'Driver@123')).rejects.toThrow();
    await expect(login('faisal@example.com', 'NewPass123')).resolves.toBeTruthy();
    const again = await request(app).post('/api/auth/reset-password').send({ email: 'faisal@example.com', otp, new_password: 'Other1234' });
    expect(again.status).toBe(400);
  });
});

describe('STN-04 Change history', () => {
  test('TC-77 Editing a charger records who changed what (old and new values)', async () => {
    await request(app).put('/api/admin/chargers/3').set(auth(t.admin))
      .send({ label: 'B1', connector_type: 'Type2', current_type: 'AC', power_kw: 22, price_per_kwh: 0.7 });
    const a = await request(app).get('/api/admin/audit').set(auth(t.admin));
    const e = a.body.find((x) => x.entity === 'charger' && x.entity_id === 3 && x.action === 'update');
    expect(e.old_value.price_per_kwh).toBe(0.65);
    expect(e.new_value.price_per_kwh).toBe(0.7);
    expect(e.changed_by_name).toBe('Moaid Ajlan');
  });
});

describe('IOT-02 Fault and offline alerts', () => {
  test('TC-78 Fault message marks charger Out of Service, creates an alert and notifies admins', async () => {
    await iot.processSensorMessage('11', JSON.stringify({ event: 'fault', message: 'Overheating' }));
    const c = (await db.query('SELECT status FROM chargers WHERE id=11')).rows[0];
    expect(c.status).toBe('Out of Service');
    const a = await request(app).get('/api/admin/alerts').set(auth(t.admin));
    expect(a.body.some((x) => x.charger_id === 11 && x.type === 'fault' && x.message.includes('Overheating'))).toBe(true);
    const n = await db.query(`SELECT COUNT(*)::int n FROM notifications WHERE type='charger_fault'`);
    expect(n.rows[0].n).toBe(2); // both admins
  });
  test('TC-79 Admin resolves the alert and the charger returns to Available', async () => {
    const a = (await request(app).get('/api/admin/alerts').set(auth(t.admin))).body.find((x) => x.charger_id === 11);
    const r = await request(app).post(`/api/admin/alerts/${a.id}/resolve`).set(auth(t.admin));
    expect(r.status).toBe(200);
    const c = (await db.query('SELECT status FROM chargers WHERE id=11')).rows[0];
    expect(c.status).toBe('Available');
  });
  test('TC-80 Charger silent for more than 10 minutes is flagged offline (once)', async () => {
    await db.query(`UPDATE chargers SET last_seen = now() - interval '11 minutes' WHERE id=4`);
    const first = await iot.detectOffline();
    const second = await iot.detectOffline();
    expect(first.map((x) => x.id)).toEqual([4]);
    expect(second).toHaveLength(0);
  });
  test('TC-81 Offline alert closes automatically when the charger reports again', async () => {
    await iot.processSensorMessage('4', '{"event":"heartbeat"}');
    const open = await db.query(`SELECT 1 FROM charger_alerts WHERE charger_id=4 AND status='Open'`);
    expect(open.rowCount).toBe(0);
  });
});

describe('ADM-01 / ADM-02 Dashboard and trends', () => {
  test('TC-82 Dashboard numbers match the database', async () => {
    const r = await request(app).get('/api/admin/dashboard').set(auth(t.admin));
    expect(r.status).toBe(200);
    expect(r.body.active_stations).toBe(6);
    const rev = await db.query(`SELECT COALESCE(SUM(amount),0)::float s FROM payments WHERE status='Paid' AND created_at > now() - interval '30 days'`);
    expect(r.body.revenue_30d).toBeCloseTo(rev.rows[0].s, 2);
    const total = Object.values(r.body.chargers_by_status).reduce((a, b) => a + b, 0);
    expect(total).toBe(r.body.total_chargers);
  });
  test('TC-83 Trends return one row per day with reservations, cancellations and sessions', async () => {
    const r = await request(app).get('/api/admin/trends?days=14').set(auth(t.admin));
    expect(r.body.days).toHaveLength(14);
    expect(r.body.days[0]).toEqual(expect.objectContaining({ reservations: expect.any(Number), cancellations: expect.any(Number), sessions: expect.any(Number) }));
    expect(r.body.top_chargers.length).toBeGreaterThan(0);
  });
});

describe('ADM-03 Manage user accounts', () => {
  test('TC-84 Suspended driver cannot log in and their bookings are cancelled', async () => {
    const res = await request(app).post('/api/reservations').set(auth(t.khalid)).send({ charger_id: 1, vehicle_id: 3, ...slot(300) });
    expect(res.status).toBe(201);
    const s = await request(app).post('/api/admin/users/4/suspend').set(auth(t.admin));
    expect(s.body.status).toBe('suspended');
    const l = await request(app).post('/api/auth/login').send({ email: 'khalid@example.com', password: 'Driver@123' });
    expect(l.status).toBe(403);
    const old = await request(app).get('/api/me/vehicles').set(auth(t.khalid));
    expect(old.status).toBe(403); // existing token stops working too
    const r = await db.query('SELECT status FROM reservations WHERE id=$1', [res.body.id]);
    expect(r.rows[0].status).toBe('Cancelled');
  });
  test('TC-85 Reactivated driver can log in again', async () => {
    await request(app).post('/api/admin/users/4/reactivate').set(auth(t.admin));
    await expect(login('khalid@example.com', 'Driver@123')).resolves.toBeTruthy();
  });
  test('TC-86 Deleting a driver with history anonymises the account and keeps revenue records', async () => {
    const before = await db.query(`SELECT SUM(amount)::float s FROM payments`);
    const r = await request(app).delete('/api/admin/users/6').set(auth(t.admin));
    expect(r.body.anonymised).toBe(true);
    const u = (await db.query('SELECT name, email FROM users WHERE id=6')).rows[0];
    expect(u.name).toBe('Deleted user');
    const after = await db.query(`SELECT SUM(amount)::float s FROM payments`);
    expect(after.rows[0].s).toBe(before.rows[0].s);
  });
  test('TC-87 Admin cannot suspend their own account', async () => {
    const r = await request(app).post('/api/admin/users/1/suspend').set(auth(t.admin));
    expect(r.status).toBe(400);
  });
});

describe('RPT-01 / RPT-02 Reports and export', () => {
  test('TC-88 Daily, weekly and monthly reports give the same revenue total', async () => {
    const from = '2026-01-01';
    const totals = [];
    for (const period of ['daily', 'weekly', 'monthly']) {
      const r = await request(app).get('/api/admin/reports').query({ period, from }).set(auth(t.admin));
      expect(r.status).toBe(200);
      totals.push(r.body.totals.revenue_sar);
    }
    const db_total = (await db.query(`SELECT ROUND(SUM(amount)::numeric,2)::float s FROM payments WHERE status='Paid'`)).rows[0].s;
    totals.forEach((x) => expect(x).toBeCloseTo(db_total, 2));
  });
  test('TC-89 Report exports to CSV with a header and a total row', async () => {
    const r = await request(app).get('/api/admin/reports').query({ period: 'weekly', format: 'csv' }).set(auth(t.admin));
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toMatch(/text\/csv/);
    const lines = r.text.trim().split('\n');
    expect(lines[0]).toBe('Period,Reservations,Cancelled,No-shows,Sessions,Energy (kWh),Revenue (SAR)');
    expect(lines.at(-1)).toMatch(/^TOTAL,/);
  });
  test('TC-90 Report exports to PDF', async () => {
    const r = await request(app).get('/api/admin/reports').query({ period: 'monthly', format: 'pdf' }).set(auth(t.admin))
      .buffer(true).parse((res, cb) => { const d = []; res.on('data', (c) => d.push(c)); res.on('end', () => cb(null, Buffer.concat(d))); });
    expect(r.status).toBe(200);
    expect(r.body.subarray(0, 4).toString()).toBe('%PDF');
  });
});

describe('SEC-03 Backups', () => {
  test('TC-91 Admin runs a backup and a restorable SQL file is created', async () => {
    const r = await request(app).post('/api/admin/backups').set(auth(t.admin));
    expect(r.status).toBe(201);
    const file = path.join(config.backupDir, r.body.file);
    const text = fs.readFileSync(file, 'utf8');
    expect(text).toContain('CREATE TABLE public.reservations');
    expect(text).toContain('no_double_booking');
    fs.unlinkSync(file);
  });
});
