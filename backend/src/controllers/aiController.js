/**
 * AI Controller
 * Proxies requests to the Python AI microservice running on port 8000.
 * Falls back gracefully when the AI service is unavailable.
 */

const axios = require('axios');
const cache = require('../config/cache');
const { logPrediction } = require('../services/predictionLogger');
const footballApi = require('../services/footballApi');
const { hasAccess, FREE_PICKS_LIMIT } = require('../config/tiers');
const { query } = require('../config/database');

/**
 * Cap the aggregated picks list for users without the unlimited-picks feature.
 * The full list is what gets cached; this is applied per-request so the cache
 * stays tier-agnostic.
 */
function limitPicksForUser(data, user) {
  const tier = user?.subscription_tier || 'free';
  if (hasAccess(tier, 'ai_picks_unlimited')) return data;
  const full = data.picks || [];
  return {
    picks: full.slice(0, FREE_PICKS_LIMIT),
    total: Math.min(full.length, FREE_PICKS_LIMIT),
    total_available: full.length,
    limited: full.length > FREE_PICKS_LIMIT,
    upgrade_tier: 'scout',
  };
}

// ─── Feature helpers (compute from live Football API data) ────────────────────

/**
 * Map a max-probability confidence value to a tier label.
 * Fallback for when the AI service doesn't supply confidence_tier directly.
 * Thresholds match the AI model's back-tested accuracy bands.
 */
function tierFromConfidence(confidence) {
  const c = Number(confidence) || 0;
  if (c >= 0.60) return 'High';
  if (c >= 0.45) return 'Lean';
  return 'Toss-up';
}

/**
 * Compute last-N-game form metrics from a team's fixture list.
 */
function computeFormFromFixtures(fixtures, teamApiId, last = 5) {
  const finished = (fixtures || [])
    .filter(f => f.fixture?.status?.short === 'FT' && f.score?.fulltime?.home !== null)
    .sort((a, b) => b.fixture.timestamp - a.fixture.timestamp)
    .slice(0, last);

  let wins = 0, draws = 0, losses = 0, gf = 0, ga = 0;
  for (const f of finished) {
    const isHome = f.teams?.home?.id === teamApiId;
    const teamGoals = isHome ? f.score.fulltime.home : f.score.fulltime.away;
    const oppGoals  = isHome ? f.score.fulltime.away : f.score.fulltime.home;
    gf += teamGoals; ga += oppGoals;
    if (teamGoals > oppGoals) wins++;
    else if (teamGoals === oppGoals) draws++;
    else losses++;
  }
  const total = Math.max(wins + draws + losses, 1);
  return {
    form_wins:          wins,
    form_draws:         draws,
    form_losses:        losses,
    form_points:        wins * 3 + draws,
    goals_scored_avg:   parseFloat((gf / total).toFixed(3)),
    goals_conceded_avg: parseFloat((ga / total).toFixed(3)),
    goal_diff_avg:      parseFloat(((gf - ga) / total).toFixed(3)),
  };
}

/**
 * Extract a team's row from a standings API response.
 */
function extractStandingsRow(standingsData, teamApiId) {
  const allGroups = standingsData?.response?.[0]?.league?.standings || [];
  for (const group of allGroups) {
    const row = group.find(t => t.team?.id === teamApiId);
    if (row) return row;
  }
  return null;
}

/**
 * Convert a standings row to model features.
 */
function standingsToFeatures(row) {
  if (!row) return null;
  const played = Math.max(row.all?.played || 1, 1);
  const formStr = row.form || '';
  const formScore = [...formStr.slice(-5)].reduce(
    (s, c) => s + (c === 'W' ? 3 : c === 'D' ? 1 : 0), 0
  );
  return {
    rank:               row.rank || 10,
    points:             row.points || 0,
    goal_diff:          row.goalsDiff || 0,
    win_rate:           parseFloat(((row.all?.win || 0) / played).toFixed(3)),
    goals_for_avg:      parseFloat(((row.all?.goals?.for || 0) / played).toFixed(3)),
    goals_against_avg:  parseFloat(((row.all?.goals?.against || 0) / played).toFixed(3)),
    form_score:         formScore,
  };
}

/**
 * Compute H2H win rates from fixture list.
 */
function computeH2H(h2hFixtures, homeTeamId, awayTeamId) {
  const finished = (h2hFixtures || [])
    .filter(f => f.fixture?.status?.short === 'FT' && f.score?.fulltime?.home !== null)
    .slice(0, 10);

  let homeWins = 0, draws = 0, awayWins = 0;
  for (const f of finished) {
    const hs = f.score.fulltime.home;
    const as = f.score.fulltime.away;
    const fHomeId = f.teams?.home?.id;
    if (hs > as)       { fHomeId === homeTeamId ? homeWins++ : awayWins++; }
    else if (hs === as) { draws++; }
    else               { fHomeId === homeTeamId ? awayWins++ : homeWins++; }
  }
  const total = Math.max(homeWins + draws + awayWins, 1);
  return {
    h2h_home_rate: parseFloat((homeWins / total).toFixed(3)),
    h2h_draw_rate: parseFloat((draws    / total).toFixed(3)),
    h2h_away_rate: parseFloat((awayWins / total).toFixed(3)),
    h2h_total:     homeWins + draws + awayWins,
  };
}

/**
 * Compute venue-specific form: home-only games for home teams, away-only for away teams.
 * venue: 'home' | 'away'
 */
function computeVenueForm(fixtures, teamApiId, venue, last = 5) {
  const finished = (fixtures || [])
    .filter(f => f.fixture?.status?.short === 'FT'
              && f.score?.fulltime?.home !== null
              && f.teams?.[venue]?.id === teamApiId)
    .sort((a, b) => b.fixture.timestamp - a.fixture.timestamp)
    .slice(0, last);

  let wins = 0, draws = 0, losses = 0, gf = 0, ga = 0;
  const opp = venue === 'home' ? 'away' : 'home';
  for (const f of finished) {
    const tg = f.score.fulltime[venue];
    const og = f.score.fulltime[opp];
    gf += tg; ga += og;
    if (tg > og) wins++;
    else if (tg === og) draws++;
    else losses++;
  }
  const n = Math.max(wins + draws + losses, 1);
  return {
    wins, draws, losses,
    pts: wins * 3 + draws,
    gsa: parseFloat((gf / n).toFixed(3)),
    gca: parseFloat((ga / n).toFixed(3)),
  };
}

/**
 * Compute rolling shot / corner averages from a team's last-N finished fixtures.
 * Uses statistics array from the Football API fixture objects.
 * Returns { sot_avg, shots_avg, corners_avg } — falls back to league averages if no data.
 */
function computeShotAverages(fixtures, teamApiId, last = 5) {
  const LEAGUE_SOT_AVG    = 4.5; // typical shots on target per team per match
  const LEAGUE_SHOTS_AVG  = 12.0;
  const LEAGUE_CORNERS_AVG = 5.0;

  const finished = (fixtures || [])
    .filter(f => f.fixture?.status?.short === 'FT' && f.statistics?.length > 0)
    .sort((a, b) => b.fixture.timestamp - a.fixture.timestamp)
    .slice(0, last);

  if (!finished.length) return { sot_avg: LEAGUE_SOT_AVG, shots_avg: LEAGUE_SHOTS_AVG, corners_avg: LEAGUE_CORNERS_AVG };

  let totalSot = 0, totalShots = 0, totalCorners = 0, count = 0;
  for (const f of finished) {
    const isHome = f.teams?.home?.id === teamApiId;
    const teamStats = (f.statistics || []).find(s => s.team?.id === teamApiId)?.statistics || [];
    const get = (type) => {
      const stat = teamStats.find(s => s.type === type);
      return stat?.value != null ? parseFloat(stat.value) || 0 : null;
    };
    const sot     = get('Shots on Goal');
    const shots   = get('Total Shots');
    const corners = get('Corner Kicks');
    if (sot !== null || shots !== null || corners !== null) {
      totalSot     += sot     ?? LEAGUE_SOT_AVG;
      totalShots   += shots   ?? LEAGUE_SHOTS_AVG;
      totalCorners += corners ?? LEAGUE_CORNERS_AVG;
      count++;
    }
  }

  if (!count) return { sot_avg: LEAGUE_SOT_AVG, shots_avg: LEAGUE_SHOTS_AVG, corners_avg: LEAGUE_CORNERS_AVG };
  return {
    sot_avg:     parseFloat((totalSot     / count).toFixed(2)),
    shots_avg:   parseFloat((totalShots   / count).toFixed(2)),
    corners_avg: parseFloat((totalCorners / count).toFixed(2)),
  };
}

/**
 * Compute rest days since last finished match (capped at 30).
 * refMs: reference timestamp in ms (defaults to now).
 */
function computeRestDays(fixtures, refMs = Date.now()) {
  const last = (fixtures || [])
    .filter(f => f.fixture?.status?.short === 'FT' && f.fixture?.timestamp)
    .sort((a, b) => b.fixture.timestamp - a.fixture.timestamp)[0];
  if (!last) return 7;
  const days = Math.round((refMs - last.fixture.timestamp * 1000) / 86400000);
  return Math.min(Math.max(days, 0), 30);
}

/**
 * Derive an ELO-proxy score from standings + recent form.
 * Maps team quality to a realistic ELO range (1200–1970, default 1500).
 *
 * Cold-start fix (Limitation 5): when a team has no standings data yet
 * (newly promoted, insufficient DB history) we fall back to the Club ELO
 * lookup table rather than hardcoding 1500 for everyone. This moves
 * Man City (1970) vs a League One side (1500) from 0-diff to 470-diff,
 * which the model can actually distinguish.
 */
function computeEloProxy(std, form, teamApiId = null, leagueApiId = null) {
  // International tournaments (World Cup / Copa America): anchor to the published
  // national-team Elo. A short group table is far too noisy to estimate strength,
  // so we trust the global Elo and only nudge it slightly by current group form.
  if (NEUTRAL_VENUE_LEAGUES.has(parseInt(leagueApiId)) && INTERNATIONAL_ELO[teamApiId]) {
    const base = INTERNATIONAL_ELO[teamApiId];
    const formNudge = form ? ((form.form_points - 7.5) / 7.5) * 30 : 0; // ±30 max
    return Math.round(Math.max(1200, Math.min(2200, base + formNudge)));
  }
  if (!std) {
    // Use known Club ELO if available, otherwise neutral 1500
    return CLUB_ELO_LOOKUP[teamApiId] || 1500;
  }
  // Points offset: 40 pts = average, each extra/missing 40 pts = ±150 ELO
  const ptsOffset  = ((std.points - 40) / 40) * 150;
  // Form offset: 7.5 pts from last 5 = average
  const formOffset = ((form.form_points - 7.5) / 7.5) * 50;
  // Goal-diff offset (capped ±60 to prevent outlier dominance)
  const gdOffset   = Math.max(-60, Math.min(60, std.goal_diff)) * 0.8;
  const computed   = Math.round(Math.max(1200, Math.min(1970,
    1500 + ptsOffset + formOffset * 0.3 + gdOffset * 0.2,
  )));
  // If we have a Club ELO prior, blend it 20% into the standings-derived score.
  // This anchors newly-active teams (e.g. first 5 matches of a season) toward
  // their known quality level before the standings fully stabilise.
  const prior = CLUB_ELO_LOOKUP[teamApiId];
  if (prior && std.points < 15) {
    // Blend more toward prior when standings are thin (< 5 matches ≈ 15 pts max)
    const weight = Math.max(0, 1 - std.points / 15);
    return Math.round(computed * (1 - weight * 0.3) + prior * (weight * 0.3));
  }
  return computed;
}

