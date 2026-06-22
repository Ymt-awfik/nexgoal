const footballApi = require('../services/footballApi');
const { query } = require('../config/database');
const { SUPPORTED_LEAGUE_ID_ARRAY: SUPPORTED_API_IDS } = require('../config/leagues');

const getLeagues = async (req, res) => {
  try {
    const { search, country, type, current, supported } = req.query;

    let sql = `SELECT l.*, c.name as country_name, c.flag_url as country_flag
               FROM leagues l
               LEFT JOIN countries c ON l.country_id = c.id
               WHERE 1=1`;
    const params = [];

    // ?supported=true → only return the 7 leagues we work with
    if (supported === 'true') {
      sql += ` AND l.api_id = ANY($${params.length + 1}::int[])`;
      params.push(SUPPORTED_API_IDS);
    } else {
      // Only show current season leagues by default (override with ?current=all)
      if (current !== 'all') {
        sql += ` AND l.is_current = true`;
      }
    }
    if (search) {
      params.push(`%${search.toLowerCase()}%`);
      sql += ` AND LOWER(l.name) LIKE $${params.length}`;
    }
    if (country) {
      params.push(`%${country.toLowerCase()}%`);
      sql += ` AND LOWER(c.name) LIKE $${params.length}`;
    }
    if (type) {
      params.push(type);
      sql += ` AND l.type = $${params.length}`;
    }

    sql += ` ORDER BY c.name, l.name`;

    const result = await query(sql, params);

    if (result.rows.length > 0) {
      return res.json({ leagues: result.rows });
    }

    // DB empty — fallback to API (only on first load)
    const apiData = await footballApi.getLeagues({ current: true });
    res.json({ leagues: apiData.response || [] });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch leagues.' });
  }
};

/**
 * GET /api/leagues/:id
 */
const getLeagueById = async (req, res) => {
  try {
    const { id } = req.params;
    const apiData = await footballApi.getLeagueById(id);

    if (apiData.response && apiData.response.length > 0) {
      return res.json({ league: apiData.response[0] });
    }

    // DB fallback
    const result = await query(
      `SELECT l.*, c.name as country_name, c.flag_url as country_flag
       FROM leagues l
       LEFT JOIN countries c ON l.country_id = c.id
       WHERE l.api_id = $1`,
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'League not found.' });
    }

    const row = result.rows[0];
    res.json({
      league: {
        league: { id: row.api_id, name: row.name, logo: row.logo_url, type: row.type },
        country: { name: row.country_name, flag: row.country_flag },
      },
      source: 'database',
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch league.' });
  }
};

/**
 * GET /api/leagues/country/:code
 */
const getLeaguesByCountry = async (req, res) => {
  try {
    const { code } = req.params;
    const apiData = await footballApi.getLeagues({ code });
    res.json({ leagues: apiData.response || [] });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch leagues.' });
  }
};

module.exports = { getLeagues, getLeagueById, getLeaguesByCountry };
