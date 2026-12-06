// Shared helpers: API errors and input validation (SEC-01).
const crypto = require('crypto');

class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

const CONNECTORS = ['Type 2', 'CCS2', 'CHAdeMO', 'GB/T'];
const CHARGER_STATUSES = ['Available', 'Reserved', 'Occupied', 'Out of Service'];

// Small validator: rules = { field: { type, required, min, max, pattern, oneOf, trim } }
function validate(body, rules) {
  const out = {};
  const errors = {};
  body = body || {};
  for (const [field, r] of Object.entries(rules)) {
    let v = body[field];
    if (typeof v === 'string' && r.type !== 'password') v = v.trim();
    const empty = v === undefined || v === null || v === '';
    if (empty) {
      if (r.required) errors[field] = 'is required';
      continue;
    }
    if (r.type === 'number' || r.type === 'int') {
      const n = Number(v);
      if (!Number.isFinite(n) || (r.type === 'int' && !Number.isInteger(n))) { errors[field] = 'must be a number'; continue; }
      if (r.min !== undefined && n < r.min) { errors[field] = `must be at least ${r.min}`; continue; }
      if (r.max !== undefined && n > r.max) { errors[field] = `must be at most ${r.max}`; continue; }
      out[field] = n;
      continue;
    }
    v = String(v);
    if (r.min !== undefined && v.length < r.min) { errors[field] = `must be at least ${r.min} characters`; continue; }
    if (r.max !== undefined && v.length > r.max) { errors[field] = `must be at most ${r.max} characters`; continue; }
    if (r.pattern && !r.pattern.test(v)) { errors[field] = r.message || 'has an invalid format'; continue; }
    if (r.oneOf && !r.oneOf.includes(v)) { errors[field] = `must be one of: ${r.oneOf.join(', ')}`; continue; }
    out[field] = v;
  }
  if (Object.keys(errors).length) {
    const first = Object.entries(errors).map(([k, m]) => `${k} ${m}`).join('; ');
    throw new ApiError(400, `Invalid input: ${first}`, errors);
  }
  return out;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const randomRef = (prefix, len = 6) =>
  prefix + '-' + crypto.randomBytes(len).toString('base64').replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, len).padEnd(len, '7');
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

// Great-circle distance in km (used by the station search, SRCH-01/02)
function distanceKm(lat1, lng1, lat2, lng2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
}

module.exports = { ApiError, validate, EMAIL, CONNECTORS, CHARGER_STATUSES, randomRef, round2, distanceKm };