// Club ELO lookup — approximate World Football ELO ratings (eloratings.net baseline,
// 2024/25 season). Used as fallback for newly promoted / sparse teams that have no
// standings data yet. Covers all 7 supported leagues' main squads.
// Values: 1900+ = elite, 1800-1899 = strong, 1700-1799 = mid-table, <1700 = lower-half.
const CLUB_ELO_LOOKUP = {
  // ── Premier League (ID 39) ──────────────────────────────────────────────
  50: 1970,  // Manchester City
  40: 1950,  // Liverpool
  42: 1910,  // Arsenal
  49: 1870,  // Chelsea
  33: 1850,  // Manchester United
  47: 1850,  // Tottenham
  34: 1800,  // Newcastle
  66: 1790,  // Aston Villa
  51: 1760,  // Brighton
  48: 1750,  // West Ham
  55: 1730,  // Brentford
  36: 1720,  // Fulham
  39: 1700,  // Wolves
  52: 1700,  // Crystal Palace
  45: 1680,  // Everton
  35: 1680,  // Bournemouth
  65: 1660,  // Nottingham Forest
  57: 1640,  // Ipswich
  62: 1630,  // Sheffield United
  // ── La Liga (ID 140) ────────────────────────────────────────────────────
  541: 1990, // Real Madrid
  529: 1940, // Barcelona
  530: 1880, // Atletico Madrid
  548: 1800, // Real Sociedad
  531: 1790, // Athletic Bilbao
  533: 1770, // Villarreal
  543: 1760, // Real Betis
  536: 1750, // Sevilla
  547: 1760, // Girona
  532: 1720, // Valencia
  546: 1680, // Las Palmas
  538: 1670, // Celta Vigo
  540: 1660, // Espanyol
  // ── Bundesliga (ID 78) ──────────────────────────────────────────────────
  157: 1970, // Bayern Munich
  168: 1900, // Bayer Leverkusen
  165: 1860, // Borussia Dortmund
  173: 1830, // RB Leipzig
  172: 1790, // VfB Stuttgart
  169: 1780, // Eintracht Frankfurt
  160: 1750, // SC Freiburg
  163: 1730, // Borussia Mönchengladbach
  162: 1720, // Werder Bremen
  167: 1710, // Hoffenheim
  161: 1710, // Wolfsburg
  164: 1700, // Mainz
  170: 1690, // FC Augsburg
  182: 1680, // Union Berlin
  211: 1670, // Heidenheim
  // ── Serie A (ID 135) ────────────────────────────────────────────────────
  505: 1920, // Inter Milan
  492: 1870, // Napoli
  489: 1860, // AC Milan
  496: 1850, // Juventus
  499: 1850, // Atalanta
  487: 1790, // Lazio
  497: 1760, // Roma
  502: 1760, // Fiorentina
  500: 1730, // Bologna
  503: 1710, // Torino
  511: 1700, // Monza
  508: 1690, // Genoa
  494: 1680, // Udinese
  504: 1670, // Lecce
  // ── Ligue 1 (ID 61) ─────────────────────────────────────────────────────
  85:  1920, // Paris Saint-Germain
  91:  1830, // AS Monaco
  93:  1770, // Stade Brestois
  84:  1760, // OGC Nice
  79:  1750, // Lille OSC
  81:  1740, // Olympique Marseille
  80:  1720, // Olympique Lyonnais
  116: 1710, // RC Lens
  94:  1700, // Stade Rennais
  // ── UEFA Champions League / Europa League common clubs ───────────────────
  // (these overlap with above; kept for completeness at higher ELO since UCL
  //  participants tend to be each country's strongest side that season)
};

// National-team World Football Elo (eloratings.net, June 2026 snapshot), keyed by
// API-Football national-team IDs. Used for international tournaments (World Cup,
// Copa America), where a 2-3 game group table tells you nothing about true team
// strength — the published Elo is a far better prior than the ~1500 default.
const INTERNATIONAL_ELO = {
  9: 2157,    // Spain
  26: 2115,   // Argentina
  2: 2063,    // France
  10: 2024,   // England
  6: 1991,    // Brazil
  27: 1989,   // Portugal
  8: 1982,    // Colombia
  1118: 1948, // Netherlands
  2382: 1938, // Ecuador
  25: 1932,   // Germany
  1090: 1914, // Norway
  3: 1912,    // Croatia
  777: 1911,  // Türkiye
  12: 1906,   // Japan
  1: 1894,    // Belgium
  7: 1892,    // Uruguay
  15: 1891,   // Switzerland
  16: 1875,   // Mexico
  31: 1860,   // Morocco
  17: 1840,   // South Korea
  770: 1800,  // Czech Republic
  1532: 1830, // Algeria
  13: 1820,   // Senegal
  5: 1810,    // Sweden
  32: 1810,   // Egypt
  1108: 1810, // Scotland
  22: 1800,   // Iran
  2384: 1800, // USA
  775: 1790,  // Austria
  1501: 1790, // Ivory Coast
  5529: 1790, // Canada
  1113: 1790, // Bosnia & Herzegovina
  2380: 1780, // Paraguay
  1508: 1760, // Congo DR
  28: 1750,   // Tunisia
  20: 1740,   // Australia
  1504: 1730, // Ghana
  1531: 1700, // South Africa
  1533: 1690, // Cape Verde Islands
  1569: 1690, // Qatar
  11: 1680,   // Panama
  1568: 1680, // Uzbekistan
  23: 1660,   // Saudi Arabia
  1567: 1660, // Iraq
  1548: 1640, // Jordan
  5530: 1600, // Curaçao
  4673: 1560, // New Zealand
  2386: 1560, // Haiti
};

// Per-league historical draw/home-win rates (from 10+ seasons of training data)
// Used to inject league identity signal into the feature vector at inference time.
const LEAGUE_STATS = {
  39:  { draw_rate: 0.249, home_win_rate: 0.455 }, // Premier League
  140: { draw_rate: 0.271, home_win_rate: 0.447 }, // La Liga
  78:  { draw_rate: 0.236, home_win_rate: 0.450 }, // Bundesliga
  135: { draw_rate: 0.279, home_win_rate: 0.443 }, // Serie A
  61:  { draw_rate: 0.255, home_win_rate: 0.451 }, // Ligue 1
  2:   { draw_rate: 0.221, home_win_rate: 0.480 }, // Champions League
  3:   { draw_rate: 0.232, home_win_rate: 0.475 }, // Europa League
  40:  { draw_rate: 0.270, home_win_rate: 0.430 }, // Championship
  88:  { draw_rate: 0.245, home_win_rate: 0.460 }, // Eredivisie
  94:  { draw_rate: 0.280, home_win_rate: 0.460 }, // Primeira Liga
  144: { draw_rate: 0.250, home_win_rate: 0.450 }, // Belgian Pro League
  179: { draw_rate: 0.255, home_win_rate: 0.450 }, // Scottish Premiership
  203: { draw_rate: 0.270, home_win_rate: 0.455 }, // Süper Lig
  197: { draw_rate: 0.280, home_win_rate: 0.460 }, // Super League Greece
};

/**
 * Parse bookmaker odds from the /odds API response.
 * Returns { odds_home_prob, odds_draw_prob, odds_away_prob, has_odds } or null.
 */
function parseOddsResponse(oddsData, fixtureId) {
  try {
    const bookmakers = oddsData?.response?.[0]?.bookmakers || [];
    for (const bk of bookmakers) {
      const market = (bk.bets || []).find(b => b.name === 'Match Winner');
      if (!market) continue;
      const h = parseFloat(market.values?.find(v => v.value === 'Home')?.odd);
      const d = parseFloat(market.values?.find(v => v.value === 'Draw')?.odd);
      const a = parseFloat(market.values?.find(v => v.value === 'Away')?.odd);
      if (!h || !d || !a || h <= 1 || d <= 1 || a <= 1) continue;
      // Convert decimal odds to margin-free implied probs
      const rawH = 1 / h, rawD = 1 / d, rawA = 1 / a;
      const total = rawH + rawD + rawA;
      return {
        odds_home_prob: parseFloat((rawH / total).toFixed(4)),
        odds_draw_prob: parseFloat((rawD / total).toFixed(4)),
        odds_away_prob: parseFloat((rawA / total).toFixed(4)),
        has_odds: 1,
      };
    }
  } catch (_) {}
  return null;
}

/**
 * Compute lineup-based impact score for a team using confirmed pre-match lineups.
 * Identifies key players (top 5 by rating) absent from the starting XI.
 * Returns a value 0–0.8 where higher = more key players missing.
 *
 * This supplements the injury-report approach: a player may be omitted from
 * the lineup for tactical/fitness reasons without appearing in the /injuries API.
 *
 * @param {number} teamId     Football API team ID
 * @param {number} leagueId   Football API league ID (for player stats context)
 * @param {number} matchId    Football API fixture ID
 * @param {number} season     Current season year
 * @returns {Promise<number>} Impact score 0–0.8 (0 = no key players missing)
 */
async function computeLineupImpact(teamId, leagueId, matchId, season) {
  try {
    // Fetch confirmed lineup for this fixture
    const lineupData = await footballApi.getMatchLineups(matchId);
    if (!lineupData?.response?.length) return 0;

    // Find this team's lineup entry
    const teamLineup = lineupData.response.find(l => l.team?.id === teamId);
    if (!teamLineup) return 0;

    const startingXI = teamLineup.startingXI || [];
    // startingXI entries have shape: { player: { id, name, pos, grid } }
    const startingIds = new Set(
      startingXI.map(p => p.player?.id).filter(Boolean)
    );

    // No confirmed lineup yet (match too far out) — return 0 to avoid false signals
    if (startingIds.size === 0) return 0;

    // Fetch squad player statistics to find key players by rating
    const playersData = await footballApi.getPlayersByTeam(teamId, season);
    const allPlayers = playersData?.response || [];

    // Select the top 5 players by their season average rating
    const rated = allPlayers
      .map(entry => ({
        id:     entry.player?.id,
        rating: parseFloat(entry.statistics?.[0]?.games?.rating) || 0,
      }))
      .filter(p => p.id && p.rating > 0)
      .sort((a, b) => b.rating - a.rating)
      .slice(0, 5);

    let impact = 0;
    for (const p of rated) {
      if (!startingIds.has(p.id)) {
        // Key player absent — weight by how far above baseline (6.0) their rating is
        const importance = Math.max(0, (p.rating - 6.0) / 4.0); // 0→1 scale (6.0–10.0)
        impact += importance * 0.2; // each missing key player adds up to 0.2
      }
    }
    return parseFloat(Math.min(0.8, impact).toFixed(3));
  } catch (_) {
    return 0;
  }
}

/**
 * Compute an injury impact score for a team from /injuries response.
 * Returns a value 0–1 where higher = more key players unavailable.
 * Position weights: GK=1.5, DEF=1.0, MID=1.2, FWD=1.3
 */
function computeInjuryImpact(injuriesData, teamId) {
  try {
    const injuries = (injuriesData?.response || []).filter(
      i => i.team?.id === teamId && ['Missing Fixture', 'Questionable'].includes(i.player?.reason)
    );
    const weights = { Goalkeeper: 1.5, Defender: 1.0, Midfielder: 1.2, Forward: 1.3 };
    let score = 0;
    for (const inj of injuries) {
      const pos = inj.player?.type || 'Midfielder';
      score += weights[pos] || 1.0;
    }
    // Normalize by squad size-aware scale:
    // Typical starting XI impact: GK(1.5) + 4 DEF(4.0) + 4 MID(4.8) + 2 FWD(2.6) = 12.9 max for full XI
    // We use 10.0 as the "critical mass" — losing >10 weighted points = full impact score
    return parseFloat(Math.min(score / 10.0, 1.0).toFixed(3));
  } catch (_) {
    return 0;
  }
}

/**
 * Clamp a feature vector to valid model input ranges.
 * Prevents extreme/corrupted values from causing out-of-distribution predictions.
 */
