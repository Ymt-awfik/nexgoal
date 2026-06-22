const { query } = require('../config/database');

/**
 * GET /api/favorites
 */
const getFavorites = async (req, res) => {
  try {
    const result = await query(
      `SELECT uf.*,
        t.name as team_name, t.logo_url as team_logo, t.api_id as team_api_id,
        l.name as league_name, l.logo_url as league_logo, l.api_id as league_api_id,
        p.name as player_name, p.photo_url as player_photo, p.api_id as player_api_id
       FROM user_favorites uf
       LEFT JOIN teams t ON uf.team_id = t.id
       LEFT JOIN leagues l ON uf.league_id = l.id
       LEFT JOIN players p ON uf.player_id = p.id
       WHERE uf.user_id = $1
       ORDER BY uf.created_at DESC`,
      [req.user.id]
    );

    const favorites = {
      teams: result.rows.filter(f => f.favorite_type === 'team'),
      leagues: result.rows.filter(f => f.favorite_type === 'league'),
      players: result.rows.filter(f => f.favorite_type === 'player'),
    };

    res.json({ favorites });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch favorites.' });
  }
};

/**
 * POST /api/favorites
 * Accepts internal DB ids (team_id, league_id, player_id) OR Football API ids
 * (team_api_id, league_api_id, player_api_id, or generic api_id).
 */
const addFavorite = async (req, res) => {
  try {
    const {
      favorite_type,
      team_id,   league_id,   player_id,
      team_api_id, league_api_id, player_api_id,
      api_id,                       // generic field sent by Onboarding
    } = req.body;

    let resolvedTeamId   = team_id   || null;
    let resolvedLeagueId = league_id || null;
    let resolvedPlayerId = player_id || null;

    // Resolve Football API ids → internal DB ids
    if (favorite_type === 'team' && !resolvedTeamId && (team_api_id || api_id)) {
      const r = await query('SELECT id FROM teams WHERE api_id = $1 LIMIT 1', [team_api_id || api_id]);
      if (!r.rows.length) return res.status(404).json({ error: 'Team not found.' });
      resolvedTeamId = r.rows[0].id;
    }
    if (favorite_type === 'league' && !resolvedLeagueId && (league_api_id || api_id)) {
      const r = await query('SELECT id FROM leagues WHERE api_id = $1 LIMIT 1', [league_api_id || api_id]);
      if (!r.rows.length) return res.status(404).json({ error: 'League not found.' });
      resolvedLeagueId = r.rows[0].id;
    }
    if (favorite_type === 'player' && !resolvedPlayerId && (player_api_id || api_id)) {
      const r = await query('SELECT id FROM players WHERE api_id = $1 LIMIT 1', [player_api_id || api_id]);
      if (!r.rows.length) return res.status(404).json({ error: 'Player not found.' });
      resolvedPlayerId = r.rows[0].id;
    }

    // Validate that an id was resolved for the type
    if (favorite_type === 'team'   && !resolvedTeamId)   return res.status(400).json({ error: 'team_id or team_api_id is required.' });
    if (favorite_type === 'league' && !resolvedLeagueId) return res.status(400).json({ error: 'league_id or league_api_id is required.' });
    if (favorite_type === 'player' && !resolvedPlayerId) return res.status(400).json({ error: 'player_id or player_api_id is required.' });

    const result = await query(
      `INSERT INTO user_favorites (user_id, favorite_type, team_id, league_id, player_id)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [req.user.id, favorite_type, resolvedTeamId, resolvedLeagueId, resolvedPlayerId]
    );

    res.status(201).json({ favorite: result.rows[0] });
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({ error: 'Already in favorites.' });
    }
    res.status(500).json({ error: 'Failed to add favorite.' });
  }
};

/**
 * DELETE /api/favorites/:id
 */
const removeFavorite = async (req, res) => {
  try {
    const { id } = req.params;

    const result = await query(
      'DELETE FROM user_favorites WHERE id = $1 AND user_id = $2 RETURNING id',
      [id, req.user.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Favorite not found.' });
    }

    res.json({ message: 'Favorite removed.' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to remove favorite.' });
  }
};

module.exports = { getFavorites, addFavorite, removeFavorite };
