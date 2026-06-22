const express = require('express');
const { getStandings } = require('../controllers/standingController');

const router = express.Router();

router.get('/:leagueId', getStandings);

module.exports = router;
