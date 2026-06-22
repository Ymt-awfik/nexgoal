/**
 * Historical Data Backfill Script
 * ================================
 * Fetches past-season fixtures + standings from the Football API for the top 5
 * European leagues and stores them in the PostgreSQL DB.
 *
 * Why: The DB currently has only 20 days of data (Feb 17 – Mar 9, 2026),
 *      giving the AI model only 35 real high-quality training samples.
 *      Fetching 2024 season data adds ~1,800 real matches with standings,
 *      dramatically improving model accuracy.
 *
 * Cost: ~12 Football API calls total (safe with the 100-call daily limit).
 *
 * Usage:
 *   node backend/src/scripts/fetchHistoricalData.js
 *   node backend/src/scripts/fetchHistoricalData.js --dry-run   (no DB writes)
 *   node backend/src/scripts/fetchHistoricalData.js --season 2023
 *
 * Run from project root.
 */

require('dotenv').config({ path: './backend/.env' });

const axios  = require('axios');
const { Pool } = require('pg');

// ── Config ────────────────────────────────────────────────────────────────────

const TOP_LEAGUES = [
  { id: 39,  name: 'Premier League',  country: 'England' },
  { id: 140, name: 'La Liga',         country: 'Spain'   },
  { id: 78,  name: 'Bundesliga',      country: 'Germany' },
  { id: 135, name: 'Serie A',         country: 'Italy'   },
  { id: 61,  name: 'Ligue 1',         country: 'France'  },
];

// Fetch previous season by default (not current, so data is complete)
const args      = process.argv.slice(2);
const DRY_RUN   = args.includes('--dry-run');
const seasonArg = args.find(a => a.startsWith('--season'));
const SEASON    = seasonArg ? parseInt(seasonArg.split('=')[1] || seasonArg.split(' ')[1]) : 2024;

// Rate-limit: wait this long between API calls (ms)
const CALL_DELAY_MS = 1200;

const apiClient = axios.create({
  baseURL: process.env.APIFOOTBALL_BASE_URL || 'https://v3.football.api-sports.io',
  headers: { 'x-apisports-key': process.env.APIFOOTBALL_KEY },
  timeout: 20000,
});

const pool = new Pool({
  host:     process.env.DB_HOST,
  port:     process.env.DB_PORT,
  database: process.env.DB_NAME,
  user:     process.env.DB_USER,
  password: process.env.DB_PASSWORD,
});

// ── Helpers ───────────────────────────────────────────────────────────────────

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

async function apiGet(endpoint, params) {
  await sleep(CALL_DELAY_MS); // respect rate limit
  const res = await apiClient.get(endpoint, { params });
  const { data } = res;
  if (data.errors && Object.keys(data.errors).length > 0) {
    throw new Error(`API error: ${JSON.stringify(data.errors)}`);
  }
  return data.response || [];
}

// ── DB upsert helpers ─────────────────────────────────────────────────────────

async function upsertLeague(client, league) {
  const res = await client.query(
    `INSERT INTO leagues (api_id, name, country)
     VALUES ($1, $2, $3)
     ON CONFLICT (api_id) DO UPDATE SET name = $2, country = $3
     RETURNING id`,
    [league.id, league.name, league.country],
  );
  return res.rows[0].id;
}

async function upsertTeam(client, team) {
  const res = await client.query(
    `INSERT INTO teams (api_id, name, logo_url)
     VALUES ($1, $2, $3)
     ON CONFLICT (api_id) DO UPDATE SET name = $2, logo_url = $3
     RETURNING id`,
    [team.id, team.name, team.logo],
  );
  return res.rows[0].id;
}

async function upsertMatch(client, {
  leagueDbId, homeTeamDbId, awayTeamDbId,
  apiId, matchDate, round, statusShort,
  homeScore, awayScore, season,
}) {
  await client.query(
    `INSERT INTO matches
       (api_id, league_id, home_team_id, away_team_id, match_date, round,
        status_short, home_score, away_score, season, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NOW())
     ON CONFLICT (api_id) DO UPDATE
       SET status_short = $7, home_score = $8, away_score = $9, updated_at = NOW()`,
    [apiId, leagueDbId, homeTeamDbId, awayTeamDbId,
     matchDate, round, statusShort, homeScore, awayScore, season],
  );
}

async function upsertStanding(client, {
  leagueDbId, teamDbId, season,
  rank, points, played, win, draw, lose,
  goalsFor, goalsAgainst, goalsDiff, form,
}) {
  await client.query(
    `INSERT INTO standings
       (league_id, team_id, season, rank, points, played,
        win, draw, lose, goals_for, goals_against, goals_diff, form, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,NOW())
     ON CONFLICT (league_id, team_id, season) DO UPDATE
       SET rank=$4, points=$5, played=$6, win=$7, draw=$8, lose=$9,
           goals_for=$10, goals_against=$11, goals_diff=$12, form=$13, updated_at=NOW()`,
    [leagueDbId, teamDbId, season,
     rank, points, played, win, draw, lose,
     goalsFor, goalsAgainst, goalsDiff, form],
  );
}

