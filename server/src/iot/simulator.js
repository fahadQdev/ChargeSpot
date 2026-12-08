#!/usr/bin/env node
/**
 * Command-line charger sensor simulator. Connects to the ChargeSpot MQTT broker.
 *
 *   npm run simulate -- --charger 3 --event fault --message "Overheating"
 *   npm run simulate -- --charger 3 --event available
 *   npm run simulate -- --charger 3 --event charging --energy 12.5
 *   npm run simulate -- --charger 999 --event heartbeat     (rejected: unknown charger)
 */
const mqtt = require('mqtt');

const args = process.argv.slice(2);
const get = (name, def) => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : def;
};
const url = get('url', process.env.MQTT_URL || 'mqtt://localhost:1883');
const charger = get('charger');
const event = get('event', 'heartbeat');
if (!charger) {
  console.log('Usage: npm run simulate -- --charger <id> --event <heartbeat|plugged_in|charging|charging_complete|fault|available> [--energy kWh] [--message text]');
  process.exit(1);
}
const payload = { event };
if (get('energy')) payload.energy_kwh = Number(get('energy'));
if (get('message')) payload.message = get('message');

const client = mqtt.connect(url);
client.on('connect', () => {
  const topic = `chargespot/chargers/${charger}/events`;
  client.publish(topic, JSON.stringify(payload), () => {
    console.log(`Published to ${topic}:`, payload);
    client.end();
  });
});
client.on('error', (e) => {
  console.error('MQTT error:', e.message);
  process.exit(1);
});
