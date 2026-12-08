const { app, request, db, resetDb, tokens, slot, auth } = require('./helpers');
const iot = require('../src/services/iot');
const { calculateCost } = require('../src/services/sessions');

let t;
beforeAll(async () => { await resetDb(); t = await tokens(); });
afterAll(() => db.pool.end());

const book = (token, body) => request(app).post('/api/reservations').set(auth(token)).send(body);
const checkIn = (token, reference) => request(app).post('/api/sessions/start').set(auth(token)).send({ reference });

describe('SES-01 Check in with booking reference / QR', () => {
  let res;
  test('TC-55 Driver checks in on time; charger becomes Occupied', async () => {
    res = (await book(t.ahmed, { charger_id: 1, vehicle_id: 1, ...slot(2) })).body;
    const r = await checkIn(t.ahmed, res.reference.toLowerCase());
    expect(r.status).toBe(201);
    expect(r.body.status).toBe('Active');
    const c = await db.query('SELECT status FROM chargers WHERE id=1');
    expect(c.rows[0].status).toBe('Occupied');
  });
  test('TC-56 Another driver cannot use someone else\'s booking reference', async () => {
    const other = (await book(t.khalid, { charger_id: 2, vehicle_id: 3, ...slot(3) })).body;
    const r = await checkIn(t.ahmed, other.reference);
    expect(r.status).toBe(403);
  });
  test('TC-57 Check-in more than 15 minutes early is refused', async () => {
    const later = (await book(t.noura, { charger_id: 12, vehicle_id: 4, ...slot(180) })).body;
    const r = await checkIn(t.noura, later.reference);
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/15 minutes before/);
  });
  test('TC-58 Unknown booking reference returns 404', async () => {
    const r = await checkIn(t.ahmed, 'CS-NOTEXIST');
    expect(r.status).toBe(404);
  });
});

describe('IOT-01 Simulated sensor messages', () => {
  test('TC-59 "charging" message updates the energy of the active session', async () => {
    const out = await iot.processSensorMessage('1', JSON.stringify({ event: 'charging', energy_kwh: 6.5 }));
    expect(out.accepted).toBe(true);
    const s = await db.query(`SELECT energy_kwh FROM charging_sessions WHERE charger_id=1 AND status='Active'`);
    expect(s.rows[0].energy_kwh).toBe(6.5);
  });
  test('TC-60 Message with unknown charger ID is rejected and logged', async () => {
    const out = await iot.processSensorMessage('999', '{"event":"charging"}');
    expect(out).toEqual({ accepted: false, reason: 'Unknown charger ID' });
    const l = await db.query(`SELECT accepted, reason FROM sensor_log WHERE charger_ref='999'`);
    expect(l.rows[0]).toEqual({ accepted: false, reason: 'Unknown charger ID' });
  });
  test('TC-61 Malformed message and unknown event are rejected', async () => {
    expect((await iot.processSensorMessage('3', 'not json')).accepted).toBe(false);
    expect((await iot.processSensorMessage('3', '{"event":"explode"}')).reason).toBe('Unknown event type');
  });
  test('TC-62 Message over real MQTT updates charger status within 5 seconds', async () => {
    const { startBroker } = require('../src/iot/broker');
    const mqtt = require('mqtt');
    const broker = await startBroker(18830);
    const client = mqtt.connect('mqtt://localhost:18830');
    await new Promise((r) => client.on('connect', r));
    const t0 = Date.now();
    client.publish('chargespot/chargers/7/events', JSON.stringify({ event: 'fault', message: 'MQTT test' }));
    let status;
    while (Date.now() - t0 < 5000) {
      status = (await db.query('SELECT status FROM chargers WHERE id=7')).rows[0].status;
      if (status === 'Out of Service') break;
      await new Promise((r) => setTimeout(r, 100));
    }
    client.end(true);
    await broker.close();
    expect(status).toBe('Out of Service');
    expect(Date.now() - t0).toBeLessThan(5000);
  });
});

describe('SES-02 / SES-03 End session and calculate cost', () => {
  test('TC-63 Cost = energy x price per kWh rounded to 2 decimals', () => {
    expect(calculateCost(12.345, 1.05)).toBe(12.96);
    expect(calculateCost(0, 1.35)).toBe(0);
    expect(calculateCost(40.1, 0.85)).toBe(34.09);
  });
  test('TC-64 "charging_complete" from the sensor ends the session automatically and pays', async () => {
    await iot.processSensorMessage('1', JSON.stringify({ event: 'charging_complete', energy_kwh: 20.004 }));
    const s = (await db.query(`SELECT * FROM charging_sessions WHERE charger_id=1 ORDER BY id DESC LIMIT 1`)).rows[0];
    expect(s.status).toBe('Completed');
    expect(s.energy_kwh).toBe(20.004);
    expect(s.cost).toBe(21);
    const p = (await db.query('SELECT * FROM payments WHERE session_id=$1', [s.id])).rows[0];
    expect(p.status).toBe('Paid');
    expect(p.receipt_no).toMatch(/^RC-/);
    const c = await db.query('SELECT status FROM chargers WHERE id=1');
    expect(c.rows[0].status).toBe('Available');
  });
  test('TC-65 Driver stops charging early and receives the receipt', async () => {
    const res = (await book(t.ahmed, { charger_id: 16, vehicle_id: 1, ...slot(1) })).body;
    const s = (await checkIn(t.ahmed, res.reference)).body;
    await iot.processSensorMessage('16', JSON.stringify({ event: 'charging', energy_kwh: 10 }));
    const stop = await request(app).post(`/api/sessions/${s.id}/stop`).set(auth(t.ahmed));
    expect(stop.status).toBe(200);
    expect(stop.body.session.cost).toBe(11.5);
    const rc = await request(app).get(`/api/sessions/${s.id}/receipt`).set(auth(t.ahmed));
    expect(rc.status).toBe(200);
    expect(rc.body).toEqual(expect.objectContaining({ amount: 11.5, last4: '4242', energy_kwh: 10 }));
  });
});

