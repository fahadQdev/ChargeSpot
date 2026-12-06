// Demo data: one admin, two drivers, six stations in Riyadh and some past sessions.
// Run "npm run reset-db" to delete the database and start again with this data.
const crypto = require('crypto');
const { hashPassword } = require('./auth');
const { round2 } = require('./util');

const STATIONS = [
  { name: 'Olaya Charging Hub', address: 'Olaya St, Al Olaya, Riyadh', lat: 24.6948, lng: 46.6855, open_hours: '24/7',
    chargers: [['A1', 'CCS2', 'DC', 120, 1.35], ['A2', 'CCS2', 'DC', 120, 1.35], ['A3', 'Type 2', 'AC', 22, 0.95], ['A4', 'CHAdeMO', 'DC', 50, 1.20]] },
  { name: 'Al Malqa EV Station', address: 'Anas Ibn Malik Rd, Al Malqa, Riyadh', lat: 24.8105, lng: 46.6112, open_hours: '6:00 AM - 12:00 AM',
    chargers: [['M1', 'CCS2', 'DC', 180, 1.50], ['M2', 'Type 2', 'AC', 22, 0.90], ['M3', 'Type 2', 'AC', 11, 0.85]] },
  { name: 'King Abdullah Road Station', address: 'King Abdullah Rd, Al Mursalat, Riyadh', lat: 24.7466, lng: 46.6950, open_hours: '24/7',
    chargers: [['K1', 'CCS2', 'DC', 60, 1.25], ['K2', 'GB/T', 'DC', 60, 1.25], ['K3', 'Type 2', 'AC', 22, 0.95]] },
  { name: 'Al Yasmin Mall Parking', address: 'Al Yasmin, Riyadh', lat: 24.8270, lng: 46.6410, open_hours: '9:00 AM - 11:00 PM',
    chargers: [['Y1', 'Type 2', 'AC', 22, 0.80], ['Y2', 'Type 2', 'AC', 22, 0.80]] },
  { name: 'Diplomatic Quarter Station', address: 'Diplomatic Quarter, Riyadh', lat: 24.6834, lng: 46.6236, open_hours: '24/7',
    chargers: [['D1', 'CCS2', 'DC', 150, 1.45], ['D2', 'CHAdeMO', 'DC', 50, 1.20], ['D3', 'Type 2', 'AC', 22, 0.95]] },
  { name: 'Al Naseem East Station', address: 'Hassan Ibn Thabit St, Al Naseem, Riyadh', lat: 24.7290, lng: 46.8150, open_hours: '24/7',
    chargers: [['N1', 'CCS2', 'DC', 60, 1.10], ['N2', 'Type 2', 'AC', 11, 0.75]] },
];

