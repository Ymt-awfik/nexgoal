/**
 * Player Statistics Sync Script
 * ==============================
 * Fetches real player season statistics from the Football API and stores them
 * in the player_statistics table. This gives the AI Player Rater model real
 * training data instead of synthetic data.
 *
 * Strategy:
 *   - Fetches one team's squad at a time (1 API call per team)
 *   - Tracks already-synced teams to avoid re-fetching on re-runs
 *   - Prioritises top 5 leagues (PL, La Liga, Bundesliga, Serie A, Ligue 1)
 *   - Stops when API quota is low (< 5 calls remaining)
 *   - After sync completes, triggers model retraining via AI service
 *
 * Cost: ~100 API calls (5 leagues × 20 teams = 100 calls = one full day's quota)
 *       Run once. Incremental re-runs only call un-synced teams.
 *
 * Usage:
 *   node backend/src/scripts/syncPlayerStats.js
 *   node backend/src/scripts/syncPlayerStats.js --dry-run    (no DB writes)
 *   node backend/src/scripts/syncPlayerStats.js --season 2024
 *
 * Run from project root.
 */

require('dotenv').config({ path: './backend/.env' });

const axios  = require('axios');
const { Pool } = require('pg');

// ── Config ─────────────────────────────────────────────────────────────────────

const TOP_LEAGUES = [
  { id: 39,  name: 'Premier League', country: 'England' },
  { id: 140, name: 'La Liga',        country: 'Spain'   },
  { id: 78,  name: 'Bundesliga',     country: 'Germany' },
  { id: 135, name: 'Serie A',        country: 'Italy'   },
  { id: 61,  name: 'Ligue 1',        country: 'France'  },
];

const args      = process.argv.slice(2);
const DRY_RUN   = args.includes('--dry-run');
const seasonArg = args.find(a => a.startsWith('--season'));
const SEASON    = seasonArg
  ? parseInt(seasonArg.split('=')[1] || args[args.indexOf('--season') + 1])
  : 2025;

const CALL_DELAY_MS  = 1500;   // 1.5s between calls to be safe
const MIN_QUOTA_LEFT = 5;      // stop when fewer than this many calls remain

const apiClient = axios.create({
  baseURL: process.env.APIFOOTBALL_BASE_URL || 'https://v3.football.api-sports.io',
  headers: { 'x-apisports-key': process.env.APIFOOTBALL_KEY },
  timeout: 30000,
});

const pool = new Pool({
  host:     process.env.DB_HOST,
  port:     process.env.DB_PORT,
  database: process.env.DB_NAME,
  user:     process.env.DB_USER,
  password: process.env.DB_PASSWORD,
});

let apiCallsUsed   = 0;
let apiCallsLeft   = 100;

// ── Helpers ────────────────────────────────────────────────────────────────────

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

async function apiGet(endpoint, params) {
  await sleep(CALL_DELAY_MS);
  const res  = await apiClient.get(endpoint, { params });
  const data = res.data;

  // Update quota from response headers
  const remaining = res.headers?.['x-ratelimit-requests-remaining'];
  if (remaining !== undefined) apiCallsLeft = parseInt(remaining) || apiCallsLeft;

  apiCallsUsed++;

  if (data.errors && Object.keys(data.errors).length > 0) {
    throw new Error(`API error: ${JSON.stringify(data.errors)}`);
  }
  return { response: data.response || [], callsLeft: apiCallsLeft };
}

function mapPosition(str) {
  if (!str) return null;
  const s = str.toLowerCase();
  if (s === 'goalkeeper')  return 'GK';
  if (s === 'defender')    return 'DEF';
  if (s === 'midfielder')  return 'MID';
  if (s === 'attacker')    return 'FWD';
  return null;
}

// ── DB helpers ─────────────────────────────────────────────────────────────────

async function upsertLeague(client, apiId, name) {
  const res = await client.query(
    `INSERT INTO leagues (api_id, name)
     VALUES ($1,$2)
     ON CONFLICT (api_id) DO UPDATE SET name=$2
     RETURNING id`,
    [apiId, name],
  );
  return res.rows[0].id;
}

async function upsertTeam(client, apiId, name, logo) {
  const res = await client.query(
    `INSERT INTO teams (api_id, name, logo_url)
     VALUES ($1,$2,$3)
     ON CONFLICT (api_id) DO UPDATE SET name=$2, logo_url=$3
     RETURNING id`,
    [apiId, name, logo],
  );
  return res.rows[0].id;
}

