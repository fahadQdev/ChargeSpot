// Reservation logic: reserve (RES-01), no double booking (RES-02), automatic release (RES-03),
// modify and cancel (RES-04).
const { ApiError, randomRef } = require('../util');
const { transaction } = require('../db');
const { refreshCharger } = require('./chargers');

const MIN = 60 * 1000;
const RULES = {
  GRACE_MIN: 15, // the driver must check in within 15 minutes of the start time
  MIN_DURATION_MIN: 15,
  MAX_DURATION_MIN: 240,
  MAX_DAYS_AHEAD: 7,
};

function makeReservationService(db, clock) {
  const getCharger = (id) =>
    db.prepare('SELECT c.*, s.name AS station_name FROM chargers c JOIN stations s ON s.id = c.station_id WHERE c.id = ?').get(id);

  function checkWindow(start, end) {
    const now = clock();
    if (!Number.isFinite(start) || !Number.isFinite(end)) throw new ApiError(400, 'Please choose a valid start and end time.');
    if (start < now - MIN) throw new ApiError(400, 'The start time cannot be in the past.');
    if (start > now + RULES.MAX_DAYS_AHEAD * 24 * 60 * MIN) throw new ApiError(400, `You can book up to ${RULES.MAX_DAYS_AHEAD} days ahead.`);
    const minutes = (end - start) / MIN;
    if (minutes < RULES.MIN_DURATION_MIN) throw new ApiError(400, `A booking must be at least ${RULES.MIN_DURATION_MIN} minutes.`);
    if (minutes > RULES.MAX_DURATION_MIN) throw new ApiError(400, `A booking can be at most ${RULES.MAX_DURATION_MIN / 60} hours.`);
  }

  function checkChargerAndVehicle(userId, chargerId, vehicleId) {
    const charger = getCharger(chargerId);
    if (!charger) throw new ApiError(404, 'Charger not found.');
    if (charger.status === 'Out of Service') throw new ApiError(409, 'This charger is out of service. Please choose another charger.');
    const vehicle = db.prepare('SELECT * FROM vehicles WHERE id = ? AND user_id = ?').get(vehicleId, userId);
    if (!vehicle) throw new ApiError(400, 'Please choose one of your saved vehicles.');
    if (vehicle.connector_type !== charger.connector_type) {
      throw new ApiError(400, `Your vehicle uses ${vehicle.connector_type}, but this charger has a ${charger.connector_type} connector.`);
    }
    return { charger, vehicle };
  }

  // Overlap test: two windows overlap when one starts before the other ends.
  function assertFree(chargerId, userId, start, end, ignoreId = 0) {
    const clash = db
      .prepare(`SELECT ref FROM reservations
                WHERE charger_id = ? AND id <> ? AND status IN ('Confirmed', 'CheckedIn')
                  AND start_ts < ? AND end_ts > ?`)
      .get(chargerId, ignoreId, end, start);
    if (clash) throw new ApiError(409, 'This time slot is already booked. Please choose another time or charger.');
    const own = db
      .prepare(`SELECT ref FROM reservations
                WHERE user_id = ? AND id <> ? AND status IN ('Confirmed', 'CheckedIn')
                  AND start_ts < ? AND end_ts > ?`)
      .get(userId, ignoreId, end, start);
    if (own) throw new ApiError(409, `You already have a booking (${own.ref}) at this time.`);
  }

  function getForUser(userId, id) {
    const r = db.prepare('SELECT * FROM reservations WHERE id = ?').get(id);
    if (!r) throw new ApiError(404, 'Reservation not found.');
    if (r.user_id !== userId) throw new ApiError(403, 'This booking belongs to another driver.');
    return r;
  }

  function create(userId, { charger_id, vehicle_id, start_ts, end_ts }) {
    checkWindow(start_ts, end_ts);
    return transaction(db, () => {
      checkChargerAndVehicle(userId, charger_id, vehicle_id);
      assertFree(charger_id, userId, start_ts, end_ts);
      const now = clock();
      let ref;
      do { ref = randomRef('CS'); } while (db.prepare('SELECT 1 FROM reservations WHERE ref = ?').get(ref));
      const info = db
        .prepare(`INSERT INTO reservations (ref, user_id, charger_id, vehicle_id, start_ts, end_ts, status, created_at)
                  VALUES (?, ?, ?, ?, ?, ?, 'Confirmed', ?)`)
        .run(ref, userId, charger_id, vehicle_id, start_ts, end_ts, now);
      refreshCharger(db, charger_id, now);
      return detail(Number(info.lastInsertRowid));
    });
  }

  function modify(userId, id, { start_ts, end_ts, vehicle_id }) {
    const r = getForUser(userId, id);
    if (r.status !== 'Confirmed') throw new ApiError(409, 'Only confirmed bookings can be changed.');
    if (r.start_ts <= clock()) throw new ApiError(409, 'This booking has already started and cannot be changed.');
    const start = start_ts ?? r.start_ts;
    const end = end_ts ?? r.end_ts;
    const vehicleId = vehicle_id ?? r.vehicle_id;
    checkWindow(start, end);
    return transaction(db, () => {
      checkChargerAndVehicle(userId, r.charger_id, vehicleId);
      assertFree(r.charger_id, userId, start, end, r.id);
      db.prepare('UPDATE reservations SET start_ts = ?, end_ts = ?, vehicle_id = ? WHERE id = ?').run(start, end, vehicleId, r.id);
      refreshCharger(db, r.charger_id, clock());
      return detail(r.id);
    });
  }

  function cancel(userId, id) {
    const r = getForUser(userId, id);
    if (r.status !== 'Confirmed') throw new ApiError(409, 'Only confirmed bookings can be cancelled.');
    db.prepare("UPDATE reservations SET status = 'Cancelled' WHERE id = ?").run(r.id);
    refreshCharger(db, r.charger_id, clock());
    return detail(r.id);
  }

  // RES-03: releases bookings whose driver did not check in within the grace period.
  function releaseNoShows() {
    const now = clock();
    const due = db
      .prepare("SELECT id, charger_id FROM reservations WHERE status = 'Confirmed' AND start_ts + ? < ?")
      .all(RULES.GRACE_MIN * MIN, now);
    for (const r of due) {
      db.prepare("UPDATE reservations SET status = 'Expired' WHERE id = ? AND status = 'Confirmed'").run(r.id);
      refreshCharger(db, r.charger_id, now);
    }
    return due.length;
  }

  function detail(id) {
    return db
      .prepare(`SELECT r.*, c.label AS charger_label, c.connector_type, c.power_kw, c.price_per_kwh,
                       s.id AS station_id, s.name AS station_name, s.address AS station_address,
                       v.plate, v.make_model
                FROM reservations r
                JOIN chargers c ON c.id = r.charger_id
                JOIN stations s ON s.id = c.station_id
                JOIN vehicles v ON v.id = r.vehicle_id
                WHERE r.id = ?`)
      .get(id);
  }

  function listForUser(userId) {
    return db
      .prepare(`SELECT r.id FROM reservations r WHERE r.user_id = ? ORDER BY r.start_ts DESC LIMIT 100`)
      .all(userId)
      .map((x) => detail(x.id));
  }

  return { create, modify, cancel, releaseNoShows, detail, listForUser, getForUser, RULES };
}

module.exports = { makeReservationService, RULES };
