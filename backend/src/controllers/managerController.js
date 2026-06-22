/**
 * Manager Dashboard Controller
 * Provides tactical AI tools: lineup optimizer, rotation planner, match prep report.
 */
const cache       = require('../config/cache');
const footballApi = require('../services/footballApi');
const axios       = require('axios');
const { query }   = require('../config/database');

const AI_SERVICE_URL = process.env.AI_SERVICE_URL || 'http://localhost:8000';

/**
 * Fetch a team's squad, trying the current club season first and then the 2026
 * tournament season. National teams (e.g. Brazil) have no club-season squad, so
 * their players only appear under the World Cup 2026 season — without this the
 * Optimal XI comes back empty for international teams.
 */
async function getSquadAcrossSeasons(teamId) {
  const seasons = [...new Set([footballApi.getCurrentSeason(), 2026, 2024])];
  for (const s of seasons) {
    const data = await footballApi.getPlayersByTeam(teamId, s).catch(() => ({ response: [] }));
    if ((data.response || []).length) return { players: data.response, season: s };
  }
  return { players: [], season: footballApi.getCurrentSeason() };
}

async function callAIWithFeatures(features) {
  try {
    const res = await axios.post(`${AI_SERVICE_URL}/predict/match/with-features`, { features }, { timeout: 10000 });
    return res.data;
  } catch {
    return null;
  }
}

async function callFormationAI(features) {
  try {
    const payload = {
      elo_diff:                features.elo_diff               || 0,
      rank_diff:               features.rank_diff              || 0,
      points_diff:             features.points_diff            || 0,
      form_points_diff:        features.form_points_diff       || 0,
      goal_diff_diff:          features.goal_diff_diff         || 0,
      home_goals_scored_avg:   features.home_goals_scored_avg  || 0,
      home_goals_conceded_avg: features.home_goals_conceded_avg|| 0,
      home_form_wins:          features.home_form_wins         || 0,
      home_form_losses:        features.home_form_losses       || 0,
      home_win_rate:           features.home_win_rate          || 0,
      home_form_score:         features.home_form_score        || 0,
      away_goals_scored_avg:   features.away_goals_scored_avg  || 0,
      away_goals_conceded_avg: features.away_goals_conceded_avg|| 0,
      away_form_wins:          features.away_form_wins         || 0,
      away_form_losses:        features.away_form_losses       || 0,
      away_win_rate:           features.away_win_rate          || 0,
      away_form_score:         features.away_form_score        || 0,
      h2h_home_rate:           features.h2h_home_rate          || 0,
      h2h_away_rate:           features.h2h_away_rate          || 0,
      h2h_total:               features.h2h_total              || 0,
      has_standings_data:      features.has_standings_data     || 0,
    };
    const res = await axios.post(`${AI_SERVICE_URL}/predict/formation`, payload, { timeout: 10000 });
    return res.data;
  } catch {
    return null;
  }
}

async function getAIPlayerRating(playerStats, position) {
  try {
    const apps = Math.max(playerStats.games?.appearences || 0, 1);
    const mins = playerStats.games?.minutes || 0;
    const payload = {
      position,
      appearances:      apps,
      minutes:          mins,
      goals:            playerStats.goals?.total    || 0,
      assists:          playerStats.goals?.assists  || 0,
      yellow_cards:     playerStats.cards?.yellow   || 0,
      red_cards:        playerStats.cards?.red      || 0,
      shots_total:      playerStats.shots?.total    || 0,
      passes_total:     playerStats.passes?.total   || 0,
      passes_key:       playerStats.passes?.key     || 0,
      tackles_total:    playerStats.tackles?.total  || 0,
      dribbles_success: playerStats.dribbles?.success || 0,
    };
    const res = await axios.post(`${AI_SERVICE_URL}/predict/player`, payload, { timeout: 8000 });
    return res.data?.predicted_rating || null;
  } catch {
    return null;
  }
}

/**
 * Get real per-match stats from player_match_stats table.
 * Returns last N matches with minutes, rating, goals, assists.
 */
