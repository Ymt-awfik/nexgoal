const express = require('express');
const { getTeamsByLeague, getTeamById, getTeamStatistics, searchTeams, getTeamFixtures, getTeamSquad } = require('../controllers/teamController');

const router = express.Router();

router.get('/search', searchTeams);
router.get('/league/:leagueId', getTeamsByLeague);
router.get('/:id/statistics', getTeamStatistics);
router.get('/:id/fixtures', getTeamFixtures);
router.get('/:id/squad', getTeamSquad);
router.get('/:id', getTeamById);

module.exports = router;
