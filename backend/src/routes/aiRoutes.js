const express = require('express');
const {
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
} = require('../controllers/aiController');

const { authenticate, requireAdmin, requireFeature, optionalAuth } = require('../middleware/auth');
const { SUPPORTED_LEAGUE_IDS } = require('../config/leagues');
const asyncHandler = require('../utils/asyncHandler');

const router = express.Router();

/**
 * The 7 leagues for which AI predictions are supported.
 * Predictions for any other league ID are rejected at the route level
 * so the controller never has to know about this constraint.
 */

/**
 * Middleware: reject requests for unsupported leagues.
 * Reads leagueId from req.params.leagueId.
 */
const requireSupportedLeague = (req, res, next) => {
  const id = parseInt(req.params.leagueId, 10);
  if (!SUPPORTED_LEAGUE_IDS.has(id)) {
    return res.status(403).json({
      success: false,
      error: 'AI predictions are only available for the 7 supported leagues: Premier League, La Liga, Bundesliga, Serie A, Ligue 1, Champions League, and Europa League.',
      supported_league_ids: [...SUPPORTED_LEAGUE_IDS],
    });
  }
  next();
};

// ── Public endpoints ──────────────────────────────────────────────────────────

router.get('/status', asyncHandler(getAIStatus));
// Picks are public, but free/anonymous users see a capped list (Scout+ = unlimited)
router.get('/picks',  optionalAuth, asyncHandler(getAggregatedPicks));

// Single-match prediction — league guard applied if league_api_id query param is present
router.get('/predict/match/:homeId/:awayId', asyncHandler(async (req, res) => {
  const lid = parseInt(req.query.league_api_id, 10);
  if (req.query.league_api_id && !SUPPORTED_LEAGUE_IDS.has(lid)) {
    return res.status(403).json({
      success: false,
      error: 'AI predictions are only available for the 7 supported leagues.',
      supported_league_ids: [...SUPPORTED_LEAGUE_IDS],
    });
  }
  return predictMatchGet(req, res);
}));

router.post('/predict/match',   asyncHandler(predictMatch));
// Player Rater — Scout feature
router.post('/predict/player',  authenticate, requireFeature('player_ratings'), asyncHandler(predictPlayerRating));
router.post('/predict/live',    asyncHandler(predictLiveMatch));

router.get('/predict/team-strength/:teamId',         asyncHandler(getTeamStrength));
// Squad fitness analysis — Club feature
router.get('/predict/team/:teamId/squad-fitness',    authenticate, requireFeature('squad_fitness'), asyncHandler(getSquadFitness));
router.get('/predict/player/:playerId/fitness',      authenticate, requireFeature('squad_fitness'), asyncHandler(getPlayerFitness));

// League-scoped predictions — restricted to 7 supported leagues
router.get('/predict/league/:leagueId/upcoming',       requireSupportedLeague, asyncHandler(predictLeagueUpcoming));
// Power rankings — Scout feature
router.get('/predict/league/:leagueId/power-rankings', requireSupportedLeague, authenticate, requireFeature('power_rankings'), asyncHandler(getLeaguePowerRankings));
router.get('/predict/league/:leagueId/title-race',     requireSupportedLeague, asyncHandler(getTitleRace));

router.get('/models/metrics',        asyncHandler(getModelMetrics));
// AI performance dashboard — Analyst feature
router.get('/models/performance',    authenticate, requireFeature('ai_performance'), asyncHandler(getModelPerformance));
router.get('/predictions/accuracy',  authenticate, requireFeature('ai_performance'), asyncHandler(getPredictionAccuracy));

// ── Coach Dashboard ──────────────────────────────────────────────────────────── (Club feature)
router.get('/coach/next-match/:teamId',  authenticate, requireFeature('coach_dashboard'), asyncHandler(getCoachNextMatch));
router.get('/coach/squad-health/:teamId', authenticate, requireFeature('coach_dashboard'), asyncHandler(getCoachSquadHealth));
router.get('/coach/scouting/:teamId',    authenticate, requireFeature('coach_dashboard'), asyncHandler(getCoachScouting));

// ── Admin only ────────────────────────────────────────────────────────────────
router.post('/train',      authenticate, requireAdmin, asyncHandler(triggerTraining));
router.post('/train-live', authenticate, requireAdmin, asyncHandler(triggerLiveTraining));

module.exports = router;
