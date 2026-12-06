// Charger sensor simulator (IOT-01). It plays the role of the sensor on one charger and sends
// HTTP messages to the running server, exactly like the admin "IoT Simulator" page.
//
// Usage:  npm run simulate -- <chargerId> [kWhPerStep] [steps]
// Example: npm run simulate -- 1 2.5 8   (sends 8 readings of +2.5 kWh, then "charging_complete")
const { DB_PATH, PORT } = require('../server/config');
const { DatabaseSync } = require('node:sqlite');

const [chargerId, step = '2', steps = '6'] = process.argv.slice(2);
if (!chargerId) {
  console.log('Usage: npm run simulate -- <chargerId> [kWhPerStep] [steps]');
  process.exit(1);
}
const db = new DatabaseSync(DB_PATH, { readOnly: true });
const charger = db.prepare('SELECT c.id, c.label, c.device_key, s.name FROM chargers c JOIN stations s ON s.id = c.station_id WHERE c.id = ?').get(Number(chargerId));
if (!charger) { console.log('No charger with ID ' + chargerId); process.exit(1); }

const url = `http://localhost:${PORT}/api/iot/messages`;
const send = async (event, energy_kwh) => {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ charger_id: charger.id, device_key: charger.device_key, event, energy_kwh }) });
  const data = await res.json();
  console.log(`${new Date().toLocaleTimeString()}  ${event.padEnd(18)} ${energy_kwh ?? ''}  ->  ${res.ok ? data.effect + ' (status: ' + data.status + ')' : 'REJECTED: ' + data.error}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  console.log(`Simulating sensor of ${charger.name} / ${charger.label} (charger ${charger.id})`);
  await send('plugged_in');
  let kwh = 0;
  for (let i = 0; i < Number(steps); i++) {
    await sleep(2000);
    kwh = Math.round((kwh + Number(step)) * 100) / 100;
    await send('charging', kwh);
  }
  await sleep(1000);
  await send('charging_complete', kwh);
})().catch((e) => { console.error('Could not reach the server. Is it running (npm start)?', e.message); process.exit(1); });
