/**
 * DB Migrations — run at server startup.
 * Uses CREATE INDEX IF NOT EXISTS so it is idempotent and safe to run every boot.
 */

const { query } = require('./database');
const logger    = require('../utils/logger');

const INDEXES = [
  // Matches — the most queried table
  'CREATE INDEX IF NOT EXISTS idx_matches_league_status  ON matches(league_id, status_short)',
  'CREATE INDEX IF NOT EXISTS idx_matches_api_id         ON matches(api_id)',
  'CREATE INDEX IF NOT EXISTS idx_matches_date           ON matches(match_date DESC)',
  'CREATE INDEX IF NOT EXISTS idx_matches_home_team      ON matches(home_team_id)',
  'CREATE INDEX IF NOT EXISTS idx_matches_away_team      ON matches(away_team_id)',

  // Teams
  'CREATE INDEX IF NOT EXISTS idx_teams_api_id           ON teams(api_id)',
  'CREATE INDEX IF NOT EXISTS idx_teams_league           ON teams(league_id)',

  // Players
  'CREATE INDEX IF NOT EXISTS idx_players_team           ON players(team_id)',
  'CREATE INDEX IF NOT EXISTS idx_players_api_id         ON players(api_id)',

  // Standings
  'CREATE INDEX IF NOT EXISTS idx_standings_team_league  ON standings(team_id, league_id)',
  'CREATE INDEX IF NOT EXISTS idx_standings_league       ON standings(league_id)',

  // AI predictions log
  'CREATE INDEX IF NOT EXISTS idx_ai_preds_fixture       ON ai_predictions(match_api_id)',
  'CREATE INDEX IF NOT EXISTS idx_ai_preds_created       ON ai_predictions(created_at DESC)',
  'CREATE INDEX IF NOT EXISTS idx_ai_preds_resolved      ON ai_predictions(is_resolved, created_at DESC)',

  // Users
  'CREATE INDEX IF NOT EXISTS idx_users_email            ON users(email)',

  // Favorites
  'CREATE INDEX IF NOT EXISTS idx_favorites_user         ON user_favorites(user_id)',

  // Notifications
  'CREATE INDEX IF NOT EXISTS idx_notifs_user_unread     ON notifications(user_id, is_read)',
];

async function runMigrations() {
  let applied = 0;
  for (const sql of INDEXES) {
    try {
      await query(sql);
      applied++;
    } catch (err) {
      // Table may not exist yet (first boot before seed) — that is fine
      logger.warn(`Migration skipped (${err.message.split('\n')[0]}): ${sql.slice(0, 60)}...`);
    }
  }
  logger.info(`DB migrations: ${applied}/${INDEXES.length} indexes ensured.`);
}

module.exports = { runMigrations };