function clampMatchFeatures(f) {
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v ?? 0));
  f.elo_home    = clamp(f.elo_home,    1000, 2200);
  f.elo_away    = clamp(f.elo_away,    1000, 2200);
  f.elo_diff    = clamp(f.elo_diff,   -1200, 1200);
  f.elo_gap     = clamp(f.elo_gap,        0, 1200);
  f.home_rank   = clamp(f.home_rank,      1, 30);
  f.away_rank   = clamp(f.away_rank,      1, 30);
  f.home_points = clamp(f.home_points,    0, 120);
  f.away_points = clamp(f.away_points,    0, 120);
  ['odds_home_prob','odds_draw_prob','odds_away_prob'].forEach(k => {
    f[k] = clamp(f[k], 0, 1);
  });
  // xG: realistic range 0–4 per team per match
  f.home_xg_approx = clamp(f.home_xg_approx, 0, 4);
  f.away_xg_approx = clamp(f.away_xg_approx, 0, 4);
  f.xg_diff        = clamp(f.xg_diff,        -4, 4);
  // Injury impact: 0–1
  f.home_injury_impact = clamp(f.home_injury_impact, 0, 1);
  f.away_injury_impact = clamp(f.away_injury_impact, 0, 1);
  f.injury_impact_diff = clamp(f.injury_impact_diff, -1, 1);
}

// Tournaments played at neutral / host venues — no team has true home advantage.
// World Cup (1) and Copa America (9): the "home" team in the fixture is nominal only.
const NEUTRAL_VENUE_LEAGUES = new Set([1, 9]);

/**
 * Build the full feature vector the ML model expects.
 * homeFixtures / awayFixtures: raw fixture arrays used to compute venue form + rest days.
 * homeTeamId  / awayTeamId:   Football API team IDs (integers).
 * odds: parsed odds object { odds_home_prob, odds_draw_prob, odds_away_prob, has_odds } or null.
 * homeInjuryImpact / awayInjuryImpact: 0–1 injury score.
 * leagueApiId: the Football API league ID for league-identity features.
 */
function buildMatchFeatures(
  homeForm, awayForm, homeStd, awayStd, h2h,
  homeFixtures = [], awayFixtures = [],
  homeTeamId = null, awayTeamId = null,
  odds = null, homeInjuryImpact = 0, awayInjuryImpact = 0,
  leagueApiId = null,
) {
  // Standings fallback: if not in standings, estimate from season form
  const hRank      = homeStd?.rank      ?? 10;
  const hPoints    = homeStd?.points    ?? homeForm.form_points * 5;
  const hGD        = homeStd?.goal_diff ?? 0;
  const hWinRate   = homeStd?.win_rate  ?? parseFloat((homeForm.form_wins / 5).toFixed(3));
  const hFormScore = homeStd?.form_score ?? homeForm.form_points;

  const aRank      = awayStd?.rank      ?? 10;
  const aPoints    = awayStd?.points    ?? awayForm.form_points * 5;
  const aGD        = awayStd?.goal_diff ?? 0;
  const aWinRate   = awayStd?.win_rate  ?? parseFloat((awayForm.form_wins / 5).toFixed(3));
  const aFormScore = awayStd?.form_score ?? awayForm.form_points;

  // ELO proxies derived from standings + form (with Club ELO cold-start fallback)
  // Reduce ELO if key players are injured (each 0.1 injury impact = -15 ELO)
  const eloHome = computeEloProxy(homeStd, homeForm, homeTeamId, leagueApiId) - Math.round(homeInjuryImpact * 150);
  const eloAway = computeEloProxy(awayStd, awayForm, awayTeamId, leagueApiId) - Math.round(awayInjuryImpact * 150);

  // Venue-specific form (home team's home record, away team's away record)
  const hhf = (homeTeamId && homeFixtures.length)
    ? computeVenueForm(homeFixtures, homeTeamId, 'home')
    : { wins: 0, draws: 0, losses: 0, pts: 0, gsa: 0, gca: 0 };
  const avf = (awayTeamId && awayFixtures.length)
    ? computeVenueForm(awayFixtures, awayTeamId, 'away')
    : { wins: 0, draws: 0, losses: 0, pts: 0, gsa: 0, gca: 0 };

  // Rest days since last match
  const homeRest = computeRestDays(homeFixtures);
  const awayRest = computeRestDays(awayFixtures);

  // Rolling shot / corner averages from last 5 finished fixtures
  // Falls back to league averages when stats are unavailable (pre-match fixtures)
  const homeShotAvg = computeShotAverages(homeFixtures, homeTeamId);
  const awayShotAvg = computeShotAverages(awayFixtures, awayTeamId);

  return {
    // ELO (primary signal)
    elo_home: eloHome,
    elo_away: eloAway,
    elo_diff: eloHome - eloAway,

    // Combined form
    home_form_wins:          homeForm.form_wins,
    home_form_draws:         homeForm.form_draws,
    home_form_losses:        homeForm.form_losses,
    home_form_points:        homeForm.form_points,
    home_goals_scored_avg:   homeForm.goals_scored_avg,
    home_goals_conceded_avg: homeForm.goals_conceded_avg,
    home_goal_diff_avg:      homeForm.goal_diff_avg,
    home_rank:               hRank,
    home_points:             hPoints,
    home_goal_diff:          hGD,
    home_win_rate:           hWinRate,
    home_form_score:         hFormScore,

    away_form_wins:          awayForm.form_wins,
    away_form_draws:         awayForm.form_draws,
    away_form_losses:        awayForm.form_losses,
    away_form_points:        awayForm.form_points,
    away_goals_scored_avg:   awayForm.goals_scored_avg,
    away_goals_conceded_avg: awayForm.goals_conceded_avg,
    away_goal_diff_avg:      awayForm.goal_diff_avg,
    away_rank:               aRank,
    away_points:             aPoints,
    away_goal_diff:          aGD,
    away_win_rate:           aWinRate,
    away_form_score:         aFormScore,

    rank_diff:         hRank   - aRank,
    points_diff:       hPoints - aPoints,
    form_points_diff:  homeForm.form_points - awayForm.form_points,
    goal_diff_diff:    hGD - aGD,

    h2h_home_rate: h2h.h2h_home_rate,
    h2h_draw_rate: h2h.h2h_draw_rate,
    h2h_away_rate: h2h.h2h_away_rate,
    h2h_total:     h2h.h2h_total,

    // Venue-specific form
    home_venue_wins:   hhf.wins,
    home_venue_draws:  hhf.draws,
    home_venue_losses: hhf.losses,
    home_venue_pts:    hhf.pts,
    home_venue_gsa:    hhf.gsa,
    home_venue_gca:    hhf.gca,
    away_venue_wins:   avf.wins,
    away_venue_draws:  avf.draws,
    away_venue_losses: avf.losses,
    away_venue_pts:    avf.pts,
    away_venue_gsa:    avf.gsa,
    away_venue_gca:    avf.gca,

    // xG proxy: rolling shot/corner averages from last 5 finished matches
    home_sot_avg:     homeShotAvg.sot_avg,
    away_sot_avg:     awayShotAvg.sot_avg,
    home_shots_avg:   homeShotAvg.shots_avg,
    away_shots_avg:   awayShotAvg.shots_avg,
    home_corners_avg: homeShotAvg.corners_avg,
    away_corners_avg: awayShotAvg.corners_avg,
    sot_diff:         parseFloat((homeShotAvg.sot_avg - awayShotAvg.sot_avg).toFixed(2)),

    // xG approximation: shots on target × 0.15 (avg conversion) + off-target × 0.05
    // Gives a rough "expected goals" quality signal from historical shot patterns
    home_xg_approx: parseFloat((homeShotAvg.sot_avg * 0.15 + Math.max(0, homeShotAvg.shots_avg - homeShotAvg.sot_avg) * 0.05).toFixed(3)),
    away_xg_approx: parseFloat((awayShotAvg.sot_avg * 0.15 + Math.max(0, awayShotAvg.shots_avg - awayShotAvg.sot_avg) * 0.05).toFixed(3)),
    xg_diff:        parseFloat(((homeShotAvg.sot_avg * 0.15 + Math.max(0, homeShotAvg.shots_avg - homeShotAvg.sot_avg) * 0.05) - (awayShotAvg.sot_avg * 0.15 + Math.max(0, awayShotAvg.shots_avg - awayShotAvg.sot_avg) * 0.05)).toFixed(3)),

    // Injury impact as explicit model features (also used above to adjust ELO)
    home_injury_impact: homeInjuryImpact,
    away_injury_impact: awayInjuryImpact,
    injury_impact_diff: parseFloat((homeInjuryImpact - awayInjuryImpact).toFixed(3)),

    // Rest days
    home_rest_days: homeRest,
    away_rest_days: awayRest,
    rest_diff:      homeRest - awayRest,

    // Bookmaker odds — real when available (Pro API), neutral priors as fallback.
    odds_home_prob: odds?.odds_home_prob ?? 0.45,
    odds_draw_prob: odds?.odds_draw_prob ?? 0.27,
    odds_away_prob: odds?.odds_away_prob ?? 0.28,
    has_odds:       odds ? 1 : 0,

    // Data quality flag
    has_standings_data: (homeStd && awayStd) ? 1 : 0,

    // ── Derived signal features (must match MATCH_FEATURES in train_models.py) ──
    home_pts_per_game:    parseFloat((homeForm.form_points / Math.max(homeForm.form_wins + homeForm.form_draws + homeForm.form_losses, 1)).toFixed(3)),
    away_pts_per_game:    parseFloat((awayForm.form_points / Math.max(awayForm.form_wins + awayForm.form_draws + awayForm.form_losses, 1)).toFixed(3)),
    pts_per_game_diff:    parseFloat(((homeForm.form_points / Math.max(homeForm.form_wins + homeForm.form_draws + homeForm.form_losses, 1)) - (awayForm.form_points / Math.max(awayForm.form_wins + awayForm.form_draws + awayForm.form_losses, 1))).toFixed(3)),
    home_attack_pressure: parseFloat((homeForm.goals_scored_avg / Math.max(homeForm.goals_conceded_avg, 0.5)).toFixed(3)),
    away_attack_pressure: parseFloat((awayForm.goals_scored_avg / Math.max(awayForm.goals_conceded_avg, 0.5)).toFixed(3)),
    attack_pressure_diff: parseFloat(((homeForm.goals_scored_avg / Math.max(homeForm.goals_conceded_avg, 0.5)) - (awayForm.goals_scored_avg / Math.max(awayForm.goals_conceded_avg, 0.5))).toFixed(3)),
    draw_likelihood:      parseFloat((1.0 / (1.0 + Math.abs(eloHome - eloAway) / 100)).toFixed(4)),
    elo_gap:              Math.abs(eloHome - eloAway),

    // ── Derived odds features ────────────────────────────────────────────────
    ...((() => {
      const hp = odds?.odds_home_prob ?? 0.45;
      const dp = odds?.odds_draw_prob ?? 0.27;
      const ap = odds?.odds_away_prob ?? 0.28;
      return {
        log_odds_ratio:    parseFloat(Math.log(Math.max(hp, 0.01) / Math.max(ap, 0.01)).toFixed(4)),
        is_home_fav:       hp > ap ? 1 : 0,
        favorite_strength: parseFloat((Math.max(hp, ap) - Math.min(hp, ap)).toFixed(4)),
        draw_mkt_signal:   parseFloat(Math.max(0, dp - 0.27).toFixed(4)),
        odds_home_edge:    parseFloat((hp - ap).toFixed(4)),
      };
    })()),

    // ── League identity features ─────────────────────────────────────────────
    league_id:            0,  // not mapped to training IDs; draw_rate carries the signal
    league_draw_rate:     LEAGUE_STATS[leagueApiId]?.draw_rate     ?? 0.27,
    league_home_win_rate: LEAGUE_STATS[leagueApiId]?.home_win_rate ?? 0.45,

    // Neutral venue: World Cup / Copa America are at host sites, so the listed
    // "home" team has no real home advantage. The model removes its home boost.
    neutral_venue: NEUTRAL_VENUE_LEAGUES.has(parseInt(leagueApiId)) ? 1 : 0,
  };
}

const AI_SERVICE_URL = process.env.AI_SERVICE_URL || 'http://localhost:8000';

const aiClient = axios.create({
  baseURL: AI_SERVICE_URL,
  timeout: 15000,
});

