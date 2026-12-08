const express = require('express');
const { z } = require('zod');
const db = require('../db');
const { validate } = require('../validate');
const { requireRole } = require('../auth');
const svc = require('../services/reservations');
const { notFound } = require('../errors');

const router = express.Router();
router.use(requireRole('driver'));

const iso = z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'must be a valid date-time');

router.post('/', validate(z.object({
  charger_id: z.coerce.number().int().positive(),
  vehicle_id: z.coerce.number().int().positive(),
  start_time: iso,
  end_time: iso,
})), async (req, res) => {
  res.status(201).json(await svc.createReservation(req.user, req.body));
});

// RES-05: booking confirmation with reference number (also encoded in the QR code by the app)
router.get('/:id', async (req, res) => {
  const { rows } = await db.query(
    `SELECT r.*, s.name AS station_name, s.address, ch.label AS charger_label, ch.connector_type, ch.price_per_kwh,
            v.plate_number, v.model AS vehicle_model
     FROM reservations r JOIN chargers ch ON ch.id=r.charger_id JOIN stations s ON s.id=ch.station_id
     JOIN vehicles v ON v.id=r.vehicle_id WHERE r.id=$1 AND r.user_id=$2`, [Number(req.params.id), req.user.id]);
  if (!rows[0]) throw notFound('Reservation not found');
  res.json(rows[0]);
});

router.patch('/:id', validate(z.object({ start_time: iso, end_time: iso })), async (req, res) => {
  res.json(await svc.modifyReservation(req.user, Number(req.params.id), req.body));
});

router.post('/:id/cancel', async (req, res) => {
  res.json(await svc.cancelReservation(req.user, Number(req.params.id)));
});

module.exports = router;
