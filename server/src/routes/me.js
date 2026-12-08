const express = require('express');
const { z } = require('zod');
const db = require('../db');
const { validate } = require('../validate');
const { requireRole } = require('../auth');
const { badRequest, notFound, conflict } = require('../errors');
const { saudiPhone, publicUser } = require('./auth');
const gateway = require('../services/paymentGateway');

const router = express.Router();
const driverOnly = requireRole('driver');

// DRV-01: profile
router.patch('/profile', validate(z.object({ name: z.string().trim().min(2).max(100).optional(), phone: saudiPhone.optional() })),
  async (req, res) => {
    const { rows } = await db.query(
      `UPDATE users SET name=COALESCE($2,name), phone=COALESCE($3,phone) WHERE id=$1 RETURNING *`,
      [req.user.id, req.body.name ?? null, req.body.phone ?? null]);
    res.json(publicUser(rows[0]));
  });

// DRV-01: vehicles
const vehicleSchema = z.object({
  plate_number: z.string().trim().toUpperCase().regex(/^[A-Z0-9 -]{3,10}$/, 'letters, digits and spaces only (3-10)'),
  model: z.string().trim().min(2).max(80),
  connector_type: z.enum(['Type2', 'CCS2', 'CHAdeMO', 'GB/T']),
  battery_kwh: z.coerce.number().positive().max(250),
});

router.get('/vehicles', driverOnly, async (req, res) => {
  const { rows } = await db.query('SELECT * FROM vehicles WHERE user_id=$1 ORDER BY id', [req.user.id]);
  res.json(rows);
});