const AI_ADMIN_KEY = process.env.AI_ADMIN_KEY || '';

/**
 * Helper: proxy to AI service with graceful fallback.
 * Admin routes (/admin/*) automatically get the X-Admin-Key header.
 */
async function proxyAI(path, method = 'GET', body = null) {
  try {
    const config = { method, url: path, headers: {} };
    if (body) config.data = body;
    if (path.startsWith('/admin') && AI_ADMIN_KEY) {
      config.headers['X-Admin-Key'] = AI_ADMIN_KEY;
    }
    const response = await aiClient(config);
    return { data: response.data, available: true };
  } catch (error) {
    return {
      data: null,
      available: false,
      error: error.code === 'ECONNREFUSED'
        ? 'AI service is not running.'
        : error.response?.data?.detail || error.message,
    };
  }
}

/**
 * GET /api/ai/status
 * Returns health and model metrics from the AI service.
 */
const getAIStatus = async (req, res) => {
  const [health, metrics] = await Promise.all([
    proxyAI('/health'),
    proxyAI('/models/status'),
  ]);
  const remaining = footballApi.getRemainingCalls();
  res.success({
    service_available:   health.available,
    health:              health.data,
    models:              metrics.data,
    api_calls_remaining: remaining,
    api_quota_warning:   remaining < 100,
  });
};

/**
 * POST /api/ai/predict/match
 * Body: { home_team_api_id, away_team_api_id, league_api_id? }
 */
const predictMatch = async (req, res) => {
  const result = await proxyAI('/predict/match', 'POST', req.body);
  if (!result.available) {
    return res.status(503).json({ success: false, error: 'AI service unavailable.', detail: result.error });
  }
  res.success(result.data);
};

/**
 * GET /api/ai/predict/match/:homeId/:awayId
 * Fetches live standings + fixture form from Football API, builds the full
 * 32-feature vector locally, then sends it to the Python model.
 * Results cached for 2 hours.
 */
const predictMatchGet = async (req, res) => {
  const { homeId, awayId } = req.params;
  const { league_api_id } = req.query;
  const hId = parseInt(homeId);
  const aId = parseInt(awayId);
  const season = footballApi.getCurrentSeason();

  const cacheKey = `ai:match:${homeId}:${awayId}:${league_api_id || '0'}`;
  const cached = await cache.get(cacheKey);
  if (cached) return res.json(cached);

  const { match_api_id } = req.query;
  const leagueId = league_api_id ? parseInt(league_api_id) : null;

  // Fetch all data in parallel — standings, fixtures, H2H, odds, injuries
  const [standingsRes, homeFixRes, awayFixRes, h2hRes, oddsRes, injuriesRes] = await Promise.all([
    leagueId
      ? footballApi.getStandings(leagueId, season).catch(() => null)
      : Promise.resolve(null),
    footballApi.getTeamFixtures(hId, season).catch(() => ({ response: [] })),
    footballApi.getTeamFixtures(aId, season).catch(() => ({ response: [] })),
    footballApi.getHeadToHead(hId, aId).catch(() => ({ response: [] })),
    // Real odds from paid API — the single biggest accuracy improvement
    match_api_id
      ? footballApi.getFixtureOdds(parseInt(match_api_id)).catch(() => null)
      : Promise.resolve(null),
    // Injuries — missing key players materially shifts outcome probability
    match_api_id
      ? footballApi.getFixtureInjuries(parseInt(match_api_id)).catch(() => null)
      : Promise.resolve(null),
  ]);

  // Compute features from live data
  const homeFixtures = homeFixRes?.response || [];
  const awayFixtures = awayFixRes?.response || [];
  const homeForm = computeFormFromFixtures(homeFixtures, hId);
  const awayForm = computeFormFromFixtures(awayFixtures, aId);
  const homeStd  = standingsToFeatures(extractStandingsRow(standingsRes, hId));
  const awayStd  = standingsToFeatures(extractStandingsRow(standingsRes, aId));
  const h2h      = computeH2H(h2hRes?.response, hId, aId);

  // Parse odds (real bookmaker probs replace neutral 0.45/0.27/0.28 priors)
  const parsedOdds = oddsRes ? parseOddsResponse(oddsRes, match_api_id) : null;

  // Injury impact per team from the /injuries report (position-weighted absence score)
  const homeInjuryReport = injuriesRes ? computeInjuryImpact(injuriesRes, hId) : 0;
  const awayInjuryReport = injuriesRes ? computeInjuryImpact(injuriesRes, aId) : 0;

  // Lineup-derived impact: when the confirmed starting XI is published (~1 hour
  // before kickoff) we can see exactly which rated players are absent.
  // Falls back silently to 0 when lineup is not yet available.
  let homeLineupImpact = 0;
  let awayLineupImpact = 0;
  if (match_api_id) {
    [homeLineupImpact, awayLineupImpact] = await Promise.all([
      computeLineupImpact(hId, leagueId, parseInt(match_api_id), season),
      computeLineupImpact(aId, leagueId, parseInt(match_api_id), season),
    ]);
  }

  // Use the higher of the two signals: injury report catches long-term absences;
  // lineup check catches same-day omissions that haven't been reported yet.
  const homeInjury = Math.max(homeInjuryReport, homeLineupImpact);
  const awayInjury = Math.max(awayInjuryReport, awayLineupImpact);

  const features = buildMatchFeatures(
    homeForm, awayForm, homeStd, awayStd, h2h,
    homeFixtures, awayFixtures, hId, aId,
    parsedOdds, homeInjury, awayInjury, leagueId,
  );

  // Clamp features to valid ranges before sending to model
  clampMatchFeatures(features);

  // Send pre-computed features to Python AI (bypasses Python's sparse DB lookup)
  const result = await proxyAI('/predict/match/with-features', 'POST', { features });
  if (!result.available) {
    return res.status(503).json({ error: 'AI service unavailable.', detail: result.error });
  }

  const output = {
    ...result.data,
    data_source:           homeStd ? 'live_standings+form' : 'form_only',
    odds_used:             !!parsedOdds,
    injuries_checked:      !!injuriesRes,
    lineup_impact_checked: homeLineupImpact > 0 || awayLineupImpact > 0,
    home_injury_impact:    parseFloat(homeInjury.toFixed(3)),
    away_injury_impact:    parseFloat(awayInjury.toFixed(3)),
    api_calls_remaining:   footballApi.getRemainingCalls(),
  };

  await cache.set(cacheKey, output, 7200).catch(() => {});

  // Always log prediction — use match_api_id from query or from the features if available
  const matchApiIdForLog = req.query.match_api_id
    ? parseInt(req.query.match_api_id)
    : null;
  if (matchApiIdForLog) {
    logPrediction({ matchApiId: matchApiIdForLog, prediction: output }).catch(() => {});
  }
  res.success(output);
};

/**
 * POST /api/ai/predict/player
 * Body: player stats object
 */
const predictPlayerRating = async (req, res) => {
  const result = await proxyAI('/predict/player', 'POST', req.body);
  if (!result.available) {
    return res.status(503).json({ success: false, error: 'AI service unavailable.', detail: result.error });
  }
  res.success(result.data);
};

/**
 * GET /api/ai/predict/team-strength/:teamId
 * Results cached for 6 hours.
 */
const getTeamStrength = async (req, res) => {
  const { teamId } = req.params;
  const cacheKey = `ai:team:${teamId}`;
  const cached = await cache.get(cacheKey);
  if (cached) return res.success(cached);

  const result = await proxyAI(`/predict/team-strength/${teamId}`);
  if (!result.available) {
    return res.status(503).json({ success: false, error: 'AI service unavailable.', detail: result.error });
  }
  await cache.set(cacheKey, result.data, 21600);
  res.success(result.data);
};

/**
 * Resolve the correct API-Football season for a league.
 * Club leagues use the rolling season (Aug–May → start year). International
 * tournaments run on a calendar year: the 2026 World Cup (id 1) and the 2026
 * Copa America (id 9) live under season 2026, not the club "current season".
 */
const INTERNATIONAL_LEAGUE_SEASON = { 1: 2026, 9: 2026 };
function seasonForLeague(leagueId) {
  return INTERNATIONAL_LEAGUE_SEASON[parseInt(leagueId)] || footballApi.getCurrentSeason();
}

/**
 * GET /api/ai/predict/league/:leagueId/upcoming
 * Fetches upcoming fixtures from Football API, computes features locally,
 * and runs the AI model per match — no DB dependency.
 * Results cached for 30 minutes.
 */
const predictLeagueUpcoming = async (req, res) => {
  const { leagueId } = req.params;
  const cacheKey = `ai:league:${leagueId}:upcoming`;
  const cached = await cache.get(cacheKey);
  if (cached) return res.success(cached);

  const season = seasonForLeague(leagueId);

  // 2 Football API calls (both cached internally)
  const [fixturesData, standingsData] = await Promise.all([
    footballApi.getMatchesByLeague(leagueId, season).catch(() => ({ response: [] })),
    footballApi.getStandings(leagueId, season).catch(() => null),
  ]);

  const allFixtures = fixturesData.response || [];
  const finished = allFixtures.filter(
    f => f.fixture?.status?.short === 'FT' && f.score?.fulltime?.home !== null
  );
  const upcoming = allFixtures
    .filter(f => ['NS', 'TBD'].includes(f.fixture?.status?.short))
    .sort((a, b) => a.fixture.timestamp - b.fixture.timestamp)
    .slice(0, 15);

  if (!upcoming.length) {
    return res.success({ predictions: [], league_id: parseInt(leagueId) });
  }

  // Memoised form lookup — avoids recomputing the same team multiple times
  const formCache = {};
  function getTeamForm(teamId) {
    if (!formCache[teamId]) {
      const last5 = finished
        .filter(f => f.teams?.home?.id === teamId || f.teams?.away?.id === teamId)
        .sort((a, b) => b.fixture.timestamp - a.fixture.timestamp)
        .slice(0, 5);
      formCache[teamId] = computeFormFromFixtures(last5, teamId);
    }
    return formCache[teamId];
  }

  function getLeagueH2H(homeId, awayId) {
    const h2hMatches = finished.filter(f =>
      (f.teams?.home?.id === homeId && f.teams?.away?.id === awayId) ||
      (f.teams?.home?.id === awayId && f.teams?.away?.id === homeId)
    );
    return computeH2H(h2hMatches, homeId, awayId);
  }

  // Build all feature vectors first (CPU-only, no network calls)
  const matchMeta = upcoming.map(f => {
    const homeId   = f.teams?.home?.id;
    const awayId   = f.teams?.away?.id;
    const homeFixtures = finished.filter(fx => fx.teams?.home?.id === homeId || fx.teams?.away?.id === homeId);
    const awayFixtures = finished.filter(fx => fx.teams?.home?.id === awayId || fx.teams?.away?.id === awayId);
    const features = buildMatchFeatures(
      getTeamForm(homeId), getTeamForm(awayId),
      standingsToFeatures(extractStandingsRow(standingsData, homeId)),
      standingsToFeatures(extractStandingsRow(standingsData, awayId)),
      getLeagueH2H(homeId, awayId),
      homeFixtures, awayFixtures, homeId, awayId,
      null, 0, 0, parseInt(leagueId),
    );
    // Team names let the AI build readable "why" explanations
    features.home_name = f.teams?.home?.name || 'Home';
    features.away_name = f.teams?.away?.name || 'Away';
    return { fixture: f, homeId, awayId, features };
  });

  // Single batch HTTP call to the AI service — eliminates N×2s sequential latency
  const batchResult = await proxyAI('/predict/match/batch', 'POST', {
    matches: matchMeta.map(m => m.features),
  });

  const aiPredictions = batchResult.data?.predictions || [];

  const predictions = matchMeta.map(({ fixture: f, homeId, awayId }, i) => {
    const ai = aiPredictions[i] || {};
    return {
      match_id:          f.fixture.id,
      match_date:        f.fixture.date,
      round:             f.league?.round || 'Upcoming',
      home_team:         { id: homeId, name: f.teams?.home?.name, logo: f.teams?.home?.logo },
      away_team:         { id: awayId, name: f.teams?.away?.name, logo: f.teams?.away?.logo },
      home_team_api_id:  homeId,
      away_team_api_id:  awayId,
      predicted_outcome: ai.predicted_outcome || 'N/A',
      predicted_class:   ai.predicted_class   ?? -1,
      probabilities:     ai.probabilities     || {},
      confidence:        ai.confidence        || 0,
      confidence_tier:   ai.confidence_tier   || tierFromConfidence(ai.confidence),
      key_factors:       ai.key_factors       || [],
    };
  });

  const result = { predictions, league_id: parseInt(leagueId) };
  await cache.set(cacheKey, result, 1800).catch(() => {});

  // Log each prediction to prediction_history so live matches can still show the pre-match prediction
  for (const p of predictions) {
    if (p.match_id && p.predicted_outcome && p.predicted_outcome !== 'N/A') {
      logPrediction({
        matchApiId: p.match_id,
        prediction: {
          predicted_outcome: p.predicted_outcome,
          probabilities: {
            'Home Win': p.probabilities?.['Home Win'] ?? p.probabilities?.home ?? 0,
            'Draw':     p.probabilities?.['Draw']     ?? p.probabilities?.draw ?? 0,
            'Away Win': p.probabilities?.['Away Win'] ?? p.probabilities?.away ?? 0,
          },
          confidence: p.confidence,
        },
        leagueApiId: parseInt(leagueId),
      }).catch(() => {});
    }
  }

  res.success(result);
};

