process.env.NODE_ENV = 'test';
const request = require('supertest');
const { createApp } = require('../src/app');
const db = require('../src/db');
const { setup } = require('../scripts/setup-db');

const app = createApp();

async function resetDb(opts = { history: false }) {
  await setup(opts);
}

async function login(email, password) {
  const r = await request(app).post('/api/auth/login').send({ email, password });
  if (r.status !== 200) throw new Error(`login failed for ${email}: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body.token;
}

const tokens = async () => ({
  admin: await login('network.admin@chargespot.sa', 'Network@2026'),
  ahmed: await login('ahmed.driver@chargespot.sa', 'Charge@2026'), // user 3, vehicle 1 (CCS2), vehicle 2 (CHAdeMO)
  khalid: await login('khalid@example.com', 'Driver@123'), // user 4, vehicle 3 (CCS2)
  noura: await login('noura@example.com', 'Driver@123'), // user 5, vehicle 4 (CCS2)
});

/** A time window starting `minutesAhead` from now. */
function slot(minutesAhead, durationMin = 60) {
  const s = new Date(Date.now() + minutesAhead * 60000);
  s.setSeconds(0, 0);
  return { start_time: s.toISOString(), end_time: new Date(s.getTime() + durationMin * 60000).toISOString() };
}

const auth = (t) => ({ Authorization: `Bearer ${t}` });

module.exports = { app, request, db, resetDb, login, tokens, slot, auth };
