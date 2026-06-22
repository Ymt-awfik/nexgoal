/**
 * Per-Match Player Stats Sync
 * ============================
 * For each team in the top 5 leagues, fetches fixture-by-fixture player
 * performance (minutes, rating, goals, assists, tackles, etc.) from the
 * Football API and stores it in player_match_stats.
 *
 * This powers:
 *   - Real fatigue: cumulative minutes in last 14/30 days
 *   - Real form:    average rating over last 5 appearances
 *   - Rotation risk: days since last appearance
 *   - AI lineup ranking: replaces the formula with real performance data
 *
 * Cost: ~1 API call per completed fixture (paginated by team).
 *       Runs incrementally — skips already-synced fixtures.
 *
 * Usage:
 *   node backend/src/scripts/syncPlayerMatchStats.js
 *   node backend/src/scripts/syncPlayerMatchStats.js --dry-run
 *   node backend/src/scripts/syncPlayerMatchStats.js --season 2025
 *
 * Run from project root.
 */

require('dotenv').config({ path: './backend/.env' });

const axios  = require('axios');
const { Pool } = require('pg');

// ── Config ─────────────────────────────────────────────────────────────────────

const TOP_LEAGUES = [
  { id: 39,  name: 'Premier League' },
  { id: 140, name: 'La Liga'        },
  { id: 78,  name: 'Bundesliga'     },
  { id: 135, name: 'Serie A'        },
  { id: 61,  name: 'Ligue 1'        },
];

const args      = process.argv.slice(2);
const DRY_RUN   = args.includes('--dry-run');
const seasonArg = args.find(a => a.startsWith('--season'));
const SEASON    = seasonArg
  ? parseInt(seasonArg.split('=')[1] || args[args.indexOf('--season') + 1])
  : 2025;

const CALL_DELAY_MS  = 1500;
const MIN_QUOTA_LEFT = 5;

const apiClient = axios.create({
  baseURL: process.env.APIFOOTBALL_BASE_URL || 'https://v3.football.api-sports.io',
  headers: { 'x-apisports-key': process.env.APIFOOTBALL_KEY },
  timeout: 30000,
});

const pool = new Pool({
  host: process.env.DB_HOST, port: process.env.DB_PORT,
  database: process.env.DB_NAME, user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
});

let apiCallsLeft = 9999;

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function apiGet(endpoint, params) {
  await sleep(CALL_DELAY_MS);
  const res  = await apiClient.get(endpoint, { params });
  const remaining = res.headers?.['x-ratelimit-requests-remaining'];
  if (remaining !== undefined) apiCallsLeft = parseInt(remaining) || apiCallsLeft;
  if (res.data.errors && Object.keys(res.data.errors).length > 0)
    throw new Error(JSON.stringify(res.data.errors));
  return res.data.response || [];
}

// ── DB helpers ─────────────────────────────────────────────────────────────────

async function getTeamsInLeague(client, leagueId) {
  const res = await client.query(
    `SELECT t.id AS db_id, t.api_id
     FROM standings s
     JOIN leagues l ON s.league_id = l.id
     JOIN teams t ON s.team_id = t.id
     WHERE l.api_id = $1 AND s.season = $2`,
    [leagueId, SEASON]
  );
  return res.rows;
}

async function getLeagueDbId(client, apiId) {
  const res = await client.query('SELECT id FROM leagues WHERE api_id = $1', [apiId]);
  return res.rows[0]?.id || null;
}

async function getOrCreateMatch(client, fixtureApiId) {
  const res = await client.query('SELECT id FROM matches WHERE api_id = $1', [fixtureApiId]);
  return res.rows[0]?.id || null;
}

async function getOrCreatePlayer(client, p, teamDbId) {
  const position = mapPosition(p.pos);
  const res = await client.query(
    `INSERT INTO players (api_id, name, photo_url, position, nationality, age, team_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     ON CONFLICT (api_id) DO UPDATE SET name=$2, team_id=$7
     RETURNING id`,
    [p.id, p.name, p.photo || null, position, p.nationality || null, p.age || null, teamDbId]
  );
  return res.rows[0].id;
}

async function isFixtureSynced(client, matchDbId, teamDbId) {
  const res = await client.query(
    `SELECT COUNT(*) AS cnt FROM player_match_stats WHERE match_id = $1 AND team_id = $2`,
    [matchDbId, teamDbId]
  );
  return parseInt(res.rows[0].cnt) > 0;
}

async function upsertPlayerMatchStat(client, {
  playerDbId, matchDbId, teamDbId, season, matchDate,
  minutes, rating, goals, assists, shotsTotal, shotsOn,
  passesKey, tackles, dribblesSuccess, yellowCards, redCards,
}) {
  await client.query(
    `INSERT INTO player_match_stats
       (player_id, match_id, team_id, season, match_date,
        minutes, rating, goals, assists, shots_total, shots_on,
        passes_key, tackles, dribbles_success, yellow_cards, red_cards, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,NOW())
     ON CONFLICT (player_id, match_id) DO UPDATE
       SET minutes=$6, rating=$7, goals=$8, assists=$9,
           shots_total=$10, shots_on=$11, passes_key=$12, tackles=$13,
           dribbles_success=$14, yellow_cards=$15, red_cards=$16, updated_at=NOW()`,
    [playerDbId, matchDbId, teamDbId, season, matchDate,
     minutes, rating, goals, assists, shotsTotal, shotsOn,
     passesKey, tackles, dribblesSuccess, yellowCards, redCards]
  );
}

