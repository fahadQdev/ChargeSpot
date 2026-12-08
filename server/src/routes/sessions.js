const express = require('express');
const { z } = require('zod');
const db = require('../db');
const { validate } = require('../validate');
const { requireRole } = require('../auth');
const svc = require('../services/sessions');
const { notFound, forbidden } = require('../errors');

const router = express.Router();
router.use(requireRole('driver'));

// SES-01: check in with booking reference / QR
router.post('/start', validate(z.object({ reference: z.string().trim().min(4).max(12) })), async (req, res) => {
  res.status(201).json(await svc.startSession(req.user, req.body.reference));
});

router.get('/active', async (req, res) => {
  const { rows } = await db.query(
    `SELECT cs.*, s.name AS station_name, ch.label AS charger_label, ch.power_kw, r.reference
     FROM charging_sessions cs JOIN chargers ch ON ch.id=cs.charger_id JOIN stations s ON s.id=ch.station_id
     LEFT JOIN reservations r ON r.id=cs.reservation_id
     WHERE cs.user_id=$1 AND cs.status='Active' LIMIT 1`, [req.user.id]);
  res.json(rows[0] || null);
});

async function ownSession(req) {
  const { rows } = await db.query('SELECT * FROM charging_sessions WHERE id=$1', [Number(req.params.id)]);
  if (!rows[0]) throw notFound('Session not found');
  if (rows[0].user_id !== req.user.id) throw forbidden('This session belongs to another driver');
  return rows[0];
}

// Driver stops charging early (SES-02 also ends automatically from the sensor).
router.post('/:id/stop', async (req, res) => {
  const s = await ownSession(req);
  res.json(await svc.finishSession(s.id, Number(s.energy_kwh)));
});

// SES-04: pay again after a failed payment
router.post('/:id/pay', validate(z.object({ payment_method_id: z.coerce.number().int().positive().optional() })), async (req, res) => {
  const s = await ownSession(req);
  res.json(await svc.retryPayment(req.user, s.id, req.body.payment_method_id));
});

// Digital receipt
router.get('/:id/receipt', async (req, res) => {
  const s = await ownSession(req);
  const { rows } = await db.query(
    `SELECT p.*, pm.brand, pm.last4, st.name AS station_name, st.address, ch.label AS charger_label, r.reference
     FROM payments p LEFT JOIN payment_methods pm ON pm.id=p.payment_method_id
     JOIN charging_sessions cs ON cs.id=p.session_id JOIN chargers ch ON ch.id=cs.charger_id
     JOIN stations st ON st.id=ch.station_id LEFT JOIN reservations r ON r.id=cs.reservation_id
     WHERE p.session_id=$1 AND p.status='Paid'`, [s.id]);
  if (!rows[0]) throw notFound('No paid receipt for this session yet');
  res.json({ ...rows[0], energy_kwh: s.energy_kwh, price_per_kwh: s.price_per_kwh, started_at: s.started_at, ended_at: s.ended_at });
});

module.exports = router;
