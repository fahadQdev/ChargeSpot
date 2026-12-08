const { app, request, db, resetDb, tokens, auth } = require('./helpers');
const jwt = require('jsonwebtoken');

let t;
beforeAll(async () => { await resetDb(); t = await tokens(); });
afterAll(() => db.pool.end());

describe('PLT-01 Environment and database (Sprint 1-2)', () => {
  test('TC-01 API health check responds and database schema is created', async () => {
    const r = await request(app).get('/api/health');
    expect(r.status).toBe(200);
    expect(r.body.status).toBe('ok');
    const tables = await db.query(`SELECT COUNT(*)::int n FROM information_schema.tables WHERE table_schema='public'`);
    expect(tables.rows[0].n).toBe(13);
  });
  test('TC-02 Seed data loads stations, chargers and demo accounts', async () => {
    const r = await db.query('SELECT (SELECT COUNT(*) FROM stations)::int s, (SELECT COUNT(*) FROM chargers)::int c, (SELECT COUNT(*) FROM users)::int u');
    expect(r.rows[0]).toEqual({ s: 6, c: 20, u: 6 });
  });
});

describe('AUTH-01 Register and log in', () => {
  const good = { name: 'Test Driver', email: 'new.driver@example.com', phone: '0501112233', password: 'Secret123' };
  test('TC-03 Driver registers with valid data and receives a token', async () => {
    const r = await request(app).post('/api/auth/register').send(good);
    expect(r.status).toBe(201);
    expect(r.body.token).toBeTruthy();
    expect(r.body.user.role).toBe('driver');
  });
  test('TC-04 Registering an email that already exists is refused', async () => {
    const r = await request(app).post('/api/auth/register').send(good);
    expect(r.status).toBe(409);
  });
  test('TC-05 Weak password is refused with a clear message', async () => {
    const r = await request(app).post('/api/auth/register').send({ ...good, email: 'x@example.com', password: 'abc' });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/password/);
  });
  test('TC-06 Phone number that is not a Saudi mobile is refused', async () => {
    const r = await request(app).post('/api/auth/register').send({ ...good, email: 'y@example.com', phone: '12345' });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/phone/);
  });
  test('TC-07 Login with correct email and password succeeds', async () => {
    const r = await request(app).post('/api/auth/login').send({ email: good.email, password: good.password });
    expect(r.status).toBe(200);
    expect(r.body.user.email).toBe(good.email);
  });
  test('TC-08 Login with wrong password fails with a generic message', async () => {
    const r = await request(app).post('/api/auth/login').send({ email: good.email, password: 'Wrong1234' });
    expect(r.status).toBe(401);
    expect(r.body.error).toBe('Incorrect email or password');
  });
});

describe('SEC-01 / SEC-02 Validation and password protection', () => {
  test('TC-09 Passwords are stored as bcrypt hashes, never as plain text', async () => {
    const r = await db.query(`SELECT password_hash FROM users WHERE email='new.driver@example.com'`);
    expect(r.rows[0].password_hash).not.toBe('Secret123');
    expect(r.rows[0].password_hash).toMatch(/^\$2[aby]\$10\$/);
  });
  test('TC-10 Malformed JSON body is rejected with 400', async () => {
    const r = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{"email":');
    expect(r.status).toBe(400);
  });
  test('TC-11 SQL injection text in the search box is treated as plain text', async () => {
    const r = await request(app).get('/api/stations').query({ q: "x' OR '1'='1" });
    expect(r.status).toBe(200);
    expect(r.body).toHaveLength(0);
    const still = await db.query('SELECT COUNT(*)::int n FROM stations');
    expect(still.rows[0].n).toBe(6);
  });
});

describe('AUTH-03 Role-based access control', () => {
  test('TC-12 Driver opening an admin endpoint is refused (403)', async () => {
    const r = await request(app).get('/api/admin/dashboard').set(auth(t.ahmed));
    expect(r.status).toBe(403);
  });
  test('TC-13 Request without a token is refused (401)', async () => {
    const r = await request(app).get('/api/me/vehicles');
    expect(r.status).toBe(401);
  });
  test('TC-14 Token with a forged role is refused (401)', async () => {
    const fake = jwt.sign({ sub: 3, role: 'admin' }, 'not-the-real-secret');
    const r = await request(app).get('/api/admin/dashboard').set(auth(fake));
    expect(r.status).toBe(401);
  });
  test('TC-15 Admin can open admin endpoints', async () => {
    const r = await request(app).get('/api/admin/dashboard').set(auth(t.admin));
    expect(r.status).toBe(200);
  });
});

describe('DRV-01 Driver profile and vehicles', () => {
  test('TC-16 Driver adds a vehicle with plate, connector and battery', async () => {
    const r = await request(app).post('/api/me/vehicles').set(auth(t.ahmed))
      .send({ plate_number: 'tst 9999', model: 'Kia EV6', connector_type: 'CCS2', battery_kwh: 77.4 });
    expect(r.status).toBe(201);
    expect(r.body.plate_number).toBe('TST 9999');
  });
  test('TC-17 Unknown connector type is refused', async () => {
    const r = await request(app).post('/api/me/vehicles').set(auth(t.ahmed))
      .send({ plate_number: 'TST 1', model: 'X', connector_type: 'USB', battery_kwh: 50 });
    expect(r.status).toBe(400);
  });
  test('TC-18 Same plate twice for one driver is refused', async () => {
    const r = await request(app).post('/api/me/vehicles').set(auth(t.ahmed))
      .send({ plate_number: 'TST 9999', model: 'Kia EV6', connector_type: 'CCS2', battery_kwh: 77.4 });
    expect(r.status).toBe(409);
  });
  test('TC-19 Driver updates name and phone in the profile', async () => {
    const r = await request(app).patch('/api/me/profile').set(auth(t.ahmed)).send({ name: 'Ahmed A.', phone: '0559990000' });
    expect(r.status).toBe(200);
    expect(r.body.name).toBe('Ahmed A.');
  });
});