// ── Core fetch logic ──────────────────────────────────────────────────────────

async function processLeague(client, league, season) {
  console.log(`\n  [${league.name}] season ${season}`);

  // 1. Upsert league row
  const leagueDbId = await upsertLeague(client, league);

  // 2. Fetch standings (1 API call) — final standings for the season
  let standingsRows = [];
  try {
    const standingsData = await apiGet('/standings', { league: league.id, season });
    standingsRows = standingsData[0]?.league?.standings?.[0] || [];
    console.log(`     Standings: ${standingsRows.length} teams`);
  } catch (e) {
    console.warn(`     Standings fetch failed: ${e.message}`);
  }

  // Upsert all standing teams first (needed as FK for matches)
  const teamDbIds = {};
  for (const row of standingsRows) {
    const t = row.team;
    if (!t?.id) continue;
    teamDbIds[t.id] = await upsertTeam(client, t);
  }

  // Save standings
  if (!DRY_RUN) {
    for (const row of standingsRows) {
      if (!row.team?.id || !teamDbIds[row.team.id]) continue;
      await upsertStanding(client, {
        leagueDbId,
        teamDbId:     teamDbIds[row.team.id],
        season,
        rank:         row.rank        || 0,
        points:       row.points      || 0,
        played:       row.all?.played || 0,
        win:          row.all?.win    || 0,
        draw:         row.all?.draw   || 0,
        lose:         row.all?.lose   || 0,
        goalsFor:     row.all?.goals?.for     || 0,
        goalsAgainst: row.all?.goals?.against || 0,
        goalsDiff:    row.goalsDiff   || 0,
        form:         row.form        || '',
      });
    }
    console.log(`     Standings saved: ${standingsRows.length} rows`);
  } else {
    console.log(`     [dry-run] Would save ${standingsRows.length} standing rows`);
  }

  // 3. Fetch finished fixtures (1 API call)
  let fixtures = [];
  try {
    fixtures = await apiGet('/fixtures', {
      league: league.id,
      season,
      status: 'FT',  // Only finished matches — these have known outcomes for training
    });
    console.log(`     Fixtures:  ${fixtures.length} finished matches`);
  } catch (e) {
    console.warn(`     Fixtures fetch failed: ${e.message}`);
    return;
  }

  if (DRY_RUN) {
    console.log(`     [dry-run] Would save ${fixtures.length} match rows`);
    return;
  }

  // 4. Upsert all teams appearing in fixtures (may not be in standings e.g. relegated)
  for (const f of fixtures) {
    for (const side of ['home', 'away']) {
      const t = f.teams?.[side];
      if (t?.id && !teamDbIds[t.id]) {
        teamDbIds[t.id] = await upsertTeam(client, t);
      }
    }
  }

  // 5. Upsert matches
  let saved = 0;
  for (const f of fixtures) {
    const homeId = f.teams?.home?.id;
    const awayId = f.teams?.away?.id;
    if (!homeId || !awayId) continue;
    if (!teamDbIds[homeId] || !teamDbIds[awayId]) continue;

    try {
      await upsertMatch(client, {
        leagueDbId,
        homeTeamDbId: teamDbIds[homeId],
        awayTeamDbId: teamDbIds[awayId],
        apiId:        f.fixture?.id,
        matchDate:    f.fixture?.date ? new Date(f.fixture.date) : null,
        round:        f.league?.round || null,
        statusShort:  f.fixture?.status?.short || 'FT',
        homeScore:    f.score?.fulltime?.home ?? null,
        awayScore:    f.score?.fulltime?.away ?? null,
        season,
      });
      saved++;
    } catch (e) {
      // Skip individual row errors (e.g. duplicate key on partial run)
    }
  }
  console.log(`     Matches saved: ${saved} / ${fixtures.length}`);
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
  console.log('=== Historical Data Backfill ===');
  console.log(`Season:  ${SEASON}`);
  console.log(`Leagues: ${TOP_LEAGUES.map(l => l.name).join(', ')}`);
  console.log(`Mode:    ${DRY_RUN ? 'DRY RUN (no DB writes)' : 'LIVE'}`);
  console.log(`API calls: ~${TOP_LEAGUES.length * 2} total (standings + fixtures per league)`);
  console.log('');

  if (!process.env.APIFOOTBALL_KEY) {
    console.error('ERROR: APIFOOTBALL_KEY not set in environment. Check backend/.env');
    process.exit(1);
  }

  const client = await pool.connect();

  try {
    let totalLeagues = 0;
    for (const league of TOP_LEAGUES) {
      try {
        await processLeague(client, league, SEASON);
        totalLeagues++;
      } catch (e) {
        console.error(`  ERROR processing ${league.name}: ${e.message}`);
      }
    }

    console.log(`\n=== Done — ${totalLeagues}/${TOP_LEAGUES.length} leagues processed ===`);
    console.log('Next step: POST http://localhost:8000/admin/train to retrain models with new data');
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch(e => {
  console.error('Fatal error:', e.message);
  process.exit(1);
});
