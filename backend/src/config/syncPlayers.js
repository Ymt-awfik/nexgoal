/**
 * Player Sync Script
 * Pulls squad data for all teams in the tracked leagues and populates the players table.
 * Run once manually: node src/config/syncPlayers.js
 * Uses season 2024 (free-plan compatible).
 */

require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });

const footballApi = require('../services/footballApi');
const { pool, query } = require('./database');
const logger = require('../utils/logger');

const TRACKED_LEAGUE_IDS = [39, 140, 135, 78, 61]; // PL, LaLiga, SerieA, Bundesliga, Ligue1
const SEASON = 2024;

async function syncPlayersForLeague(leagueApiId) {
  logger.info(`Syncing players for league ${leagueApiId} season ${SEASON}`);

  // Get teams in this league
  const teamsData = await footballApi.getTeamsByLeague(leagueApiId, SEASON);
  const teams = teamsData.response || [];

  if (teams.length === 0) {
    logger.warn(`No teams found for league ${leagueApiId}`);
    return 0;
  }

  let totalPlayers = 0;

  for (const teamObj of teams) {
    const team = teamObj.team;

    // Ensure team exists in DB
    await query(
      `INSERT INTO teams (api_id, name, code, logo_url, venue_name, venue_city, venue_capacity, founded)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (api_id) DO UPDATE SET
         name=$2, code=$3, logo_url=$4, updated_at=CURRENT_TIMESTAMP`,
      [team.id, team.name, team.code, team.logo,
       teamObj.venue?.name, teamObj.venue?.city, teamObj.venue?.capacity, team.founded]
    );

    const teamRow = await query('SELECT id FROM teams WHERE api_id = $1', [team.id]);
    if (!teamRow.rows.length) continue;
    const teamId = teamRow.rows[0].id;

    // Get players for this team
    const playersData = await footballApi.getPlayersByTeam(team.id, SEASON);
    const players = playersData.response || [];

    for (const item of players) {
      const p = item.player;
      const stats = item.statistics?.[0] || {};

      try {
        // Upsert player
        const playerResult = await query(
          `INSERT INTO players (api_id, name, first_name, last_name, age, nationality,
                                height, weight, photo_url, team_id, position, number)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
           ON CONFLICT (api_id) DO UPDATE SET
             name=$2, age=$5, photo_url=$9, team_id=$10, position=$11, number=$12,
             updated_at=CURRENT_TIMESTAMP
           RETURNING id`,
          [p.id, p.name, p.firstname, p.lastname, p.age, p.nationality,
           p.height, p.weight, p.photo, teamId,
           stats.games?.position, stats.games?.number]
        );

        const playerId = playerResult.rows[0]?.id;
        if (!playerId) continue;

        // Upsert player_statistics
        if (stats.league?.id && stats.games?.appearences > 0) {
          const leagueRow = await query('SELECT id FROM leagues WHERE api_id = $1', [stats.league.id]);
          const leagueId  = leagueRow.rows[0]?.id;

          if (leagueId) {
            await query(
              `INSERT INTO player_statistics
                (player_id, league_id, team_id, season,
                 appearances, lineups, minutes,
                 goals, assists, yellow_cards, red_cards, rating,
                 shots_total, shots_on,
                 passes_total, passes_key, passes_accuracy,
                 tackles_total, duels_won,
                 dribbles_attempts, dribbles_success)
               VALUES ($1,$2,$3,$4, $5,$6,$7, $8,$9,$10,$11,$12, $13,$14, $15,$16,$17, $18,$19, $20,$21)
               ON CONFLICT (player_id, league_id, season) DO UPDATE SET
                 appearances=$5, lineups=$6, minutes=$7,
                 goals=$8, assists=$9, yellow_cards=$10, red_cards=$11, rating=$12,
                 shots_total=$13, shots_on=$14,
                 passes_total=$15, passes_key=$16, passes_accuracy=$17,
                 tackles_total=$18, duels_won=$19,
                 dribbles_attempts=$20, dribbles_success=$21,
                 updated_at=CURRENT_TIMESTAMP`,
              [playerId, leagueId, teamId, SEASON,
               stats.games?.appearences || 0, stats.games?.lineups || 0, stats.games?.minutes || 0,
               stats.goals?.total || 0, stats.goals?.assists || 0,
               stats.cards?.yellow || 0, stats.cards?.red || 0,
               stats.games?.rating ? parseFloat(stats.games.rating) : null,
               stats.shots?.total || 0, stats.shots?.on || 0,
               stats.passes?.total || 0, stats.passes?.key || 0,
               stats.passes?.accuracy ? parseFloat(stats.passes.accuracy) : null,
               stats.tackles?.total || 0, stats.duels?.won || 0,
               stats.dribbles?.attempts || 0, stats.dribbles?.success || 0]
            );
          }
        }

        totalPlayers++;
      } catch (err) {
        // Skip individual player errors (e.g. duplicate key from different leagues)
      }
    }

    logger.info(`  Team ${team.name}: synced ${players.length} players`);

    // Small delay to respect API rate limits
    await new Promise(resolve => setTimeout(resolve, 200));
  }

  return totalPlayers;
}

async function syncAllPlayers() {
  logger.info('Starting player sync...');
  let total = 0;

  for (const leagueId of TRACKED_LEAGUE_IDS) {
    try {
      const count = await syncPlayersForLeague(leagueId);
      total += count;
      logger.info(`League ${leagueId}: ${count} players synced`);
    } catch (err) {
      logger.error(`Failed to sync league ${leagueId}: ${err.message}`);
    }

    // Pause between leagues
    await new Promise(resolve => setTimeout(resolve, 500));
  }

  logger.info(`Player sync complete. Total: ${total} players`);
  await pool.end();
}

syncAllPlayers().catch(err => {
  console.error('Sync failed:', err);
  pool.end();
  process.exit(1);
});