async function getPlayerMatchHistory(playerApiId, lastN = 5) {
  try {
    const res = await query(
      `SELECT pms.minutes, pms.rating, pms.goals, pms.assists,
              pms.tackles, pms.passes_key, pms.match_date
       FROM player_match_stats pms
       JOIN players p ON pms.player_id = p.id
       WHERE p.api_id = $1
       ORDER BY pms.match_date DESC
       LIMIT $2`,
      [playerApiId, lastN]
    );
    return res.rows;
  } catch {
    return [];
  }
}

/**
 * Compute real fatigue from actual per-match minutes in last 14 and 30 days.
 * Much more accurate than season-average formula.
 */
function computeRealFatigue(matchHistory, age) {
  const now = Date.now();
  const day14 = 14 * 86400000;
  const day30 = 30 * 86400000;

  let mins14 = 0, mins30 = 0, totalMins = 0;
  let daysSinceLast = 999;

  for (const m of matchHistory) {
    const mDate = new Date(m.match_date).getTime();
    const ago   = now - mDate;
    totalMins  += (m.minutes || 0);
    if (ago <= day14) mins14 += (m.minutes || 0);
    if (ago <= day30) mins30 += (m.minutes || 0);
  }

  if (matchHistory.length > 0) {
    const lastDate = new Date(matchHistory[0].match_date).getTime();
    daysSinceLast = Math.floor((now - lastDate) / 86400000);
  }

  // Workload components
  const load14   = Math.min(1, mins14 / (14 * 60));   // 60 mins/day avg = 100% load
  const load30   = Math.min(1, mins30 / (30 * 45));   // 45 mins/day avg = 100% load
  const agePen   = Math.max(0, Math.min(1, ((age || 25) - 22) / 16));
  const restBonus = Math.min(1, daysSinceLast / 7);   // 7 days rest = fully recovered

  const fatigue = Math.min(95,
    (0.45 * load14 + 0.35 * load30 + 0.20 * agePen)
    * 100 * (1 - restBonus * 0.3)
  );

  return {
    fatigue:      +fatigue.toFixed(1),
    mins14,
    mins30,
    daysSinceLast: daysSinceLast === 999 ? null : daysSinceLast,
  };
}

/**
 * Compute real form score from last 5 match ratings.
 */
function computeRealFormScore(matchHistory) {
  const rated = matchHistory.filter(m => m.rating && parseFloat(m.rating) > 0);
  if (!rated.length) return 50;
  const avgRating = rated.reduce((s, m) => s + parseFloat(m.rating), 0) / rated.length;
  // Rating 5.5–9.0 → form score 0–100
  return +Math.max(0, Math.min(100, ((avgRating - 5.5) / 3.5) * 100)).toFixed(1);
}

/**
 * Compute rotation status using real days-since-last + real fatigue.
 */
function computeRotationStatus(fatigue, daysSinceLast, daysUntilFixture) {
  if (fatigue > 80) return 'red';
  if (fatigue > 60 && (daysSinceLast === null || daysSinceLast < 4) && daysUntilFixture < 5) return 'yellow';
  return 'green';
}

// ── Private helpers ──────────────────────────────────────────────────────────

function mapPosition(str) {
  if (!str) return null;
  const s = str.toLowerCase();
  if (s === 'goalkeeper') return 'GK';
  if (s === 'defender')   return 'DEF';
  if (s === 'midfielder') return 'MID';
  if (s === 'attacker')   return 'FWD';
  return null;
}

function computeFatigue(stats, age) {
  const apps    = Math.max(stats?.games?.appearences || 0, 1);
  const lineups = stats?.games?.lineups  || 0;
  const minutes = stats?.games?.minutes  || 0;
  const yc      = stats?.cards?.yellow   || 0;
  const rc      = stats?.cards?.red      || 0;

  const minutesIntensity = Math.min(1, minutes / (apps * 90));
  const starterWorkload  = Math.min(1, lineups / apps);
  const ageFatigue       = Math.max(0, Math.min(1, ((age || 25) - 22) / 16));
  const cardLoad         = Math.min(1, (yc * 0.2 + rc * 0.6) / 3);
  const seasonLoad       = Math.min(1, apps / 38);

  return +(Math.min(95,
    (0.45 * minutesIntensity + 0.30 * starterWorkload + 0.15 * ageFatigue + 0.10 * cardLoad)
    * 100 * (0.5 + 0.5 * seasonLoad)
  ).toFixed(1));
}

