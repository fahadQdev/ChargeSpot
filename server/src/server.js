const config = require('./config');
const { createApp } = require('./app');
const { startBroker } = require('./iot/broker');
const { startAutoSimulator } = require('./iot/autoSimulator');
const { startScheduler } = require('./scheduler');
const db = require('./db');

async function main() {
  await db.query('SELECT 1').catch((e) => {
    console.error(`Cannot connect to PostgreSQL at ${config.databaseUrl}\n  ${e.message}\n  Run "npm run db:setup" after starting PostgreSQL (see README).`);
    process.exit(1);
  });
  const app = createApp();
  app.listen(config.port, () => console.log(`ChargeSpot API and web app running on http://localhost:${config.port}`));
  const mqtt = await startBroker(config.mqttPort);
  console.log(`MQTT broker for charger sensors listening on mqtt://localhost:${config.mqttPort}`);
  if (config.autoSimulate) {
    startAutoSimulator(mqtt.publish);
    console.log('Built-in sensor simulator is ON (set AUTO_SIMULATE=false to turn it off)');
  }
  startScheduler();
  console.log(`Scheduler running: no-show release after ${config.graceMinutes} min, reminders ${config.reminderMinutes} min before start`);
}

main();
