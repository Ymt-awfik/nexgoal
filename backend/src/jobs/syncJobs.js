const cron = require('node-cron');
const footballApi = require('../services/footballApi');
const { query } = require('../config/database');
const { broadcastLiveMatches, broadcastMatchUpdate, sendUserNotification } = require('../socket/socketManager');
const logger = require('../utils/logger');
const { resolveFinishedPredictions } = require('../services/predictionLogger');
const { SUPPORTED_LEAGUE_IDS: SUPPORTED_LEAGUES, SUPPORTED_LEAGUE_ID_ARRAY } = require('../config/leagues');

/**
 * Check remaining API calls before making requests.
 * Reads directly from the footballApi service which tracks it from response headers.
 */
function shouldMakeApiCall(minRequired = 10) {
  const remaining = footballApi.getRemainingCalls();
  return remaining > minRequired;
}

/**
 * Sync live matches and broadcast via WebSocket.
 * Only runs when there are API calls available.
 */
async function syncLiveMatches() {
  if (!shouldMakeApiCall(10)) {
    logger.warn(`Skipping live sync - only ${footballApi.getRemainingCalls()} API calls remaining`);
    return;
  }

  try {
    const apiData = await footballApi.getLiveMatches();
    const liveMatches = (apiData.response || []).filter(m => SUPPORTED_LEAGUES.has(m.league?.id));

    if (liveMatches.length > 0) {
      broadcastLiveMatches(liveMatches);

      for (const match of liveMatches) {
        const fixture = match.fixture;
        const goals = match.goals;

        await query(
          `UPDATE matches SET
            home_score = $1, away_score = $2,
            status = $3, status_short = $4, elapsed = $5,
            updated_at = CURRENT_TIMESTAMP
           WHERE api_id = $6`,
          [goals.home, goals.away, fixture.status.long, fixture.status.short,
           fixture.status.elapsed, fixture.id]
        );

        broadcastMatchUpdate(fixture.id, match);
      }

      logger.info(`Synced ${liveMatches.length} live matches`);
    }
  } catch (error) {
    logger.error('Live match sync failed:', error.message);
  }
}

/**
 * Sync today's matches - runs less frequently to conserve API calls
 */
async function syncTodayMatches() {
  if (!shouldMakeApiCall(10)) {
    logger.warn(`Skipping today sync - only ${footballApi.getRemainingCalls()} API calls remaining`);
    return;
  }

  try {
    const today = new Date().toISOString().split('T')[0];
    const apiData = await footballApi.getMatchesByDate(today);
    const matches = (apiData.response || []).filter(m => SUPPORTED_LEAGUES.has(m.league?.id));

    for (const match of matches) {
      const { fixture, league, teams, goals, score } = match;

      for (const side of ['home', 'away']) {
        const team = teams[side];
        await query(
          `INSERT INTO teams (api_id, name, logo_url)
           VALUES ($1, $2, $3)
           ON CONFLICT (api_id) DO UPDATE SET name=$2, logo_url=$3`,
          [team.id, team.name, team.logo]
        );
      }

      const homeTeam = await query('SELECT id FROM teams WHERE api_id = $1', [teams.home.id]);
      const awayTeam = await query('SELECT id FROM teams WHERE api_id = $1', [teams.away.id]);
      const leagueResult = await query('SELECT id FROM leagues WHERE api_id = $1', [league.id]);

      if (homeTeam.rows.length && awayTeam.rows.length) {
        await query(
          `INSERT INTO matches (api_id, league_id, season, round, home_team_id, away_team_id,
            home_score, away_score, home_score_halftime, away_score_halftime,
            status, status_short, elapsed, match_date, venue, referee)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
           ON CONFLICT (api_id) DO UPDATE SET
            home_score=$7, away_score=$8, home_score_halftime=$9, away_score_halftime=$10,
            status=$11, status_short=$12, elapsed=$13, updated_at=CURRENT_TIMESTAMP`,
          [fixture.id, leagueResult.rows[0]?.id, league.season, league.round,
           homeTeam.rows[0].id, awayTeam.rows[0].id,
           goals.home, goals.away, score.halftime?.home, score.halftime?.away,
           fixture.status.long, fixture.status.short, fixture.status.elapsed,
           fixture.date, fixture.venue?.name, fixture.referee]
        );
      }
    }

    logger.info(`Synced ${matches.length} matches for ${today}`);
  } catch (error) {
    logger.error('Today matches sync failed:', error.message);
  }
}

/**
 * Check for goal events and send notifications
 */