describe('DRV-02 / SES-04 Saved payment method and payment', () => {
  test('TC-66 Driver saves a card; only brand and last 4 digits are stored', async () => {
    const r = await request(app).post('/api/me/payment-methods').set(auth(t.noura))
      .send({ card_number: '4242 4242 4242 4242', exp_month: 12, exp_year: 2030, cvc: '123' });
    expect(r.status).toBe(201);
    expect(r.body).toEqual(expect.objectContaining({ brand: 'Visa', last4: '4242' }));
    const dump = await db.query('SELECT row_to_json(p)::text j FROM payment_methods p WHERE user_id=5');
    dump.rows.forEach((x) => expect(x.j).not.toContain('4242424242424242'));
  });
  test('TC-67 Card number failing the Luhn check is refused', async () => {
    const r = await request(app).post('/api/me/payment-methods').set(auth(t.noura))
      .send({ card_number: '4242424242424241', exp_month: 12, exp_year: 2030, cvc: '123' });
    expect(r.status).toBe(400);
  });
  test('TC-68 Expired card is refused', async () => {
    const r = await request(app).post('/api/me/payment-methods').set(auth(t.noura))
      .send({ card_number: '4242424242424242', exp_month: 1, exp_year: 2025, cvc: '123' });
    expect(r.status).toBe(400);
  });
  test('TC-69 Declined card gives a Failed payment; paying again with a good card succeeds', async () => {
    const bad = await request(app).post('/api/me/payment-methods').set(auth(t.noura))
      .send({ card_number: '4000 0000 0000 0002', exp_month: 12, exp_year: 2030, cvc: '123', make_default: true });
    expect(bad.status).toBe(201);
    const res = (await book(t.noura, { charger_id: 12, vehicle_id: 4, ...slot(1) })).body;
    const s = (await checkIn(t.noura, res.reference)).body;
    await iot.processSensorMessage('12', JSON.stringify({ event: 'charging_complete', energy_kwh: 30 }));
    const p1 = (await db.query('SELECT status FROM payments WHERE session_id=$1', [s.id])).rows[0];
    expect(p1.status).toBe('Failed');
    const good = (await request(app).get('/api/me/payment-methods').set(auth(t.noura))).body.find((m) => m.last4 === '1881');
    const p2 = await request(app).post(`/api/sessions/${s.id}/pay`).set(auth(t.noura)).send({ payment_method_id: good.id });
    expect(p2.status).toBe(200);
    expect(p2.body.status).toBe('Paid');
    expect(p2.body.amount).toBe(25.5);
  });
  test('TC-70 A paid session cannot be paid twice', async () => {
    const s = (await db.query(`SELECT id FROM charging_sessions WHERE user_id=5 ORDER BY id DESC LIMIT 1`)).rows[0];
    const r = await request(app).post(`/api/sessions/${s.id}/pay`).set(auth(t.noura)).send({});
    expect(r.status).toBe(409);
  });
  test('TC-71 Driver without a saved card gets a Pending payment and a notification', async () => {
    const reg = await request(app).post('/api/auth/register').send({ name: 'No Card', email: 'nocard@example.com', phone: '0501231234', password: 'Secret123' });
    const tok = reg.body.token;
    const v = await request(app).post('/api/me/vehicles').set(auth(tok)).send({ plate_number: 'NC 1', model: 'MG4', connector_type: 'CCS2', battery_kwh: 64 });
    const res = (await book(tok, { charger_id: 17, vehicle_id: v.body.id, ...slot(1) })).body;
    const s = (await checkIn(tok, res.reference)).body;
    const stop = await request(app).post(`/api/sessions/${s.id}/stop`).set(auth(tok));
    expect(stop.body.payment.status).toBe('Pending');
    const n = await request(app).get('/api/me/notifications').set(auth(tok));
    expect(n.body.some((x) => x.type === 'payment' && x.message.includes('waiting for payment'))).toBe(true);
  });
});

describe('DRV-03 Reservation and charging history', () => {
  test('TC-72 History lists the driver\'s reservations and sessions with payment status', async () => {
    const r = await request(app).get('/api/me/reservations').set(auth(t.noura));
    expect(r.body.length).toBeGreaterThanOrEqual(2);
    r.body.forEach((x) => expect(x.user_id).toBe(5));
    const s = await request(app).get('/api/me/sessions').set(auth(t.noura));
    expect(s.body[0]).toEqual(expect.objectContaining({ station_name: expect.any(String), payment_status: 'Paid', receipt_no: expect.any(String) }));
  });
});
