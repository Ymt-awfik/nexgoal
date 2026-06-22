const express = require('express');
const {
  getLiveMatches, getMatchesByDate, getMatchById,
  getMatchEvents, getMatchStatistics, getMatchLineups, getPredictedLineups,
  getHeadToHead, getMatchesByLeague, getNextAvailableDate,
} = require('../controllers/matchController');

const router = express.Router();

router.get('/live', getLiveMatches);
router.get('/next-available', getNextAvailableDate);
router.get('/date/:date', getMatchesByDate);
router.get('/league/:leagueId', getMatchesByLeague);
router.get('/h2h/:team1/:team2', getHeadToHead);
router.get('/:id', getMatchById);
router.get('/:id/events', getMatchEvents);
router.get('/:id/statistics', getMatchStatistics);
router.get('/:id/lineups', getMatchLineups);
router.get('/:id/predicted-lineups', getPredictedLineups);

module.exports = router;
