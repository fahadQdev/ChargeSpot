// IOT-01: receives simulated charger sensor messages and updates the charger status at once.
// Messages with an unknown charger ID or a wrong device key are rejected and logged.
const { ApiError, validate } = require('../util');
const { refreshCharger } = require('./chargers');

const EVENTS = ['plugged_in', 'charging', 'charging_complete', 'unplugged', 'fault', 'online'];

function makeIotService(db, clock, sessions) {
  const log = (chargerId, event, payload, accepted, reason) =>
    db.prepare('INSERT INTO iot_log (charger_id, event, payload, accepted, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(chargerId ?? null, event ?? null, JSON.stringify(payload ?? {}).slice(0, 1000), accepted ? 1 : 0, reason ?? null, clock());

  function handle(payload) {
    let msg;
    try {
      msg = validate(payload, {
        charger_id: { type: 'int', required: true, min: 1 },
        device_key: { type: 'string', required: true, max: 100 },
        event: { type: 'string', required: true, oneOf: EVENTS },
        energy_kwh: { type: 'number', min: 0, max: 500 },
      });
    } catch (err) {
      log(Number(payload?.charger_id) || null, payload?.event, payload, false, err.message);
      throw err;
    }
    const charger = db.prepare('SELECT * FROM chargers WHERE id = ?').get(msg.charger_id);
    if (!charger) {
      log(null, msg.event, payload, false, 'Unknown charger ID');
      throw new ApiError(404, 'Unknown charger ID. The message was rejected and logged.');
    }
    if (charger.device_key !== msg.device_key) {
      log(charger.id, msg.event, payload, false, 'Wrong device key');
      throw new ApiError(401, 'Wrong device key. The message was rejected and logged.');
    }

    const now = clock();
    const active = sessions.activeOnCharger(charger.id);
    let effect = 'Status checked';

    switch (msg.event) {
      case 'plugged_in':
        effect = active ? 'Vehicle plugged in for the active session' : 'Vehicle plugged in, no active session';
        break;
      case 'charging':
        if (msg.energy_kwh === undefined) throw new ApiError(400, 'A charging message needs energy_kwh.');
        if (active) { sessions.recordEnergy(active.id, msg.energy_kwh); effect = `Energy updated to ${msg.energy_kwh} kWh`; }
        else effect = 'Reading ignored, no active session';
        break;
      case 'charging_complete':
      case 'unplugged':
        if (active) {
          if (msg.energy_kwh !== undefined) sessions.recordEnergy(active.id, msg.energy_kwh);
          sessions.endSession(active.id);
          effect = 'Session ended and payment processed';
        } else effect = 'No active session';
        break;
      case 'fault':
        db.prepare("UPDATE chargers SET status = 'Out of Service', updated_at = ? WHERE id = ?").run(now, charger.id);
        if (active) { sessions.endSession(active.id); effect = 'Charger marked Out of Service; active session ended'; }
        else effect = 'Charger marked Out of Service';
        break;
      case 'online':
        if (charger.status === 'Out of Service') db.prepare("UPDATE chargers SET status = 'Available', updated_at = ? WHERE id = ?").run(now, charger.id);
        effect = 'Charger back online';
        break;
    }
    const status = refreshCharger(db, charger.id, now);
    log(charger.id, msg.event, payload, true, effect);
    return { accepted: true, charger_id: charger.id, status, effect };
  }

  const recent = (limit = 30) =>
    db.prepare(`SELECT l.*, c.label AS charger_label, s.name AS station_name FROM iot_log l
                LEFT JOIN chargers c ON c.id = l.charger_id LEFT JOIN stations s ON s.id = c.station_id
                ORDER BY l.id DESC LIMIT ?`).all(limit);

  return { handle, recent, EVENTS };
}

module.exports = { makeIotService };