function computeFormScore(ratingStr) {
  const r = parseFloat(ratingStr);
  if (!r || isNaN(r)) return 50;
  return +(Math.max(0, Math.min(100, ((r - 5.5) / 3.5) * 100)).toFixed(1));
}

function computeReadiness(fatigue, formScore) {
  return +(((100 - fatigue) * 0.55 + formScore * 0.30 + 50 * 0.15)).toFixed(1);
}

function fatigueBand(score) {
  if (score >= 80) return 'Exhausted';
  if (score >= 65) return 'Tired';
  if (score >= 45) return 'Moderate';
  if (score >= 25) return 'Fresh';
  return 'Rested';
}


function formPointsFromStr(str) {
  return (str || '').split('').slice(-5)
    .reduce((s, c) => s + (c === 'W' ? 3 : c === 'D' ? 1 : 0), 0);
}

// ── Endpoint 1: Lineup Optimizer ─────────────────────────────────────────────

/**
 * GET /api/manager/lineup/:teamId
 * Returns squad ranked by AI readiness: real fatigue + real recent form + AI player rating.
 */
const getLineupBuilder = async (req, res) => {
  const { teamId } = req.params;
  const season = footballApi.getCurrentSeason();
  const cacheKey = `manager:lineup:v2:${teamId}:${season}`;

  const cached = await cache.get(cacheKey);
  if (cached) return res.json(cached);

  try {
    const { players, season: squadSeason } = await getSquadAcrossSeasons(teamId);

    if (!players.length) {
      return res.status(404).json({ error: 'No squad data found for this team.' });
    }

    // Process each player in parallel (AI rating + DB history)
    const squad = await Promise.all(players.map(async item => {
      const p     = item.player || {};
      const stats = item.statistics?.[0] || {};
      const position = mapPosition(stats.games?.position) || mapPosition(p.position) || 'MID';

      // 1. Real per-match history from DB
      const matchHistory = await getPlayerMatchHistory(p.id, 5);
      const hasRealData  = matchHistory.length > 0;

      // 2. Real fatigue from actual recent minutes
      const { fatigue, mins14, mins30, daysSinceLast } = hasRealData
        ? computeRealFatigue(matchHistory, p.age)
        : { fatigue: computeFatigue(stats, p.age), mins14: null, mins30: null, daysSinceLast: null };

      // 3. Real form from actual match ratings
      const formScore = hasRealData
        ? computeRealFormScore(matchHistory)
        : computeFormScore(stats.games?.rating);

      // 4. AI predicted rating from Player Rater model
      const aiRating = await getAIPlayerRating(stats, position);

      // 5. Readiness = weighted combination of four signals
      //    30% physical readiness (inverse fatigue)
      //    35% recent form (last 5 match ratings)
      //    20% AI season rating (long-term quality baseline)
      //    15% match sharpness (penalises players not in match rhythm)
      const sharpness = hasRealData && daysSinceLast !== null
        ? Math.max(20, 100 - Math.max(0, daysSinceLast - 7) * 4)   // lose 4% per rest day after 7
        : Math.min(100, Math.max(30, (stats.games?.appearences || 0) * 3)); // proxy from season apps
      const aiContrib = aiRating ? ((aiRating - 5.0) / 4.5) * 100 : 50;
      const readiness = +((100 - fatigue) * 0.30 + formScore * 0.35 + aiContrib * 0.20 + sharpness * 0.15).toFixed(1);

      // Recent form string (W/D/L from match history)
      const recentForm = matchHistory.slice(0, 5).map(m => {
        if (m.goals > 0 && m.rating && parseFloat(m.rating) >= 7.0) return 'W';
        if (m.rating && parseFloat(m.rating) >= 6.5) return 'G'; // good
        if (m.rating && parseFloat(m.rating) < 6.0) return 'P'; // poor
        return 'A'; // average
      }).join('');

      return {
        playerId:       p.id,
        name:           p.name,
        photo:          p.photo,
        age:            p.age,
        position,
        positionRaw:    stats.games?.position || p.position || 'Unknown',
        fatigue,
        fatigueBand:    fatigueBand(fatigue),
        formScore,
        readiness,
        aiRating:       aiRating ? +aiRating.toFixed(2) : null,
        recentForm,
        mins14,
        mins30,
        daysSinceLast,
        dataSource:     hasRealData ? 'real' : 'estimated',
        appearances:    stats.games?.appearences || 0,
        goals:          stats.goals?.total || 0,
        assists:        stats.goals?.assists || 0,
        rating:         parseFloat(stats.games?.rating) || null,
      };
    }));

    const sortedSquad = squad.sort((a, b) => b.readiness - a.readiness);
    const result = { teamId: parseInt(teamId), season: squadSeason, squad: sortedSquad };
    await cache.set(cacheKey, result, 3600); // 1 hour (shorter since data changes daily)
    res.json(result);
  } catch (err) {
    console.error('Lineup optimizer error:', err.message);
    res.status(500).json({ error: 'Failed to build lineup.', detail: err.message });
  }
};

