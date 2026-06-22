const express = require('express');
const {
  getLeagueOverview, getTeamPerformance,
  getPlayerAnalytics, getMatchAnalysis,
} = require('../controllers/analyticsController');
const { authenticate, requireFeature } = require('../middleware/auth');

const router = express.Router();

// Advanced analytics — Analyst feature
router.use(authenticate, requireFeature('analytics'));

router.get('/league/:leagueId/overview', getLeagueOverview);
router.get('/team/:teamId/performance', getTeamPerformance);
router.get('/player/:playerId/stats', getPlayerAnalytics);
router.get('/match/:matchId/analysis', getMatchAnalysis);

module.exports = router;