/**
 * GET /api/ai/predict/league/:leagueId/power-rankings
 * Computes team strength rankings from live standings data.
 * Uses the rule-based formula directly (no DB standings needed).
 */
const getLeaguePowerRankings = async (req, res) => {
  const { leagueId } = req.params;
  const cacheKey = `ai:league:${leagueId}:power`;
  const cached = await cache.get(cacheKey);
  if (cached) return res.success(cached);

  const season = seasonForLeague(leagueId);
  {
    const standingsData = await footballApi.getStandings(leagueId, season);
    // `standings` is an array of group tables. A normal league has one ([[...]]);
    // tournaments (World Cup, Copa) have many — flatten so ALL teams are ranked,
    // not just the first group.
    const groups = standingsData.response?.[0]?.league?.standings || [];
    const table = groups.flat();

    if (!table.length) {
      return res.success({ league_api_id: parseInt(leagueId), rankings: [] });
    }

    const played = table[0]?.all?.played || 30;
    const maxPts  = Math.max(played * 3 * 0.85, 30);
    const maxRank = table.length;

    function normalise(val, minV, maxV) {
      const span = maxV - minV;
      if (span === 0) return 0.5;
      return Math.max(0, Math.min(1, (val - minV) / span));
    }

    function computeStrength(t, tableLength) {
      const all      = t.all || {};
      const p        = Math.max(all.played || 1, 1);
      const pts      = t.points || 0;
      const gd       = t.goalsDiff || 0;
      const rank     = t.rank || tableLength;
      const goalsFor = (all.goals?.for || 0) / p;
      const goalsCon = (all.goals?.against || 0) / p;
      const formStr  = t.form || '';
      const formPts  = formStr.split('').slice(-5)
                         .reduce((s, c) => s + (c === 'W' ? 3 : c === 'D' ? 1 : 0), 0);
      const rankNorm   = normalise(rank, tableLength, 1);
      const ptsNorm    = normalise(pts, 0, maxPts);
      const gdNorm     = normalise(gd, -60, 60);
      const formNorm   = normalise(formPts, 0, 15);
      const attackNorm = normalise(goalsFor, 0, 3.5);
      const defNorm    = normalise(goalsCon, 3.5, 0);
      const standing = 100 * (rankNorm * 0.5 + ptsNorm * 0.3 + gdNorm * 0.2);
      const form     = 100 * formNorm;
      const attack   = 100 * attackNorm;
      const defence  = 100 * defNorm;
      const overall  = +(0.35 * standing + 0.30 * form + 0.20 * attack + 0.15 * defence).toFixed(1);
      const band = overall >= 75 ? 'Elite' : overall >= 55 ? 'Strong' : overall >= 35 ? 'Average' : 'Weak';
      return {
        overall_strength: overall, band,
        sub_scores: {
          standing: +standing.toFixed(1), form: +form.toFixed(1),
          attack: +attack.toFixed(1), defence: +defence.toFixed(1),
        },
        raw_features: {
          rank, points: pts, goal_diff: gd,
          goals_scored_avg: +goalsFor.toFixed(3), goals_conceded_avg: +goalsCon.toFixed(3),
          form_points: formPts,
        },
      };
    }

    const rankings = table
      .map(t => ({
        team_api_id: t.team?.id,
        team_name:   t.team?.name,
        team_logo:   t.team?.logo,
        rank:        t.rank,
        ...computeStrength(t, maxRank),
      }))
      .sort((a, b) => b.overall_strength - a.overall_strength)
      // Overall position across ALL groups (not the per-group standing rank).
      .map((r, i) => ({ ...r, power_rank: i + 1, rank: i + 1 }));

    const result = { league_api_id: parseInt(leagueId), rankings };
    await cache.set(cacheKey, result, 3600);
    res.success(result);
  }
};

/**
 * GET /api/ai/predict/player/:playerId/fitness
 * Computes Fatigue Index (0-100) and Injury Risk % from season stats.
 * Uses minutes intensity, starter workload, age, and card load as inputs.
 * Cached 1 hour.
 */
const getPlayerFitness = async (req, res) => {
  const { playerId } = req.params;
  const cacheKey = `ai:player:${playerId}:fitness`;
  const cached = await cache.get(cacheKey);
  if (cached) return res.success(cached);

  const season = footballApi.getCurrentSeason();
  const data   = await footballApi.getPlayerById(playerId, season);
  const player = data.response?.[0];

  if (!player) return res.notFound('Player not found.');
  {

    const info  = player.player  || {};
    const stats = player.statistics?.[0] || {};

    const age         = info.age || 25;
    const position    = stats.games?.position || 'Midfielder';
    const appearances = Math.max(stats.games?.appearences || 0, 1);
    const lineups     = stats.games?.lineups  || 0;
    const minutes     = stats.games?.minutes  || 0;
    const yellowCards = stats.cards?.yellow   || 0;
    const redCards    = stats.cards?.red      || 0;

    if (appearances <= 1 && minutes === 0) {
      return res.success({
        player_id: parseInt(playerId), player_name: info.name, age, position,
        season_stats: { appearances: 0, lineups: 0, minutes: 0, yellow_cards: 0, red_cards: 0 },
        fatigue: { score: 0, band: 'No Data', minutes_intensity: 0, starter_workload: 0 },
        injury_risk: { percentage: 0, level: 'No Data', factors: {} },
      });
    }

    const minutesIntensity = Math.min(1, minutes / (appearances * 90));
    const starterWorkload  = Math.min(1, lineups / appearances);
    const ageFatigue       = Math.max(0, Math.min(1, (age - 22) / (38 - 22)));
    const cardLoad         = Math.min(1, (yellowCards * 0.2 + redCards * 0.6) / 3);
    const fatigueScore = +(Math.min(100,
      (0.45 * minutesIntensity + 0.30 * starterWorkload + 0.15 * ageFatigue + 0.10 * cardLoad) * 100
    ).toFixed(1));
    const fatigueBand =
      fatigueScore >= 80 ? 'Exhausted' :
      fatigueScore >= 65 ? 'Tired'     :
      fatigueScore >= 45 ? 'Moderate'  :
      fatigueScore >= 25 ? 'Fresh'     : 'Rested';

    const positionBase = { Goalkeeper: 7, Defender: 14, Midfielder: 12, Attacker: 16 }[position] || 12;
    const ageRisk       = Math.max(0, (age - 30) * 1.8);
    const workloadBonus = Math.max(0, (minutesIntensity - 0.75) * 35);
    const cardRisk      = Math.min(15, yellowCards * 0.8 + redCards * 2.5);
    const injuryPct = +(Math.min(90, Math.max(3,
      positionBase + fatigueScore * 0.38 * 0.40 + ageRisk * 0.30 + workloadBonus * 0.20 + cardRisk * 0.10
    )).toFixed(1));
    const injuryLevel =
      injuryPct >= 60 ? 'Very High' :
      injuryPct >= 40 ? 'High'      :
      injuryPct >= 20 ? 'Moderate'  : 'Low';

    const result = {
      player_id:    parseInt(playerId),
      player_name:  info.name,
      age,
      position,
      methodology:  'rule_based', // not an ML model — heuristic formula based on minutes/age/cards
      season_stats: { appearances, lineups, minutes, yellow_cards: yellowCards, red_cards: redCards },
      fatigue: {
        score:             fatigueScore,
        band:              fatigueBand,
        minutes_intensity: +(minutesIntensity * 100).toFixed(1),
        starter_workload:  +(starterWorkload  * 100).toFixed(1),
      },
      injury_risk: {
        percentage: injuryPct,
        level:      injuryLevel,
        factors: {
          position_base: positionBase,
          fatigue:       +(fatigueScore * 0.38 * 0.40).toFixed(1),
          age:           +ageRisk.toFixed(1),
          workload:      +workloadBonus.toFixed(1),
        },
      },
    };

    await cache.set(cacheKey, result, 3600);
    res.success(result);
  }
};

/**
 * GET /api/ai/predict/team/:teamId/squad-fitness
 * Computes squad load from fixture density (last 14 / 30 days + season total).
 * Cached 1 hour.
 */
const getSquadFitness = async (req, res) => {
  const { teamId } = req.params;
  const cacheKey = `ai:team:${teamId}:fitness`;
  const cached = await cache.get(cacheKey);
  if (cached) return res.success(cached);

  const season  = footballApi.getCurrentSeason();
  const data    = await footballApi.getTeamFixtures(teamId, season);
  const fixtures = data.response || [];

  const now  = Date.now();
  const ms14 = 14 * 86400000;
  const ms30 = 30 * 86400000;

  const played = fixtures.filter(f => ['FT', 'AET', 'PEN'].includes(f.fixture?.status?.short));
  const last14 = played.filter(f => now - new Date(f.fixture.date).getTime() < ms14).length;
  const last30 = played.filter(f => now - new Date(f.fixture.date).getTime() < ms30).length;
  const total  = played.length;

  const score = +(Math.min(100,
    (0.40 * Math.min(1, last14 / 4) + 0.35 * Math.min(1, last30 / 8) + 0.25 * Math.min(1, total / 50)) * 100
  ).toFixed(1));

  const band = score >= 70 ? 'High' : score >= 45 ? 'Moderate' : score >= 20 ? 'Low' : 'Rested';

  const result = {
    team_id: parseInt(teamId),
    season,
    squad_fatigue: { score, band, recent_14d: last14, recent_30d: last30, total_played: total },
  };

  await cache.set(cacheKey, result, 3600);
  res.success(result);
};

/**
 * GET /api/ai/models/metrics
 * Returns evaluation metrics for the thesis report.
 */
const getModelMetrics = async (req, res) => {
  const result = await proxyAI('/models/metrics');
  if (!result.available) {
    return res.status(503).json({ success: false, error: 'AI service unavailable.', detail: result.error });
  }
  res.success(result.data);
};

/**
 * GET /api/ai/performance  (public)
 * Back-tested model performance (accuracy by confidence tier, ROI simulation,
 * calibration). Powers the in-app "AI Performance" transparency page.
 * Cached for 1 hour — the numbers only change when the model is retrained.
 */
const getModelPerformance = async (req, res) => {
  const cacheKey = 'ai:performance:v1';
  const cached = await cache.get(cacheKey);
  if (cached) return res.success(cached);

  const result = await proxyAI('/predict/performance');
  if (!result.available || !result.data) {
    return res.status(503).json({ success: false, error: 'AI service unavailable.', detail: result.error });
  }
  await cache.set(cacheKey, result.data, 3600).catch(() => {});
  res.success(result.data);
};

