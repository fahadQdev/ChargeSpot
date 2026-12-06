const fs = require('fs');
const { createApp } = require('./app');
const { DB_PATH, PORT, jwtSecret } = require('./config');
const { seed } = require('./seed');

const isNew = !fs.existsSync(DB_PATH);
const { app, db, tick } = createApp({ dbPath: DB_PATH, secret: jwtSecret() });
if (isNew || !db.prepare('SELECT 1 FROM users LIMIT 1').get()) {
  seed(db);
  console.log('Database created with demo data.');
}
setInterval(tick, 15 * 1000); // releases no-shows within one minute of the grace period ending

app.listen(PORT, () => {
  console.log(`ChargeSpot is running at http://localhost:${PORT}`);
  console.log('Demo accounts:  driver@chargespot.sa / Driver@123   |   admin@chargespot.sa / Admin@123');
});
