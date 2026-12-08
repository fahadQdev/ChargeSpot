const bcrypt = require('bcryptjs');

/**
 * Demo data: 2 admins, 4 drivers, 6 Riyadh stations, 20 chargers and 30 days of history
 * so the dashboard and reports have something to show. Deterministic (seeded random).
 */
async function seed(client, { history = true } = {}) {
  let s = 42;
  const rnd = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };

  const adminHash = await bcrypt.hash('Network@2026', 10);
  const driverHash = await bcrypt.hash('Driver@123', 10);
  const ahmedHash = await bcrypt.hash('Charge@2026', 10);
  const users = [
    ['Moaid Ajlan', 'network.admin@chargespot.sa', '0550000001', adminHash, 'admin'],
    ['Operations Admin', 'ops@chargespot.sa', '0550000002', adminHash, 'admin'],
    ['Ahmed Alqahtani', 'ahmed.driver@chargespot.sa', '0551234567', ahmedHash, 'driver'],
    ['Khalid Alharbi', 'khalid@example.com', '0559876543', driverHash, 'driver'],
    ['Noura Alsubaie', 'noura@example.com', '0555551234', driverHash, 'driver'],
    ['Faisal Alotaibi', 'faisal@example.com', '0554443322', driverHash, 'driver'],
  ];
  for (const u of users) {
    await client.query('INSERT INTO users (name,email,phone,password_hash,role) VALUES ($1,$2,$3,$4,$5)', u);
  }
  const vehicles = [
    [3, 'ABC 1234', 'Lucid Air', 'CCS2', 112], [3, 'XYZ 5678', 'Nissan Leaf', 'CHAdeMO', 40],
    [4, 'KHL 2020', 'Tesla Model 3', 'CCS2', 60], [5, 'NRA 7777', 'Hyundai Ioniq 5', 'CCS2', 77],
    [6, 'FSL 3030', 'BYD Atto 3', 'Type2', 60],
  ];
  for (const v of vehicles) {
    await client.query('INSERT INTO vehicles (user_id, plate_number, model, connector_type, battery_kwh) VALUES ($1,$2,$3,$4,$5)', v);
  }
  for (const [uid, last4] of [[3, '4242'], [4, '4444'], [5, '1881'], [6, '0005']]) {
    await client.query(
      `INSERT INTO payment_methods (user_id, brand, last4, exp_month, exp_year, token, is_default)
       VALUES ($1,$2,$3,12,2029,$4,true)`, [uid, last4 === '4444' ? 'Mastercard' : 'Visa', last4, 'tok_seed_' + uid]);
  }

  const stations = [
    ['Imam University Charging Hub', 'Al Imam Muhammad Ibn Saud Islamic University, Othman Bin Affan Rd, Riyadh', 24.8150, 46.7100, '00:00', '23:59'],
    ['King Fahd Road EV Plaza', 'King Fahd Rd, Al Olaya, Riyadh', 24.7136, 46.6753, '06:00', '23:59'],
    ['Riyadh Park Fast Charge', 'Riyadh Park Mall, Northern Ring Rd, Riyadh', 24.7556, 46.6297, '09:00', '23:59'],
    ['Granada Center Station', 'Eastern Ring Rd, Granada, Riyadh', 24.7905, 46.7275, '00:00', '23:59'],
    ['Diriyah Gate Chargers', 'Diriyah, Riyadh', 24.7340, 46.5750, '08:00', '22:00'],
    ['King Khalid Airport EV Park', 'Terminal 5 parking, King Khalid International Airport', 24.9576, 46.6988, '00:00', '23:59'],
  ];
  for (const st of stations) {
    await client.query('INSERT INTO stations (name,address,lat,lng,open_time,close_time) VALUES ($1,$2,$3,$4,$5,$6)', st);
  }
  const chargers = [
    [1, 'A1', 'CCS2', 'DC', 150, 1.05], [1, 'A2', 'CCS2', 'DC', 150, 1.05], [1, 'B1', 'Type2', 'AC', 22, 0.65], [1, 'B2', 'CHAdeMO', 'DC', 50, 0.90],
    [2, 'P1', 'CCS2', 'DC', 120, 1.10], [2, 'P2', 'Type2', 'AC', 22, 0.70], [2, 'P3', 'Type2', 'AC', 11, 0.60],
    [3, 'F1', 'CCS2', 'DC', 350, 1.35], [3, 'F2', 'CCS2', 'DC', 350, 1.35], [3, 'F3', 'CHAdeMO', 'DC', 50, 0.95],
    [4, 'G1', 'Type2', 'AC', 22, 0.60], [4, 'G2', 'CCS2', 'DC', 60, 0.85], [4, 'G3', 'GB/T', 'DC', 60, 0.85],
    [5, 'D1', 'CCS2', 'DC', 180, 1.20], [5, 'D2', 'Type2', 'AC', 22, 0.75],
    [6, 'K1', 'CCS2', 'DC', 150, 1.15], [6, 'K2', 'CCS2', 'DC', 150, 1.15], [6, 'K3', 'Type2', 'AC', 22, 0.70], [6, 'K4', 'CHAdeMO', 'DC', 50, 0.95], [6, 'K5', 'Type2', 'AC', 7.4, 0.55],
  ];
  for (const c of chargers) {
    await client.query(
      'INSERT INTO chargers (station_id,label,connector_type,current_type,power_kw,price_per_kwh) VALUES ($1,$2,$3,$4,$5,$6)', c);
  }
  await client.query(`UPDATE chargers SET status='Out of Service' WHERE id=13`);
  await client.query(`INSERT INTO charger_alerts (charger_id, type, message) VALUES (13,'fault','Charger G3 (#13) reported a fault: Ground fault detected')`);
  for (const id of [1, 5, 8, 16]) {
    await client.query(`INSERT INTO audit_log (entity, entity_id, action, changed_by, new_value) VALUES ('charger',$1,'create',1,$2)`,
      [id, JSON.stringify({ label: chargers[id - 1][1] })]);
  }

  if (!history) return;
  // 30 days of completed sessions with payments, plus some cancellations and no-shows.
  const vByUser = { 3: 1, 4: 3, 5: 4, 6: 5 };
  const connectorOfVehicle = { 1: 'CCS2', 3: 'CCS2', 4: 'CCS2', 5: 'Type2' };
  const chargerIdsBy = (conn) => chargers.map((c, i) => ({ id: i + 1, c })).filter((x) => x.c[2] === conn && x.id !== 13);
  let n = 0;
  for (let day = 30; day >= 1; day--) {
    const count = 3 + Math.floor(rnd() * 6);
    for (let k = 0; k < count; k++) {
      const uid = 3 + Math.floor(rnd() * 4);
      const vid = vByUser[uid];
      const options = chargerIdsBy(connectorOfVehicle[vid]);
      const ch = options[Math.floor(rnd() * options.length)];
      const startHour = 8 + Math.floor(rnd() * 12);
      const start = `now() - interval '${day} days' + (date_trunc('day', now()) - now()) + interval '${startHour - 3} hours' + interval '${k * 7} minutes'`;
      const dur = [30, 45, 60, 90][Math.floor(rnd() * 4)];
      const roll = rnd();
      const status = roll < 0.08 ? 'Cancelled' : roll < 0.13 ? 'Expired' : 'Completed';
      n++;
      const ref = 'CS-H' + String(n).padStart(7, '0');
      const r = await client.query(
        `INSERT INTO reservations (reference,user_id,vehicle_id,charger_id,start_time,end_time,status,reminder_sent,created_at)
         VALUES ($1,$2,$3,$4,${start},${start} + interval '${dur} minutes',$5,true,${start} - interval '1 day') RETURNING id, start_time`,
        [ref, uid, vid, ch.id, status]);
      if (status !== 'Completed') continue;
      const power = Math.min(ch.c[4], 120);
      const energy = Math.round(power * (dur / 60) * (0.35 + rnd() * 0.3) * 100) / 100;
      const cost = Math.round(energy * ch.c[5] * 100) / 100;
      const sres = await client.query(
        `INSERT INTO charging_sessions (reservation_id,user_id,charger_id,started_at,ended_at,energy_kwh,price_per_kwh,cost,status)
         VALUES ($1,$2,$3,$4::timestamptz + interval '3 minutes',$4::timestamptz + interval '${dur - 5} minutes',$5,$6,$7,'Completed') RETURNING id, ended_at`,
        [r.rows[0].id, uid, ch.id, r.rows[0].start_time, energy, ch.c[5], cost]);
      await client.query(
        `INSERT INTO payments (session_id,user_id,payment_method_id,amount,status,gateway_ref,receipt_no,created_at)
         VALUES ($1,$2,$3,$4,'Paid',$5,$6,$7)`,
        [sres.rows[0].id, uid, uid - 2, cost, 'GW-SEED' + n, 'RC-H' + String(n).padStart(6, '0'), sres.rows[0].ended_at]);
    }
  }
  await client.query(`INSERT INTO notifications (user_id,type,message,is_read) VALUES (3,'welcome','Welcome to ChargeSpot! Add your vehicle to see compatible chargers.',true)`);
}

module.exports = { seed };