// ── Endpoint 2: Rotation Planner ─────────────────────────────────────────────

/**
 * GET /api/manager/rotation/:teamId
 * Returns next 5 upcoming fixtures + per-player rotation recommendations.
 */
const getRotationPlanner = async (req, res) => {
  const { teamId } = req.params;
  const season = footballApi.getCurrentSeason();
  const cacheKey = `manager:rotation:${teamId}:${season}`;

  const cached = await cache.get(cacheKey);
  if (cached) return res.json(cached);

  try {
    const [fixturesData, { players: rosterPlayers }] = await Promise.all([
      footballApi.getTeamFixtures(teamId, season).catch(() => ({ response: [] })),
      getSquadAcrossSeasons(teamId),
    ]);
    const playersData = { response: rosterPlayers };

    const now = Date.now();

    // Next 5 upcoming fixtures
    const fixtures = (fixturesData.response || [])
      .filter(f => ['NS', 'TBD'].includes(f.fixture?.status?.short))
      .sort((a, b) => new Date(a.fixture.date) - new Date(b.fixture.date))
      .slice(0, 5)
      .map(f => {
        const isHome   = String(f.teams?.home?.id) === String(teamId);
        const opponent = isHome ? f.teams?.away : f.teams?.home;
        const daysUntil = Math.max(0, Math.ceil((new Date(f.fixture.date) - now) / 86400000));
        return {
          fixtureId:  f.fixture.id,
          date:       f.fixture.date,
          daysUntil,
          isHome,
          opponent: {
            id:   opponent?.id,
            name: opponent?.name,
            logo: opponent?.logo,
          },
          venue: f.fixture.venue?.name,
        };
      });

    // Squad with rotation recommendations per fixture (using real per-match data)
    const squad = await Promise.all((playersData.response || []).map(async item => {
      const p     = item.player || {};
      const stats = item.statistics?.[0] || {};
      const position = mapPosition(stats.games?.position) || mapPosition(p.position) || 'MID';

      // Get real match history for accurate fatigue + days since last match
      const matchHistory = await getPlayerMatchHistory(p.id, 10);
      const hasRealData  = matchHistory.length > 0;

      const { fatigue, mins14, mins30, daysSinceLast } = hasRealData
        ? computeRealFatigue(matchHistory, p.age)
        : { fatigue: computeFatigue(stats, p.age), mins14: null, mins30: null, daysSinceLast: null };

      const recommendations = fixtures.map(fx =>
        computeRotationStatus(fatigue, daysSinceLast, fx.daysUntil)
      );

      return {
        playerId:      p.id,
        name:          p.name,
        photo:         p.photo,
        position,
        fatigue,
        fatigueBand:   fatigueBand(fatigue),
        mins14,
        mins30,
        daysSinceLast,
        dataSource:    hasRealData ? 'real' : 'estimated',
        recommendations,
      };
    }));

    const sortedSquad = squad.sort((a, b) => {
      const order = { GK: 0, DEF: 1, MID: 2, FWD: 3 };
      return (order[a.position] ?? 4) - (order[b.position] ?? 4);
    });

    const result = { teamId: parseInt(teamId), season, fixtures, squad: sortedSquad };
    await cache.set(cacheKey, result, 1800); // 30 minutes
    res.json(result);
  } catch (err) {
    console.error('Rotation planner error:', err.message);
    res.status(500).json({ error: 'Failed to build rotation plan.', detail: err.message });
  }
};

