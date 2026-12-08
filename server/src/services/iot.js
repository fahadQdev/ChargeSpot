const db = require('../db');
const config = require('../config');
const sessions = require('./sessions');
const { notifyAdmins } = require('./notifications');
const { refreshChargerStatus } = require('./chargers');

const EVENTS = ['heartbeat', 'plugged_in', 'charging', 'charging_complete', 'fault', 'available'];

async function logMessage(chargerRef, payload, accepted, reason) {
  await db.query('INSERT INTO sensor_log (charger_ref, payload, accepted, reason) VALUES ($1,$2,$3,$4)',
    [String(chargerRef), typeof payload === 'string' ? payload : JSON.stringify(payload), accepted, reason || null]);
}

/**
 * IOT-01: handles one simulated sensor message.
 * Topic: chargespot/chargers/<chargerId>/events   Payload: {"event": "...", "energy_kwh": 1.2}
 * Unknown charger IDs and malformed messages are rejected and logged.
 */
async function processSensorMessage(chargerRef, raw) {
  let msg;
  try {
    msg = typeof raw === 'string' || Buffer.isBuffer(raw) ? JSON.parse(raw.toString()) : raw;
  } catch {
    await logMessage(chargerRef, String(raw), false, 'Malformed JSON');
    return { accepted: false, reason: 'Malformed JSON' };
  }
  const id = Number(chargerRef);
  const found = Number.isInteger(id)
    ? await db.query('SELECT * FROM chargers WHERE id=$1 AND is_deleted=false', [id]) : { rows: [] };
  const charger = found.rows[0];
  if (!charger) {
    await logMessage(chargerRef, msg, false, 'Unknown charger ID');
    return { accepted: false, reason: 'Unknown charger ID' };
  }
  if (!msg || !EVENTS.includes(msg.event)) {
    await logMessage(chargerRef, msg, false, 'Unknown event type');
    return { accepted: false, reason: 'Unknown event type' };
  }

  await db.query('UPDATE chargers SET last_seen = now() WHERE id=$1', [id]);
  // A charger that talks again is no longer offline.
  await db.query(`UPDATE charger_alerts SET status='Resolved', resolved_at=now()
                  WHERE charger_id=$1 AND type='offline' AND status='Open'`, [id]);

  const active = (await db.query(
    `SELECT * FROM charging_sessions WHERE charger_id=$1 AND status='Active'`, [id])).rows[0];

  switch (msg.event) {
    case 'plugged_in':
    case 'charging':
      if (active) {
        if (msg.energy_kwh !== undefined) await sessions.recordEnergy(active.id, Number(msg.energy_kwh));
        await db.query(`UPDATE chargers SET status='Occupied' WHERE id=$1 AND status <> 'Out of Service'`, [id]);
      }
      break;
    case 'charging_complete':
      if (active) await sessions.finishSession(active.id, Number(msg.energy_kwh ?? 0));
      break;
    case 'fault': {
      await db.query(`UPDATE chargers SET status='Out of Service' WHERE id=$1`, [id]);
      const text = `Charger ${charger.label} (#${id}) reported a fault: ${msg.message || 'no details'}`;
      await db.query(`INSERT INTO charger_alerts (charger_id, type, message) VALUES ($1,'fault',$2)`, [id, text]);
      await notifyAdmins('charger_fault', text);
      if (active) await sessions.finishSession(active.id, Number(msg.energy_kwh ?? 0));
      break;
    }
    case 'available': {
      const openFault = await db.query(
        `SELECT 1 FROM charger_alerts WHERE charger_id=$1 AND type='fault' AND status='Open'`, [id]);
      if (!openFault.rowCount) {
        await db.query(`UPDATE chargers SET status='Available' WHERE id=$1 AND status='Out of Service'`, [id]);
        await refreshChargerStatus(id);
      }
      break;
    }
    default:
      break; // heartbeat only updates last_seen
  }
  await logMessage(chargerRef, msg, true);
  return { accepted: true };
}

/** IOT-02: flags chargers that stopped sending messages. */
async function detectOffline(now = new Date()) {
  const { rows } = await db.query(
    `SELECT c.id, c.label FROM chargers c
     WHERE c.is_deleted=false AND c.last_seen IS NOT NULL
       AND c.last_seen < $1::timestamptz - ($2 || ' minutes')::interval
       AND NOT EXISTS (SELECT 1 FROM charger_alerts a WHERE a.charger_id=c.id AND a.type='offline' AND a.status='Open')`,
    [now, String(config.offlineMinutes)]);
  for (const c of rows) {
    const text = `Charger ${c.label} (#${c.id}) has been offline for more than ${config.offlineMinutes} minutes`;
    await db.query(`INSERT INTO charger_alerts (charger_id, type, message) VALUES ($1,'offline',$2)`, [c.id, text]);
    await notifyAdmins('charger_offline', text);
  }
  return rows;
}

module.exports = { processSensorMessage, detectOffline, EVENTS };
