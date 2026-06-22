const express = require('express');
const { authenticate, requireAdmin } = require('../middleware/auth');
const {
  getDashboardStats, getUsers, toggleUserStatus,
  updateUserRole, syncLeagues, clearCache, getPredictionAccuracy,
} = require('../controllers/adminController');
const { syncStandings } = require('../jobs/syncJobs');

const router = express.Router();

router.use(authenticate, requireAdmin); // All admin routes require admin role

router.get('/dashboard', getDashboardStats);
router.get('/users', getUsers);
router.put('/users/:id/toggle-status', toggleUserStatus);
router.put('/users/:id/role', updateUserRole);
router.post('/sync/leagues', syncLeagues);
router.post('/sync/standings', async (req, res) => {
  try {
    await syncStandings();
    res.json({ message: 'Standings sync complete' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
router.post('/cache/clear', clearCache);
router.get('/predictions/accuracy', getPredictionAccuracy);

module.exports = router;