async function upsertPlayer(client, { apiId, name, photo, position, nationality, age, teamDbId }) {
  const res = await client.query(
    `INSERT INTO players (api_id, name, photo_url, position, nationality, age, team_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     ON CONFLICT (api_id) DO UPDATE
       SET name=$2, photo_url=$3, position=$4, nationality=$5, age=$6, team_id=$7
     RETURNING id`,
    [apiId, name, photo, position, nationality, age, teamDbId],
  );
  return res.rows[0].id;
}

async function upsertPlayerStats(client, {
  playerDbId, leagueDbId, teamDbId, season,
  appearances, lineups, minutes,
  goals, assists, yellowCards, redCards,
  rating, shotsTotal, shotsOn,
  passesTotal, passesKey, passesAccuracy,
  tacklesTotal, duelsWon, dribblesAttempts, dribblesSuccess,
}) {
  await client.query(
    `INSERT INTO player_statistics
       (player_id, league_id, team_id, season,
        appearances, lineups, minutes,
        goals, assists, yellow_cards, red_cards,
        rating, shots_total, shots_on,
        passes_total, passes_key, passes_accuracy,
        tackles_total, duels_won, dribbles_attempts, dribbles_success,
        updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,NOW())
     ON CONFLICT (player_id, league_id, season) DO UPDATE
       SET team_id=$3, appearances=$5, lineups=$6, minutes=$7,
           goals=$8, assists=$9, yellow_cards=$10, red_cards=$11,
           rating=$12, shots_total=$13, shots_on=$14,
           passes_total=$15, passes_key=$16, passes_accuracy=$17,
           tackles_total=$18, duels_won=$19, dribbles_attempts=$20, dribbles_success=$21,
           updated_at=NOW()`,
    [
      playerDbId, leagueDbId, teamDbId, season,
      appearances, lineups, minutes,
      goals, assists, yellowCards, redCards,
      rating, shotsTotal, shotsOn,
      passesTotal, passesKey, passesAccuracy,
      tacklesTotal, duelsWon, dribblesAttempts, dribblesSuccess,
    ],
  );
}

async function isTeamSynced(client, teamApiId, season) {
  const res = await client.query(
    `SELECT COUNT(*) AS cnt
     FROM player_statistics ps
     JOIN players p ON ps.player_id = p.id
     JOIN teams t ON p.team_id = t.id
     WHERE t.api_id = $1 AND ps.season = $2`,
    [teamApiId, season],
  );
  return parseInt(res.rows[0].cnt) > 0;
}

// ── Core logic ─────────────────────────────────────────────────────────────────

async function syncTeam(client, teamApiId, teamName, leagueDbId, season) {
  const { response: players, callsLeft } = await apiGet('/players', {
    team:   teamApiId,
    season: season,
  });

  if (players.length === 0) {
    console.log(`       No players returned for ${teamName}`);
    return { synced: 0, callsLeft };
  }

  let synced = 0;
  for (const item of players) {
    const p     = item.player || {};
    const stats = item.statistics?.[0] || {};

    if (!p.id || !p.name) continue;

    const position = mapPosition(stats.games?.position) || mapPosition(p.position);

    const teamDbId = await upsertTeam(client, teamApiId, teamName, stats.team?.logo || null);

    const playerDbId = await upsertPlayer(client, {
      apiId:       p.id,
      name:        p.name,
      photo:       p.photo  || null,
      position,
      nationality: p.nationality || null,
      age:         p.age || null,
      teamDbId,
    });

    const apps = stats.games?.appearences || 0;
    if (apps === 0) continue; // Skip players with no appearances

    await upsertPlayerStats(client, {
      playerDbId,
      leagueDbId,
      teamDbId,
      season,
      appearances:      apps,
      lineups:          stats.games?.lineups        || 0,
      minutes:          stats.games?.minutes        || 0,
      goals:            stats.goals?.total          || 0,
      assists:          stats.goals?.assists        || 0,
      yellowCards:      stats.cards?.yellow         || 0,
      redCards:         stats.cards?.red            || 0,
      rating:           parseFloat(stats.games?.rating) || null,
      shotsTotal:       stats.shots?.total          || 0,
      shotsOn:          stats.shots?.on             || 0,
      passesTotal:      stats.passes?.total         || 0,
      passesKey:        stats.passes?.key           || 0,
      passesAccuracy:   parseFloat(stats.passes?.accuracy) || null,
      tacklesTotal:     stats.tackles?.total        || 0,
      duelsWon:         stats.duels?.won            || 0,
      dribblesAttempts: stats.dribbles?.attempts    || 0,
      dribblesSuccess:  stats.dribbles?.success     || 0,
    });
    synced++;
  }

  return { synced, callsLeft };
}

