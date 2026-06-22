/**
 * Single source of truth for the leagues NexGoal supports.
 * Used by route guards, controllers, sync jobs and the prediction logger so the
 * set never drifts between files (previously some files allowed only 9 of these).
 *
 * Domestic + competitions + internationals — all have AI training coverage.
 */
const SUPPORTED_LEAGUE_IDS = new Set([
  39,  // Premier League
  140, // La Liga
  78,  // Bundesliga
  135, // Serie A
  61,  // Ligue 1
  2,   // Champions League
  3,   // Europa League
  40,  // Championship
  88,  // Eredivisie
  94,  // Primeira Liga
  144, // Belgian Pro League
  179, // Scottish Premiership
  203, // Süper Lig
  197, // Super League Greece
  1,   // World Cup
  9,   // Copa America
]);

// The five domestic leagues with full player-stat coverage (used by player sync).
const MAIN_LEAGUE_IDS = [39, 140, 78, 135, 61];

const SUPPORTED_LEAGUE_ID_ARRAY = [...SUPPORTED_LEAGUE_IDS];

module.exports = { SUPPORTED_LEAGUE_IDS, SUPPORTED_LEAGUE_ID_ARRAY, MAIN_LEAGUE_IDS };
