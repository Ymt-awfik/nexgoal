const express = require('express');
const { getLineupBuilder, getRotationPlanner, getMatchReport } = require('../controllers/managerController');
const { authenticate } = require('../middleware/auth');

const router = express.Router();

router.get('/lineup/:teamId',             authenticate, getLineupBuilder);
router.get('/rotation/:teamId',           authenticate, getRotationPlanner);
router.get('/report/:teamId/:opponentId', authenticate, getMatchReport);

module.exports = router;
