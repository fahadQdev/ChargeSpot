const reservations = require('./services/reservations');
const iot = require('./services/iot');
const { runBackup } = require('./services/backup');
const db = require('./db');
const { refreshChargerStatus } = require('./services/chargers');

/** One pass of all time-based jobs. Exported so tests can run it with a fixed clock. */
async function tick(now = new Date()) {
  const expired = await reservations.expireNoShows(now);
  const reminded = await reservations.sendReminders(now);
  const offline = await iot.detectOffline(now);
  // Mark chargers as Reserved shortly before a booking starts.
  const soon = await db.query(
    `SELECT DISTINCT charger_id FROM reservations WHERE status='Confirmed'
     AND start_time BETWEEN $1::timestamptz - interval '1 hour' AND $1::timestamptz + interval '16 minutes'`, [now]);
  for (const r of soon.rows) await refreshChargerStatus(r.charger_id, db, now);
  return { expired: expired.length, reminded: reminded.length, offline: offline.length };
}

function startScheduler({ intervalMs = 30000, dailyBackup = true } = {}) {
  const t = setInterval(() => tick().catch((e) => console.error('[scheduler]', e.message)), intervalMs);
  let b;
  if (dailyBackup) {
    b = setInterval(() => runBackup().then((r) => console.log('[backup] saved', r.file))
      .catch((e) => console.error('[backup]', e.message)), 24 * 3600 * 1000);
  }
  return () => { clearInterval(t); if (b) clearInterval(b); };
}

module.exports = { tick, startScheduler };
