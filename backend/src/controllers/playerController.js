const footballApi = require('../services/footballApi');
const { query } = require('../config/database');
const { SUPPORTED_LEAGUE_IDS } = require('../config/leagues');

/**
 * GET /api/players/team/:teamId
 */
const getPlayersByTeam = async (req, res) => {
  try {
    const { teamId } = req.params;
    const season = req.query.season || footballApi.getCurrentSeason();
    const apiData = await footballApi.getPlayersByTeam(teamId, season);

    if (apiData.response && apiData.response.length > 0) {
      return res.json({ players: apiData.response });
    }

    // DB fallback
    const result = await query(
      `SELECT p.api_id as id, p.name, p.photo_url as photo, p.position, p.nationality, p.age
       FROM players p
       JOIN teams t ON p.team_id = t.id
       WHERE t.api_id = $1
       ORDER BY p.position, p.name`,
      [teamId]
    );

    const players = result.rows.map(row => ({
      player: { id: row.id, name: row.name, photo: row.photo, age: row.age, position: row.position },
      statistics: [{ games: { position: row.position } }],
    }));

    res.json({ players, source: 'database' });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch players.' });
  }
};

/**
 * GET /api/players/:id
 */
const getPlayerById = async (req, res) => {
  try {
    const { id } = req.params;
    const season = req.query.season || footballApi.getCurrentSeason();
    const apiData = await footballApi.getPlayerById(id, season);

    if (apiData.response && apiData.response.length > 0) {
      return res.json({ player: apiData.response[0] });
    }

    // DB fallback
    const result = await query(
      `SELECT p.*, t.name as team_name, t.logo_url as team_logo
       FROM players p
       LEFT JOIN teams t ON p.team_id = t.id
       WHERE p.api_id = $1`,
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Player not found.' });
    }

    const p = result.rows[0];
    res.json({
      player: {
        player: {
          id: p.api_id, name: p.name, photo: p.photo_url,
          nationality: p.nationality, age: p.age,
          firstname: p.name.split(' ')[0],
          lastname: p.name.split(' ').slice(1).join(' '),
          height: p.height, weight: p.weight,
        },
        statistics: [{
          team: { name: p.team_name, logo: p.team_logo },
          games: { position: p.position, appearences: 0 },
          goals: { total: 0, assists: 0 },
          cards: { yellow: 0, red: 0 },
          league: { name: 'N/A' },
        }],
      },
      source: 'database',
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch player.' });
  }
};

/**
 * GET /api/players/top-scorers/:leagueId
 */
const getTopScorers = async (req, res) => {
  try {
    const { leagueId } = req.params;
    const season = req.query.season || footballApi.getCurrentSeason();
    const apiData = await footballApi.getTopScorers(leagueId, season);
    res.json({ players: apiData.response || [] });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch top scorers.' });
  }
};

/**
 * GET /api/players/top-assists/:leagueId
 */
const getTopAssists = async (req, res) => {
  try {
    const { leagueId } = req.params;
    const season = req.query.season || footballApi.getCurrentSeason();
    const apiData = await footballApi.getTopAssists(leagueId, season);
    res.json({ players: apiData.response || [] });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch top assists.' });
  }
};

/**
 * GET /api/players/search?q=
 */
const searchPlayers = async (req, res) => {
  try {
    const q = (req.query.q || '').trim();
    if (q.length < 2) {
      return res.status(400).json({ error: 'Search query must be at least 2 characters.' });
    }
    const term = q.toLowerCase();

    // 1) Local DB — instant, no API quota. Works for any length (≥2).
    const local = await query(
      `SELECT p.id, p.api_id, p.name, p.photo_url, p.position, p.nationality,
              t.name as team_name, t.logo_url as team_logo
       FROM players p
       LEFT JOIN teams t ON p.team_id = t.id
       WHERE LOWER(p.name) LIKE $1 LIMIT 25`,
      [`%${term}%`]
    );

    // 2) Football API — covers players missing from our (sparse) DB, e.g.
    //    M. Salah, B. Saka. The API requires the search term to be ≥ 4 chars,
    //    so shorter queries fall back to the local DB only.
    let apiPlayers = [];
    if (q.length >= 4) {
      try {
        const season = footballApi.getCurrentSeason();
        const apiData = await footballApi.searchPlayers(q, season);
        apiPlayers = (apiData.response || [])
          .filter(item => SUPPORTED_LEAGUE_IDS.has(item.statistics?.[0]?.league?.id))
          .map(item => ({
            id: null,
            api_id: item.player.id,
            name: item.player.name,
            photo_url: item.player.photo,
            position: item.statistics?.[0]?.games?.position || null,
            nationality: item.player.nationality,
            team_name: item.statistics?.[0]?.team?.name || null,
            team_logo: item.statistics?.[0]?.team?.logo || null,
          }));
      } catch (_) { /* API optional — DB results still returned */ }
    }

    // Merge local + API, dedup by api_id (then name).
    const seen = new Set();
    const merged = [];
    for (const p of [...local.rows, ...apiPlayers]) {
      const key = String(p.api_id || p.name).toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(p);
    }

    // Relevance sort: full-name prefix > any word prefix > substring; then
    // prefer entries that have a club (more complete records first).
    const score = (name = '') => {
      const n = name.toLowerCase();
      if (n.startsWith(term)) return 3;
      if (n.split(/\s+/).some(w => w.startsWith(term))) return 2;
      return 1;
    };
    merged.sort((a, b) => {
      const d = score(b.name) - score(a.name);
      if (d !== 0) return d;
      return (b.team_name ? 1 : 0) - (a.team_name ? 1 : 0);
    });

    res.json({ players: merged.slice(0, 30) });
  } catch (error) {
    res.status(500).json({ error: 'Search failed.' });
  }
};

module.exports = { getPlayersByTeam, getPlayerById, getTopScorers, getTopAssists, searchPlayers };
