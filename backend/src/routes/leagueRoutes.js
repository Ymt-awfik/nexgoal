const express = require('express');
const { getLeagues, getLeagueById, getLeaguesByCountry } = require('../controllers/leagueController');

const router = express.Router();

router.get('/', getLeagues);
router.get('/country/:code', getLeaguesByCountry);
router.get('/:id', getLeagueById);

module.exports = router;
