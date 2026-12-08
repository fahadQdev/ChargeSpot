// Charging sessions: check-in (SES-01), energy tracking and automatic end (SES-02),
// cost calculation (SES-03) and payment with the saved method through a simulated gateway (SES-04).
const crypto = require('crypto');
const { ApiError, round2 } = require('../util');
const { transaction } = require('../db');
const { refreshCharger } = require('./chargers');
const { RULES } = require('./reservations');

const MIN = 60 * 1000;
const EARLY_CHECKIN_MIN = 15;

// Simulated payment gateway. Test cards: any valid card is approved, except a card ending in 0002,
// which is always declined, and expired cards.
const gateway = {
  charge(method, amount, now) {
    if (!method) return { status: 'Pending', reason: 'No saved payment method' };
    const d = new Date(now);
    const expired = method.exp_year < d.getFullYear() || (method.exp_year === d.getFullYear() && method.exp_month < d.getMonth() + 1);
    if (expired) return { status: 'Declined', reason: 'Card expired' };
    if (method.last4 === '0002') return { status: 'Declined', reason: 'Card declined by the bank' };
    return { status: 'Approved', gateway_ref: 'GW-' + crypto.randomBytes(5).toString('hex').toUpperCase() };
  },
};

function makeSessionService(db, clock) {
  const methodOf = (userId) => db.prepare('SELECT * FROM payment_methods WHERE user_id = ?').get(userId);
  const label = (m) => (m ? `${m.brand} •••• ${m.last4}` : null);

  function checkIn(userId, ref) {
    const now = clock();
    const r = db.prepare('SELECT * FROM reservations WHERE ref = ? COLLATE NOCASE').get(String(ref || '').trim());
    if (!r) throw new ApiError(404, 'Booking not found. Please check the booking reference.');
    if (r.user_id !== userId) throw new ApiError(403, 'This booking belongs to another driver.');
    if (r.status === 'Expired') throw new ApiError(409, `This booking was released because you did not check in within ${RULES.GRACE_MIN} minutes.`);
    if (r.status !== 'Confirmed') throw new ApiError(409, `This booking is ${r.status === 'CheckedIn' ? 'already checked in' : r.status.toLowerCase()}.`);
    if (now < r.start_ts - EARLY_CHECKIN_MIN * MIN) throw new ApiError(409, `Check-in opens ${EARLY_CHECKIN_MIN} minutes before your booking starts.`);
    if (now > r.start_ts + RULES.GRACE_MIN * MIN) throw new ApiError(409, 'The check-in time for this booking has passed.');
    return transaction(db, () => {
      const charger = db.prepare('SELECT * FROM chargers WHERE id = ?').get(r.charger_id);
      if (charger.status === 'Out of Service') throw new ApiError(409, 'This charger is out of service. Please contact support.');
      const busy = db.prepare("SELECT 1 FROM sessions WHERE charger_id = ? AND status = 'Active'").get(r.charger_id);
      if (busy) throw new ApiError(409, 'This charger is still in use by another session.');
      const info = db
        .prepare(`INSERT INTO sessions (reservation_id, charger_id, user_id, started_at, price_per_kwh, status)
                  VALUES (?, ?, ?, ?, ?, 'Active')`)
        .run(r.id, r.charger_id, userId, now, charger.price_per_kwh);
      db.prepare("UPDATE reservations SET status = 'CheckedIn' WHERE id = ?").run(r.id);
      refreshCharger(db, r.charger_id, now);
      return detail(Number(info.lastInsertRowid));
    });
  }

  // Readings are cumulative kWh for the session; a lower reading than the stored one is ignored.
  function recordEnergy(sessionId, kwh) {
    db.prepare("UPDATE sessions SET energy_kwh = MAX(energy_kwh, ?) WHERE id = ? AND status = 'Active'").run(kwh, sessionId);
  }

  function endSession(sessionId) {
    const now = clock();
    return transaction(db, () => {
      const s = db.prepare("SELECT * FROM sessions WHERE id = ? AND status = 'Active'").get(sessionId);
      if (!s) return null;
      const cost = round2(s.energy_kwh * s.price_per_kwh); // SES-03: kWh x price per kWh, 2 decimals
      db.prepare("UPDATE sessions SET status = 'Completed', ended_at = ?, cost = ? WHERE id = ?").run(now, cost, s.id);
      db.prepare("UPDATE reservations SET status = 'Completed' WHERE id = ?").run(s.reservation_id);
      refreshCharger(db, s.charger_id, now);
      const method = methodOf(s.user_id);
      const result = cost === 0 ? { status: 'Approved', gateway_ref: 'NO-CHARGE' } : gateway.charge(method, cost, now);
      const p = db
        .prepare(`INSERT INTO payments (session_id, amount, status, gateway_ref, method_label, created_at, updated_at)
                  VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run(s.id, cost, result.status, result.gateway_ref || null, label(method), now, now);
      if (result.status === 'Approved') setReceipt(Number(p.lastInsertRowid));
      return detail(s.id);
    });
  }

  function setReceipt(paymentId) {
    db.prepare('UPDATE payments SET receipt_no = ? WHERE id = ?').run('RCPT-' + String(paymentId).padStart(6, '0'), paymentId);
  }

  // The driver can retry a declined or pending payment after updating the saved method.
  function payNow(userId, sessionId) {
    const now = clock();
    const s = db.prepare('SELECT * FROM sessions WHERE id = ?').get(sessionId);
    if (!s || s.user_id !== userId) throw new ApiError(404, 'Session not found.');
    const p = db.prepare('SELECT * FROM payments WHERE session_id = ?').get(sessionId);
    if (!p) throw new ApiError(409, 'This session has not ended yet.');
    if (p.status === 'Approved') throw new ApiError(409, 'This session is already paid.');
    const method = methodOf(userId);
    if (!method) throw new ApiError(400, 'Please save a payment method first.');
    const result = gateway.charge(method, p.amount, now);
    db.prepare('UPDATE payments SET status = ?, gateway_ref = ?, method_label = ?, updated_at = ? WHERE id = ?')
      .run(result.status, result.gateway_ref || null, label(method), now, p.id);
    if (result.status === 'Approved') setReceipt(p.id);
    else throw new ApiError(402, `Payment failed: ${result.reason}.`);
    return detail(sessionId);
  }

  function detail(id) {
    const s = db
      .prepare(`SELECT se.*, r.ref, r.start_ts, r.end_ts, c.label AS charger_label, c.connector_type, c.power_kw,
                       st.name AS station_name, st.address AS station_address, v.plate, v.make_model, v.battery_kwh, st.lat, st.lng,
                       u.name AS driver_name, u.email AS driver_email
                FROM sessions se
                JOIN reservations r ON r.id = se.reservation_id
                JOIN chargers c ON c.id = se.charger_id
                JOIN stations st ON st.id = c.station_id
                JOIN vehicles v ON v.id = r.vehicle_id
                JOIN users u ON u.id = se.user_id
                WHERE se.id = ?`)
      .get(id);
    if (!s) return null;
    s.live_cost = round2(s.energy_kwh * s.price_per_kwh);
    s.payment = db.prepare('SELECT * FROM payments WHERE session_id = ?').get(id) || null;
    return s;
  }

  const activeFor = (userId) => {
    const s = db.prepare("SELECT id FROM sessions WHERE user_id = ? AND status = 'Active'").get(userId);
    return s ? detail(s.id) : null;
  };
  const activeOnCharger = (chargerId) => db.prepare("SELECT * FROM sessions WHERE charger_id = ? AND status = 'Active'").get(chargerId);
  const listForUser = (userId) =>
    db.prepare('SELECT id FROM sessions WHERE user_id = ? ORDER BY started_at DESC LIMIT 100').all(userId).map((x) => detail(x.id));

  return { checkIn, recordEnergy, endSession, payNow, detail, activeFor, activeOnCharger, listForUser };
}

module.exports = { makeSessionService, gateway };
