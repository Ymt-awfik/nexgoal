const { query } = require('../config/database');
const footballApi = require('../services/footballApi');

/**
 * GET /api/analytics/league/:leagueId/overview
 */
const getLeagueOverview = async (req, res) => {
  try {
    const { leagueId } = req.params;
    const season = req.query.season || footballApi.getCurrentSeason();

    // Always get league info from DB first for the name/logo
    const leagueInfo = await query(
      `SELECT l.*, c.name as country_name, c.flag_url as country_flag
       FROM leagues l
       LEFT JOIN countries c ON l.country_id = c.id
       WHERE l.api_id = $1`,
      [leagueId]
    );

    const [standings, topScorers, topAssists] = await Promise.all([
      footballApi.getStandings(leagueId, season),
      footballApi.getTopScorers(leagueId, season),
      footballApi.getTopAssists(leagueId, season),
    ]);

    // If API returned data, use it; otherwise build from DB info
    const standingsData = standings.response?.[0] || null;

    // If standings came from API but league name is missing, enrich from DB
    const leagueDbData = leagueInfo.rows[0] || null;

    res.json({
      league: leagueDbData ? {
        id: parseInt(leagueId),
        name: leagueDbData.name,
        logo: leagueDbData.logo_url,
        country: leagueDbData.country_name,
        countryFlag: leagueDbData.country_flag,
      } : null,
      standings: standingsData,
      topScorers: (topScorers.response || []).slice(0, 10),
      topAssists: (topAssists.response || []).slice(0, 10),
      apiAvailable: !standings._rateLimited && !standings._error,
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch league overview.' });
  }
};

/**
 * GET /api/analytics/team/:teamId/performance
 */
const getTeamPerformance = async (req, res) => {
  try {
    const { teamId } = req.params;
    const season = req.query.season || footballApi.getCurrentSeason();
    const leagueId = req.query.league;

    if (!leagueId) {
      return res.status(400).json({ error: 'League ID required.' });
    }

    const [stats, fixtures] = await Promise.all([
      footballApi.getTeamStatistics(teamId, season, leagueId),
      footballApi.request('/fixtures', { team: teamId, season, last: 10 }),
    ]);

    const recentMatches = fixtures.response || [];
    const formAnalysis = recentMatches.map(match => {
      const isHome = match.teams.home.id === parseInt(teamId);
      const goalsFor = isHome ? match.goals.home : match.goals.away;
      const goalsAgainst = isHome ? match.goals.away : match.goals.home;
      const result = match.teams.home.winner === null ? 'D' :
        (isHome ? (match.teams.home.winner ? 'W' : 'L') : (match.teams.away.winner ? 'W' : 'L'));

      return {
        matchId: match.fixture.id,
        date: match.fixture.date,
        opponent: isHome ? match.teams.away.name : match.teams.home.name,
        goalsFor, goalsAgainst, result,
      };
    });

    res.json({
      statistics: stats.response || {},
      recentForm: formAnalysis,
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch team performance.' });
  }
};

/**
 * GET /api/analytics/player/:playerId/stats
 */
const getPlayerAnalytics = async (req, res) => {
  try {
    let { playerId } = req.params;
    const season = req.query.season || footballApi.getCurrentSeason();

    const apiData = await footballApi.getPlayerById(playerId, season);

    if (!apiData.response || apiData.response.length === 0) {
      // Try DB fallback — check both api_id and internal id
      const dbPlayer = await query(
        `SELECT p.*, t.name as team_name, t.logo_url as team_logo
         FROM players p
         LEFT JOIN teams t ON p.team_id = t.id
         WHERE p.api_id = $1 OR p.id = $1`,
        [playerId]
      );

      if (dbPlayer.rows.length > 0) {
        const p = dbPlayer.rows[0];
        return res.json({
          player: {
            id: p.api_id,
            name: p.name,
            firstname: p.name.split(' ')[0],
            lastname: p.name.split(' ').slice(1).join(' '),
            photo: p.photo_url,
            nationality: p.nationality,
            age: p.age,
            height: p.height,
            weight: p.weight,
          },
          statistics: [{
            team: { name: p.team_name, logo: p.team_logo },
            games: { position: p.position, appearences: 0 },
            goals: { total: 0, assists: 0 },
            shots: { on: 0 }, passes: { key: 0, accuracy: '75' },
            tackles: { total: 0 }, dribbles: { success: 0 },
            cards: { yellow: 0, red: 0 },
            league: { name: 'N/A' },
          }],
          source: 'database',
        });
      }

      return res.status(404).json({ error: 'Player not found. API daily limit may have been reached.' });
    }

    const playerData = apiData.response[0];
    res.json({
      player: playerData.player,
      statistics: playerData.statistics,
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch player analytics.' });
  }
};

/**
 * GET /api/analytics/match/:matchId/analysis
 */
const getMatchAnalysis = async (req, res) => {
  try {
    const { matchId } = req.params;

    const [match, events, stats, lineups] = await Promise.all([
      footballApi.getMatchById(matchId),
      footballApi.getMatchEvents(matchId),
      footballApi.getMatchStatistics(matchId),
      footballApi.getMatchLineups(matchId),
    ]);

    res.json({
      match: match.response?.[0] || null,
      events: events.response || [],
      statistics: stats.response || [],
      lineups: lineups.response || [],
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch match analysis.' });
  }
};

module.exports = { getLeagueOverview, getTeamPerformance, getPlayerAnalytics, getMatchAnalysis };