async function checkAndNotifyGoals() {
  if (!shouldMakeApiCall(10)) return;

  try {
    const apiData = await footballApi.getLiveMatches();
    const liveMatches = (apiData.response || []).filter(m => SUPPORTED_LEAGUES.has(m.league?.id));

    for (const match of liveMatches) {
      const fixture = match.fixture;
      const homeTeamApiId = match.teams.home.id;
      const awayTeamApiId = match.teams.away.id;

      const favUsers = await query(
        `SELECT DISTINCT uf.user_id, np.goals as wants_goals
         FROM user_favorites uf
         JOIN teams t ON uf.team_id = t.id
         JOIN notification_preferences np ON uf.user_id = np.user_id
         WHERE t.api_id IN ($1, $2) AND uf.favorite_type = 'team' AND np.goals = true`,
        [homeTeamApiId, awayTeamApiId]
      );

      const title = `${match.teams.home.name} ${match.goals.home} - ${match.goals.away} ${match.teams.away.name}`;
      const message = `${fixture.status.elapsed}' - Match in progress`;

      for (const fav of favUsers.rows) {
        // Persist to DB so users see it even when offline
        query(
          `INSERT INTO notifications (user_id, title, message, type, match_id)
           SELECT $1, $2, $3, 'live_update',
                  (SELECT id FROM matches WHERE api_id = $4 LIMIT 1)
           WHERE NOT EXISTS (
             SELECT 1 FROM notifications
             WHERE user_id = $1 AND type = 'live_update'
               AND match_id = (SELECT id FROM matches WHERE api_id = $4 LIMIT 1)
               AND created_at > NOW() - INTERVAL '5 minutes'
           )`,
          [fav.user_id, title, message, fixture.id]
        ).catch(() => {});

        // Also push live via socket for connected clients
        sendUserNotification(fav.user_id, {
          type: 'live_update',
          title,
          message,
          matchId: fixture.id,
        });
      }
    }
  } catch (error) {
    logger.error('Goal notification check failed:', error.message);
  }
}

/**
 * Sync top scorers and assists for all supported leagues once per day.
 * This keeps player data fresh for the Player Rater and Manager Dashboard
 * without burning the API budget — top-scorers calls return full player
 * stats in a single request per league.
 */
async function syncPlayerStats() {
  if (!shouldMakeApiCall(15)) {
    logger.warn('Skipping player stats sync — too few API calls remaining');
    return;
  }

  const LEAGUES = [39, 140, 78, 135, 61];   // 5 main leagues (skip UCL/UEL — no player stats)
  const season  = footballApi.getCurrentSeason();
  let synced    = 0;

  for (const leagueId of LEAGUES) {
    if (!shouldMakeApiCall(5)) break;          // stop if budget is getting tight

    try {
      const data = await footballApi.getTopScorers(leagueId, season);
      const players = (data.response || []).slice(0, 20);  // top 20 per league

      for (const entry of players) {
        const pl   = entry.player;
        const stat = entry.statistics?.[0];
        if (!pl || !stat) continue;

        const teamApiId = stat.team?.id;
        if (!teamApiId) continue;

        // Ensure team exists
        await query(
          `INSERT INTO teams (api_id, name, logo_url) VALUES ($1,$2,$3)
           ON CONFLICT (api_id) DO UPDATE SET name=$2, logo_url=$3`,
          [stat.team.id, stat.team.name, stat.team.logo]
        ).catch(() => {});

        const teamRow = await query('SELECT id FROM teams WHERE api_id=$1', [teamApiId]);
        if (!teamRow.rows.length) continue;
        const teamId = teamRow.rows[0].id;

        // Upsert player with fresh season stats
        await query(
          `INSERT INTO players
             (api_id, name, position, nationality, age, team_id,
              goals, assists, appearances, minutes, rating,
              yellow_cards, red_cards, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,NOW())
           ON CONFLICT (api_id) DO UPDATE SET
             name=$2, position=$3, nationality=$4, age=$5, team_id=$6,
             goals=$7, assists=$8, appearances=$9, minutes=$10,
             rating=$11, yellow_cards=$12, red_cards=$13, updated_at=NOW()`,
          [
            pl.id, pl.name,
            stat.games?.position  || null,
            pl.nationality        || null,
            pl.age                || null,
            teamId,
            stat.goals?.total     || 0,
            stat.goals?.assists   || 0,
            stat.games?.appearences || 0,
            stat.games?.minutes   || 0,
            stat.games?.rating    ? parseFloat(stat.games.rating) : null,
            stat.cards?.yellow    || 0,
            stat.cards?.red       || 0,
          ]
        );
        synced++;
      }
    } catch (err) {
      logger.warn(`Player stats sync failed for league ${leagueId}: ${err.message}`);
    }
  }

  if (synced > 0) {
    logger.info(`Synced stats for ${synced} players`);
  }
}

