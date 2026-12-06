// Authentication (AUTH-01), role-based access control (AUTH-03) and password hashing (SEC-02).
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { ApiError } = require('./util');

const TOKEN_TTL = '8h';

function hashPassword(plain) {
  return bcrypt.hashSync(plain, 10); // bcrypt with a per-password salt
}

function checkPassword(plain, hash) {
  return bcrypt.compareSync(plain, hash);
}

function makeAuth(db, secret) {
  const sign = (user) => jwt.sign({ sub: user.id, role: user.role }, secret, { expiresIn: TOKEN_TTL });

  // Verifies the token on every request and re-reads the user, so a suspended or deleted
  // account loses access immediately, even if it still holds a valid token.
  function requireAuth(req, res, next) {
    const header = req.get('authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return next(new ApiError(401, 'Please log in first.'));
    let payload;
    try {
      payload = jwt.verify(token, secret);
    } catch {
      return next(new ApiError(401, 'Your session has expired. Please log in again.'));
    }
    const user = db.prepare('SELECT id, name, email, phone, role, status FROM users WHERE id = ?').get(payload.sub);
    if (!user) return next(new ApiError(401, 'Account not found.'));
    if (user.status !== 'active') return next(new ApiError(403, 'This account is suspended.'));
    req.user = user;
    next();
  }

  // Role check runs on the server, not only in the interface (acceptance criterion of AUTH-03).
  const requireRole = (...roles) => (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) return next(new ApiError(403, 'You do not have permission to do this.'));
    next();
  };

  return { sign, requireAuth, requireRole };
}

module.exports = { hashPassword, checkPassword, makeAuth };