/**
 * GET /api/ai/picks  (public)
 * Aggregates upcoming AI picks across all 6 supported leagues.
 * Reads from per-league caches (set by /predict/league/:id/upcoming).
 * Falls back to an empty list when caches are cold — cached for 10 min when populated.
 */
const LEAGUE_META = {
  39:  { name: 'Premier League',    country: 'England',       logo: 'https://media.api-sports.io/football/leagues/39.png' },
  140: { name: 'La Liga',           country: 'Spain',         logo: 'https://media.api-sports.io/football/leagues/140.png' },
  78:  { name: 'Bundesliga',        country: 'Germany',       logo: 'https://media.api-sports.io/football/leagues/78.png' },
  135: { name: 'Serie A',           country: 'Italy',         logo: 'https://media.api-sports.io/football/leagues/135.png' },
  61:  { name: 'Ligue 1',           country: 'France',        logo: 'https://media.api-sports.io/football/leagues/61.png' },
  2:   { name: 'Champions League',  country: 'World',         logo: 'https://media.api-sports.io/football/leagues/2.png' },
  3:   { name: 'Europa League',     country: 'World',         logo: 'https://media.api-sports.io/football/leagues/3.png' },
  40:  { name: 'Championship',      country: 'England',       logo: 'https://media.api-sports.io/football/leagues/40.png' },
  88:  { name: 'Eredivisie',        country: 'Netherlands',   logo: 'https://media.api-sports.io/football/leagues/88.png' },
  94:  { name: 'Primeira Liga',     country: 'Portugal',      logo: 'https://media.api-sports.io/football/leagues/94.png' },
  144: { name: 'Belgian Pro League',country: 'Belgium',       logo: 'https://media.api-sports.io/football/leagues/144.png' },
  179: { name: 'Scottish Premiership',country: 'Scotland',    logo: 'https://media.api-sports.io/football/leagues/179.png' },
  203: { name: 'Süper Lig',         country: 'Turkey',        logo: 'https://media.api-sports.io/football/leagues/203.png' },
  197: { name: 'Super League Greece',country: 'Greece',       logo: 'https://media.api-sports.io/football/leagues/197.png' },
  1:   { name: 'World Cup',         country: 'International',  logo: 'https://media.api-sports.io/football/leagues/1.png' },
  9:   { name: 'Copa America',      country: 'South America', logo: 'https://media.api-sports.io/football/leagues/9.png' },
};

const getAggregatedPicks = async (req, res) => {
  const globalCacheKey = 'ai:picks:aggregated:v2';
  const globalCached = await cache.get(globalCacheKey);
  if (globalCached) return res.success(limitPicksForUser(globalCached, req.user));

  // Cold-start warm-up: per-league caches are empty right after a flush /
  // restart, which used to make this endpoint return 0 picks (home screen
  // showed nothing) until someone visited the AI Picks screen. Warm the
  // active-tournament leagues inline via a self-call so home always has picks.
  const wcCached = await cache.get('ai:league:1:upcoming');
  if (!wcCached) {
    const selfPort = process.env.PORT || 5000;
    await Promise.allSettled([1, 9].map((id) =>
      axios.get(`http://127.0.0.1:${selfPort}/api/ai/predict/league/${id}/upcoming`,
        { timeout: 60000 })
    ));
  }

  const allPicks = [];

  await Promise.allSettled(
    Object.keys(LEAGUE_META).map(async (leagueId) => {
      const leagueCacheKey = `ai:league:${leagueId}:upcoming`;
      const leagueData = await cache.get(leagueCacheKey);
      if (!leagueData || !Array.isArray(leagueData.predictions)) return;

      const meta = LEAGUE_META[leagueId] || {};
      for (const p of leagueData.predictions) {
        // Map "Home Win"/"Draw"/"Away Win" → "home"/"draw"/"away" for the Flutter card
        const outcome = (p.predicted_outcome || '').toLowerCase();
        const winner = outcome.includes('away') ? 'away'
                     : outcome.includes('draw') ? 'draw'
                     : 'home';
        // Support both key formats: 'Home Win' (AI service) and 'home' (legacy)
        const probs = p.probabilities || {};
        const homeProb = probs['Home Win'] ?? probs['home_win'] ?? probs.home ?? 0;
        const drawProb = probs['Draw']     ?? probs['draw']                  ?? 0;
        const awayProb = probs['Away Win'] ?? probs['away_win'] ?? probs.away ?? 0;
        allPicks.push({
          fixture:    { id: p.match_id, date: p.match_date },
          teams: {
            home: { id: p.home_team?.id, name: p.home_team?.name, logo: p.home_team?.logo },
            away: { id: p.away_team?.id, name: p.away_team?.name, logo: p.away_team?.logo },
          },
          league:     { id: parseInt(leagueId), ...meta },
          prediction: {
            winner,
            home_prob:  homeProb,
            draw_prob:  drawProb,
            away_prob:  awayProb,
            confidence: p.confidence ?? 0,
          },
        });
      }
    })
  );

  allPicks.sort((a, b) => b.prediction.confidence - a.prediction.confidence);
  const data = { picks: allPicks, total: allPicks.length };

  if (allPicks.length > 0) {
    await cache.set(globalCacheKey, data, 600).catch(() => {});
  }
  // Also clear stale v1 cache on first run
  cache.del('ai:picks:aggregated').catch(() => {});
  res.success(limitPicksForUser(data, req.user));
};

/**
 * GET /api/ai/predictions/accuracy  (public)
 * Returns overall and last-7-day prediction accuracy stats.
 */
const getPredictionAccuracy = async (req, res) => {
  const { getAccuracyStats } = require('../services/predictionLogger');
  const stats = await getAccuracyStats();
  res.success(stats);
};

/**
 * POST /api/ai/train  (admin only)
 * Triggers retraining of AI models.
 */
const triggerTraining = async (req, res) => {
  const result = await proxyAI('/admin/train', 'POST');
  if (!result.available) {
    return res.status(503).json({ success: false, error: 'AI service unavailable.', detail: result.error });
  }
  res.success(result.data);
};

/**
 * GET /api/ai/predict/league/:leagueId/title-race
 * Monte Carlo simulation — 5,000 season completions.
 * Returns title / top-4 / top-6 / relegation probability for each team.
 * Cached 30 minutes.
 */
const getTitleRace = async (req, res) => {
  const { leagueId } = req.params;
  const cacheKey = `ai:league:${leagueId}:title-race`;
  const cached = await cache.get(cacheKey);
  if (cached) return res.success(cached);

  const season = seasonForLeague(leagueId);

  // ── Tournament branch (World Cup / Copa América) ──────────────────────────
  // A league-table sim only covers ONE group — "who wins the World Cup" must
  // simulate ALL teams: remaining group fixtures, qualification, then the
  // knockout rounds, using national-team Elo win probabilities.
  if (NEUTRAL_VENUE_LEAGUES.has(parseInt(leagueId))) {
    const [standingsData, fixturesData] = await Promise.all([
      footballApi.getStandings(leagueId, season),
      footballApi.getMatchesByLeague(leagueId, season),
    ]);
    const groups = standingsData.response?.[0]?.league?.standings || [];
    if (!groups.length) {
      return res.success({ league_api_id: parseInt(leagueId), teams: [], simulations: 0 });
    }

    // Team state from every group table
    const teams = {}; // id -> {id,name,logo,points,gd,group,elo}
    groups.forEach((g, gi) => g.forEach((row) => {
      teams[row.team.id] = {
        id: row.team.id, name: row.team.name, logo: row.team.logo,
        points: row.points || 0, gd: row.goalsDiff || 0, group: gi,
        elo: INTERNATIONAL_ELO[row.team.id] || 1600,
      };
    }));

    // Remaining group-stage fixtures with both teams known
    const remaining = (fixturesData.response || []).filter((f) =>
      ['NS', 'TBD'].includes(f.fixture?.status?.short) &&
      (f.league?.round || '').toLowerCase().includes('group') &&
      teams[f.teams?.home?.id] && teams[f.teams?.away?.id]
    ).map((f) => [f.teams.home.id, f.teams.away.id]);

    const ids = Object.keys(teams).map(Number);
    const eWin = (a, b) => 1 / (1 + 10 ** (-(teams[a].elo - teams[b].elo) / 400));
    const N = 2000;
    const titles = {}, knockout = {};
    ids.forEach((id) => { titles[id] = 0; knockout[id] = 0; });

    for (let s = 0; s < N; s++) {
      // 1. Simulate remaining group matches (draw prob 24%)
      const pts = {}; ids.forEach((id) => { pts[id] = teams[id].points; });
      for (const [h, a] of remaining) {
        const r = Math.random();
        const pH = eWin(h, a) * 0.76;
        if (r < pH) pts[h] += 3;
        else if (r < pH + 0.24) { pts[h] += 1; pts[a] += 1; }
        else pts[a] += 3;
      }
      // 2. Rank each group (points + GD + noise tiebreak)
      const byGroup = groups.map((g, gi) =>
        ids.filter((id) => teams[id].group === gi)
           .sort((x, y) => (pts[y] + teams[y].gd * 0.01 + Math.random() * 0.001) -
                           (pts[x] + teams[x].gd * 0.01 + Math.random() * 0.001)));
      // 3. Qualifiers: top 2 per group + best thirds up to the bracket size
      const target = groups.length >= 12 ? 32 : 2 ** Math.ceil(Math.log2(groups.length * 2));
      let qual = byGroup.flatMap((g) => g.slice(0, 2));
      const thirds = byGroup.map((g) => g[2]).filter(Boolean)
        .sort((x, y) => pts[y] - pts[x]);
      for (const t of thirds) { if (qual.length < target) qual.push(t); }
      qual = qual.slice(0, target);
      qual.forEach((id) => { knockout[id] += 1; });
      // 4. Knockout: shuffled bracket, Elo decides each tie (no draws)
      let roundTeams = qual.sort(() => Math.random() - 0.5);
      while (roundTeams.length > 1) {
        const next = [];
        for (let i = 0; i < roundTeams.length; i += 2) {
          const a = roundTeams[i], b = roundTeams[i + 1];
          next.push(Math.random() < eWin(a, b) ? a : b);
        }
        roundTeams = next;
      }
      titles[roundTeams[0]] += 1;
    }

    const out = ids.map((id) => ({
      team_api_id: id,
      team_name: teams[id].name,
      team_logo: teams[id].logo,
      group: String.fromCharCode(65 + teams[id].group),
      elo: teams[id].elo,
      title_pct: +(titles[id] / N * 100).toFixed(1),
      knockout_pct: +(knockout[id] / N * 100).toFixed(1),
    })).sort((a, b) => b.title_pct - a.title_pct);

    const result = {
      league_api_id: parseInt(leagueId),
      simulations: N,
      mode: 'tournament',
      teams: out,
    };
    await cache.set(cacheKey, result, 1800).catch(() => {});
    return res.success(result);
  }

  {

    const [standingsData, fixturesData] = await Promise.all([
      footballApi.getStandings(leagueId, season),
      footballApi.getMatchesByLeague(leagueId, season),
    ]);

    const table = standingsData.response?.[0]?.league?.standings?.[0] || [];
    if (!table.length) {
      return res.json({ league_api_id: parseInt(leagueId), teams: [], simulations: 0 });
    }

    const allFixtures = fixturesData.response || [];
    const remaining   = allFixtures.filter(f => ['NS', 'TBD'].includes(f.fixture?.status?.short));

    const n = table.length;
    const N = 5000;

    // Quick-lookup by team id
    const teamMap = {};
    table.forEach(t => {
      teamMap[t.team.id] = {
        points:    t.points,
        played:    Math.max(t.all?.played || 1, 1),
        form:      t.form || '',
        goalsDiff: t.goalsDiff || 0,
      };
    });

    // Probability model: PPG + recent form + home advantage
    function matchProbs(homeId, awayId) {
      const h = teamMap[homeId];
      const a = teamMap[awayId];
      if (!h || !a) return { home: 0.45, draw: 0.27, away: 0.28 };
      const formPts = str =>
        str.split('').slice(-5).reduce((s, c) => s + (c === 'W' ? 3 : c === 'D' ? 1 : 0), 0);
      const hStr = 0.55 * (h.points / h.played / 3) + 0.45 * (formPts(h.form) / 15);
      const aStr = 0.55 * (a.points / a.played / 3) + 0.45 * (formPts(a.form) / 15);
      const diff = hStr - aStr;
      let homeP = Math.max(0.15, Math.min(0.75, 0.46 + 0.15 * diff));
      let awayP = Math.max(0.10, Math.min(0.65, 0.27 - 0.15 * diff));
      let drawP = Math.max(0.10, 1 - homeP - awayP);
      const tot = homeP + drawP + awayP;
      return { home: homeP / tot, draw: drawP / tot, away: awayP / tot };
    }

    // Pre-compute fixture probabilities (only fixtures between known teams)
    const fixtureProbs = remaining
      .filter(f => f.teams?.home?.id && f.teams?.away?.id
                && teamMap[f.teams.home.id] && teamMap[f.teams.away.id])
      .map(f => ({
        homeId: f.teams.home.id,
        awayId: f.teams.away.id,
        probs:  matchProbs(f.teams.home.id, f.teams.away.id),
      }));

    const teamIds = table.map(t => t.team.id);
    const counts  = {};
    teamIds.forEach(id => { counts[id] = { title: 0, top4: 0, top6: 0, rel: 0 }; });

    const basePts = {};
    const baseGD  = {};
    table.forEach(t => { basePts[t.team.id] = t.points; baseGD[t.team.id] = t.goalsDiff || 0; });

    // Run Monte Carlo
    for (let sim = 0; sim < N; sim++) {
      const simPts = { ...basePts };
      const simGD  = { ...baseGD };

      for (const { homeId, awayId, probs } of fixtureProbs) {
        const r = Math.random();
        if (r < probs.home) {
          simPts[homeId] += 3; simGD[homeId] += 1; simGD[awayId] -= 1;
        } else if (r < probs.home + probs.draw) {
          simPts[homeId] += 1; simPts[awayId] += 1;
        } else {
          simPts[awayId] += 3; simGD[awayId] += 1; simGD[homeId] -= 1;
        }
      }

      const sorted = teamIds.slice().sort((a, b) =>
        (simPts[b] - simPts[a]) || (simGD[b] - simGD[a])
      );
      sorted.forEach((id, i) => {
        const pos = i + 1;
        if (pos === 1)   counts[id].title++;
        if (pos <= 4)    counts[id].top4++;
        if (pos <= 6)    counts[id].top6++;
        if (pos > n - 3) counts[id].rel++;
      });
    }

    // Remaining games per team
    const teamRem = {};
    fixtureProbs.forEach(({ homeId, awayId }) => {
      teamRem[homeId] = (teamRem[homeId] || 0) + 1;
      teamRem[awayId] = (teamRem[awayId] || 0) + 1;
    });

    const teams = table
      .map(t => {
        const id = t.team.id;
        const c  = counts[id] || {};
        return {
          team_api_id:    id,
          team_name:      t.team.name,
          team_logo:      t.team.logo,
          rank:           t.rank,
          points:         t.points,
          played:         t.all?.played || 0,
          remaining:      teamRem[id] || 0,
          title_pct:      +((c.title / N) * 100).toFixed(1),
          top4_pct:       +((c.top4  / N) * 100).toFixed(1),
          top6_pct:       +((c.top6  / N) * 100).toFixed(1),
          relegation_pct: +((c.rel   / N) * 100).toFixed(1),
        };
      })
      .sort((a, b) => b.title_pct - a.title_pct || b.points - a.points);

    const result = {
      league_api_id:      parseInt(leagueId),
      simulations:        N,
      remaining_fixtures: fixtureProbs.length,
      teams,
    };

    await cache.set(cacheKey, result, 1800);
    res.success(result);
  }
};

