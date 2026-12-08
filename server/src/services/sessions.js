const db = require('../db');
const config = require('../config');
const gateway = require('./paymentGateway');
const { notify } = require('./notifications');
const { refreshChargerStatus } = require('./chargers');
const { randomCode, round2 } = require('../util');
const { badRequest, notFound, forbidden, conflict } = require('../errors');

/** SES-03: cost = energy (kWh) x price per kWh, rounded to 2 decimals. */
function calculateCost(energyKwh, pricePerKwh) {
  return round2(Number(energyKwh) * Number(pricePerKwh));
}

/** SES-01: driver checks in with the booking reference (typed or from the QR code). */
async function startSession(user, reference, now = new Date()) {
  return db.transaction(async (c) => {
    const { rows } = await c.query(
      `SELECT r.*, ch.price_per_kwh, ch.status AS charger_status
       FROM reservations r JOIN chargers ch ON ch.id = r.charger_id
       WHERE r.reference = $1 FOR UPDATE OF r`, [reference.trim().toUpperCase()]);
    const r = rows[0];
    if (!r) throw notFound('No reservation found with this booking reference');
    if (r.user_id !== user.id) throw forbidden('This booking belongs to another driver');
    if (r.status !== 'Confirmed') throw conflict(`Reservation is ${r.status}, it cannot be checked in`);
    if (r.charger_status === 'Out of Service') throw conflict('Charger is out of service, please contact support');
    const start = new Date(r.start_time);
    const earliest = new Date(start.getTime() - 15 * 60000);
    const latest = new Date(start.getTime() + config.graceMinutes * 60000);
    if (now < earliest) throw badRequest('Check-in opens 15 minutes before your reservation starts');
    if (now > latest) throw conflict('The check-in grace period has passed');
    const busy = await c.query(`SELECT 1 FROM charging_sessions WHERE charger_id=$1 AND status='Active'`, [r.charger_id]);
    if (busy.rowCount) throw conflict('Charger is still in use by another session');

    const s = await c.query(
      `INSERT INTO charging_sessions (reservation_id, user_id, charger_id, price_per_kwh, started_at)
       VALUES ($1,$2,$3,$4,$5) RETURNING *`, [r.id, user.id, r.charger_id, r.price_per_kwh, now]);
    await c.query(`UPDATE reservations SET status='CheckedIn' WHERE id=$1`, [r.id]);
    await c.query(`UPDATE chargers SET status='Occupied' WHERE id=$1`, [r.charger_id]);
    await notify(user.id, 'session_started', `Charging started for booking ${r.reference}.`, c);
    return s.rows[0];
  });
}

/** SES-02 telemetry: stores the latest cumulative energy reading for the session. */
async function recordEnergy(sessionId, energyKwh) {
  await db.query(
    `UPDATE charging_sessions SET energy_kwh = GREATEST(energy_kwh, $2) WHERE id=$1 AND status='Active'`,
    [sessionId, energyKwh]);
}

/** Charges the session through the simulated gateway and stores the payment. */
async function payForSession(c, session, paymentMethodId) {
  const pmQuery = paymentMethodId
    ? await c.query('SELECT * FROM payment_methods WHERE id=$1 AND user_id=$2', [paymentMethodId, session.user_id])
    : await c.query('SELECT * FROM payment_methods WHERE user_id=$1 ORDER BY is_default DESC, id LIMIT 1', [session.user_id]);
  const pm = pmQuery.rows[0];
  if (paymentMethodId && !pm) throw notFound('Payment method not found');

  if (!pm) {
    const p = await c.query(
      `INSERT INTO payments (session_id, user_id, amount, status) VALUES ($1,$2,$3,'Pending') RETURNING *`,
      [session.id, session.user_id, session.cost]);
    await notify(session.user_id, 'payment', `Session cost ${session.cost} SAR is waiting for payment. Please add a payment method.`, c);
    return p.rows[0];
  }
  const result = await gateway.charge(pm.token, session.cost);
  const status = result.approved ? 'Paid' : 'Failed';
  const receipt = result.approved ? randomCode('RC-', 8) : null;
  const p = await c.query(
    `INSERT INTO payments (session_id, user_id, payment_method_id, amount, status, gateway_ref, receipt_no)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [session.id, session.user_id, pm.id, session.cost, status, result.reference, receipt]);
  await notify(session.user_id, 'payment', result.approved
    ? `Payment of ${session.cost} SAR received. Receipt ${receipt}.`
    : `Payment of ${session.cost} SAR failed: ${result.message}. Please try another card.`, c);
  return p.rows[0];
}

/** SES-02/03/04: ends the session, calculates the cost and takes payment. */
async function finishSession(sessionId, finalEnergyKwh, now = new Date()) {
  const out = await db.transaction(async (c) => {
    const { rows } = await c.query('SELECT * FROM charging_sessions WHERE id=$1 FOR UPDATE', [sessionId]);
    const s = rows[0];
    if (!s) throw notFound('Session not found');
    if (s.status !== 'Active') throw conflict('Session already completed');
    const energy = Math.max(Number(s.energy_kwh), Number(finalEnergyKwh ?? 0));
    const cost = calculateCost(energy, s.price_per_kwh);
    const upd = await c.query(
      `UPDATE charging_sessions SET status='Completed', ended_at=$2, energy_kwh=$3, cost=$4 WHERE id=$1 RETURNING *`,
      [s.id, now, energy, cost]);
    if (s.reservation_id) await c.query(`UPDATE reservations SET status='Completed' WHERE id=$1`, [s.reservation_id]);
    await notify(s.user_id, 'session_ended', `Charging finished: ${energy.toFixed(2)} kWh delivered, cost ${cost.toFixed(2)} SAR.`, c);
    const payment = await payForSession(c, upd.rows[0], null);
    return { session: upd.rows[0], payment };
  });
  await refreshChargerStatus(out.session.charger_id);
  return out;
}

/** Driver pays again after a failed/pending payment, possibly with another card. */
async function retryPayment(user, sessionId, paymentMethodId) {
  return db.transaction(async (c) => {
    const { rows } = await c.query('SELECT * FROM charging_sessions WHERE id=$1', [sessionId]);
    const s = rows[0];
    if (!s || s.user_id !== user.id) throw notFound('Session not found');
    if (s.status !== 'Completed') throw conflict('Session is still active');
    const paid = await c.query(`SELECT 1 FROM payments WHERE session_id=$1 AND status='Paid'`, [s.id]);
    if (paid.rowCount) throw conflict('This session is already paid');
    return payForSession(c, s, paymentMethodId);
  });
}

module.exports = { calculateCost, startSession, recordEnergy, finishSession, retryPayment };
