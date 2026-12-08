const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const { authenticate } = require('./auth');
const { AppError } = require('./errors');

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(cors());
  app.use(express.json({ limit: '100kb' }));
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    next();
  });

  app.get('/api/health', (_req, res) => res.json({ status: 'ok', time: new Date().toISOString() }));
  app.use('/api/auth', require('./routes/auth').router);
  app.use('/api/stations', require('./routes/stations'));
  app.use('/api/me', authenticate, require('./routes/me'));
  app.use('/api/reservations', authenticate, require('./routes/reservations'));
  app.use('/api/sessions', authenticate, require('./routes/sessions'));
  app.use('/api/admin', authenticate, require('./routes/admin'));
  app.use('/api', (_req, _res, next) => next(new AppError(404, 'API route not found')));

  // Serve the built web app (client/dist) from the same server.
  const dist = path.join(__dirname, '..', '..', 'client', 'dist');
  if (fs.existsSync(dist)) {
    app.use(express.static(dist));
    app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof AppError) return res.status(err.status).json({ error: err.message, details: err.details });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Request body is not valid JSON' });
    if (err.code === '23514' || err.code === '22P02' || err.code === '22007' || err.code === '22008') {
      return res.status(400).json({ error: 'Invalid data: ' + err.message });
    }
    console.error(err);
    res.status(500).json({ error: 'Unexpected server error' });
  });
  return app;
}

module.exports = { createApp };