function mapPosition(str) {
  if (!str) return null;
  const s = str.toLowerCase();
  if (s === 'goalkeeper' || s === 'g') return 'GK';
  if (s === 'defender'   || s === 'd') return 'DEF';
  if (s === 'midfielder' || s === 'm') return 'MID';
  if (s === 'attacker'   || s === 'f') return 'FWD';
  return null;
}

// ── Core: sync one team's finished fixtures ────────────────────────────────────

async function syncTeamFixtures(client, team, leagueApiId, leagueDbId) {
  // Fetch all finished fixtures for this team this season
  const fixtures = await apiGet('/fixtures', {
    team: team.api_id, season: SEASON, status: 'FT',
  });

  if (!fixtures.length) return 0;

  let synced = 0;

  for (const fixture of fixtures) {
    if (apiCallsLeft <= MIN_QUOTA_LEFT) break;

    const fixtureApiId = fixture.fixture?.id;
    const matchDate    = fixture.fixture?.date ? new Date(fixture.fixture.date) : null;
    if (!fixtureApiId || !matchDate) continue;

    // Check if match exists in DB
    const matchDbId = await getOrCreateMatch(client, fixtureApiId);
    if (!matchDbId) continue; // match not in our DB — skip

    // Skip if already synced for this team
    const alreadySynced = await isFixtureSynced(client, matchDbId, team.db_id);
    if (alreadySynced) continue;

    if (DRY_RUN) { synced++; continue; }

    // Fetch player stats for this specific fixture (1 API call)
    let playerStats = [];
    try {
      playerStats = await apiGet('/fixtures/players', { fixture: fixtureApiId });
    } catch (e) {
      continue;
    }

    // playerStats = array of { team: {id}, players: [{player, statistics}] }
    const teamEntry = playerStats.find(t => t.team?.id === team.api_id);
    if (!teamEntry?.players?.length) continue;

    for (const entry of teamEntry.players) {
      const p    = entry.player || {};
      const s    = entry.statistics?.[0] || {};

      if (!p.id || !p.name) continue;
      const mins = s.games?.minutes || 0;
      if (mins === 0) continue; // didn't play

      const playerDbId = await getOrCreatePlayer(client, {
        id: p.id, name: p.name, photo: p.photo,
        pos: s.games?.position || null,
        nationality: p.nationality, age: p.age,
      }, team.db_id);

      await upsertPlayerMatchStat(client, {
        playerDbId, matchDbId, teamDbId: team.db_id,
        season: SEASON, matchDate,
        minutes:          mins,
        rating:           parseFloat(s.games?.rating) || null,
        goals:            s.goals?.total    || 0,
        assists:          s.goals?.assists  || 0,
        shotsTotal:       s.shots?.total    || 0,
        shotsOn:          s.shots?.on       || 0,
        passesKey:        s.passes?.key     || 0,
        tackles:          s.tackles?.total  || 0,
        dribblesSuccess:  s.dribbles?.success || 0,
        yellowCards:      s.cards?.yellow   || 0,
        redCards:         s.cards?.red      || 0,
      });
      synced++;
    }
  }

  return synced;
}

// ── Main ───────────────────────────────────────────────────────────────────────

async function main() {
  console.log('=== Per-Match Player Stats Sync ===');
  console.log(`Season: ${SEASON} | Mode: ${DRY_RUN ? 'DRY RUN' : 'LIVE'}`);
  console.log('Syncs fixture-by-fixture player data for real fatigue + form tracking.\n');

  if (!process.env.APIFOOTBALL_KEY) {
    console.error('ERROR: APIFOOTBALL_KEY not set in backend/.env');
    process.exit(1);
  }

  const client = await pool.connect();
  let grandTotal = 0;

  try {
    for (const league of TOP_LEAGUES) {
      if (apiCallsLeft <= MIN_QUOTA_LEFT) {
        console.warn('\nQuota low — run again tomorrow for remaining leagues.');
        break;
      }

      const leagueDbId = await getLeagueDbId(client, league.id);
      if (!leagueDbId) {
        console.log(`\n[${league.name}] — not in DB yet, skipping`);
        continue;
      }

      const teams = await getTeamsInLeague(client, league.id);
      console.log(`\n[${league.name}] — ${teams.length} teams`);

      for (const team of teams) {
        if (apiCallsLeft <= MIN_QUOTA_LEFT) break;
        process.stdout.write(`  → fetching fixtures... `);
        try {
          const count = await syncTeamFixtures(client, team, league.id, leagueDbId);
          console.log(`${count} player-match records  (${apiCallsLeft} calls left)`);
          grandTotal += count;
        } catch (e) {
          console.log(`ERROR: ${e.message}`);
        }
      }
    }

    // Count total rows
    const countRes = await client.query('SELECT COUNT(*) AS cnt FROM player_match_stats');
    console.log(`\n=== Done ===`);
    console.log(`Records synced this run: ${grandTotal}`);
    console.log(`Total player_match_stats in DB: ${countRes.rows[0].cnt}`);
    console.log(`API calls remaining: ${apiCallsLeft}`);
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch(e => { console.error('Fatal:', e.message); process.exit(1); });
