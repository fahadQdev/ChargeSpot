// Builds the Express application. Layers: public/ (presentation) -> routes.js (API) -> services/ (business logic) -> db.js (data).
const express = require('express');
const path = require('path');
const { openDb } = require('./db');
const { makeAuth } = require('./auth');
const { ApiError } = require('./util');
const { makeReservationService } = require('./services/reservations');
const { makeSessionService } = require('./services/sessions');
const { makeIotService } = require('./services/iot');
const { refreshAll } = require('./services/chargers');
const { buildRouter } = require('./routes');

function createApp({ dbPath, secret, clock = () => Date.now() }) {
  const db = openDb(dbPath);
  const auth = makeAuth(db, secret);
  const reservations = makeReservationService(db, clock);
  const sessions = makeSessionService(db, clock);
  const iot = makeIotService(db, clock, sessions);

  // Scheduler job (RES-03): releases no-shows and keeps charger statuses up to date.
  function tick() {
    const released = reservations.releaseNoShows();
    refreshAll(db, clock());
    return released;
  }

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('X-Frame-Options', 'DENY');
    next();
  });
  app.use('/api', (req, res, next) => { tick(); next(); }); // statuses are always fresh when read
  app.use('/api', buildRouter({ db, clock, auth, reservations, sessions, iot }));
  app.use('/api', (req, res) => res.status(404).json({ error: 'API route not found.' }));
  app.use(express.static(path.join(__dirname, '..', 'public')));
  app.get('*', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof ApiError) return res.status(err.status).json({ error: err.message, details: err.details });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'The request body is not valid JSON.' });
    if (String(err.message).includes('constraint failed')) return res.status(400).json({ error: 'The data breaks a database rule: ' + err.message });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on the server.' });
  });

  return { app, db, tick, services: { reservations, sessions, iot } };
}

module.exports = { createApp };
