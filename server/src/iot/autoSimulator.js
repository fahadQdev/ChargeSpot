const db = require('../db');

/**
 * Built-in sensor simulator used for demos (AUTO_SIMULATE=true).
 * Publishes over MQTT exactly like a real charger would:
 *  - a heartbeat for every charger each minute
 *  - an energy reading for every active session every 3 seconds
 * Charging is sped up 60x so a demo session finishes in a few minutes.
 */
function startAutoSimulator(publish, { tickMs = 3000, speed = 60 } = {}) {
  let ticks = 0;
  const timer = setInterval(async () => {
    try {
      ticks++;
      const { rows } = await db.query(
        `SELECT s.id, s.charger_id, s.energy_kwh, ch.power_kw, v.battery_kwh
         FROM charging_sessions s JOIN chargers ch ON ch.id=s.charger_id
         LEFT JOIN reservations r ON r.id=s.reservation_id LEFT JOIN vehicles v ON v.id=r.vehicle_id
         WHERE s.status='Active'`);
      for (const s of rows) {
        const add = Number(s.power_kw) * (tickMs / 3600000) * speed;
        const energy = Math.round((Number(s.energy_kwh) + add) * 1000) / 1000;
        const target = Number(s.battery_kwh || 60) * 0.7; // charge from ~20% to ~90%
        if (energy >= target) await publish(s.charger_id, { event: 'charging_complete', energy_kwh: Math.round(target * 1000) / 1000 });
        else await publish(s.charger_id, { event: 'charging', energy_kwh: energy });
      }
      if (ticks % Math.round(60000 / tickMs) === 1) {
        const all = await db.query(`SELECT id FROM chargers WHERE is_deleted=false AND status <> 'Out of Service'`);
        for (const c of all.rows) await publish(c.id, { event: 'heartbeat' });
      }
    } catch (e) {
      console.error('[simulator]', e.message);
    }
  }, tickMs);
  return () => clearInterval(timer);
}

module.exports = { startAutoSimulator };