// ─── In-Match (Live) Prediction ──────────────────────────────────────────────
/**
 * POST /api/ai/predict/live
 * Accepts real-time match state and returns updated win probabilities.
 *
 * Body:
 *   fixtureId       - Football API fixture ID (used to fetch live stats if not provided)
 *   home_goals      - current home goals
 *   away_goals      - current away goals
 *   elapsed         - minutes elapsed
 *   home_shots      - total home shots
 *   away_shots      - total away shots
 *   home_sot        - home shots on target
 *   away_sot        - away shots on target
 *   home_corners    - home corners
 *   away_corners    - away corners
 *   home_yellow     - home yellow cards
 *   away_yellow     - away yellow cards
 *   home_red        - home red cards
 *   away_red        - away red cards
 *   pre_home_odds   - pre-match bookmaker odds for home (optional, for context)
 *   pre_draw_odds   - pre-match draw odds
 *   pre_away_odds   - pre-match away odds
 */
const predictLiveMatch = async (req, res) => {
  const {
    home_goals   = 0,
    away_goals   = 0,
    elapsed      = 45,
    home_shots   = 0, away_shots   = 0,
    home_sot     = 0, away_sot     = 0,
    home_corners = 0, away_corners = 0,
    home_yellow  = 0, away_yellow  = 0,
    home_red     = 0, away_red     = 0,
    pre_home_odds, pre_draw_odds, pre_away_odds,
  } = req.body;

  let pre_home_prob = 0.45, pre_draw_prob = 0.27, pre_away_prob = 0.28;
  if (pre_home_odds && pre_draw_odds && pre_away_odds) {
    const h = 1 / parseFloat(pre_home_odds);
    const d = 1 / parseFloat(pre_draw_odds);
    const a = 1 / parseFloat(pre_away_odds);
    const total = h + d + a;
    if (total > 0.3) {
      pre_home_prob = parseFloat((h / total).toFixed(4));
      pre_draw_prob = parseFloat((d / total).toFixed(4));
      pre_away_prob = parseFloat((a / total).toFixed(4));
    }
  }

  const elapsedInt    = parseInt(elapsed);
  const homeShotsInt  = parseInt(home_shots);
  const awayShotsInt  = parseInt(away_shots);
  const homeSotInt    = parseInt(home_sot);
  const awaySotInt    = parseInt(away_sot);
  const homeCornersInt = parseInt(home_corners);
  const awayCornersInt = parseInt(away_corners);

  const payload = {
    home_goals:    parseInt(home_goals),
    away_goals:    parseInt(away_goals),
    elapsed:       elapsedInt,
    home_shots:    homeShotsInt,
    away_shots:    awayShotsInt,
    home_sot:      homeSotInt,
    away_sot:      awaySotInt,
    home_corners:  homeCornersInt,
    away_corners:  awayCornersInt,
    home_yellow:   parseInt(home_yellow),
    away_yellow:   parseInt(away_yellow),
    home_red:      parseInt(home_red),
    away_red:      parseInt(away_red),
    pre_home_prob,
    pre_draw_prob,
    pre_away_prob,
    // Momentum defaults (overwritten below when snapshot data is available)
    home_momentum_shots: 0, away_momentum_shots: 0,
    home_momentum_sot:   0, away_momentum_sot:   0,
    home_momentum_corners: 0, away_momentum_corners: 0,
    has_momentum_data: 0,
  };

  // ── 10-minute momentum window ────────────────────────────────────────────────
  // We bucket elapsed time into 10-minute windows. When a new bucket starts,
  // we read the snapshot from the previous bucket to compute how much each
  // stat moved in the last 10 minutes — giving the model a "recent pressure" signal.
  const { fixtureId } = req.body;
  if (fixtureId) {
    const bucket    = Math.floor(elapsedInt / 10);
    const snapKey   = `live_snap:${fixtureId}:${bucket}`;
    const prevKey   = `live_snap:${fixtureId}:${bucket - 1}`;

    // Always persist the latest stats for the current bucket (overwrite on each call)
    cache.set(snapKey, { elapsed: elapsedInt, home_shots: homeShotsInt, away_shots: awayShotsInt, home_sot: homeSotInt, away_sot: awaySotInt, home_corners: homeCornersInt, away_corners: awayCornersInt }, 6000).catch(() => {});

    // Read previous bucket snapshot to compute momentum delta
    const prevSnap = await cache.get(prevKey).catch(() => null);
    if (prevSnap) {
      payload.home_momentum_shots   = Math.max(0, homeShotsInt  - prevSnap.home_shots);
      payload.away_momentum_shots   = Math.max(0, awayShotsInt  - prevSnap.away_shots);
      payload.home_momentum_sot     = Math.max(0, homeSotInt    - prevSnap.home_sot);
      payload.away_momentum_sot     = Math.max(0, awaySotInt    - prevSnap.away_sot);
      payload.home_momentum_corners = Math.max(0, homeCornersInt - prevSnap.home_corners);
      payload.away_momentum_corners = Math.max(0, awayCornersInt - prevSnap.away_corners);
      payload.has_momentum_data     = 1;
    }
  }

  // Use proxyAI so errors flow through the same error path as all other AI calls
  const result = await proxyAI('/predict/live', 'POST', payload);
  if (!result.available) {
    const status = result.error?.includes('503') ? 503 : 503;
    return res.status(status).json({ success: false, error: result.error || 'Live prediction failed.' });
  }
  res.success(result.data);
};

// ── Coach Dashboard Endpoints ─────────────────────────────────────────────────

// Read a team's fixtures from the seeded `matches` table and reshape each row
// into the same API-Football fixture object the coach tools consume. National
// teams play almost no club-season fixtures, so during the off-season / a
// tournament the live API often returns nothing for them — but the World Cup
// 2026 schedule has been pre-seeded into the DB (see scripts/seedWorldCup.js),
// so we surface it here as a fallback/supplement.
async function teamFixturesFromDB(teamId) {
  try {
    const { rows } = await query(
      `SELECT m.api_id      AS fixture_id,
              m.match_date,
              m.status_short,
              m.round,
              m.venue,
              m.home_score, m.away_score,
              ht.api_id AS home_id, ht.name AS home_name, ht.logo_url AS home_logo,
              at.api_id AS away_id, at.name AS away_name, at.logo_url AS away_logo,
              l.api_id AS league_id, l.name AS league_name, l.logo_url AS league_logo
         FROM matches m
         JOIN teams ht ON m.home_team_id = ht.id
         JOIN teams at ON m.away_team_id = at.id
         LEFT JOIN leagues l ON m.league_id = l.id
        WHERE ht.api_id = $1 OR at.api_id = $1
        ORDER BY m.match_date DESC`,
      [teamId]
    );
    return rows.map(r => {
      const ts = Math.floor(new Date(r.match_date).getTime() / 1000);
      return {
        fixture: {
          id:        r.fixture_id,
          date:      new Date(r.match_date).toISOString(),
          timestamp: ts,
          venue:     { name: r.venue },
          status:    { short: r.status_short || 'NS' },
        },
        league: { id: r.league_id, name: r.league_name, logo: r.league_logo, round: r.round },
        teams: {
          home: { id: r.home_id, name: r.home_name, logo: r.home_logo },
          away: { id: r.away_id, name: r.away_name, logo: r.away_logo },
        },
        score: { fulltime: { home: r.home_score, away: r.away_score } },
      };
    });
  } catch {
    return [];
  }
}

// Merge a team's fixtures across the current season AND the 2026 tournament
// season — national teams' World Cup / Copa fixtures live under 2026, which a
// current-season-only query (used by the coach tools) would otherwise miss.
// Falls back to the seeded `matches` table so national teams (e.g. Brazil) and
// off-season demos still render a full dashboard when the live API is empty.
async function teamFixturesAllSeasons(teamId) {
  const seasons = [...new Set([footballApi.getCurrentSeason(), 2026])];
  const results = await Promise.all(seasons.map(s =>
    footballApi.getTeamFixtures(teamId, s).catch(() => ({ response: [] }))));
  const merged = [], seen = new Set();
  for (const r of results) for (const f of (r.response || [])) {
    const id = f.fixture?.id;
    if (id && !seen.has(id)) { seen.add(id); merged.push(f); }
  }
  // Supplement with seeded DB fixtures (WC 2026 etc.) the live API didn't return.
  const dbFixtures = await teamFixturesFromDB(teamId);
  for (const f of dbFixtures) {
    const id = f.fixture?.id;
    if (id && !seen.has(id)) { seen.add(id); merged.push(f); }
  }
  return merged;
}

