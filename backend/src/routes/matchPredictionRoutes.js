const express = require('express');
const router = express.Router();
const { getAIPredictionForMatch, getRecentForm } = require('../controllers/matchPredictionController');
const asyncHandler = require('../utils/asyncHandler');

// The AI's last-10 resolved predictions (home-screen form strip). Public.
router.get('/recent-form', asyncHandler(getRecentForm));

// AI prediction lookup for a fixture (used by match detail). Public.
router.get('/ai/:matchApiId', getAIPredictionForMatch);

module.exports = router;
