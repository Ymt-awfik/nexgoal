const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { query } = require('../config/database');
const asyncHandler = require('../utils/asyncHandler');
const cache = require('../config/cache');

// Account lockout: 5 failed logins → locked for 15 minutes (per email).
const MAX_LOGIN_FAILS = 5;
const LOCKOUT_SECONDS = 15 * 60;

// Ensure extra columns exist (idempotent)
(async () => {
  try {
    await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_token VARCHAR(128)`);
    await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_token_expires TIMESTAMP`);
    await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS user_type VARCHAR(50) DEFAULT 'fan'`);
    await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS subscription_tier VARCHAR(50) DEFAULT 'free'`);
  } catch (e) { /* ignore if already exist */ }
})();

// Tokens carry the user's token_version (v). Bumping the version (password
// change / reset) instantly invalidates every previously issued session.
const generateToken = (userId, tokenVersion = 0) =>
  jwt.sign({ userId, v: tokenVersion }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  });

/**
 * POST /api/auth/register
 */
const register = asyncHandler(async (req, res) => {
  const { email, password, full_name, user_type, subscription_tier } = req.body;
  const validTypes = ['fan', 'analyst', 'fantasy_player', 'coach', 'journalist'];
  const VALID_TIERS = ['free', 'scout', 'analyst', 'club', 'club_pro'];
  const safeUserType = validTypes.includes(user_type) ? user_type : 'fan';
  const safeTier = VALID_TIERS.includes(subscription_tier) ? subscription_tier : 'free';

  const existing = await query('SELECT id FROM users WHERE email = $1', [email]);
  if (existing.rows.length > 0) {
    return res.conflict('Email already registered.');
  }

  const salt = await bcrypt.genSalt(12);
  const password_hash = await bcrypt.hash(password, salt);

  const result = await query(
    `INSERT INTO users (email, password_hash, full_name, user_type, subscription_tier)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, email, full_name, role, user_type, subscription_tier, created_at`,
    [email, password_hash, full_name, safeUserType, safeTier]
  );

  const user = result.rows[0];
  const token = generateToken(user.id);

  await query(
    'INSERT INTO notification_preferences (user_id) VALUES ($1)',
    [user.id]
  );

  res.created({
    message: 'Registration successful',
    token,
    user: { id: user.id, email: user.email, full_name: user.full_name, role: user.role, user_type: user.user_type, subscription_tier: user.subscription_tier },
  });
});

/**
 * POST /api/auth/login
 */
const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  // Account lockout: refuse before even checking the password.
  const lockKey = `auth:fails:${(email || '').toLowerCase()}`;
  const fails = parseInt(await cache.get(lockKey).catch(() => 0)) || 0;
  if (fails >= MAX_LOGIN_FAILS) {
    return res.status(429).json({
      success: false,
      error: 'Too many failed attempts. Account locked for 15 minutes.',
    });
  }

  const result = await query(
    'SELECT id, email, password_hash, full_name, role, is_active, token_version FROM users WHERE email = $1',
    [email]
  );

  if (result.rows.length === 0) {
    await cache.set(lockKey, fails + 1, LOCKOUT_SECONDS).catch(() => {});
    return res.unauthorized('Invalid email or password.');
  }

  const user = result.rows[0];

  if (!user.is_active) {
    return res.forbidden('Account is deactivated.');
  }

  const validPassword = await bcrypt.compare(password, user.password_hash);
  if (!validPassword) {
    await cache.set(lockKey, fails + 1, LOCKOUT_SECONDS).catch(() => {});
    return res.unauthorized('Invalid email or password.');
  }

  await cache.del(lockKey).catch(() => {});
  await query('UPDATE users SET last_login = CURRENT_TIMESTAMP WHERE id = $1', [user.id]);

  const token = generateToken(user.id, user.token_version || 0);

  res.success({
    message: 'Login successful',
    token,
    user: { id: user.id, email: user.email, full_name: user.full_name, role: user.role },
  });
});

/**
 * GET /api/auth/profile
 */
const getProfile = asyncHandler(async (req, res) => {
  const result = await query(
    `SELECT id, email, full_name, avatar_url, role, user_type, subscription_tier, created_at, last_login
     FROM users WHERE id = $1`,
    [req.user.id]
  );

  res.success({ user: result.rows[0] });
});

/**
 * PUT /api/auth/profile
 */