/**
 * Sync standings for all supported leagues into the DB.
 * This populates the standings table so the Python AI service and web
 * frontend team-strength page have real data instead of defaults.
 * Runs once per day — standings don't change that often.
 */
async function syncStandings() {
  if (!shouldMakeApiCall(20)) {
    logger.warn('Skipping standings sync — too few API calls remaining');
    return;
  }

  const LEAGUE_IDS = SUPPORTED_LEAGUE_ID_ARRAY;
  const season = footballApi.getCurrentSeason();
  let synced = 0;

  for (const leagueId of LEAGUE_IDS) {
    if (!shouldMakeApiCall(5)) break;

    try {
      const data = await footballApi.getStandings(leagueId, season);
      const standingsArr = data.response?.[0]?.league?.standings?.[0] || [];
      if (!standingsArr.length) continue;

      // Resolve league internal DB id
      const leagueRow = await query('SELECT id FROM leagues WHERE api_id = $1 LIMIT 1', [leagueId]);
      if (!leagueRow.rows.length) continue;
      const dbLeagueId = leagueRow.rows[0].id;

      for (const entry of standingsArr) {
        const teamApiId = entry.team?.id;
        if (!teamApiId) continue;

        // Ensure team exists in DB
        await query(
          `INSERT INTO teams (api_id, name, logo_url)
           VALUES ($1, $2, $3)
           ON CONFLICT (api_id) DO UPDATE SET name=$2, logo_url=$3`,
          [teamApiId, entry.team.name, entry.team.logo]
        ).catch(() => {});

        const teamRow = await query('SELECT id FROM teams WHERE api_id = $1', [teamApiId]);
        if (!teamRow.rows.length) continue;
        const dbTeamId = teamRow.rows[0].id;

        const all = entry.all || {};
        const goals = all.goals || {};

        await query(
          `INSERT INTO standings
             (team_id, league_id, season, rank, points, goals_diff,
              played, win, draw, lose, goals_for, goals_against, form, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,NOW())
           ON CONFLICT (team_id, league_id, season)
           DO UPDATE SET
             rank=$4, points=$5, goals_diff=$6,
             played=$7, win=$8, draw=$9, lose=$10,
             goals_for=$11, goals_against=$12, form=$13, updated_at=NOW()`,
          [
            dbTeamId, dbLeagueId, season,
            entry.rank       || 0,
            entry.points     || 0,
            entry.goalsDiff  || 0,
            all.played       || 0,
            all.win          || 0,
            all.draw         || 0,
            all.lose         || 0,
            goals.for        || 0,
            goals.against    || 0,
            entry.form       || '',
          ]
        );
        synced++;
      }

      logger.info(`Synced standings for league ${leagueId}: ${standingsArr.length} teams`);
    } catch (err) {
      logger.warn(`Standings sync failed for league ${leagueId}: ${err.message}`);
    }
  }

  logger.info(`Standings sync complete — ${synced} rows upserted`);
}

/**
 * Start all cron jobs with conservative intervals
 */
function startCronJobs() {
  // Sync live matches every 5 minutes
  cron.schedule('*/5 * * * *', syncLiveMatches);

  // Sync today's matches every 30 minutes
  cron.schedule('*/30 * * * *', syncTodayMatches);

  // Check for goals every 5 minutes
  cron.schedule('*/5 * * * *', checkAndNotifyGoals);

  // Resolve finished AI predictions every 30 minutes
  cron.schedule('*/30 * * * *', () => {
    resolveFinishedPredictions().catch(() => {});
  });

  // Sync top player stats once per day at 4:00 AM (low-traffic, budget-safe)
  cron.schedule('0 4 * * *', () => {
    syncPlayerStats().catch(() => {});
  });

  // Sync standings once per day at 5:00 AM — populates DB for AI team-strength endpoint
  cron.schedule('0 5 * * *', () => {
    syncStandings().catch(() => {});
  });

  logger.info('Cron jobs started (conservative mode - free plan)');
}

module.exports = { startCronJobs, syncLiveMatches, syncTodayMatches, syncStandings, SUPPORTED_LEAGUES };
