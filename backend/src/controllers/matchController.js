const { query } = require('../config/database');
const footballApi = require('../services/footballApi');
const { SUPPORTED_LEAGUE_IDS } = require('../config/leagues');

/**
 * GET /api/matches/live
 */
const getLiveMatches = async (req, res) => {
  try {
    const apiData = await footballApi.getLiveMatches();

    if (apiData.response && apiData.response.length > 0) {
      const matches = apiData.response.filter(m => SUPPORTED_LEAGUE_IDS.has(m.league?.id));
      return res.json({ matches });
    }

    // Fallback to database for recent matches
    const result = await query(
      `SELECT m.*,
        ht.name as home_team_name, ht.logo_url as home_team_logo, ht.api_id as home_team_api_id,
        awt.name as away_team_name, awt.logo_url as away_team_logo, awt.api_id as away_team_api_id,
        l.name as league_name, l.logo_url as league_logo, l.api_id as league_api_id
       FROM matches m
       JOIN teams ht ON m.home_team_id = ht.id
       JOIN teams awt ON m.away_team_id = awt.id
       LEFT JOIN leagues l ON m.league_id = l.id
       WHERE m.status_short IN ('1H', '2H', 'HT', 'ET', 'P', 'LIVE')
       ORDER BY m.match_date`
    );

    const matches = result.rows.map(row => ({
      fixture: {
        id: row.api_id,
        date: row.match_date,
        status: { short: row.status_short, long: row.status, elapsed: row.elapsed },
        venue: { name: row.venue },
      },
      league: {
        id: row.league_api_id, name: row.league_name, logo: row.league_logo, round: row.round,
      },
      teams: {
        home: { id: row.home_team_api_id, name: row.home_team_name, logo: row.home_team_logo },
        away: { id: row.away_team_api_id, name: row.away_team_name, logo: row.away_team_logo },
      },
      goals: { home: row.home_score, away: row.away_score },
    }));

    res.json({ matches, source: 'database' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch live matches.' });
  }
};

/**
 * GET /api/matches/date/:date
 */
const getMatchesByDate = async (req, res) => {
  try {
    const { date } = req.params;
    const apiData = await footballApi.getMatchesByDate(date);

    if (apiData.response && apiData.response.length > 0) {
      const matches = apiData.response.filter(m => SUPPORTED_LEAGUE_IDS.has(m.league?.id));
      // Only return the live result when it actually has supported matches;
      // otherwise fall through to the DB (cached/seeded fixtures live there).
      if (matches.length > 0) return res.json({ matches });
    }

    // Fallback to database
    const result = await query(
      `SELECT m.*,
        ht.name as home_team_name, ht.logo_url as home_team_logo, ht.api_id as home_team_api_id,
        awt.name as away_team_name, awt.logo_url as away_team_logo, awt.api_id as away_team_api_id,
        l.name as league_name, l.logo_url as league_logo, l.api_id as league_api_id
       FROM matches m
       JOIN teams ht ON m.home_team_id = ht.id
       JOIN teams awt ON m.away_team_id = awt.id
       LEFT JOIN leagues l ON m.league_id = l.id
       WHERE DATE(m.match_date) = $1
       ORDER BY m.match_date`,
      [date]
    );

    const matches = result.rows.map(row => ({
      fixture: {
        id: row.api_id, date: row.match_date,
        status: { short: row.status_short, long: row.status, elapsed: row.elapsed },
        venue: { name: row.venue },
      },
      league: {
        id: row.league_api_id, name: row.league_name, logo: row.league_logo, round: row.round,
      },
      teams: {
        home: { id: row.home_team_api_id, name: row.home_team_name, logo: row.home_team_logo },
        away: { id: row.away_team_api_id, name: row.away_team_name, logo: row.away_team_logo },
      },
      goals: { home: row.home_score, away: row.away_score },
    }));

    res.json({ matches, source: result.rows.length > 0 ? 'database' : 'empty' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch matches.' });
  }
};

/**
 * GET /api/matches/:id
 */
const getMatchById = async (req, res) => {
  try {
    const { id } = req.params;
    const apiData = await footballApi.getMatchById(id);

    if (apiData.response && apiData.response.length > 0) {
      return res.json({ match: apiData.response[0] });
    }

    // Fallback to database
    const result = await query(
      `SELECT m.*,
        ht.name as home_team_name, ht.logo_url as home_team_logo, ht.api_id as home_team_api_id,
        awt.name as away_team_name, awt.logo_url as away_team_logo, awt.api_id as away_team_api_id,
        l.name as league_name, l.logo_url as league_logo, l.api_id as league_api_id
       FROM matches m
       JOIN teams ht ON m.home_team_id = ht.id
       JOIN teams awt ON m.away_team_id = awt.id
       LEFT JOIN leagues l ON m.league_id = l.id
       WHERE m.api_id = $1`,
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Match not found.' });
    }

    const row = result.rows[0];
    res.json({
      match: {
        fixture: {
          id: row.api_id, date: row.match_date,
          status: { short: row.status_short, long: row.status, elapsed: row.elapsed },
          venue: { name: row.venue }, referee: row.referee,
        },
        league: {
          id: row.league_api_id, name: row.league_name, logo: row.league_logo, round: row.round,
        },
        teams: {
          home: { id: row.home_team_api_id, name: row.home_team_name, logo: row.home_team_logo },
          away: { id: row.away_team_api_id, name: row.away_team_name, logo: row.away_team_logo },
        },
        goals: { home: row.home_score, away: row.away_score },
      },
      source: 'database',
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch match.' });
  }
};

/**
 * GET /api/matches/:id/events
 */
const getMatchEvents = async (req, res) => {
  try {
    const { id } = req.params;
    const apiData = await footballApi.getMatchEvents(id);
    res.json({ events: apiData.response || [] });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch match events.' });
  }
};

/**
 * GET /api/matches/:id/statistics
 */
const getMatchStatistics = async (req, res) => {
  try {
    const { id } = req.params;
    const apiData = await footballApi.getMatchStatistics(id);
    res.json({ statistics: apiData.response || [] });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch statistics.' });
  }
};

/**
 * GET /api/matches/:id/lineups
 */
const getMatchLineups = async (req, res) => {
  try {
    const { id } = req.params;
    const apiData = await footballApi.getMatchLineups(id);
    res.json({ lineups: apiData.response || [] });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch lineups.' });
  }
};

// Derive a team's probable XI from its most recent match that actually had a
// lineup. Scans the team's recent finished fixtures (newest first) and returns
// the first lineup found, tagged so the UI can label it "predicted".
const FINISHED = new Set(['FT', 'AET', 'PEN']);
async function predictTeamLineup(teamId) {
  try {
    const recent = await footballApi.getTeamRecentFixtures(teamId, 8);
    const fixtures = (recent.response || [])
      .filter(f => FINISHED.has(f.fixture?.status?.short))
      .sort((a, b) => (b.fixture?.timestamp || 0) - (a.fixture?.timestamp || 0));

    // Probe up to 4 recent matches for a usable lineup (bounded API usage).
    for (const f of fixtures.slice(0, 4)) {
      const lu = await footballApi.getMatchLineups(f.fixture.id);
      const entry = (lu.response || []).find(l => l.team?.id === teamId);
      if (entry && (entry.startXI || []).length > 0) {
        return {
          team: entry.team,
          formation: entry.formation || '',
          startXI: entry.startXI || [],
          substitutes: entry.substitutes || [],
          coach: entry.coach || null,
          predicted: true,
          based_on: {
            fixture_id: f.fixture.id,
            date: f.fixture.date,
            opponent: f.teams?.home?.id === teamId ? f.teams?.away?.name : f.teams?.home?.name,
          },
        };
      }
    }
  } catch (_) { /* fall through to null */ }
  return null;
}

/**
 * GET /api/matches/:id/predicted-lineups
 * Probable starting XIs for an upcoming match, built from each team's most
 * recent lineup. Used by the app when official lineups aren't published yet
 * (they're released ~1h before kick-off).
 */
const getPredictedLineups = async (req, res) => {
  try {
    const { id } = req.params;
    const match = await footballApi.getMatchById(id);
    const fx = (match.response || [])[0];
    if (!fx) return res.json({ predicted: true, lineups: [] });

    const homeId = fx.teams?.home?.id;
    const awayId = fx.teams?.away?.id;
    const [home, away] = await Promise.all([
      homeId ? predictTeamLineup(homeId) : null,
      awayId ? predictTeamLineup(awayId) : null,
    ]);

    const lineups = [];
    // Preserve home/away order; fill team header from the fixture if a side
    // had no derivable lineup so the UI still shows both crests.
    lineups.push(home || { team: fx.teams?.home, formation: '', startXI: [], substitutes: [], predicted: true, based_on: null });
    lineups.push(away || { team: fx.teams?.away, formation: '', startXI: [], substitutes: [], predicted: true, based_on: null });

    res.json({ predicted: true, lineups });
  } catch (error) {
    res.status(500).json({ error: 'Failed to build predicted lineups.' });
  }
};

/**
 * GET /api/matches/h2h/:team1/:team2
 */
const getHeadToHead = async (req, res) => {
  try {
    const { team1, team2 } = req.params;
    const apiData = await footballApi.getHeadToHead(team1, team2);
    res.json({ matches: apiData.response || [] });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch head-to-head.' });
  }
};

/**
 * GET /api/matches/league/:leagueId
 */
const getMatchesByLeague = async (req, res) => {
  try {
    const { leagueId } = req.params;
    const season = req.query.season || footballApi.getCurrentSeason();
    const apiData = await footballApi.getMatchesByLeague(leagueId, season);
    res.json({ matches: apiData.response || [] });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch league matches.' });
  }
};

/**
 * GET /api/matches/next-available?from=YYYY-MM-DD
 * Returns the closest date (on or after `from`, else the closest before) that
 * has matches in the DB — used by the app to gracefully skip empty days
 * (e.g. off-season gaps or World Cup rest days) instead of showing a dead end.
 */
const getNextAvailableDate = async (req, res) => {
  try {
    const from = req.query.from || new Date().toISOString().split('T')[0];
    // Return the date as text so no JS Date/timezone shifting can occur.
    // Prefer the soonest upcoming matchday; fall back to the most recent past one.
    const upcoming = await query(
      `SELECT to_char(DATE(match_date), 'YYYY-MM-DD') AS d FROM matches
       WHERE DATE(match_date) >= $1::date ORDER BY match_date ASC LIMIT 1`, [from]
    );
    let row = upcoming.rows[0];
    if (!row) {
      const past = await query(
        `SELECT to_char(DATE(match_date), 'YYYY-MM-DD') AS d FROM matches
         WHERE DATE(match_date) < $1::date ORDER BY match_date DESC LIMIT 1`, [from]
      );
      row = past.rows[0];
    }
    if (!row) return res.json({ date: null });
    res.json({ date: row.d });
  } catch (error) {
    res.status(500).json({ error: 'Failed to find next matchday.' });
  }
};

module.exports = {
  getLiveMatches, getMatchesByDate, getMatchById,
  getMatchEvents, getMatchStatistics, getMatchLineups, getPredictedLineups,
  getHeadToHead, getMatchesByLeague, getNextAvailableDate,
};
