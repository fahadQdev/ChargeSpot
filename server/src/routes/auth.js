const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { z } = require('zod');
const db = require('../db');
const config = require('../config');
const { validate } = require('../validate');
const { signToken, authenticate } = require('../auth');
const { badRequest, unauthorized, forbidden, conflict } = require('../errors');
const { notify } = require('../services/notifications');

const router = express.Router();

// SEC-01/SEC-02: strong password rule, hashed with bcrypt (cost 10).
const password = z.string().min(8, 'at least 8 characters')
  .regex(/[A-Z]/, 'needs an upper-case letter').regex(/[a-z]/, 'needs a lower-case letter')
  .regex(/[0-9]/, 'needs a digit');
const saudiPhone = z.string().regex(/^05\d{8}$/, 'must be a Saudi mobile number like 05XXXXXXXX');

const registerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().toLowerCase().email(),
  phone: saudiPhone,
  password,
});

const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role, status: u.status });

// AUTH-01: drivers sign up themselves; admins are created by other admins only.
router.post('/register', validate(registerSchema), async (req, res) => {
  const { name, email, phone, password: pw } = req.body;
  const exists = await db.query('SELECT 1 FROM users WHERE email=$1', [email]);
  if (exists.rowCount) throw conflict('An account with this email already exists');
  const hash = await bcrypt.hash(pw, 10);
  const { rows } = await db.query(
    `INSERT INTO users (name, email, phone, password_hash, role) VALUES ($1,$2,$3,$4,'driver') RETURNING *`,
    [name, email, phone, hash]);
  await notify(rows[0].id, 'welcome', 'Welcome to ChargeSpot! Add your vehicle to see compatible chargers.');
  res.status(201).json({ token: signToken(rows[0]), user: publicUser(rows[0]) });
});

router.post('/login', validate(z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1) })),
  async (req, res) => {
    const { rows } = await db.query('SELECT * FROM users WHERE email=$1', [req.body.email]);
    const user = rows[0];
    // Same message for wrong email or wrong password so accounts cannot be discovered.
    if (!user || !(await bcrypt.compare(req.body.password, user.password_hash))) {
      throw unauthorized('Incorrect email or password');
    }
    if (user.status !== 'active') throw forbidden('Account is suspended. Please contact support.');
    res.json({ token: signToken(user), user: publicUser(user) });
  });

router.get('/me', authenticate, async (req, res) => {
  const { rows } = await db.query('SELECT * FROM users WHERE id=$1', [req.user.id]);
  res.json(publicUser(rows[0]));
});

// AUTH-02: password reset with a 6-digit one-time code valid for 10 minutes.
router.post('/forgot-password', validate(z.object({ email: z.string().trim().toLowerCase().email() })), async (req, res) => {
  const { rows } = await db.query('SELECT id FROM users WHERE email=$1', [req.body.email]);
  const response = { message: 'If this email is registered, a reset code has been sent.' };
  if (rows[0]) {
    const otp = String(crypto.randomInt(100000, 1000000));
    await db.query('UPDATE password_resets SET used=true WHERE user_id=$1 AND used=false', [rows[0].id]);
    await db.query(`INSERT INTO password_resets (user_id, otp_hash, expires_at) VALUES ($1,$2, now() + interval '10 minutes')`,
      [rows[0].id, await bcrypt.hash(otp, 10)]);
    console.log(`[email simulated] Password reset code for ${req.body.email}: ${otp}`);
    // Email sending is simulated; outside production the code is returned so the demo can continue.
    if (!config.isProduction) response.demo_otp = otp;
  }
  res.json(response);
});

router.post('/reset-password',
  validate(z.object({ email: z.string().trim().toLowerCase().email(), otp: z.string().regex(/^\d{6}$/, 'must be 6 digits'), new_password: password })),
  async (req, res) => {
    const { email, otp, new_password } = req.body;
    const { rows } = await db.query(
      `SELECT pr.*, u.id AS uid FROM password_resets pr JOIN users u ON u.id=pr.user_id
       WHERE u.email=$1 AND pr.used=false AND pr.expires_at > now() ORDER BY pr.id DESC LIMIT 1`, [email]);
    const pr = rows[0];
    if (!pr || !(await bcrypt.compare(otp, pr.otp_hash))) throw badRequest('Reset code is invalid or expired');
    await db.query('UPDATE password_resets SET used=true WHERE id=$1', [pr.id]);
    await db.query('UPDATE users SET password_hash=$2 WHERE id=$1', [pr.uid, await bcrypt.hash(new_password, 10)]);
    res.json({ message: 'Password updated. You can now log in.' });
  });

module.exports = { router, passwordSchema: password, saudiPhone, publicUser };