const updateProfile = asyncHandler(async (req, res) => {
  const { full_name, avatar_url, subscription_tier } = req.body;
  const VALID_TIERS = ['free', 'scout', 'analyst', 'club', 'club_pro'];

  if (subscription_tier !== undefined && !VALID_TIERS.includes(subscription_tier)) {
    return res.badRequest('Invalid subscription tier.');
  }

  const result = await query(
    `UPDATE users
     SET full_name = COALESCE($1, full_name),
         avatar_url = COALESCE($2, avatar_url),
         subscription_tier = COALESCE($3, subscription_tier)
     WHERE id = $4
     RETURNING id, email, full_name, avatar_url, role, user_type, subscription_tier`,
    [full_name, avatar_url, subscription_tier || null, req.user.id]
  );

  res.success({ user: result.rows[0] });
});

/**
 * PUT /api/auth/password
 */
const changePassword = asyncHandler(async (req, res) => {
  const { current_password, new_password } = req.body;

  const result = await query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
  const valid = await bcrypt.compare(current_password, result.rows[0].password_hash);

  if (!valid) {
    return res.badRequest('Current password is incorrect.');
  }

  const salt = await bcrypt.genSalt(12);
  const hash = await bcrypt.hash(new_password, salt);

  // Bump token_version: every other session/device is logged out instantly.
  const r = await query(
    `UPDATE users SET password_hash = $1, token_version = COALESCE(token_version,0) + 1
     WHERE id = $2 RETURNING token_version`,
    [hash, req.user.id]
  );

  // Issue this device a fresh token under the new version.
  const token = generateToken(req.user.id, r.rows[0]?.token_version || 0);
  res.success({ message: 'Password updated successfully. Other sessions were signed out.', token });
});

/**
 * POST /api/auth/forgot-password
 */
const forgotPassword = asyncHandler(async (req, res) => {
  const { email } = req.body;
  if (!email) return res.badRequest('Email is required.');

  const result = await query('SELECT id FROM users WHERE email = $1', [email.toLowerCase().trim()]);
  // Always respond the same way to prevent email enumeration
  if (result.rows.length === 0) {
    return res.success({ message: 'If that email exists, a reset link has been generated.' });
  }

  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

  await query(
    `UPDATE users SET reset_token = $1, reset_token_expires = $2 WHERE id = $3`,
    [token, expires, result.rows[0].id]
  );

  // SECURITY: never expose the reset token in production — that would let anyone
  // reset any account. It's only returned in dev/demo (no email service wired).
  const isProd = process.env.NODE_ENV === 'production';
  res.success({
    message: 'If that email exists, a reset link has been generated.',
    ...(isProd ? {} : {
      reset_token: token,
      note: 'DEV ONLY — use this token at /reset-password. In production this is emailed, never returned.',
    }),
  });
});

/**
 * POST /api/auth/reset-password
 */
const resetPassword = asyncHandler(async (req, res) => {
  const { token, new_password } = req.body;
  if (!token || !new_password) {
    return res.badRequest('Token and new password are required.');
  }
  if (new_password.length < 6) {
    return res.badRequest('Password must be at least 6 characters.');
  }

  const result = await query(
    `SELECT id FROM users WHERE reset_token = $1 AND reset_token_expires > NOW()`,
    [token]
  );

  if (result.rows.length === 0) {
    return res.badRequest('Invalid or expired reset token.');
  }

  const salt = await bcrypt.genSalt(12);
  const hash = await bcrypt.hash(new_password, salt);

  await query(
    `UPDATE users SET password_hash = $1, reset_token = NULL, reset_token_expires = NULL,
       token_version = COALESCE(token_version,0) + 1
     WHERE id = $2`,
    [hash, result.rows[0].id]
  );

  res.success({ message: 'Password reset successful. All sessions were signed out — you can now log in.' });
});

/**
 * PUT /api/auth/subscription
 */
const updateSubscription = asyncHandler(async (req, res) => {
  const VALID_TIERS = ['free', 'scout', 'analyst', 'club', 'club_pro'];
  const { tier } = req.body;
  if (!tier || !VALID_TIERS.includes(tier)) {
    return res.status(400).json({ error: 'Invalid subscription tier' });
  }
  // Paid plans must go through the payment gateway (POST /api/payments/checkout).
  // This route only handles cancelling back to the free plan.
  if (tier !== 'free') {
    return res.status(402).json({
      success: false,
      payment_required: true,
      error: 'Paid plans require checkout. Use /api/payments/checkout.',
    });
  }
  const userId = req.user.id;
  await query('UPDATE users SET subscription_tier = $1 WHERE id = $2', [tier, userId]);
  res.json({ success: true, subscription_tier: tier });
});

module.exports = { register, login, getProfile, updateProfile, changePassword, forgotPassword, resetPassword, updateSubscription };
