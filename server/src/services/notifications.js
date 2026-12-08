const db = require('../db');

/** DRV-04 / IOT-02: stores an in-app notification (email/SMS delivery is simulated). */
async function notify(userId, type, message, client = db) {
  await client.query('INSERT INTO notifications (user_id, type, message) VALUES ($1,$2,$3)', [userId, type, message]);
}

async function notifyAdmins(type, message, client = db) {
  await client.query(
    `INSERT INTO notifications (user_id, type, message)
     SELECT id, $1, $2 FROM users WHERE role = 'admin' AND status = 'active'`,
    [type, message]
  );
}

module.exports = { notify, notifyAdmins };
