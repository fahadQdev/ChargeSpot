const express = require('express');
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const db = require('../db');
const { validate } = require('../validate');
const { requireRole } = require('../auth');
const { audit } = require('../services/audit');
const { refreshChargerStatus } = require('../services/chargers');
const reports = require('../services/reports');
const backup = require('../services/backup');
const { notify } = require('../services/notifications');
const { badRequest, notFound, conflict } = require('../errors');
const { passwordSchema, saudiPhone, publicUser } = require('./auth');

const router = express.Router();
router.use(requireRole('admin'));

/* ---------- STN-01 stations ---------- */
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'must be HH:MM');
const stationSchema = z.object({
  name: z.string().trim().min(3).max(120),
  address: z.string().trim().min(5).max(250),
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  open_time: time.default('00:00'),
  close_time: time.default('23:59'),
}).refine((s) => s.open_time < s.close_time, { message: 'open_time must be before close_time', path: ['close_time'] });

router.get('/stations', async (_req, res) => {
  const { rows } = await db.query(
    `SELECT s.*, COUNT(c.id)::int AS charger_count FROM stations s
     LEFT JOIN chargers c ON c.station_id=s.id AND c.is_deleted=false
     WHERE s.is_deleted=false GROUP BY s.id ORDER BY s.id`);
  res.json(rows);
});