function seed(db) {
  const now = Date.now();
  const H = 60 * 60 * 1000;
  db.exec('BEGIN');
  try {
    const addUser = db.prepare('INSERT INTO users (name, email, phone, password_hash, role, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
    addUser.run('System Admin', 'admin@chargespot.sa', '+966500000001', hashPassword('Admin@123'), 'admin', 'active', now);
    const d1 = Number(addUser.run('Faisal Driver', 'driver@chargespot.sa', '+966500000002', hashPassword('Driver@123'), 'driver', 'active', now).lastInsertRowid);
    const d2 = Number(addUser.run('Khalid Driver', 'driver2@chargespot.sa', '+966500000003', hashPassword('Driver@123'), 'driver', 'active', now).lastInsertRowid);

    const addVehicle = db.prepare('INSERT INTO vehicles (user_id, plate, make_model, connector_type, battery_kwh) VALUES (?, ?, ?, ?, ?)');
    const v1 = Number(addVehicle.run(d1, 'ABC 1234', 'Lucid Air', 'CCS2', 112).lastInsertRowid);
    addVehicle.run(d1, 'XYZ 5678', 'Hyundai Ioniq 5', 'Type 2', 77);
    const v3 = Number(addVehicle.run(d2, 'KHD 4321', 'Tesla Model Y', 'CCS2', 75).lastInsertRowid);

    const addCard = db.prepare('INSERT INTO payment_methods (user_id, brand, last4, exp_month, exp_year, token, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
    addCard.run(d1, 'Visa', '4242', 12, new Date(now).getFullYear() + 2, 'tok_' + crypto.randomBytes(12).toString('hex'), now);
    addCard.run(d2, 'Mastercard', '4444', 6, new Date(now).getFullYear() + 3, 'tok_' + crypto.randomBytes(12).toString('hex'), now);

    const addStation = db.prepare('INSERT INTO stations (name, address, lat, lng, open_hours, created_at) VALUES (?, ?, ?, ?, ?, ?)');
    const addCharger = db.prepare(`INSERT INTO chargers (station_id, label, connector_type, current_type, power_kw, price_per_kwh, status, device_key, updated_at)
                                   VALUES (?, ?, ?, ?, ?, ?, 'Available', ?, ?)`);
    const chargerIds = [];
    for (const s of STATIONS) {
      const sid = Number(addStation.run(s.name, s.address, s.lat, s.lng, s.open_hours, now).lastInsertRowid);
      for (const [label, conn, cur, kw, price] of s.chargers) {
        chargerIds.push({ id: Number(addCharger.run(sid, label, conn, cur, kw, price, 'dev-' + crypto.randomBytes(6).toString('hex'), now).lastInsertRowid), conn, price });
      }
    }
    // One charger out of service, to show the status on the map and in the admin dashboard.
    db.prepare("UPDATE chargers SET status = 'Out of Service' WHERE id = ?").run(chargerIds.find((c) => c.conn === 'CHAdeMO').id);

    // Past completed sessions with approved payments (history, dashboard and revenue).
    const ccs = chargerIds.filter((c) => c.conn === 'CCS2');
    const past = [[d1, v1, ccs[0], 30, 42.5], [d2, v3, ccs[2], 26, 31.2], [d1, v1, ccs[4], 50, 55.0], [d2, v3, ccs[1], 6, 18.4]];
    let n = 1;
    for (const [uid, vid, ch, hoursAgo, kwh] of past) {
      const start = now - hoursAgo * H;
      const rid = Number(db.prepare(`INSERT INTO reservations (ref, user_id, charger_id, vehicle_id, start_ts, end_ts, status, created_at)
                                     VALUES (?, ?, ?, ?, ?, ?, 'Completed', ?)`).run(`CS-DEMO${n}`, uid, ch.id, vid, start, start + H, start - 2 * H).lastInsertRowid);
      const cost = round2(kwh * ch.price);
      const sidn = Number(db.prepare(`INSERT INTO sessions (reservation_id, charger_id, user_id, started_at, ended_at, energy_kwh, price_per_kwh, cost, status)
                                      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Completed')`).run(rid, ch.id, uid, start + 5 * 60000, start + 50 * 60000, kwh, ch.price, cost).lastInsertRowid);
      const pid = Number(db.prepare(`INSERT INTO payments (session_id, amount, status, gateway_ref, method_label, created_at, updated_at)
                                     VALUES (?, ?, 'Approved', ?, ?, ?, ?)`).run(sidn, cost, 'GW-DEMO' + n, uid === d1 ? 'Visa •••• 4242' : 'Mastercard •••• 4444', start + 50 * 60000, start + 50 * 60000).lastInsertRowid);
      db.prepare('UPDATE payments SET receipt_no = ? WHERE id = ?').run('RCPT-' + String(pid).padStart(6, '0'), pid);
      n++;
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

module.exports = { seed };

// "npm run reset-db": delete the database file and create it again with the demo data.
if (require.main === module) {
  const fs = require('fs');
  const { DB_PATH } = require('./config');
  const { openDb } = require('./db');
  if (process.argv.includes('--reset')) for (const f of [DB_PATH, DB_PATH + '-wal', DB_PATH + '-shm']) if (fs.existsSync(f)) fs.unlinkSync(f);
  const db = openDb(DB_PATH);
  if (!db.prepare('SELECT 1 FROM users LIMIT 1').get()) seed(db);
  console.log('Database ready at ' + DB_PATH);
}
