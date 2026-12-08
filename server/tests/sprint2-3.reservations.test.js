const { app, request, db, resetDb, tokens, slot, auth } = require('./helpers');
const { tick } = require('../src/scheduler');

let t;
beforeAll(async () => { await resetDb(); t = await tokens(); });
afterAll(() => db.pool.end());

const book = (token, body) => request(app).post('/api/reservations').set(auth(token)).send(body);

describe('RES-01 / RES-02 Reserve a charging slot without double booking', () => {
  let first;
  test('TC-36 Driver reserves a free charger and gets a booking reference', async () => {
    const r = await book(t.ahmed, { charger_id: 1, vehicle_id: 1, ...slot(120) });
    expect(r.status).toBe(201);
    expect(r.body.status).toBe('Confirmed');
    expect(r.body.reference).toMatch(/^CS-[A-Z0-9]{8}$/);
    first = r.body;
  });
  test('TC-37 Second driver booking an overlapping time on the same charger is refused', async () => {
    const s = new Date(new Date(first.start_time).getTime() + 30 * 60000);
    const r = await book(t.khalid, { charger_id: 1, vehicle_id: 3, start_time: s.toISOString(), end_time: new Date(s.getTime() + 3600000).toISOString() });
    expect(r.status).toBe(409);
    expect(r.body.error).toMatch(/already booked/);
  });
  test('TC-38 Back-to-back booking right after the first one is allowed', async () => {
    const r = await book(t.khalid, { charger_id: 1, vehicle_id: 3, start_time: first.end_time, end_time: new Date(new Date(first.end_time).getTime() + 1800000).toISOString() });
    expect(r.status).toBe(201);
  });
  test('TC-39 Ten simultaneous requests for the same slot: exactly one succeeds', async () => {
    const tok = [t.ahmed, t.khalid, t.noura];
    const veh = [1, 3, 4];
    const s = slot(1440);
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) => book(tok[i % 3], { charger_id: 2, vehicle_id: veh[i % 3], ...s })));
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    const rows = await db.query(`SELECT COUNT(*)::int n FROM reservations WHERE charger_id=2 AND status='Confirmed'`);
    expect(rows.rows[0].n).toBe(1);
  });
  test('TC-40 Vehicle connector that does not fit the charger is refused', async () => {
    const r = await book(t.ahmed, { charger_id: 1, vehicle_id: 2, ...slot(1500) }); // CHAdeMO car on CCS2 charger
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/CHAdeMO/);
  });
  test('TC-41 Reservation in the past is refused', async () => {
    const r = await book(t.ahmed, { charger_id: 3, vehicle_id: 1, ...slot(-120) });
    expect(r.status).toBe(400);
  });
  test('TC-42 Reservation outside station opening hours is refused', async () => {
    // Station 5 is open 08:00-22:00 Riyadh time (UTC+3). 23:00 Riyadh tomorrow = 20:00 UTC.
    const d = new Date(Date.now() + 24 * 3600000);
    const s = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 20, 0));
    const r = await book(t.ahmed, { charger_id: 14, vehicle_id: 1, start_time: s.toISOString(), end_time: new Date(s.getTime() + 3600000).toISOString() });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/open 08:00-22:00/);
  });
  test('TC-43 Out-of-service charger cannot be reserved', async () => {
    await db.query(`UPDATE chargers SET status='Out of Service' WHERE id=6`);
    const r = await book(t.noura, { charger_id: 6, vehicle_id: 4, ...slot(200) });
    expect(r.status).toBe(409);
    await db.query(`UPDATE chargers SET status='Available' WHERE id=6`);
  });
  test('TC-44 Driver cannot reserve with another driver\'s vehicle', async () => {
    const r = await book(t.ahmed, { charger_id: 9, vehicle_id: 3, ...slot(300) });
    expect(r.status).toBe(404);
  });
});

