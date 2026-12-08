const db = require('../db');
const config = require('../config');
const { notify } = require('./notifications');
const { refreshChargerStatus } = require('./chargers');
const { randomCode } = require('../util');
const { badRequest, notFound, conflict, forbidden } = require('../errors');

const MIN_MINUTES = 15;
const MAX_MINUTES = 240;
const OVERLAP_MESSAGE = 'This charger is already booked for part of that time. Please choose another time or charger.';

function checkWindow(start, end, now) {
  const minutes = (end - start) / 60000;
  if (minutes < MIN_MINUTES || minutes > MAX_MINUTES) {
    throw badRequest(`Reservation length must be between ${MIN_MINUTES} and ${MAX_MINUTES} minutes`);
  }
  if (start < new Date(now.getTime() - 5 * 60000)) throw badRequest('Reservation cannot start in the past');
  if (start > new Date(now.getTime() + 30 * 24 * 3600 * 1000)) throw badRequest('Reservations can be made up to 30 days ahead');
}

/** Station opening hours are local Riyadh time. */
async function checkOpeningHours(c, stationId, start, end) {
  const { rows } = await c.query(
    `SELECT open_time, close_time,
            ($2::timestamptz AT TIME ZONE 'Asia/Riyadh')::time AS s,
            ($3::timestamptz AT TIME ZONE 'Asia/Riyadh')::time AS e,
            ($2::timestamptz AT TIME ZONE 'Asia/Riyadh')::date = ($3::timestamptz AT TIME ZONE 'Asia/Riyadh')::date AS same_day
     FROM stations WHERE id=$1`, [stationId, start, end]);
  const h = rows[0];
  const allDay = h.open_time === '00:00:00' && h.close_time >= '23:59:00';
  if (allDay) return;
  if (!h.same_day || h.s < h.open_time || h.e > h.close_time) {
    throw badRequest(`Station is open ${h.open_time.slice(0, 5)}-${h.close_time.slice(0, 5)}; choose a time inside opening hours`);
  }
}

async function loadCharger(c, chargerId) {
  const { rows } = await c.query(
    `SELECT ch.*, s.name AS station_name FROM chargers ch JOIN stations s ON s.id = ch.station_id
     WHERE ch.id=$1 AND ch.is_deleted=false AND s.is_deleted=false FOR UPDATE OF ch`, [chargerId]);
  if (!rows[0]) throw notFound('Charger not found');
  if (rows[0].status === 'Out of Service') throw conflict('Charger is out of service');
  return rows[0];
}

function translateOverlap(err) {
  if (err.code === '23P01') return conflict(OVERLAP_MESSAGE);
  return err;
}

/** RES-01 + RES-02 + RES-05 */
async function createReservation(user, { charger_id, vehicle_id, start_time, end_time }, now = new Date()) {
  const start = new Date(start_time);
  const end = new Date(end_time);
  checkWindow(start, end, now);
  let created;
  try {
    created = await db.transaction(async (c) => {
      const charger = await loadCharger(c, charger_id); // row lock serialises bookings for this charger
      const v = await c.query('SELECT * FROM vehicles WHERE id=$1 AND user_id=$2', [vehicle_id, user.id]);
      if (!v.rows[0]) throw notFound('Vehicle not found in your profile');
      if (v.rows[0].connector_type !== charger.connector_type) {
        throw badRequest(`Your vehicle uses ${v.rows[0].connector_type} but this charger is ${charger.connector_type}`);
      }
      await checkOpeningHours(c, charger.station_id, start, end);
      const mine = await c.query(
        `SELECT 1 FROM reservations WHERE user_id=$1 AND status IN ('Confirmed','CheckedIn')
         AND tstzrange(start_time,end_time) && tstzrange($2,$3)`, [user.id, start, end]);
      if (mine.rowCount) throw conflict('You already have a reservation during this time');
      const ref = randomCode('CS-', 8);
      const { rows } = await c.query(
        `INSERT INTO reservations (reference, user_id, vehicle_id, charger_id, start_time, end_time)
         VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`, [ref, user.id, vehicle_id, charger_id, start, end]);
      await notify(user.id, 'booking_confirmed',
        `Booking ${ref} confirmed at ${charger.station_name} (${charger.label}).`, c);
      return { ...rows[0], station_name: charger.station_name, charger_label: charger.label };
    });
  } catch (err) {
    throw translateOverlap(err);
  }
  await refreshChargerStatus(created.charger_id);
  return created;
}

