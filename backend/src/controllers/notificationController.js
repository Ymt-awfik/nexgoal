const { query } = require('../config/database');

/**
 * GET /api/notifications
 */
const getNotifications = async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const offset = (page - 1) * limit;

    const result = await query(
      `SELECT n.*, m.home_score, m.away_score,
        ht.name as home_team_name, at.name as away_team_name
       FROM notifications n
       LEFT JOIN matches m ON n.match_id = m.id
       LEFT JOIN teams ht ON m.home_team_id = ht.id
       LEFT JOIN teams at ON m.away_team_id = at.id
       WHERE n.user_id = $1
       ORDER BY n.created_at DESC
       LIMIT $2 OFFSET $3`,
      [req.user.id, limit, offset]
    );

    const countResult = await query(
      'SELECT COUNT(*) FROM notifications WHERE user_id = $1',
      [req.user.id]
    );

    const unreadResult = await query(
      'SELECT COUNT(*) FROM notifications WHERE user_id = $1 AND is_read = false',
      [req.user.id]
    );

    res.json({
      notifications: result.rows,
      pagination: {
        page,
        limit,
        total: parseInt(countResult.rows[0].count),
        unread: parseInt(unreadResult.rows[0].count),
      },
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch notifications.' });
  }
};

/**
 * PUT /api/notifications/:id/read
 */
const markAsRead = async (req, res) => {
  try {
    const { id } = req.params;
    await query(
      'UPDATE notifications SET is_read = true WHERE id = $1 AND user_id = $2',
      [id, req.user.id]
    );
    res.json({ message: 'Notification marked as read.' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update notification.' });
  }
};

/**
 * PUT /api/notifications/read-all
 */
const markAllAsRead = async (req, res) => {
  try {
    await query(
      'UPDATE notifications SET is_read = true WHERE user_id = $1 AND is_read = false',
      [req.user.id]
    );
    res.json({ message: 'All notifications marked as read.' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update notifications.' });
  }
};

/**
 * GET /api/notifications/preferences
 */
const getPreferences = async (req, res) => {
  try {
    const result = await query(
      'SELECT * FROM notification_preferences WHERE user_id = $1',
      [req.user.id]
    );
    res.json({ preferences: result.rows[0] || {} });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch preferences.' });
  }
};

/**
 * PUT /api/notifications/preferences
 */
const updatePreferences = async (req, res) => {
  try {
    const { match_start, goals, halftime, fulltime, red_cards, favorite_team_only } = req.body;

    const result = await query(
      `INSERT INTO notification_preferences (user_id, match_start, goals, halftime, fulltime, red_cards, favorite_team_only)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (user_id)
       DO UPDATE SET match_start=$2, goals=$3, halftime=$4, fulltime=$5, red_cards=$6, favorite_team_only=$7, updated_at=CURRENT_TIMESTAMP
       RETURNING *`,
      [req.user.id, match_start, goals, halftime, fulltime, red_cards, favorite_team_only]
    );

    res.json({ preferences: result.rows[0] });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update preferences.' });
  }
};

// ── Web Push ──────────────────────────────────────────────────────────────
const pushService = require('../services/pushService');

const getPushPublicKey = (req, res) => {
  const key = pushService.getPublicKey();
  if (!key) return res.status(503).json({ error: 'Push notifications not configured.' });
  res.json({ publicKey: key });
};

const subscribePush = async (req, res) => {
  try {
    const { subscription } = req.body;
    if (!subscription?.endpoint) return res.status(400).json({ error: 'Invalid subscription.' });
    await pushService.saveSubscription(req.user.id, subscription);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Failed to save subscription.' });
  }
};

const unsubscribePush = async (req, res) => {
  try {
    const { endpoint } = req.body;
    if (!endpoint) return res.status(400).json({ error: 'Endpoint required.' });
    await pushService.removeSubscription(req.user.id, endpoint);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Failed to remove subscription.' });
  }
};

module.exports = {
  getNotifications, markAsRead, markAllAsRead, getPreferences, updatePreferences,
  getPushPublicKey, subscribePush, unsubscribePush,
};
