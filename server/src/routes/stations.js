const express = require('express');
const { z } = require('zod');
const db = require('../db');
const { validate } = require('../validate');
const { notFound } = require('../errors');
const { haversineKm, round2 } = require('../util');

const router = express.Router();

const searchSchema = z.object({
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  radius_km: z.coerce.number().positive().max(500).optional(),
  connector: z.enum(['Type2', 'CCS2', 'CHAdeMO', 'GB/T']).optional(),
  max_price: z.coerce.number().nonnegative().optional(),
  available_only: z.enum(['true', 'false']).optional(),
  q: z.string().trim().max(100).optional(),
  sort: z.enum(['distance', 'price', 'name']).optional(),
});

// SRCH-01 + SRCH-02: nearby stations with filters. Public so the map works before login.
router.get('/', validate(searchSchema, 'query'), async (req, res) => {
  const f = req.validQuery;
  const { rows: stations } = await db.query(
    `SELECT * FROM stations WHERE is_deleted=false ${f.q ? 'AND (name ILIKE $1 OR address ILIKE $1)' : ''} ORDER BY id`,
    f.q ? [`%${f.q}%`] : []);
  const { rows: chargers } = await db.query(`SELECT * FROM chargers WHERE is_deleted=false ORDER BY id`);

  let result = stations.map((s) => {
    let list = chargers.filter((c) => c.station_id === s.id);
    if (f.connector) list = list.filter((c) => c.connector_type === f.connector);
    if (f.max_price !== undefined) list = list.filter((c) => Number(c.price_per_kwh) <= f.max_price);
    const available = list.filter((c) => c.status === 'Available');
    const distance = f.lat !== undefined && f.lng !== undefined ? round2(haversineKm(f.lat, f.lng, s.lat, s.lng)) : null;
    return {
      ...s,
      distance_km: distance,
      matching_chargers: list.length,
      available_chargers: available.length,
      min_price: list.length ? Math.min(...list.map((c) => Number(c.price_per_kwh))) : null,
      connectors: [...new Set(list.map((c) => c.connector_type))],
      max_power_kw: list.length ? Math.max(...list.map((c) => Number(c.power_kw))) : null,
    };
  });
  result = result.filter((s) => s.matching_chargers > 0 || (!f.connector && f.max_price === undefined));
  if (f.available_only === 'true') result = result.filter((s) => s.available_chargers > 0);
  if (f.radius_km && f.lat !== undefined) result = result.filter((s) => s.distance_km <= f.radius_km);
  const sort = f.sort || (f.lat !== undefined ? 'distance' : 'name');
  result.sort((a, b) => sort === 'distance' ? a.distance_km - b.distance_km
    : sort === 'price' ? (a.min_price ?? 1e9) - (b.min_price ?? 1e9) : a.name.localeCompare(b.name));
  res.json(result);
});

// SRCH-03: station page with chargers, prices, live status and opening hours.
router.get('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const { rows } = await db.query('SELECT * FROM stations WHERE id=$1 AND is_deleted=false', [id]);
  if (!rows[0]) throw notFound('Station not found');
  const chargers = await db.query(
    `SELECT id, label, connector_type, current_type, power_kw, price_per_kwh, status FROM chargers
     WHERE station_id=$1 AND is_deleted=false ORDER BY label`, [id]);
  res.json({ ...rows[0], chargers: chargers.rows });
});

// Upcoming booked windows for a charger, so drivers can pick a free time (no personal data shown).
router.get('/chargers/:id/schedule', async (req, res) => {
  const { rows } = await db.query(
    `SELECT start_time, end_time FROM reservations
     WHERE charger_id=$1 AND status IN ('Confirmed','CheckedIn') AND end_time > now() ORDER BY start_time LIMIT 50`,
    [Number(req.params.id)]);
  res.json(rows);
});

module.exports = router;