async function getOwned(c, user, id) {
  const { rows } = await c.query('SELECT * FROM reservations WHERE id=$1 FOR UPDATE', [id]);
  const r = rows[0];
  if (!r) throw notFound('Reservation not found');
  if (r.user_id !== user.id) throw forbidden('This reservation belongs to another driver');
  return r;
}

/** RES-04: change time of a confirmed reservation. */
async function modifyReservation(user, id, { start_time, end_time }, now = new Date()) {
  const start = new Date(start_time);
  const end = new Date(end_time);
  checkWindow(start, end, now);
  let updated;
  try {
    updated = await db.transaction(async (c) => {
      const r = await getOwned(c, user, id);
      if (r.status !== 'Confirmed') throw conflict(`A ${r.status} reservation cannot be changed`);
      const charger = await loadCharger(c, r.charger_id);
      await checkOpeningHours(c, charger.station_id, start, end);
      const { rows } = await c.query(
        `UPDATE reservations SET start_time=$2, end_time=$3, reminder_sent=false WHERE id=$1 RETURNING *`, [id, start, end]);
      await notify(user.id, 'booking_changed', `Booking ${r.reference} moved to a new time.`, c);
      return rows[0];
    });
  } catch (err) {
    throw translateOverlap(err);
  }
  await refreshChargerStatus(updated.charger_id);
  return updated;
}

/** RES-04: cancel. The slot becomes free immediately. */
async function cancelReservation(user, id) {
  const r = await db.transaction(async (c) => {
    const r = await getOwned(c, user, id);
    if (r.status !== 'Confirmed') throw conflict(`A ${r.status} reservation cannot be cancelled`);
    const { rows } = await c.query(`UPDATE reservations SET status='Cancelled' WHERE id=$1 RETURNING *`, [id]);
    await notify(user.id, 'booking_cancelled', `Booking ${r.reference} was cancelled.`, c);
    return rows[0];
  });
  await refreshChargerStatus(r.charger_id);
  return r;
}

/** RES-03: releases reservations whose grace period passed without check-in. */
async function expireNoShows(now = new Date()) {
  const { rows } = await db.query(
    `UPDATE reservations SET status='Expired'
     WHERE status='Confirmed' AND start_time + ($2 || ' minutes')::interval < $1
     RETURNING id, user_id, reference, charger_id`, [now, String(config.graceMinutes)]);
  for (const r of rows) {
    await notify(r.user_id, 'booking_expired',
      `Booking ${r.reference} expired because there was no check-in within ${config.graceMinutes} minutes.`);
    await refreshChargerStatus(r.charger_id, db, now);
  }
  return rows;
}

/** DRV-04: reminder before the reservation starts. */
async function sendReminders(now = new Date()) {
  const { rows } = await db.query(
    `UPDATE reservations SET reminder_sent=true
     WHERE status='Confirmed' AND reminder_sent=false
       AND start_time > $1 AND start_time <= $1::timestamptz + ($2 || ' minutes')::interval
     RETURNING user_id, reference, start_time`, [now, String(config.reminderMinutes)]);
  for (const r of rows) {
    const mins = Math.max(1, Math.round((new Date(r.start_time) - now) / 60000));
    await notify(r.user_id, 'reminder', `Reminder: booking ${r.reference} starts in ${mins} minutes.`);
  }
  return rows;
}

module.exports = { createReservation, modifyReservation, cancelReservation, expireNoShows, sendReminders, OVERLAP_MESSAGE };
