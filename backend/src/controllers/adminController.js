const { query } = require('../config/database');
const footballApi = require('../services/footballApi');
const cache = require('../config/cache');
const { getAccuracyStats } = require('../services/predictionLogger');

/**
 * GET /api/admin/dashboard
 */
const getDashboardStats = async (req, res) => {
  try {
    const [users, matches, teams, leagues] = await Promise.all([
      query('SELECT COUNT(*) as total, COUNT(*) FILTER (WHERE is_active = true) as active FROM users'),
      query('SELECT COUNT(*) as total, COUNT(*) FILTER (WHERE status_short IN (\'1H\',\'2H\',\'HT\',\'LIVE\')) as live FROM matches'),
      query('SELECT COUNT(*) as total FROM teams'),
      query('SELECT COUNT(*) as total FROM leagues'),
    ]);

    const recentUsers = await query(
      'SELECT id, email, full_name, role, created_at FROM users ORDER BY created_at DESC LIMIT 10'
    );

    res.json({
      stats: {
        users: { total: parseInt(users.rows[0].total), active: parseInt(users.rows[0].active) },
        matches: { total: parseInt(matches.rows[0].total), live: parseInt(matches.rows[0].live) },
        teams: parseInt(teams.rows[0].total),
        leagues: parseInt(leagues.rows[0].total),
      },
      recentUsers: recentUsers.rows,
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch dashboard stats.' });
  }
};

/**
 * GET /api/admin/users
 */
const getUsers = async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const offset = (page - 1) * limit;
    const search = req.query.search || '';

    let queryStr = `SELECT id, email, full_name, role, is_active, created_at, last_login
                    FROM users`;
    const params = [];

    if (search) {
      queryStr += ` WHERE LOWER(email) LIKE $1 OR LOWER(full_name) LIKE $1`;
      params.push(`%${search.toLowerCase()}%`);
    }

    queryStr += ` ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
    params.push(limit, offset);

    const result = await query(queryStr, params);

    // Count must use the same WHERE clause as the data query
    let countStr = 'SELECT COUNT(*) FROM users';
    const countParams = search ? [`%${search.toLowerCase()}%`] : [];
    if (search) countStr += ' WHERE LOWER(email) LIKE $1 OR LOWER(full_name) LIKE $1';
    const countResult = await query(countStr, countParams);

    res.json({
      users: result.rows,
      pagination: { page, limit, total: parseInt(countResult.rows[0].count) },
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch users.' });
  }
};

/**
 * PUT /api/admin/users/:id/toggle-status
 */
const toggleUserStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const result = await query(
      `UPDATE users SET is_active = NOT is_active WHERE id = $1
       RETURNING id, email, full_name, is_active`,
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'User not found.' });
    }

    res.json({ user: result.rows[0] });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update user.' });
  }
};

/**
 * PUT /api/admin/users/:id/role
 */
const updateUserRole = async (req, res) => {
  try {
    const { id } = req.params;
    const { role } = req.body;

    if (!['user', 'admin'].includes(role)) {
      return res.status(400).json({ error: 'Invalid role.' });
    }

    const result = await query(
      'UPDATE users SET role = $1 WHERE id = $2 RETURNING id, email, full_name, role',
      [role, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'User not found.' });
    }

    res.json({ user: result.rows[0] });
  } catch (error) {
    res.status(500).json({ error: 'Failed to update user role.' });
  }
};

/**
 * POST /api/admin/sync/leagues
 */
const syncLeagues = async (req, res) => {
  try {
    const apiData = await footballApi.getLeagues();
    let synced = 0;

    for (const item of (apiData.response || [])) {
      const { league, country } = item;

      // Upsert country
      let countryId = null;
      if (country.name) {
        const countryResult = await query(
          `INSERT INTO countries (name, code, flag_url)
           VALUES ($1, $2, $3)
           ON CONFLICT (name) DO UPDATE SET flag_url = $3
           RETURNING id`,
          [country.name, country.code, country.flag]
        );
        countryId = countryResult.rows[0]?.id;
      }

      // Extract current season year and is_current flag from API response
      const seasons = item.seasons || [];
      const currentSeason = seasons.find(s => s.current) || seasons[seasons.length - 1];
      const seasonYear = currentSeason?.year || null;
      const isCurrent = currentSeason?.current || false;

      // Upsert league with season info
      await query(
        `INSERT INTO leagues (api_id, name, type, logo_url, country_id, season, is_current)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (api_id) DO UPDATE SET
           name=$2, type=$3, logo_url=$4, country_id=$5, season=$6, is_current=$7`,
        [league.id, league.name, league.type, league.logo, countryId, seasonYear, isCurrent]
      );
      synced++;
    }

    res.json({ message: `Synced ${synced} leagues.` });
  } catch (error) {
    res.status(500).json({ error: 'Sync failed: ' + error.message });
  }
};

/**
 * POST /api/admin/cache/clear
 */
const clearCache = async (req, res) => {
  footballApi.clearCache();
  await cache.flush();
  res.json({ message: 'Cache cleared.' });
};

/**
 * GET /api/admin/predictions/accuracy
 * Returns AI prediction accuracy stats for the admin dashboard.
 */
const getPredictionAccuracy = async (req, res) => {
  try {
    const stats = await getAccuracyStats();
    res.json(stats);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch prediction accuracy.' });
  }
};

module.exports = { getDashboardStats, getUsers, toggleUserStatus, updateUserRole, syncLeagues, clearCache, getPredictionAccuracy };
