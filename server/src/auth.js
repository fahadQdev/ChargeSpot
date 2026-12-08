const jwt = require('jsonwebtoken');
const config = require('./config');
const db = require('./db');
const { unauthorized, forbidden } = require('./errors');

function signToken(user) {
  return jwt.sign({ sub: user.id, role: user.role, name: user.name }, config.jwtSecret, {
    expiresIn: config.jwtExpiresIn,
  });
}

/** Verifies the bearer token and loads the user. Suspended users are rejected. */
async function authenticate(req, _res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return next(unauthorized());
  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret);
  } catch {
    return next(unauthorized('Invalid or expired token'));
  }
  const { rows } = await db.query('SELECT id, name, email, role, status FROM users WHERE id = $1', [payload.sub]);
  const user = rows[0];
  if (!user) return next(unauthorized('Account no longer exists'));
  if (user.status !== 'active') return next(forbidden('Account is suspended'));
  req.user = user;
  next();
}

/** AUTH-03: role check done on the server for every protected route. */
function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.user) return next(unauthorized());
    if (!roles.includes(req.user.role)) return next(forbidden('This action is not allowed for your role'));
    next();
  };
}

module.exports = { signToken, authenticate, requireRole };
