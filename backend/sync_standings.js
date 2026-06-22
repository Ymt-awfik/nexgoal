/**
 * One-time script: sync live standings for top 5 leagues into DB.
 * Run: node sync_standings.js
 */
require('dotenv').config();
const { Pool } = require('pg');
const axios   = require('axios');

const pool = new Pool({
  host:     process.env.DB_HOST,
  port:     process.env.DB_PORT,
  database: process.env.DB_NAME,
  user:     process.env.DB_USER,
  password: process.env.DB_PASSWORD,
});

const TOP5   = [39, 140, 78, 135, 61];
const SEASON = 2025;

async function upsertStandings(dbLeagueId, dbTeamId, entry) {
  const sql = `
    INSERT INTO standings (
      league_id, season, team_id, rank, points, goals_diff,
      form, played, win, draw, lose, goals_for, goals_against,
      home_played, home_win, home_draw, home_lose, home_goals_for, home_goals_against,
      away_played, away_win, away_draw, away_lose, away_goals_for, away_goals_against,
      updated_at
    ) VALUES (
      $1,$2,$3,$4,$5,$6,
      $7,$8,$9,$10,$11,$12,$13,
      $14,$15,$16,$17,$18,$19,
      $20,$21,$22,$23,$24,$25,
      NOW()
    )
    ON CONFLICT (league_id, season, team_id) DO UPDATE SET
      rank=EXCLUDED.rank, points=EXCLUDED.points, goals_diff=EXCLUDED.goals_diff,
      form=EXCLUDED.form, played=EXCLUDED.played, win=EXCLUDED.win, draw=EXCLUDED.draw,
      lose=EXCLUDED.lose, goals_for=EXCLUDED.goals_for, goals_against=EXCLUDED.goals_against,
      home_played=EXCLUDED.home_played, home_win=EXCLUDED.home_win, home_draw=EXCLUDED.home_draw,
      home_lose=EXCLUDED.home_lose, home_goals_for=EXCLUDED.home_goals_for,
      home_goals_against=EXCLUDED.home_goals_against,
      away_played=EXCLUDED.away_played, away_win=EXCLUDED.away_win, away_draw=EXCLUDED.away_draw,
      away_lose=EXCLUDED.away_lose, away_goals_for=EXCLUDED.away_goals_for,
      away_goals_against=EXCLUDED.away_goals_against,
      updated_at=NOW()
  `;
  await pool.query(sql, [
    dbLeagueId, SEASON, dbTeamId,
    entry.rank, entry.points, entry.goalsDiff,
    entry.form || '', entry.all?.played || 0,
    entry.all?.win || 0, entry.all?.draw || 0, entry.all?.lose || 0,
    entry.all?.goals?.for || 0, entry.all?.goals?.against || 0,
    entry.home?.played || 0, entry.home?.win || 0, entry.home?.draw || 0,
    entry.home?.lose || 0, entry.home?.goals?.for || 0, entry.home?.goals?.against || 0,
    entry.away?.played || 0, entry.away?.win || 0, entry.away?.draw || 0,
    entry.away?.lose || 0, entry.away?.goals?.for || 0, entry.away?.goals?.against || 0,
  ]);
}

async function main() {
  let total = 0;
  for (const leagueApiId of TOP5) {
    try {
      console.log(`\nSyncing league ${leagueApiId}...`);
      const res = await axios.get('https://v3.football.api-sports.io/standings', {
        params: { league: leagueApiId, season: SEASON },
        headers: { 'x-apisports-key': process.env.APIFOOTBALL_KEY },
        timeout: 15000,
      });

      const errors = res.data?.errors;
      if (errors && Object.keys(errors).length > 0) {
        console.log('  API error:', Object.values(errors).join(', '));
        continue;
      }

      const table = res.data?.response?.[0]?.league?.standings?.[0] || [];
      if (!table.length) { console.log('  No standings returned'); continue; }

      // Get league DB id
      const lr = await pool.query('SELECT id FROM leagues WHERE api_id=$1 LIMIT 1', [leagueApiId]);
      if (!lr.rows.length) { console.log('  League not found in DB'); continue; }
      const dbLeagueId = lr.rows[0].id;

      let count = 0;
      for (const entry of table) {
        const teamApiId = entry.team?.id;
        const tr = await pool.query('SELECT id FROM teams WHERE api_id=$1 LIMIT 1', [teamApiId]);
        if (!tr.rows.length) continue;
        await upsertStandings(dbLeagueId, tr.rows[0].id, entry);
        count++;
        total++;
      }
      console.log(`  Upserted ${count}/${table.length} teams. Remaining API calls: ${res.headers['x-ratelimit-remaining'] || '?'}`);

      await new Promise(r => setTimeout(r, 1200)); // respect rate limit
    } catch (err) {
      console.error(`  Error for ${leagueApiId}:`, err.message);
    }
  }

  const finalCount = await pool.query('SELECT COUNT(*) FROM standings');
  console.log(`\nDONE. Upserted: ${total} rows. Standings table now has: ${finalCount.rows[0].count} rows.`);
  pool.end();
}

main().catch(err => { console.error(err.message); pool.end(); process.exit(1); });