const getCoachNextMatch = async (req, res) => {
  const teamId = parseInt(req.params.teamId);
  const cacheKey = `ai:coach:next:${teamId}`;
  const cached = await cache.get(cacheKey);
  if (cached) return res.success(cached);

  const season = footballApi.getCurrentSeason();
  const allFixtures = await teamFixturesAllSeasons(teamId);

  const upcoming = allFixtures
    .filter(f => ['NS', 'TBD'].includes(f.fixture?.status?.short))
    .sort((a, b) => a.fixture.timestamp - b.fixture.timestamp)[0];

  if (!upcoming) return res.success({ next_match: null, message: 'No upcoming matches found' });

  const isHome   = upcoming.teams?.home?.id === teamId;
  const opponentId = isHome ? upcoming.teams?.away?.id : upcoming.teams?.home?.id;
  const opponent   = isHome ? upcoming.teams?.away     : upcoming.teams?.home;
  const myTeam     = isHome ? upcoming.teams?.home     : upcoming.teams?.away;

  const [oppFixtures, h2hData] = await Promise.all([
    teamFixturesAllSeasons(opponentId),
    footballApi.getHeadToHead(teamId, opponentId).catch(() => ({ response: [] })),
  ]);

  const oppFinished = oppFixtures
    .filter(f => f.fixture?.status?.short === 'FT')
    .sort((a, b) => b.fixture.timestamp - a.fixture.timestamp).slice(0, 5);

  const myFinished = allFixtures
    .filter(f => f.fixture?.status?.short === 'FT')
    .sort((a, b) => b.fixture.timestamp - a.fixture.timestamp).slice(0, 5);

  function formString(fixtures, tid) {
    return fixtures.map(f => {
      const isH = f.teams?.home?.id === tid;
      const tg  = isH ? f.score.fulltime.home : f.score.fulltime.away;
      const og  = isH ? f.score.fulltime.away : f.score.fulltime.home;
      return tg > og ? 'W' : tg === og ? 'D' : 'L';
    }).join('');
  }
  function avgGoals(fixtures, tid, type) {
    if (!fixtures.length) return 0;
    const vals = fixtures.map(f => {
      const isH = f.teams?.home?.id === tid;
      return type === 'scored'
        ? (isH ? f.score.fulltime.home : f.score.fulltime.away)
        : (isH ? f.score.fulltime.away : f.score.fulltime.home);
    });
    return parseFloat((vals.reduce((a,b) => a+b, 0) / vals.length).toFixed(2));
  }

  const h2hFinished = (h2hData.response || []).filter(f => f.fixture?.status?.short === 'FT').slice(0, 6);
  let h2hWins = 0, h2hDraws = 0, h2hLosses = 0;
  for (const f of h2hFinished) {
    const isH = f.teams?.home?.id === teamId;
    const tg  = isH ? f.score.fulltime.home : f.score.fulltime.away;
    const og  = isH ? f.score.fulltime.away : f.score.fulltime.home;
    if (tg > og) h2hWins++; else if (tg === og) h2hDraws++; else h2hLosses++;
  }

  const oppGoalsScored    = avgGoals(oppFinished, opponentId, 'scored');
  const oppGoalsConceded  = avgGoals(oppFinished, opponentId, 'conceded');
  const oppWins = oppFinished.filter(f => {
    const isH = f.teams?.home?.id === opponentId;
    const tg  = isH ? f.score.fulltime.home : f.score.fulltime.away;
    const og  = isH ? f.score.fulltime.away : f.score.fulltime.home;
    return tg > og;
  }).length;

  const result = {
    next_match: {
      fixture_id: upcoming.fixture?.id,
      date:        upcoming.fixture?.date,
      venue:       isHome ? 'Home' : 'Away',
      round:       upcoming.league?.round,
      league:      { id: upcoming.league?.id, name: upcoming.league?.name, logo: upcoming.league?.logo },
      my_team:     { id: myTeam?.id,   name: myTeam?.name,   logo: myTeam?.logo   },
      opponent:    { id: opponent?.id,  name: opponent?.name,  logo: opponent?.logo  },
    },
    my_form: {
      last5:              formString(myFinished, teamId),
      goals_scored_avg:   avgGoals(myFinished, teamId, 'scored'),
      goals_conceded_avg: avgGoals(myFinished, teamId, 'conceded'),
    },
    opponent_form: {
      last5:              formString(oppFinished, opponentId),
      goals_scored_avg:   oppGoalsScored,
      goals_conceded_avg: oppGoalsConceded,
      weakness: oppGoalsConceded > 1.8 ? 'Leaky defense' : oppGoalsScored < 1.0 ? 'Weak attack' : 'Set pieces vulnerability',
      strength: oppGoalsScored > 1.8 ? 'Clinical attack' : oppWins >= 3 ? 'Consistent results' : 'Defensive solidity',
    },
    h2h: {
      wins: h2hWins, draws: h2hDraws, losses: h2hLosses,
      total: h2hFinished.length,
      recent: h2hFinished.slice(0, 3).map(f => ({
        date:  f.fixture?.date,
        home:  f.teams?.home?.name,
        away:  f.teams?.away?.name,
        score: `${f.score?.fulltime?.home ?? 0}-${f.score?.fulltime?.away ?? 0}`,
      })),
    },
  };

  await cache.set(cacheKey, result, 3600).catch(() => {});
  res.success(result);
};

const getCoachSquadHealth = async (req, res) => {
  const teamId   = parseInt(req.params.teamId);
  const cacheKey = `ai:coach:squad:${teamId}`;
  const cached   = await cache.get(cacheKey);
  if (cached) return res.success(cached);

  const finished     = (await teamFixturesAllSeasons(teamId))
    .filter(f => f.fixture?.status?.short === 'FT')
    .sort((a, b) => b.fixture.timestamp - a.fixture.timestamp).slice(0, 5);

  let wins = 0, draws = 0, losses = 0, gf = 0, ga = 0;
  const formLetters = [];
  for (const f of finished) {
    const isHome = f.teams?.home?.id === teamId;
    const tg = isHome ? f.score.fulltime.home : f.score.fulltime.away;
    const og = isHome ? f.score.fulltime.away : f.score.fulltime.home;
    gf += tg; ga += og;
    if (tg > og) { wins++; formLetters.push('W'); }
    else if (tg === og) { draws++; formLetters.push('D'); }
    else { losses++; formLetters.push('L'); }
  }
  const n = Math.max(finished.length, 1);

  const result = {
    team_id: teamId,
    form: {
      last5:              formLetters.join(''),
      wins, draws, losses,
      goals_scored_avg:   parseFloat((gf / n).toFixed(2)),
      goals_conceded_avg: parseFloat((ga / n).toFixed(2)),
      points:             wins * 3 + draws,
    },
    recent_matches: finished.map(f => ({
      date:  f.fixture?.date,
      home:  f.teams?.home?.name,
      away:  f.teams?.away?.name,
      score: `${f.score?.fulltime?.home ?? 0}-${f.score?.fulltime?.away ?? 0}`,
      venue: f.teams?.home?.id === teamId ? 'Home' : 'Away',
    })),
    fitness_alert: ga / n > 1.8
      ? `Defensive issues — conceding ${parseFloat((ga/n).toFixed(1))} goals/game`
      : gf / n < 1.0
      ? `Attack struggles — scoring ${parseFloat((gf/n).toFixed(1))} goals/game`
      : null,
  };

  await cache.set(cacheKey, result, 1800).catch(() => {});
  res.success(result);
};

const getCoachScouting = async (req, res) => {
  const teamId   = parseInt(req.params.teamId);
  const cacheKey = `ai:coach:scout:${teamId}`;
  const cached   = await cache.get(cacheKey);
  if (cached) return res.success(cached);

  const finished     = (await teamFixturesAllSeasons(teamId))
    .filter(f => f.fixture?.status?.short === 'FT')
    .sort((a, b) => b.fixture.timestamp - a.fixture.timestamp).slice(0, 10);

  if (!finished.length) return res.success({ team_id: teamId, insights: [], message: 'Insufficient data' });

  let gf = 0, ga = 0, homeGf = 0, homeGa = 0, awayGf = 0, awayGa = 0;
  let homeGames = 0, awayGames = 0;
  for (const f of finished) {
    const isHome = f.teams?.home?.id === teamId;
    const tg = isHome ? f.score.fulltime.home : f.score.fulltime.away;
    const og = isHome ? f.score.fulltime.away : f.score.fulltime.home;
    gf += tg; ga += og;
    if (isHome) { homeGf += tg; homeGa += og; homeGames++; }
    else         { awayGf += tg; awayGa += og; awayGames++; }
  }
  const n = finished.length, hn = Math.max(homeGames,1), an = Math.max(awayGames,1);
  const avgScored   = gf / n, avgConceded = ga / n;
  const homeAvg     = homeGf / hn, awayAvg = awayGf / an;

  const insights = [];
  if (avgScored   > 1.8) insights.push({ type: 'strength', label: 'Clinical attack',         detail: `Scores ${avgScored.toFixed(1)} per game` });
  if (avgConceded < 1.0) insights.push({ type: 'strength', label: 'Solid defense',            detail: `Concedes only ${avgConceded.toFixed(1)} per game` });
  if (avgConceded > 1.8) insights.push({ type: 'weakness', label: 'Defensive vulnerability',  detail: `Concedes ${avgConceded.toFixed(1)} per game` });
  if (avgScored   < 1.0) insights.push({ type: 'weakness', label: 'Struggles to score',       detail: `Only ${avgScored.toFixed(1)} goals per game` });
  if (homeAvg > awayAvg + 0.5) insights.push({ type: 'pattern', label: 'Strong at home', detail: `${homeAvg.toFixed(1)} at home vs ${awayAvg.toFixed(1)} away` });
  if (awayAvg > homeAvg + 0.3) insights.push({ type: 'pattern', label: 'Road warriors',  detail: `${awayAvg.toFixed(1)} goals away` });

  const result = {
    team_id:        teamId,
    games_analyzed: n,
    stats: {
      goals_scored_avg:   parseFloat(avgScored.toFixed(2)),
      goals_conceded_avg: parseFloat(avgConceded.toFixed(2)),
      home_goals_avg:     parseFloat(homeAvg.toFixed(2)),
      away_goals_avg:     parseFloat(awayAvg.toFixed(2)),
    },
    insights,
    recent_results: finished.slice(0,5).map(f => ({
      date:  f.fixture?.date,
      home:  f.teams?.home?.name,
      away:  f.teams?.away?.name,
      score: `${f.score?.fulltime?.home ?? 0}-${f.score?.fulltime?.away ?? 0}`,
    })),
  };

  await cache.set(cacheKey, result, 3600).catch(() => {});
  res.success(result);
};

// ─── Admin: Train Live Model ──────────────────────────────────────────────────
const triggerLiveTraining = async (req, res) => {
  const result = await proxyAI('/admin/train-live', 'POST');
  if (!result.available) {
    return res.status(503).json({ success: false, error: 'AI service unavailable.', detail: result.error });
  }
  res.success(result.data);
};

module.exports = {
  getAIStatus,
  predictMatch,
  predictMatchGet,
  predictPlayerRating,
  getTeamStrength,
  predictLeagueUpcoming,
  getLeaguePowerRankings,
  getTitleRace,
  getPlayerFitness,
  getSquadFitness,
  getModelMetrics,
  getModelPerformance,
  triggerTraining,
  triggerLiveTraining,
  getPredictionAccuracy,
  predictLiveMatch,
  getAggregatedPicks,
  getCoachNextMatch,
  getCoachSquadHealth,
  getCoachScouting,
};
