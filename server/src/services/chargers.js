const db = require('../db');
const config = require('../config');

/**
 * Works out what a charger's status should be from its sessions and reservations.
 * Out of Service is only changed by an admin or a sensor "available" message.
 */
async function refreshChargerStatus(chargerId, client = db, now = new Date()) {
  const { rows } = await client.query('SELECT status FROM chargers WHERE id = $1', [chargerId]);
  if (!rows[0] || rows[0].status === 'Out of Service') return rows[0]?.status;
  const active = await client.query(
    `SELECT 1 FROM charging_sessions WHERE charger_id = $1 AND status = 'Active' LIMIT 1`, [chargerId]);
  let status = 'Available';
  if (active.rowCount) status = 'Occupied';
  else {
    const held = await client.query(
      `SELECT 1 FROM reservations
       WHERE charger_id = $1 AND status = 'Confirmed'
         AND start_time <= $2::timestamptz + interval '15 minutes'
         AND start_time + ($3 || ' minutes')::interval > $2::timestamptz
       LIMIT 1`, [chargerId, now, String(config.graceMinutes)]);
    if (held.rowCount) status = 'Reserved';
  }
  await client.query('UPDATE chargers SET status = $2 WHERE id = $1 AND status <> $2', [chargerId, status]);
  return status;
}

module.exports = { refreshChargerStatus };
