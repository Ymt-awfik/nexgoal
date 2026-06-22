const footballApi = require('../services/footballApi');
const { query } = require('../config/database');
const { SUPPORTED_LEAGUE_IDS } = require('../config/leagues');

/**
 * GET /api/teams/league/:leagueId
 */
const getTeamsByLeague = async (req, res) => {
  try {
    const { leagueId } = req.params;
    const season = req.query.season || footballApi.getCurrentSeason();
    const apiData = await footballApi.getTeamsByLeague(leagueId, season);

    if (apiData.response && apiData.response.length > 0) {
      return res.json({ teams: apiData.response });
    }

    // DB fallback: get teams from this league via matches or standings
    const result = await query(
      `SELECT DISTINCT t.api_id as id, t.name, t.logo_url as logo, t.venue_name, t.venue_city
       FROM teams t
       JOIN matches m ON (m.home_team_id = t.id OR m.away_team_id = t.id)
       JOIN leagues l ON m.league_id = l.id
       WHERE l.api_id = $1
       ORDER BY t.name
       LIMIT 30`,
      [leagueId]
    );

    const teams = result.rows.map(row => ({
      team: { id: row.id, name: row.name, logo: row.logo },
      venue: { name: row.venue_name, city: row.venue_city },
    }));

    res.json({ teams, source: 'database' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch teams.' });
  }
};

/**
 * GET /api/teams/:id
 */
const getTeamById = async (req, res) => {
  try {
    const { id } = req.params;
    const apiData = await footballApi.getTeamById(id);

    if (apiData.response && apiData.response.length > 0) {
      return res.json({ team: apiData.response[0] });
    }

    // DB fallback
    const result = await query(
      `SELECT api_id, name, logo_url, venue_name, venue_city, venue_capacity, founded
       FROM teams WHERE api_id = $1`,
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Team not found.' });
    }

    const row = result.rows[0];
    res.json({
      team: {
        team: { id: row.api_id, name: row.name, logo: row.logo_url, founded: row.founded },
        venue: { name: row.venue_name, city: row.venue_city, capacity: row.venue_capacity },
      },
      source: 'database',
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch team.' });
  }
};

/**
 * GET /api/teams/:id/statistics
 */
const getTeamStatistics = async (req, res) => {
  try {
    const { id } = req.params;
    const season = req.query.season || footballApi.getCurrentSeason();
    const leagueId = req.query.league;

    if (!leagueId) {
      return res.status(400).json({ error: 'League ID is required.' });
    }

    const apiData = await footballApi.getTeamStatistics(id, season, leagueId);
    res.json({ statistics: apiData.response || {} });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch team statistics.' });
  }
};

/**
 * GET /api/teams/search?q=
 */
const searchTeams = async (req, res) => {
  try {
    const { q } = req.query;
    if (!q || q.length < 2) {
      return res.status(400).json({ error: 'Search query must be at least 2 characters.' });
    }

    const result = await query(
      `SELECT DISTINCT t.id, t.api_id, t.name, t.logo_url, t.venue_name, t.venue_city
       FROM teams t
       WHERE LOWER(t.name) LIKE $1
       LIMIT 20`,
      [`%${q.toLowerCase()}%`]
    );

    res.json({ teams: result.rows });
  } catch (error) {
    res.status(500).json({ error: 'Search failed.' });
  }
};

/**
 * GET /api/teams/:id/fixtures
 * Returns next 5 upcoming + last 5 played fixtures for a team.
 * Enriches upcoming fixtures with difficulty rating from league standings.
 */
const getTeamFixtures = async (req, res) => {
  const { id } = req.params;
  const season = req.query.season || footballApi.getCurrentSeason();

  try {
    const fixturesData = await footballApi.getTeamFixtures(id, season);
    const all = fixturesData.response || [];

    const supported = all.filter(f => SUPPORTED_LEAGUE_IDS.has(f.league?.id));

    const upcoming = supported
      .filter(f => ['NS', 'TBD'].includes(f.fixture?.status?.short))
      .sort((a, b) => new Date(a.fixture.date) - new Date(b.fixture.date))
      .slice(0, 6);

    const recent = supported
      .filter(f => ['FT', 'AET', 'PEN'].includes(f.fixture?.status?.short))
      .sort((a, b) => new Date(b.fixture.date) - new Date(a.fixture.date))
      .slice(0, 5);

    // Fetch league standings to determine opponent difficulty
    let rankMap = {};
    if (upcoming.length > 0) {
      const leagueId = upcoming[0].league?.id;
      if (leagueId) {
        try {
          const sd = await footballApi.getStandings(leagueId, season);
          const table = sd.response?.[0]?.league?.standings?.[0] || [];
          const n = table.length;
          table.forEach(t => { rankMap[t.team.id] = { rank: t.rank, total: n }; });
        } catch (_) {}
      }
    }

    const teamId = parseInt(id);

    const enriched = upcoming.map(f => {
      const isHome     = f.teams.home.id === teamId;
      const opponent   = isHome ? f.teams.away : f.teams.home;
      const oppRankRow = rankMap[opponent.id];
      let difficulty   = 'unknown';
      if (oppRankRow) {
        const pct = oppRankRow.rank / oppRankRow.total;
        difficulty = pct <= 0.25 ? 'hard' : pct <= 0.60 ? 'medium' : 'easy';
      }
      return {
        fixtureId:    f.fixture.id,
        date:         f.fixture.date,
        venue:        f.fixture.venue?.name,
        league:       { id: f.league.id, name: f.league.name, logo: f.league.logo, round: f.league.round },
        isHome,
        opponent:     { id: opponent.id, name: opponent.name, logo: opponent.logo },
        difficulty,
        opponentRank: oppRankRow?.rank || null,
        leagueSize:   oppRankRow?.total || null,
      };
    });

    const recentFormatted = recent.map(f => {
      const isHome = f.teams.home.id === teamId;
      const opponent = isHome ? f.teams.away : f.teams.home;
      const scored   = isHome ? f.goals.home : f.goals.away;
      const conceded = isHome ? f.goals.away : f.goals.home;
      const result   = scored > conceded ? 'W' : scored < conceded ? 'L' : 'D';
      return {
        fixtureId: f.fixture.id,
        date:      f.fixture.date,
        isHome,
        opponent:  { id: opponent.id, name: opponent.name, logo: opponent.logo },
        scored, conceded, result,
      };
    });

    res.json({ upcoming: enriched, recent: recentFormatted });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch team fixtures.', detail: error.message });
  }
};

/**
 * GET /api/teams/:id/squad
 */
const getTeamSquad = async (req, res) => {
  try {
    const { id } = req.params;
    const season = req.query.season || footballApi.getCurrentSeason();
    const data = await footballApi.getPlayersByTeam(id, season);

    if (data?.response?.length > 0) {
      return res.json({ players: data.response });
    }

    // DB fallback
    const result = await query(
      `SELECT p.api_id as id, p.name, p.photo_url as photo, p.position, p.nationality, p.age
       FROM players p
       JOIN teams t ON p.team_id = t.id
       WHERE t.api_id = $1
       ORDER BY p.position, p.name`,
      [id]
    );
    res.json({ players: result.rows.map(r => ({ player: r, statistics: [] })) });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch squad.', detail: error.message });
  }
};

module.exports = { getTeamsByLeague, getTeamById, getTeamStatistics, searchTeams, getTeamFixtures, getTeamSquad };