router.post('/vehicles', driverOnly, validate(vehicleSchema), async (req, res) => {
  const v = req.body;
  try {
    const { rows } = await db.query(
      `INSERT INTO vehicles (user_id, plate_number, model, connector_type, battery_kwh) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [req.user.id, v.plate_number, v.model, v.connector_type, v.battery_kwh]);
    res.status(201).json(rows[0]);
  } catch (e) {
    if (e.code === '23505') throw conflict('You already added a vehicle with this plate number');
    throw e;
  }
});

router.put('/vehicles/:id', driverOnly, validate(vehicleSchema), async (req, res) => {
  const v = req.body;
  const { rows } = await db.query(
    `UPDATE vehicles SET plate_number=$3, model=$4, connector_type=$5, battery_kwh=$6 WHERE id=$1 AND user_id=$2 RETURNING *`,
    [Number(req.params.id), req.user.id, v.plate_number, v.model, v.connector_type, v.battery_kwh]);
  if (!rows[0]) throw notFound('Vehicle not found');
  res.json(rows[0]);
});

router.delete('/vehicles/:id', driverOnly, async (req, res) => {
  const used = await db.query(`SELECT 1 FROM reservations WHERE vehicle_id=$1 AND status IN ('Confirmed','CheckedIn')`, [Number(req.params.id)]);
  if (used.rowCount) throw conflict('This vehicle has an active reservation');
  const anyUse = await db.query('SELECT 1 FROM reservations WHERE vehicle_id=$1', [Number(req.params.id)]);
  if (anyUse.rowCount) throw conflict('This vehicle is linked to past bookings and is kept for your history');
  const r = await db.query('DELETE FROM vehicles WHERE id=$1 AND user_id=$2', [Number(req.params.id), req.user.id]);
  if (!r.rowCount) throw notFound('Vehicle not found');
  res.status(204).end();
});

// DRV-02: saved payment methods (card is tokenized by the simulated gateway)
router.get('/payment-methods', driverOnly, async (req, res) => {
  const { rows } = await db.query(
    'SELECT id, brand, last4, exp_month, exp_year, is_default FROM payment_methods WHERE user_id=$1 ORDER BY id', [req.user.id]);
  res.json(rows);
});

router.post('/payment-methods', driverOnly, validate(z.object({
  card_number: z.string().transform((s) => s.replace(/[\s-]/g, '')).pipe(z.string().regex(/^\d{13,19}$/, 'must be 13-19 digits')),
  exp_month: z.coerce.number().int().min(1).max(12),
  exp_year: z.coerce.number().int().min(2024).max(2100),
  cvc: z.string().regex(/^\d{3,4}$/, 'must be 3 or 4 digits'),
  make_default: z.boolean().optional(),
})), async (req, res) => {
  const b = req.body;
  if (!gateway.luhnValid(b.card_number)) throw badRequest('Card number is not valid');
  const now = new Date();
  if (b.exp_year < now.getFullYear() || (b.exp_year === now.getFullYear() && b.exp_month < now.getMonth() + 1)) {
    throw badRequest('Card has expired');
  }
  const t = gateway.tokenize(b.card_number);
  const count = await db.query('SELECT COUNT(*)::int AS n FROM payment_methods WHERE user_id=$1', [req.user.id]);
  const isDefault = b.make_default || count.rows[0].n === 0;
  const row = await db.transaction(async (c) => {
    if (isDefault) await c.query('UPDATE payment_methods SET is_default=false WHERE user_id=$1', [req.user.id]);
    const { rows } = await c.query(
      `INSERT INTO payment_methods (user_id, brand, last4, exp_month, exp_year, token, is_default)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, brand, last4, exp_month, exp_year, is_default`,
      [req.user.id, t.brand, t.last4, b.exp_month, b.exp_year, t.token, isDefault]);
    return rows[0];
  });
  res.status(201).json(row);
});

router.post('/payment-methods/:id/default', driverOnly, async (req, res) => {
  await db.transaction(async (c) => {
    const r = await c.query('SELECT 1 FROM payment_methods WHERE id=$1 AND user_id=$2', [Number(req.params.id), req.user.id]);
    if (!r.rowCount) throw notFound('Payment method not found');
    await c.query('UPDATE payment_methods SET is_default=(id=$2) WHERE user_id=$1', [req.user.id, Number(req.params.id)]);
  });
  res.json({ ok: true });
});

router.delete('/payment-methods/:id', driverOnly, async (req, res) => {
  const r = await db.query('DELETE FROM payment_methods WHERE id=$1 AND user_id=$2', [Number(req.params.id), req.user.id]);
  if (!r.rowCount) throw notFound('Payment method not found');
  res.status(204).end();
});

// DRV-03: reservation and charging history
router.get('/reservations', driverOnly, async (req, res) => {
  const { rows } = await db.query(
    `SELECT r.*, s.name AS station_name, s.address, ch.label AS charger_label, ch.connector_type, ch.power_kw,
            ch.price_per_kwh, v.plate_number, v.model AS vehicle_model
     FROM reservations r JOIN chargers ch ON ch.id=r.charger_id JOIN stations s ON s.id=ch.station_id
     JOIN vehicles v ON v.id=r.vehicle_id WHERE r.user_id=$1 ORDER BY r.start_time DESC`, [req.user.id]);
  res.json(rows);
});

router.get('/sessions', driverOnly, async (req, res) => {
  const { rows } = await db.query(
    `SELECT cs.*, s.name AS station_name, ch.label AS charger_label, r.reference,
            p.id AS payment_id, p.status AS payment_status, p.receipt_no, p.amount AS paid_amount, p.created_at AS paid_at,
            pm.brand AS card_brand, pm.last4 AS card_last4
     FROM charging_sessions cs JOIN chargers ch ON ch.id=cs.charger_id JOIN stations s ON s.id=ch.station_id
     LEFT JOIN reservations r ON r.id=cs.reservation_id
     LEFT JOIN LATERAL (SELECT * FROM payments WHERE session_id=cs.id ORDER BY id DESC LIMIT 1) p ON true
     LEFT JOIN payment_methods pm ON pm.id=p.payment_method_id
     WHERE cs.user_id=$1 ORDER BY cs.started_at DESC`, [req.user.id]);
  res.json(rows);
});

// DRV-04: notifications
router.get('/notifications', async (req, res) => {
  const { rows } = await db.query(
    'SELECT * FROM notifications WHERE user_id=$1 ORDER BY created_at DESC, id DESC LIMIT 100', [req.user.id]);
  res.json(rows);
});

router.post('/notifications/read-all', async (req, res) => {
  await db.query('UPDATE notifications SET is_read=true WHERE user_id=$1', [req.user.id]);
  res.json({ ok: true });
});

module.exports = router;
