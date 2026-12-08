const db = require('../db');

/** STN-04: keeps a history of every change to stations and chargers. */
async function audit(entity, entityId, action, userId, oldValue, newValue, client = db) {
  await client.query(
    `INSERT INTO audit_log (entity, entity_id, action, changed_by, old_value, new_value)
     VALUES ($1,$2,$3,$4,$5,$6)`,
    [entity, entityId, action, userId || null, oldValue ? JSON.stringify(oldValue) : null, newValue ? JSON.stringify(newValue) : null]
  );
}

module.exports = { audit };