// ── Endpoint 3: Match Preparation Report ─────────────────────────────────────

/**
 * GET /api/manager/report/:teamId/:opponentId?leagueId=X
 * Returns opponent scouting + tactical recommendations.
 */
const getMatchReport = async (req, res) => {
  const { teamId, opponentId } = req.params;
  const { leagueId } = req.query;

  if (!leagueId) return res.status(400).json({ error: 'leagueId query param required.' });

  const season   = footballApi.getCurrentSeason();
  const cacheKey = `manager:report:${teamId}:${opponentId}:${leagueId}:${season}`;

  const cached = await cache.get(cacheKey);
  if (cached) return res.json(cached);

  try {
    const [standingsData, opponentPlayersData, myFixturesData, oppFixturesData, h2hData] = await Promise.all([
      footballApi.getStandings(leagueId, season),
      footballApi.getPlayersByTeam(opponentId, season),
      footballApi.getTeamFixtures(teamId, season).catch(() => ({ response: [] })),
      footballApi.getTeamFixtures(opponentId, season).catch(() => ({ response: [] })),
      footballApi.getHeadToHead(parseInt(teamId), parseInt(opponentId)).catch(() => ({ response: [] })),
    ]);

    const table = standingsData.response?.[0]?.league?.standings?.[0] || [];
    const oppRow = table.find(r => String(r.team?.id) === String(opponentId));

    let opponent = {
      id:   parseInt(opponentId),
      name: oppRow?.team?.name || 'Unknown',
      logo: oppRow?.team?.logo || null,
    };

    if (!oppRow) {
      return res.status(404).json({ error: 'Opponent not found in standings for this league.' });
    }

    const played    = Math.max(oppRow.all?.played || 1, 1);
    const goalsFor  = oppRow.all?.goals?.for  || 0;
    const goalsAgst = oppRow.all?.goals?.against || 0;
    const goalsForAvg      = +(goalsFor  / played).toFixed(2);
    const goalsConcededAvg = +(goalsAgst / played).toFixed(2);
    const rank     = oppRow.rank || 10;
    const points   = oppRow.points || 0;
    const form     = oppRow.form  || '';
    const formPts  = formPointsFromStr(form);
    const formScore = +(formPts / 15 * 100).toFixed(1);
    const leagueSize = table.length || 20;

    // Tactical logic (rule-based fallback; overridden by AI below if model available)
    let suggestedFormation;
    if (rank <= 5)       suggestedFormation = '5-3-2';
    else if (rank >= 15) suggestedFormation = '4-3-3';
    else                 suggestedFormation = '4-2-3-1';
    let formationConfidence = null;
    let formationRanking    = null;

    const pressIntensity    = formScore < 53 ? 'high' : 'normal';
    const setPieceOpportunity = rank > leagueSize / 2;
    const exploitOpportunity  = goalsConcededAvg > 1.5;

    // Key threats: top 3 attacking/midfield players by goals
    const keyThreats = (opponentPlayersData.response || [])
      .map(item => ({
        playerId: item.player?.id,
        name:     item.player?.name,
        photo:    item.player?.photo,
        position: mapPosition(item.statistics?.[0]?.games?.position) || mapPosition(item.player?.position) || 'MID',
        goals:    item.statistics?.[0]?.goals?.total || 0,
        assists:  item.statistics?.[0]?.goals?.assists || 0,
      }))
      .filter(p => ['FWD', 'MID'].includes(p.position))
      .sort((a, b) => b.goals - a.goals)
      .slice(0, 3);

    // ── AI win-probability prediction ────────────────────────────────────────
    // Compute features for this exact matchup (my team = home, opponent = away)
    let aiPrediction = null;
    try {
      // Inline form computation (reuse aiController helpers via direct import)
      const myRow  = table.find(r => String(r.team?.id) === String(teamId));

      function _form(fixtures, tid) {
        const last5 = (fixtures || [])
          .filter(f => f.fixture?.status?.short === 'FT' && f.score?.fulltime?.home !== null)
          .sort((a, b) => b.fixture.timestamp - a.fixture.timestamp)
          .slice(0, 5);
        let wins = 0, draws = 0, losses = 0, gf = 0, ga = 0;
        for (const f of last5) {
          const isHome = f.teams?.home?.id === tid;
          const tg = isHome ? f.score.fulltime.home : f.score.fulltime.away;
          const og = isHome ? f.score.fulltime.away : f.score.fulltime.home;
          gf += tg; ga += og;
          if (tg > og) wins++; else if (tg === og) draws++; else losses++;
        }
        const tot = Math.max(wins + draws + losses, 1);
        return { form_wins: wins, form_draws: draws, form_losses: losses,
                 form_points: wins * 3 + draws,
                 goals_scored_avg: +(gf / tot).toFixed(3),
                 goals_conceded_avg: +(ga / tot).toFixed(3),
                 goal_diff_avg: +((gf - ga) / tot).toFixed(3) };
      }

      function _std(row) {
        if (!row) return null;
        const p = Math.max(row.all?.played || 1, 1);
        const fs = [...(row.form || '').slice(-5)].reduce((s, c) => s + (c === 'W' ? 3 : c === 'D' ? 1 : 0), 0);
        return { rank: row.rank || 10, points: row.points || 0, goal_diff: row.goalsDiff || 0,
                 win_rate: +((row.all?.win || 0) / p).toFixed(3),
                 goals_for_avg: +((row.all?.goals?.for || 0) / p).toFixed(3),
                 goals_against_avg: +((row.all?.goals?.against || 0) / p).toFixed(3),
                 form_score: fs };
      }

      function _elo(std, form) {
        if (!std) return 1500;
        const ptsOff  = ((std.points - 40) / 40) * 150;
        const formOff = ((form.form_points - 7.5) / 7.5) * 50;
        const gdOff   = Math.max(-60, Math.min(60, std.goal_diff)) * 0.8;
        return Math.round(Math.max(1200, Math.min(1900, 1500 + ptsOff + formOff * 0.3 + gdOff * 0.2)));
      }

      function _h2h(fixtures, hId, aId) {
        const fin = (fixtures || []).filter(f => f.fixture?.status?.short === 'FT').slice(0, 10);
        let hw = 0, d = 0, aw = 0;
        for (const f of fin) {
          const hs = f.score.fulltime.home, as_ = f.score.fulltime.away;
          const fhId = f.teams?.home?.id;
          if (hs > as_)        { fhId === hId ? hw++ : aw++; }
          else if (hs === as_) { d++; }
          else                 { fhId === hId ? aw++ : hw++; }
        }
        const tot = Math.max(hw + d + aw, 1);
        return { h2h_home_rate: +(hw / tot).toFixed(3), h2h_draw_rate: +(d / tot).toFixed(3),
                 h2h_away_rate: +(aw / tot).toFixed(3), h2h_total: hw + d + aw };
      }

      const myForm  = _form(myFixturesData.response,  parseInt(teamId));
      const oppForm = _form(oppFixturesData.response, parseInt(opponentId));
      const myStd   = _std(myRow);
      const oppStd  = _std(oppRow);
      const h2h     = _h2h(h2hData.response, parseInt(teamId), parseInt(opponentId));

      const eloHome = _elo(myStd, myForm);
      const eloAway = _elo(oppStd, oppForm);

      // Venue-specific form helpers
      function _venueForm(fixtures, tid, venue) {
        const opp = venue === 'home' ? 'away' : 'home';
        const fin = (fixtures || [])
          .filter(f => f.fixture?.status?.short === 'FT' && f.teams?.[venue]?.id === tid)
          .sort((a, b) => b.fixture.timestamp - a.fixture.timestamp).slice(0, 5);
        let w = 0, d = 0, l = 0, gf = 0, ga = 0;
        for (const f of fin) {
          const tg = f.score.fulltime[venue], og = f.score.fulltime[opp];
          gf += tg; ga += og;
          if (tg > og) w++; else if (tg === og) d++; else l++;
        }
        const n = Math.max(w + d + l, 1);
        return { wins: w, draws: d, losses: l, pts: w * 3 + d,
                 gsa: +(gf / n).toFixed(3), gca: +(ga / n).toFixed(3) };
      }
      function _restDays(fixtures) {
        const last = (fixtures || [])
          .filter(f => f.fixture?.status?.short === 'FT' && f.fixture?.timestamp)
          .sort((a, b) => b.fixture.timestamp - a.fixture.timestamp)[0];
        if (!last) return 7;
        return Math.min(Math.round((Date.now() - last.fixture.timestamp * 1000) / 86400000), 30);
      }

      const myVenueForm  = _venueForm(myFixturesData.response,  parseInt(teamId),     'home');
      const oppVenueForm = _venueForm(oppFixturesData.response, parseInt(opponentId), 'away');
      const myRest       = _restDays(myFixturesData.response);
      const oppRest      = _restDays(oppFixturesData.response);

      const features = {
        elo_home: eloHome, elo_away: eloAway, elo_diff: eloHome - eloAway,
        home_form_wins: myForm.form_wins, home_form_draws: myForm.form_draws,
        home_form_losses: myForm.form_losses, home_form_points: myForm.form_points,
        home_goals_scored_avg: myForm.goals_scored_avg, home_goals_conceded_avg: myForm.goals_conceded_avg,
        home_goal_diff_avg: myForm.goal_diff_avg,
        home_rank: myStd?.rank ?? 10, home_points: myStd?.points ?? myForm.form_points * 5,
        home_goal_diff: myStd?.goal_diff ?? 0, home_win_rate: myStd?.win_rate ?? +(myForm.form_wins / 5).toFixed(3),
        home_form_score: myStd?.form_score ?? myForm.form_points,
        away_form_wins: oppForm.form_wins, away_form_draws: oppForm.form_draws,
        away_form_losses: oppForm.form_losses, away_form_points: oppForm.form_points,
        away_goals_scored_avg: oppForm.goals_scored_avg, away_goals_conceded_avg: oppForm.goals_conceded_avg,
        away_goal_diff_avg: oppForm.goal_diff_avg,
        away_rank: oppStd?.rank ?? 10, away_points: oppStd?.points ?? oppForm.form_points * 5,
        away_goal_diff: oppStd?.goal_diff ?? 0, away_win_rate: oppStd?.win_rate ?? +(oppForm.form_wins / 5).toFixed(3),
        away_form_score: oppStd?.form_score ?? oppForm.form_points,
        rank_diff: (myStd?.rank ?? 10) - (oppStd?.rank ?? 10),
        points_diff: (myStd?.points ?? 0) - (oppStd?.points ?? 0),
        form_points_diff: myForm.form_points - oppForm.form_points,
        goal_diff_diff: (myStd?.goal_diff ?? 0) - (oppStd?.goal_diff ?? 0),
        h2h_home_rate: h2h.h2h_home_rate, h2h_draw_rate: h2h.h2h_draw_rate,
        h2h_away_rate: h2h.h2h_away_rate, h2h_total: h2h.h2h_total,
        // Venue-specific form
        home_venue_wins: myVenueForm.wins,   home_venue_draws: myVenueForm.draws,
        home_venue_losses: myVenueForm.losses, home_venue_pts: myVenueForm.pts,
        home_venue_gsa: myVenueForm.gsa,     home_venue_gca: myVenueForm.gca,
        away_venue_wins: oppVenueForm.wins,  away_venue_draws: oppVenueForm.draws,
        away_venue_losses: oppVenueForm.losses, away_venue_pts: oppVenueForm.pts,
        away_venue_gsa: oppVenueForm.gsa,    away_venue_gca: oppVenueForm.gca,
        // xG proxy (not available for upcoming fixtures)
        home_sot_avg: 0, away_sot_avg: 0, home_shots_avg: 0, away_shots_avg: 0,
        home_corners_avg: 0, away_corners_avg: 0, sot_diff: 0,
        // Rest days
        home_rest_days: myRest, away_rest_days: oppRest, rest_diff: myRest - oppRest,
        // Bookmaker odds (neutral priors; has_odds=1 keeps inference in-distribution)
        odds_home_prob: 0.45, odds_draw_prob: 0.27, odds_away_prob: 0.28, has_odds: 1,
        has_standings_data: (myStd && oppStd) ? 1 : 0,
      };

      const [aiData, formationData] = await Promise.all([
        callAIWithFeatures(features),
        callFormationAI(features),
      ]);
      if (aiData) {
        aiPrediction = {
          predicted_outcome: aiData.predicted_outcome,
          probabilities:     aiData.probabilities,
          confidence:        aiData.confidence,
          data_source:       myStd ? 'live_standings+form' : 'form_only',
        };
      }
      if (formationData?.recommended_formation) {
        suggestedFormation  = formationData.recommended_formation;
        formationConfidence = formationData.confidence ?? null;
        formationRanking    = formationData.all_formations ?? null;
      }
    } catch (aiErr) {
      // AI predictions are optional — don't fail the whole report
    }

    // Human-readable tactical notes
    const notes = [];
    if (rank <= 5)  notes.push('⚔️ Top-5 opponent — prioritise defensive solidity and shape.');
    if (rank >= 15) notes.push('🎯 Struggling opponent — play attacking and take risks early.');
    if (exploitOpportunity) notes.push(`💡 They concede ${goalsConcededAvg} goals/game — exploit wide areas and set pieces.`);
    if (pressIntensity === 'high') notes.push('⚡ Poor recent form — apply a high press to force mistakes in transition.');
    if (setPieceOpportunity) notes.push('🎯 Set pieces could be decisive — opponent ranks in the bottom half defensively.');
    if (goalsForAvg >= 2.0) notes.push(`⚠️ Dangerous attack (${goalsForAvg} goals/game avg) — maintain compact defensive block.`);
    if (form.endsWith('LLL') || form.endsWith('LL')) notes.push('📉 Opponent on a losing run — expect them to play under pressure.');
    if (keyThreats.length > 0) notes.push(`🔴 Key threats: Watch ${keyThreats.map(t => t.name).join(', ')}.`);

    const result = {
      opponent: {
        ...opponent,
        rank,
        points,
        form,
        played,
        goalsForAvg,
        goalsConcededAvg,
        formScore,
        wins:   oppRow.all?.win  || 0,
        draws:  oppRow.all?.draw || 0,
        losses: oppRow.all?.lose || 0,
      },
      tactics: {
        suggestedFormation,
        formationConfidence,
        formationRanking,
        pressIntensity,
        setPieceOpportunity,
        exploitOpportunity,
      },
      aiPrediction,
      keyThreats,
      notes,
    };

    await cache.set(cacheKey, result, 1800); // 30 minutes
    res.json(result);
  } catch (err) {
    console.error('Match report error:', err.message);
    res.status(500).json({ error: 'Failed to generate match report.', detail: err.message });
  }
};

module.exports = { getLineupBuilder, getRotationPlanner, getMatchReport };
