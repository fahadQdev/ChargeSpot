const { app, request, db, resetDb, tokens, auth } = require('./helpers');

let t;
beforeAll(async () => { await resetDb(); t = await tokens(); });
afterAll(() => db.pool.end());

const IMAM = { lat: 24.815, lng: 46.71 };

describe('SRCH-01 / SRCH-02 Find and filter stations', () => {
  test('TC-20 Stations are listed nearest first with distance in km', async () => {
    const r = await request(app).get('/api/stations').query(IMAM);
    expect(r.status).toBe(200);
    expect(r.body[0].name).toBe('Imam University Charging Hub');
    const d = r.body.map((s) => s.distance_km);
    expect([...d].sort((a, b) => a - b)).toEqual(d);
  });
  test('TC-21 Connector filter returns only stations with that connector', async () => {
    const r = await request(app).get('/api/stations').query({ ...IMAM, connector: 'CHAdeMO' });
    expect(r.body.length).toBe(3);
    r.body.forEach((s) => expect(s.connectors).toEqual(['CHAdeMO']));
  });
  test('TC-22 Max price filter hides chargers above the price', async () => {
    const r = await request(app).get('/api/stations').query({ ...IMAM, max_price: 0.7 });
    r.body.forEach((s) => expect(s.min_price).toBeLessThanOrEqual(0.7));
    expect(r.body.find((s) => s.name === 'Riyadh Park Fast Charge')).toBeUndefined();
  });
  test('TC-23 "Available now" ignores out-of-service chargers', async () => {
    const r = await request(app).get('/api/stations').query({ ...IMAM, connector: 'GB/T', available_only: 'true' });
    expect(r.body).toHaveLength(0); // the only GB/T charger (#13) is out of service
  });
  test('TC-24 Radius filter keeps only stations inside the distance', async () => {
    const r = await request(app).get('/api/stations').query({ ...IMAM, radius_km: 5 });
    expect(r.body.map((s) => s.name).sort()).toEqual(['Granada Center Station', 'Imam University Charging Hub']);
  });
  test('NFR-01 TC-25 Search answers in under 3 seconds', async () => {
    const t0 = Date.now();
    await request(app).get('/api/stations').query({ ...IMAM, connector: 'CCS2', available_only: 'true' });
    expect(Date.now() - t0).toBeLessThan(3000);
  });
});

describe('SRCH-03 Station details', () => {
  test('TC-26 Station page shows chargers, prices, status and opening hours', async () => {
    const r = await request(app).get('/api/stations/2');
    expect(r.status).toBe(200);
    expect(r.body.open_time).toBe('06:00:00');
    expect(r.body.chargers).toHaveLength(3);
    expect(r.body.chargers[0]).toEqual(expect.objectContaining({ connector_type: expect.any(String), price_per_kwh: expect.any(Number), status: 'Available' }));
  });
  test('TC-27 Unknown station returns 404', async () => {
    const r = await request(app).get('/api/stations/999');
    expect(r.status).toBe(404);
  });
});

describe('STN-01 Manage stations (admin)', () => {
  let id;
  const st = { name: 'Test Station', address: 'Olaya St, Riyadh', lat: 24.7, lng: 46.68, open_time: '07:00', close_time: '22:00' };
  test('TC-28 Admin creates a station', async () => {
    const r = await request(app).post('/api/admin/stations').set(auth(t.admin)).send(st);
    expect(r.status).toBe(201);
    id = r.body.id;
  });
  test('TC-29 Station with invalid GPS latitude is refused', async () => {
    const r = await request(app).post('/api/admin/stations').set(auth(t.admin)).send({ ...st, lat: 123 });
    expect(r.status).toBe(400);
  });
  test('TC-30 Admin edits a station', async () => {
    const r = await request(app).put(`/api/admin/stations/${id}`).set(auth(t.admin)).send({ ...st, name: 'Test Station 2' });
    expect(r.status).toBe(200);
    expect(r.body.name).toBe('Test Station 2');
  });
  test('TC-31 Deleted station disappears from driver search', async () => {
    const r = await request(app).delete(`/api/admin/stations/${id}`).set(auth(t.admin));
    expect(r.status).toBe(204);
    const s = await request(app).get('/api/stations');
    expect(s.body.find((x) => x.id === id)).toBeUndefined();
  });
});

describe('STN-02 / STN-03 Manage chargers (admin)', () => {
  test('TC-32 Admin registers a charger port', async () => {
    const r = await request(app).post('/api/admin/stations/1/chargers').set(auth(t.admin))
      .send({ label: 'C1', connector_type: 'Type2', current_type: 'AC', power_kw: 22, price_per_kwh: 0.6 });
    expect(r.status).toBe(201);
    expect(r.body.status).toBe('Available');
  });
  test('TC-33 AC charger above 43 kW is refused', async () => {
    const r = await request(app).post('/api/admin/stations/1/chargers').set(auth(t.admin))
      .send({ label: 'C2', connector_type: 'Type2', current_type: 'AC', power_kw: 150, price_per_kwh: 0.6 });
    expect(r.status).toBe(400);
  });
  test('TC-34 Admin sets a charger to Out of Service', async () => {
    const r = await request(app).patch('/api/admin/chargers/2/status').set(auth(t.admin)).send({ status: 'Out of Service' });
    expect(r.status).toBe(200);
    const s = await request(app).get('/api/stations/1');
    expect(s.body.chargers.find((c) => c.id === 2).status).toBe('Out of Service');
  });
  test('TC-35 Driver cannot change charger status', async () => {
    const r = await request(app).patch('/api/admin/chargers/2/status').set(auth(t.ahmed)).send({ status: 'Available' });
    expect(r.status).toBe(403);
  });
});