async function syncLeague(client, league, season) {
  console.log(`\n  [${league.name}] season ${season}`);

  // Get standings to find the teams in this league
  let teams = [];
  try {
    const { response: standingsData } = await apiGet('/standings', { league: league.id, season });
    const table = standingsData[0]?.league?.standings?.[0] || [];
    teams = table.map(row => ({ apiId: row.team?.id, name: row.team?.name })).filter(t => t.apiId);
    console.log(`    ${teams.length} teams found in standings`);
  } catch (e) {
    console.warn(`    Standings failed: ${e.message} — skipping league`);
    return 0;
  }

  if (apiCallsLeft <= MIN_QUOTA_LEFT) {
    console.warn(`    Quota low (${apiCallsLeft} left) — stopping`);
    return 0;
  }

  // Upsert the league row
  const leagueDbId = await upsertLeague(client, league.id, league.name);

  let totalSynced = 0;
  for (const team of teams) {
    if (apiCallsLeft <= MIN_QUOTA_LEFT) {
      console.warn(`    Quota low (${apiCallsLeft} left) — stopping mid-league`);
      break;
    }

    const alreadySynced = await isTeamSynced(client, team.apiId, season);
    if (alreadySynced) {
      process.stdout.write(`    ✓ ${team.name} (cached)\n`);
      continue;
    }

    process.stdout.write(`    → ${team.name}... `);

    if (DRY_RUN) {
      console.log(`[dry-run]`);
      continue;
    }

    try {
      const { synced, callsLeft } = await syncTeam(client, team.apiId, team.name, leagueDbId, season);
      apiCallsLeft = callsLeft;
      console.log(`${synced} players  (${callsLeft} calls left)`);
      totalSynced += synced;
    } catch (e) {
      console.log(`ERROR: ${e.message}`);
    }
  }

  return totalSynced;
}

// ── Main ───────────────────────────────────────────────────────────────────────

async function main() {
  console.log('=== Player Statistics Sync ===');
  console.log(`Season:  ${SEASON}`);
  console.log(`Leagues: ${TOP_LEAGUES.map(l => l.name).join(', ')}`);
  console.log(`Mode:    ${DRY_RUN ? 'DRY RUN' : 'LIVE'}`);
  console.log(`This script uses ~100 API calls. Run once per day max.\n`);

  if (!process.env.APIFOOTBALL_KEY) {
    console.error('ERROR: APIFOOTBALL_KEY not set. Check backend/.env');
    process.exit(1);
  }

  const client = await pool.connect();
  let grandTotal = 0;

  try {
    for (const league of TOP_LEAGUES) {
      if (apiCallsLeft <= MIN_QUOTA_LEFT) {
        console.warn(`\nQuota exhausted — run again tomorrow for remaining leagues.`);
        break;
      }
      const synced = await syncLeague(client, league, SEASON);
      grandTotal += synced;
    }

    console.log(`\n=== Sync complete ===`);
    console.log(`Total player-season records synced: ${grandTotal}`);
    console.log(`API calls used: ${apiCallsUsed}  |  Remaining: ${apiCallsLeft}`);

    if (!DRY_RUN && grandTotal > 0) {
      // Check total player stats in DB
      const countRes = await client.query('SELECT COUNT(*) AS cnt FROM player_statistics');
      const totalRows = parseInt(countRes.rows[0].cnt);
      console.log(`\nTotal player_statistics rows in DB: ${totalRows}`);

      if (totalRows >= 200) {
        console.log('\nEnough real data to retrain the Player Rater model.');
        console.log('Triggering retraining via AI service...');
        try {
          const axio = require('axios');
          await axio.post('http://localhost:8000/admin/train', {}, { timeout: 300000 });
          console.log('Retraining triggered. Check AI service logs for progress.');
        } catch (e) {
          console.log(`Retraining trigger failed (AI service may not be running): ${e.message}`);
          console.log('Run manually: curl -X POST http://localhost:8000/admin/train');
        }
      } else {
        console.log(`\nNeed at least 200 player stats rows to retrain (have ${totalRows}).`);
        console.log('Run this script again tomorrow to sync more teams.');
      }
    }
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch(e => {
  console.error('Fatal error:', e.message);
  process.exit(1);
});