router.post('/stations', validate(stationSchema), async (req, res) => {
  const s = req.body;
  const row = await db.transaction(async (c) => {
    const { rows } = await c.query(
      `INSERT INTO stations (name, address, lat, lng, open_time, close_time) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [s.name, s.address, s.lat, s.lng, s.open_time, s.close_time]);
    await audit('station', rows[0].id, 'create', req.user.id, null, rows[0], c);
    return rows[0];
  });
  res.status(201).json(row);
});

router.put('/stations/:id', validate(stationSchema), async (req, res) => {
  const s = req.body;
  const id = Number(req.params.id);
  const row = await db.transaction(async (c) => {
    const old = await c.query('SELECT * FROM stations WHERE id=$1 AND is_deleted=false FOR UPDATE', [id]);
    if (!old.rows[0]) throw notFound('Station not found');
    const { rows } = await c.query(
      `UPDATE stations SET name=$2, address=$3, lat=$4, lng=$5, open_time=$6, close_time=$7 WHERE id=$1 RETURNING *`,
      [id, s.name, s.address, s.lat, s.lng, s.open_time, s.close_time]);
    await audit('station', id, 'update', req.user.id, old.rows[0], rows[0], c);
    return rows[0];
  });
  res.json(row);
});

router.delete('/stations/:id', async (req, res) => {
  const id = Number(req.params.id);
  await db.transaction(async (c) => {
    const old = await c.query('SELECT * FROM stations WHERE id=$1 AND is_deleted=false FOR UPDATE', [id]);
    if (!old.rows[0]) throw notFound('Station not found');
    const busy = await c.query(
      `SELECT 1 FROM reservations r JOIN chargers ch ON ch.id=r.charger_id
       WHERE ch.station_id=$1 AND r.status IN ('Confirmed','CheckedIn') LIMIT 1`, [id]);
    if (busy.rowCount) throw conflict('Station has active reservations; cancel or finish them first');
    // Soft delete keeps history and reports correct.
    await c.query('UPDATE stations SET is_deleted=true WHERE id=$1', [id]);
    await c.query('UPDATE chargers SET is_deleted=true WHERE station_id=$1', [id]);
    await audit('station', id, 'delete', req.user.id, old.rows[0], null, c);
  });
  res.status(204).end();
});

/* ---------- STN-02 / STN-03 chargers ---------- */
const chargerSchema = z.object({
  label: z.string().trim().min(1).max(30),
  connector_type: z.enum(['Type2', 'CCS2', 'CHAdeMO', 'GB/T']),
  current_type: z.enum(['AC', 'DC']),
  power_kw: z.coerce.number().positive().max(400),
  price_per_kwh: z.coerce.number().min(0).max(10),
}).refine((c) => !(c.current_type === 'AC' && c.power_kw > 43), { message: 'AC chargers cannot exceed 43 kW', path: ['power_kw'] });

router.get('/stations/:id/chargers', async (req, res) => {
  const { rows } = await db.query('SELECT * FROM chargers WHERE station_id=$1 AND is_deleted=false ORDER BY label', [Number(req.params.id)]);
  res.json(rows);
});

router.post('/stations/:id/chargers', validate(chargerSchema), async (req, res) => {
  const stationId = Number(req.params.id);
  const b = req.body;
  const row = await db.transaction(async (c) => {
    const st = await c.query('SELECT 1 FROM stations WHERE id=$1 AND is_deleted=false', [stationId]);
    if (!st.rowCount) throw notFound('Station not found');
    const { rows } = await c.query(
      `INSERT INTO chargers (station_id, label, connector_type, current_type, power_kw, price_per_kwh)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`, [stationId, b.label, b.connector_type, b.current_type, b.power_kw, b.price_per_kwh]);
    await audit('charger', rows[0].id, 'create', req.user.id, null, rows[0], c);
    return rows[0];
  });
  res.status(201).json(row);
});

router.put('/chargers/:id', validate(chargerSchema), async (req, res) => {
  const id = Number(req.params.id);
  const b = req.body;
  const row = await db.transaction(async (c) => {
    const old = await c.query('SELECT * FROM chargers WHERE id=$1 AND is_deleted=false FOR UPDATE', [id]);
    if (!old.rows[0]) throw notFound('Charger not found');
    const { rows } = await c.query(
      `UPDATE chargers SET label=$2, connector_type=$3, current_type=$4, power_kw=$5, price_per_kwh=$6 WHERE id=$1 RETURNING *`,
      [id, b.label, b.connector_type, b.current_type, b.power_kw, b.price_per_kwh]);
    await audit('charger', id, 'update', req.user.id, old.rows[0], rows[0], c);
    return rows[0];
  });
  res.json(row);
});

router.patch('/chargers/:id/status', validate(z.object({ status: z.enum(['Available', 'Reserved', 'Occupied', 'Out of Service']) })),
  async (req, res) => {
    const id = Number(req.params.id);
    const row = await db.transaction(async (c) => {
      const old = await c.query('SELECT * FROM chargers WHERE id=$1 AND is_deleted=false FOR UPDATE', [id]);
      if (!old.rows[0]) throw notFound('Charger not found');
      const { rows } = await c.query('UPDATE chargers SET status=$2 WHERE id=$1 RETURNING *', [id, req.body.status]);
      await audit('charger', id, 'status', req.user.id, { status: old.rows[0].status }, { status: req.body.status }, c);
      return rows[0];
    });
    res.json(row);
  });

router.delete('/chargers/:id', async (req, res) => {
  const id = Number(req.params.id);
  await db.transaction(async (c) => {
    const old = await c.query('SELECT * FROM chargers WHERE id=$1 AND is_deleted=false FOR UPDATE', [id]);
    if (!old.rows[0]) throw notFound('Charger not found');
    const busy = await c.query(`SELECT 1 FROM reservations WHERE charger_id=$1 AND status IN ('Confirmed','CheckedIn')`, [id]);
    if (busy.rowCount) throw conflict('Charger has active reservations');
    await c.query('UPDATE chargers SET is_deleted=true WHERE id=$1', [id]);
    await audit('charger', id, 'delete', req.user.id, old.rows[0], null, c);
  });
  res.status(204).end();
});

/* ---------- STN-04 audit log ---------- */
router.get('/audit', async (_req, res) => {
  const { rows } = await db.query(
    `SELECT a.*, u.name AS changed_by_name FROM audit_log a LEFT JOIN users u ON u.id=a.changed_by
     ORDER BY a.created_at DESC, a.id DESC LIMIT 200`);
  res.json(rows);
});

/* ---------- IOT-02 alerts ---------- */
router.get('/alerts', async (req, res) => {
  const status = req.query.status === 'Resolved' ? 'Resolved' : req.query.status === 'all' ? null : 'Open';
  const { rows } = await db.query(
    `SELECT a.*, c.label AS charger_label, s.name AS station_name FROM charger_alerts a
     JOIN chargers c ON c.id=a.charger_id JOIN stations s ON s.id=c.station_id
     ${status ? 'WHERE a.status=$1' : ''} ORDER BY a.created_at DESC LIMIT 200`, status ? [status] : []);
  res.json(rows);
});

router.post('/alerts/:id/resolve', async (req, res) => {
  const id = Number(req.params.id);
  const { rows } = await db.query(
    `UPDATE charger_alerts SET status='Resolved', resolved_at=now(), resolved_by=$2 WHERE id=$1 AND status='Open' RETURNING *`,
    [id, req.user.id]);
  if (!rows[0]) throw notFound('Open alert not found');
  const others = await db.query(`SELECT 1 FROM charger_alerts WHERE charger_id=$1 AND status='Open' AND type='fault'`, [rows[0].charger_id]);
  if (!others.rowCount) {
    await db.query(`UPDATE chargers SET status='Available' WHERE id=$1 AND status='Out of Service'`, [rows[0].charger_id]);
    await refreshChargerStatus(rows[0].charger_id);
    await audit('charger', rows[0].charger_id, 'status', req.user.id, { status: 'Out of Service' }, { status: 'Available', alert: id });
  }
  res.json(rows[0]);
});

router.get('/sensor-log', async (_req, res) => {
  const { rows } = await db.query('SELECT * FROM sensor_log ORDER BY id DESC LIMIT 100');
  res.json(rows);
});

/* ---------- ADM-03 users ---------- */
router.get('/users', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const { rows } = await db.query(
    `SELECT u.id, u.name, u.email, u.phone, u.role, u.status, u.created_at,
       (SELECT COUNT(*)::int FROM reservations r WHERE r.user_id=u.id) AS reservations
     FROM users u ${q ? 'WHERE u.name ILIKE $1 OR u.email ILIKE $1' : ''} ORDER BY u.id`, q ? [`%${q}%`] : []);
  res.json(rows);
});

router.post('/users', validate(z.object({
  name: z.string().trim().min(2).max(100), email: z.string().trim().toLowerCase().email(), phone: saudiPhone,
  password: passwordSchema, role: z.enum(['driver', 'admin']),
})), async (req, res) => {
  const b = req.body;
  const exists = await db.query('SELECT 1 FROM users WHERE email=$1', [b.email]);
  if (exists.rowCount) throw conflict('An account with this email already exists');
  const { rows } = await db.query(
    `INSERT INTO users (name,email,phone,password_hash,role) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
    [b.name, b.email, b.phone, await bcrypt.hash(b.password, 10), b.role]);
  res.status(201).json(publicUser(rows[0]));
});

async function setStatus(req, status) {
  const id = Number(req.params.id);
  if (id === req.user.id) throw badRequest('You cannot change the status of your own account');
  const { rows } = await db.query('UPDATE users SET status=$2 WHERE id=$1 RETURNING *', [id, status]);
  if (!rows[0]) throw notFound('User not found');
  return publicUser(rows[0]);
}

router.post('/users/:id/suspend', async (req, res) => {
  const u = await setStatus(req, 'suspended');
  // Free the chargers the suspended driver was holding.
  const cancelled = await db.query(
    `UPDATE reservations SET status='Cancelled' WHERE user_id=$1 AND status='Confirmed' RETURNING charger_id`, [u.id]);
  for (const r of cancelled.rows) await refreshChargerStatus(r.charger_id);
  res.json(u);
});

router.post('/users/:id/reactivate', async (req, res) => {
  const u = await setStatus(req, 'active');
  await notify(u.id, 'account', 'Your account has been reactivated.');
  res.json(u);
});

router.delete('/users/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) throw badRequest('You cannot delete your own account');
  const hist = await db.query('SELECT 1 FROM reservations WHERE user_id=$1 UNION SELECT 1 FROM charging_sessions WHERE user_id=$1', [id]);
  if (hist.rowCount) {
    // Keep financial history: anonymise instead of deleting rows used by reports.
    const r = await db.query(
      `UPDATE users SET name='Deleted user', email='deleted-' || id || '@chargespot.invalid', phone=NULL,
       status='suspended', password_hash='!' WHERE id=$1`, [id]);
    if (!r.rowCount) throw notFound('User not found');
    await db.query(`UPDATE reservations SET status='Cancelled' WHERE user_id=$1 AND status='Confirmed'`, [id]);
    await db.query('DELETE FROM payment_methods WHERE user_id=$1', [id]);
    return res.json({ anonymised: true });
  }
  const r = await db.query('DELETE FROM users WHERE id=$1', [id]);
  if (!r.rowCount) throw notFound('User not found');
  res.status(204).end();
});

/* ---------- ADM-01 / ADM-02 dashboard and trends ---------- */
router.get('/dashboard', async (_req, res) => res.json(await reports.dashboard()));
router.get('/trends', async (req, res) => res.json(await reports.trends(Math.min(90, Number(req.query.days) || 14))));

/* ---------- RPT-01 / RPT-02 reports ---------- */
const reportSchema = z.object({
  period: z.enum(['daily', 'weekly', 'monthly']).default('daily'),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  format: z.enum(['json', 'csv', 'pdf']).default('json'),
});

router.get('/reports', validate(reportSchema, 'query'), async (req, res) => {
  const q = req.validQuery;
  const data = await reports.usageReport(q.period, q.from, q.to);
  if (q.format === 'csv') {
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="chargespot-${q.period}-report.csv"`);
    return res.send(reports.toCsv(data));
  }
  if (q.format === 'pdf') {
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="chargespot-${q.period}-report.pdf"`);
    return reports.toPdf(data, res);
  }
  res.json(data);
});

/* ---------- SEC-03 backups ---------- */
router.get('/backups', async (_req, res) => res.json(backup.listBackups()));
router.post('/backups', async (_req, res) => res.status(201).json(await backup.runBackup()));

module.exports = router;
