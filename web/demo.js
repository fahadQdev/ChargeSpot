// In-browser version of the ChargeSpot server, used for the GitHub Pages demo.
// It runs the same API code (server/routes.js and server/services/) on a SQLite database compiled
// to WebAssembly, and answers the web client's /api requests inside the browser.
// The database is saved in this browser's localStorage, so each browser has its own demo data.
const { DatabaseSync } = require('node:sqlite');
const { SCHEMA } = require('../server/db');
const { makeAuth } = require('../server/auth');
const { ApiError } = require('../server/util');
const { makeReservationService } = require('../server/services/reservations');
const { makeSessionService } = require('../server/services/sessions');
const { makeIotService } = require('../server/services/iot');
const { refreshAll } = require('../server/services/chargers');
const { buildRouter } = require('../server/routes');
const { seed } = require('../server/seed');

const KEY = 'chargespot_demo_db_v1';
const clock = () => Date.now();

function loadDb() {
  const saved = localStorage.getItem(KEY);
  if (saved) {
    try {
      const bytes = Uint8Array.from(atob(saved), (c) => c.charCodeAt(0));
      const db = new DatabaseSync(bytes);
      db.exec('PRAGMA foreign_keys = ON;');
      return db;
    } catch (e) { console.warn('Saved demo data could not be read; starting again.', e); }
  }
  const db = new DatabaseSync();
  db.exec(SCHEMA);
  seed(db);
  return db;
}

function save(db) {
  if (!db.dirty) return;
  const bytes = db.export();
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  try { localStorage.setItem(KEY, btoa(s)); db.dirty = false; } catch (e) { console.warn('Could not save demo data', e); }
}

async function start() {
  globalThis.__SQL = await globalThis.initSqlJs({ locateFile: (f) => f });
  const db = loadDb();
  const auth = makeAuth(db, 'demo');
  const reservations = makeReservationService(db, clock);
  const sessions = makeSessionService(db, clock);
  const iot = makeIotService(db, clock, sessions);
  const router = buildRouter({ db, clock, auth, reservations, sessions, iot });
  const tick = () => { reservations.releaseNoShows(); refreshAll(db, clock()); save(db); };
  tick();
  setInterval(tick, 15000);

  const realFetch = globalThis.fetch.bind(globalThis);
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url, location.href);
    const at = url.pathname.indexOf('/api/');
    if (at === -1 || url.origin !== location.origin) return realFetch(input, init);
    const headers = new Headers(init.headers || {});
    const req = {
      method: (init.method || 'GET').toUpperCase(),
      path: url.pathname.slice(at + 4),
      query: Object.fromEntries(url.searchParams.entries()),
      body: init.body ? JSON.parse(init.body) : {},
      get: (h) => headers.get(h),
    };
    let status = 200;
    let payload = null;
    const res = { sent: false, status(n) { status = n; return res; }, json(o) { payload = o; res.sent = true; return res; } };
    try {
      reservations.releaseNoShows();
      refreshAll(db, clock());
      const found = await router.handle(req, res);
      if (!found) { status = 404; payload = { error: 'API route not found.' }; }
    } catch (err) {
      if (err instanceof ApiError) { status = err.status; payload = { error: err.message, details: err.details }; }
      else if (String(err.message).includes('constraint failed')) { status = 400; payload = { error: 'The data breaks a database rule: ' + err.message }; }
      else { console.error(err); status = 500; payload = { error: 'Something went wrong: ' + err.message }; }
    }
    save(db);
    return new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json' } });
  };

  globalThis.resetDemo = () => { localStorage.removeItem(KEY); localStorage.removeItem('cs_token'); location.href = location.pathname; };
}

globalThis.__apiReady = start();
