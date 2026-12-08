#!/usr/bin/env node
/** Creates the schema and loads demo data. Usage: npm run db:setup [-- --no-history] */
const fs = require('fs');
const path = require('path');
const db = require('../src/db');
const { seed } = require('../src/db/seed');

async function setup({ history = true } = {}) {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'src', 'db', 'schema.sql'), 'utf8');
  await db.transaction(async (c) => {
    await c.query(sql);
    await seed(c, { history });
  });
}

if (require.main === module) {
  setup({ history: !process.argv.includes('--no-history') })
    .then(() => { console.log('Database ready. Admin: network.admin@chargespot.sa / Network@2026   Driver: ahmed.driver@chargespot.sa / Charge@2026'); return db.pool.end(); })
    .catch((e) => { console.error('Database setup failed:', e.message); process.exit(1); });
}

module.exports = { setup };
