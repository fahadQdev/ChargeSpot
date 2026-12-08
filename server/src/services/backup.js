const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const config = require('../config');

/** SEC-03: writes a pg_dump backup file. Recovery: psql <db-url> -f <file>. */
function runBackup() {
  fs.mkdirSync(config.backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = path.join(config.backupDir, `chargespot-${stamp}.sql`);
  return new Promise((resolve, reject) => {
    execFile('pg_dump', ['--clean', '--if-exists', '--no-owner', '-f', file, config.databaseUrl], (err) => {
      if (err) return reject(new Error('Backup failed: ' + err.message));
      resolve({ file: path.basename(file), size: fs.statSync(file).size });
    });
  });
}

function listBackups() {
  if (!fs.existsSync(config.backupDir)) return [];
  return fs.readdirSync(config.backupDir).filter((f) => f.endsWith('.sql')).sort().reverse()
    .map((f) => ({ file: f, size: fs.statSync(path.join(config.backupDir, f)).size,
      created_at: fs.statSync(path.join(config.backupDir, f)).mtime }));
}

module.exports = { runBackup, listBackups };
