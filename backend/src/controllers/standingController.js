const footballApi = require('../services/footballApi');
const { query } = require('../config/database');

/**
 * GET /api/standings/:leagueId
 */
const getStandings = async (req, res) => {
  try {
    const { leagueId } = req.params;
    const season = req.query.season || footballApi.getCurrentSeason();

    const apiData = await footballApi.getStandings(leagueId, season);

    if (!apiData.response || apiData.response.length === 0) {
      // Fallback to database — reshape rows to match API response shape
      const result = await query(
        `SELECT s.*, t.name as team_name, t.logo_url as team_logo, t.api_id as team_api_id
         FROM standings s
         JOIN teams t ON s.team_id = t.id
         WHERE s.league_id = (SELECT id FROM leagues WHERE api_id = $1 LIMIT 1)
           AND s.season = $2
         ORDER BY s.rank`,
        [leagueId, season]
      );
      // Reshape to match Football API standings row shape
      const rows = result.rows.map(r => ({
        rank: r.rank,
        team: { id: r.team_api_id, name: r.team_name, logo: r.team_logo },
        points: r.points,
        goalsDiff: r.goal_difference ?? r.goalsdiff ?? 0,
        form: r.form || '',
        all: {
          played: r.played ?? 0,
          win:    r.wins   ?? 0,
          draw:   r.draws  ?? 0,
          lose:   r.losses ?? 0,
          goals:  { for: r.goals_for ?? 0, against: r.goals_against ?? 0 },
        },
      }));
      return res.json({ standings: { league: { standings: [rows] } }, source: 'cache' });
    }

    res.json({ standings: apiData.response[0] });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch standings.' });
  }
};

module.exports = { getStandings };
