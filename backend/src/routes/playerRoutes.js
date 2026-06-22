const express = require('express');
const { getPlayersByTeam, getPlayerById, getTopScorers, getTopAssists, searchPlayers } = require('../controllers/playerController');

const router = express.Router();

router.get('/search', searchPlayers);
router.get('/team/:teamId', getPlayersByTeam);
router.get('/top-scorers/:leagueId', getTopScorers);
router.get('/top-assists/:leagueId', getTopAssists);
router.get('/:id', getPlayerById);

module.exports = router;
