#!/usr/bin/env node
/** SEC-03: manual backup. Restore with: psql "$DATABASE_URL" -f backups/<file>.sql */
const { runBackup } = require('../src/services/backup');
const db = require('../src/db');

runBackup()
  .then((r) => { console.log(`Backup saved: backups/${r.file} (${r.size} bytes)`); return db.pool.end(); })
  .catch((e) => { console.error(e.message); process.exit(1); });
