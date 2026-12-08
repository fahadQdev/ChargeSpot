require('dotenv').config({ quiet: true });

const isTest = process.env.NODE_ENV === 'test';

module.exports = {
  port: Number(process.env.PORT || 4000),
  databaseUrl: isTest
    ? process.env.DATABASE_URL_TEST || 'postgres://postgres:postgres@localhost:5432/chargespot_test'
    : process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/chargespot',
  jwtSecret: process.env.JWT_SECRET || 'change-this-secret-in-production',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '8h',
  // RES-03: minutes a driver has to check in after the reservation start time.
  graceMinutes: Number(process.env.GRACE_MINUTES || 15),
  // DRV-04: minutes before start time that a reminder is sent.
  reminderMinutes: Number(process.env.REMINDER_MINUTES || 30),
  // IOT-02: a charger with no sensor message for this many minutes is flagged offline.
  offlineMinutes: Number(process.env.OFFLINE_MINUTES || 10),
  mqttPort: Number(process.env.MQTT_PORT || 1883),
  // When "true", the server simulates sensor readings for active sessions.
  autoSimulate: (process.env.AUTO_SIMULATE || 'true') === 'true',
  backupDir: process.env.BACKUP_DIR || require('path').join(__dirname, '..', 'backups'),
  isTest,
  isProduction: process.env.NODE_ENV === 'production',
};
