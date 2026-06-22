const express = require('express');
const router = express.Router();
const { authenticate } = require('../middleware/auth');
const asyncHandler = require('../utils/asyncHandler');
const { checkout, history } = require('../controllers/paymentController');

router.use(authenticate);
router.post('/checkout', asyncHandler(checkout));
router.get('/history',   asyncHandler(history));

module.exports = router;
