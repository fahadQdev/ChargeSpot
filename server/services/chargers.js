// Keeps each charger's live status in line with sessions and reservations.
// Out of Service is only set or cleared by an admin (STN-03) or by a sensor fault/online message (IOT-01).
const RESERVED_LEAD_MS = 10 * 60 * 1000; // a charger shows as Reserved 10 minutes before the booking starts

function computeStatus(db, chargerId, now) {
  const c = db.prepare('SELECT status FROM chargers WHERE id = ?').get(chargerId);
  if (!c) return null;
  if (c.status === 'Out of Service') return 'Out of Service';
  const active = db.prepare("SELECT 1 FROM sessions WHERE charger_id = ? AND status = 'Active'").get(chargerId);
  if (active) return 'Occupied';
  const held = db
    .prepare("SELECT 1 FROM reservations WHERE charger_id = ? AND status = 'Confirmed' AND start_ts - ? <= ? AND end_ts > ?")
    .get(chargerId, RESERVED_LEAD_MS, now, now);
  return held ? 'Reserved' : 'Available';
}

function refreshCharger(db, chargerId, now) {
  const next = computeStatus(db, chargerId, now);
  if (!next) return null;
  db.prepare('UPDATE chargers SET status = ?, updated_at = ? WHERE id = ? AND status <> ?').run(next, now, chargerId, next);
  return next;
}

function refreshAll(db, now) {
  for (const { id } of db.prepare('SELECT id FROM chargers').all()) refreshCharger(db, id, now);
}

module.exports = { refreshCharger, refreshAll, computeStatus };
