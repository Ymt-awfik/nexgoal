/**
 * Pre-cache REAL World Cup 2026 fixtures into the database.
 *
 * This is not fake data — it fetches the actual WC 2026 schedule (real teams,
 * dates, venues) from API-Football in a single call and upserts it, so the app
 * shows rich content during the demo even if the live API is unavailable or
 * rate-limited at showtime. Knockout slots with undecided teams (TBD) are
 * skipped until the bracket is filled.
 *
 * Usage:  node scripts/seedWorldCup.js
 */
require('dotenv').config();
const { query } = require('../src/config/database');
const footballApi = require('../src/services/footballApi');

const LEAGUE_ID = 1;       // World Cup
const SEASON    = 2026;    // FIFA World Cup 2026

(async () => {
  try {
    // 1. Ensure the World Cup league row exists
    await query(
      `INSERT INTO leagues (api_id, name, type, logo_url, season, is_current)
       VALUES ($1, $2, $3, $4, $5, true) ON CONFLICT (api_id) DO NOTHING`,
      [LEAGUE_ID, 'World Cup', 'Cup',
       'https://media.api-sports.io/football/leagues/1.png', SEASON]
    );

    // 2. Fetch the full WC 2026 fixture list (one API call, cached internally)
    const data = await footballApi.getMatchesByLeague(LEAGUE_ID, SEASON);
    const fixtures = data.response || [];
    console.log(`Fetched ${fixtures.length} World Cup 2026 fixtures from API`);

    let synced = 0, skipped = 0;
    for (const match of fixtures) {
      const { fixture, league, teams, goals, score } = match;
      // Skip knockout slots that don't have both teams decided yet
      if (!teams?.home?.id || !teams?.away?.id) { skipped++; continue; }

      for (const side of ['home', 'away']) {
        const t = teams[side];
        await query(
          `INSERT INTO teams (api_id, name, logo_url)
           VALUES ($1, $2, $3)
           ON CONFLICT (api_id) DO UPDATE SET name=$2, logo_url=$3`,
          [t.id, t.name, t.logo]
        );
      }

      const h = await query('SELECT id FROM teams WHERE api_id=$1', [teams.home.id]);
      const a = await query('SELECT id FROM teams WHERE api_id=$1', [teams.away.id]);
      const l = await query('SELECT id FROM leagues WHERE api_id=$1', [league.id]);
      if (!h.rows.length || !a.rows.length) { skipped++; continue; }

      await query(
        `INSERT INTO matches (api_id, league_id, season, round, home_team_id, away_team_id,
           home_score, away_score, home_score_halftime, away_score_halftime,
           status, status_short, elapsed, match_date, venue, referee)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
         ON CONFLICT (api_id) DO UPDATE SET
           round=$4, home_score=$7, away_score=$8,
           status=$11, status_short=$12, elapsed=$13,
           match_date=$14, venue=$15, updated_at=CURRENT_TIMESTAMP`,
        [fixture.id, l.rows[0]?.id ?? null, league.season, league.round,
         h.rows[0].id, a.rows[0].id,
         goals?.home ?? null, goals?.away ?? null,
         score?.halftime?.home ?? null, score?.halftime?.away ?? null,
         fixture.status.long, fixture.status.short, fixture.status.elapsed,
         fixture.date, fixture.venue?.name ?? null, fixture.referee ?? null]
      );
      synced++;
    }

    console.log(`World Cup matches upserted: ${synced} (skipped ${skipped} TBD/incomplete)`);

    // Show the date spread so we know which demo dates are covered
    const span = await query(
      `SELECT match_date::date AS d, COUNT(*) AS n
       FROM matches m JOIN leagues l ON m.league_id=l.id
       WHERE l.api_id=$1 GROUP BY 1 ORDER BY 1`, [LEAGUE_ID]
    );
    console.log('WC match dates now in DB:');
    span.rows.forEach(r => console.log(`  ${r.d.toISOString().split('T')[0]}: ${r.n}`));

    process.exit(0);
  } catch (e) {
    console.error('Seed failed:', e.message);
    process.exit(1);
  }
})();
