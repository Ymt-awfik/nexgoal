const express = require('express');
const { authenticate } = require('../middleware/auth');
const {
  getNotifications, markAsRead, markAllAsRead,
  getPreferences, updatePreferences,
  getPushPublicKey, subscribePush, unsubscribePush,
} = require('../controllers/notificationController');

const router = express.Router();

// Public: VAPID public key (needed before user logs in to subscribe)
router.get('/push-key', getPushPublicKey);

router.use(authenticate);

router.get('/', getNotifications);
router.put('/read-all', markAllAsRead);
router.get('/preferences', getPreferences);
router.put('/preferences', updatePreferences);
router.put('/:id/read', markAsRead);

// Web Push
router.post('/push-subscribe',   subscribePush);
router.post('/push-unsubscribe', unsubscribePush);

module.exports = router;
