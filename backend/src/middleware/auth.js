const jwt = require('jsonwebtoken');
const { query } = require('../config/database');
const { hasAccess, requiredTierFor, TIERS } = require('../config/tiers');

/**
 * Verify JWT token and attach user to request
 */
const authenticate = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Access denied. No token provided.' });
    }

    const token = authHeader.split(' ')[1];
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    const result = await query(
      'SELECT id, email, full_name, role, is_active, subscription_tier, token_version FROM users WHERE id = $1',
      [decoded.userId]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({ error: 'Invalid token. User not found.' });
    }

    if (!result.rows[0].is_active) {
      return res.status(403).json({ error: 'Account is deactivated.' });
    }

    // Session revocation: tokens issued before a password change carry an old
    // version number and are rejected, signing out every other device.
    if ((decoded.v ?? 0) !== (result.rows[0].token_version ?? 0)) {
      return res.status(401).json({ error: 'Session expired. Please log in again.' });
    }

    req.user = result.rows[0];
    next();
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({ error: 'Token expired.' });
    }
    return res.status(401).json({ error: 'Invalid token.' });
  }
};

/**
 * Require admin role
 */
const requireAdmin = (req, res, next) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required.' });
  }
  next();
};

/**
 * Optional auth - attaches user if token present, continues otherwise
 */
const optionalAuth = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.split(' ')[1];
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const result = await query(
        'SELECT id, email, full_name, role, subscription_tier FROM users WHERE id = $1 AND is_active = true',
        [decoded.userId]
      );
      if (result.rows.length > 0) {
        req.user = result.rows[0];
      }
    }
  } catch {
    // Token invalid/expired - continue without user
  }
  next();
};

/**
 * Gate a route behind a subscription feature. Must run AFTER authenticate.
 * Returns 403 with a structured upgrade payload the clients use to prompt an
 * upgrade and deep-link to the pricing screen.
 */
const requireFeature = (feature) => (req, res, next) => {
  const tier = req.user?.subscription_tier || 'free';
  if (!hasAccess(tier, feature)) {
    const required = requiredTierFor(feature);
    return res.status(403).json({
      error: 'Upgrade required',
      upgrade: true,
      feature,
      current_tier: tier,
      required_tier: required,
      upgrade_message:
        `This feature requires the ${TIERS[required]?.name || required} plan` +
        (TIERS[required]?.price ? ` ($${TIERS[required].price}/mo).` : '.'),
    });
  }
  next();
};

module.exports = { authenticate, requireAdmin, optionalAuth, requireFeature };