describe('RES-05 Booking confirmation', () => {
  test('TC-45 Confirmation shows reference, station, charger, time and vehicle; notification sent', async () => {
    const mine = await request(app).get('/api/me/reservations').set(auth(t.ahmed));
    const r = await request(app).get(`/api/reservations/${mine.body[0].id}`).set(auth(t.ahmed));
    expect(r.status).toBe(200);
    expect(r.body).toEqual(expect.objectContaining({ reference: expect.any(String), station_name: expect.any(String), charger_label: expect.any(String), plate_number: expect.any(String) }));
    const n = await request(app).get('/api/me/notifications').set(auth(t.ahmed));
    expect(n.body.some((x) => x.type === 'booking_confirmed' && x.message.includes(r.body.reference))).toBe(true);
  });
  test('TC-46 Driver cannot open another driver\'s booking', async () => {
    const other = await db.query('SELECT id FROM reservations WHERE user_id=4 LIMIT 1');
    const r = await request(app).get(`/api/reservations/${other.rows[0].id}`).set(auth(t.ahmed));
    expect(r.status).toBe(404);
  });
});

describe('RES-04 Change or cancel a reservation', () => {
  let res;
  beforeAll(async () => { res = (await book(t.noura, { charger_id: 17, vehicle_id: 4, ...slot(240) })).body; });
  test('TC-47 Driver moves a reservation to a new free time', async () => {
    const r = await request(app).patch(`/api/reservations/${res.id}`).set(auth(t.noura)).send(slot(300, 45));
    expect(r.status).toBe(200);
    expect((new Date(r.body.end_time) - new Date(r.body.start_time)) / 60000).toBe(45);
  });
  test('TC-48 Moving a reservation onto a booked time is refused', async () => {
    const other = await book(t.khalid, { charger_id: 17, vehicle_id: 3, ...slot(480) });
    expect(other.status).toBe(201);
    const r = await request(app).patch(`/api/reservations/${res.id}`).set(auth(t.noura))
      .send({ start_time: other.body.start_time, end_time: other.body.end_time });
    expect(r.status).toBe(409);
  });
  test('TC-49 Cancelled slot becomes free for other drivers', async () => {
    const before = await request(app).get(`/api/reservations/${res.id}`).set(auth(t.noura));
    const c = await request(app).post(`/api/reservations/${res.id}/cancel`).set(auth(t.noura));
    expect(c.status).toBe(200);
    expect(c.body.status).toBe('Cancelled');
    const r = await book(t.ahmed, { charger_id: 17, vehicle_id: 1, start_time: before.body.start_time, end_time: before.body.end_time });
    expect(r.status).toBe(201);
  });
  test('TC-50 A cancelled reservation cannot be cancelled again', async () => {
    const r = await request(app).post(`/api/reservations/${res.id}/cancel`).set(auth(t.noura));
    expect(r.status).toBe(409);
  });
});

describe('RES-03 Automatic release of no-shows', () => {
  let res;
  beforeAll(async () => {
    res = (await book(t.noura, { charger_id: 12, vehicle_id: 4, ...slot(2) })).body;
  });
  test('TC-51 Reservation is kept during the 15-minute grace period', async () => {
    await tick(new Date(new Date(res.start_time).getTime() + 10 * 60000));
    const r = await db.query('SELECT status FROM reservations WHERE id=$1', [res.id]);
    expect(r.rows[0].status).toBe('Confirmed');
  });
  test('TC-52 After the grace period the reservation expires, charger is freed and driver notified', async () => {
    const out = await tick(new Date(new Date(res.start_time).getTime() + 16 * 60000));
    expect(out.expired).toBeGreaterThanOrEqual(1);
    const r = await db.query('SELECT status FROM reservations WHERE id=$1', [res.id]);
    expect(r.rows[0].status).toBe('Expired');
    const c = await db.query('SELECT status FROM chargers WHERE id=12');
    expect(c.rows[0].status).toBe('Available');
    const n = await db.query(`SELECT 1 FROM notifications WHERE user_id=5 AND type='booking_expired'`);
    expect(n.rowCount).toBe(1);
  });
});

describe('DRV-04 Reminders and notifications', () => {
  test('TC-53 One reminder is sent 30 minutes before the start, never twice', async () => {
    const r = (await book(t.khalid, { charger_id: 16, vehicle_id: 3, ...slot(25) })).body;
    await tick();
    await tick();
    const n = await db.query(`SELECT message FROM notifications WHERE user_id=4 AND type='reminder' AND message LIKE $1`, [`%${r.reference}%`]);
    expect(n.rowCount).toBe(1);
  });
  test('TC-54 Driver marks all notifications as read', async () => {
    await request(app).post('/api/me/notifications/read-all').set(auth(t.khalid));
    const n = await request(app).get('/api/me/notifications').set(auth(t.khalid));
    expect(n.body.every((x) => x.is_read)).toBe(true);
  });
});
