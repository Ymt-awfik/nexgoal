const express = require('express');
const { getNews } = require('../controllers/newsController');
const asyncHandler = require('../utils/asyncHandler');

const router = express.Router();

// GET /api/news — latest aggregated football news (public)
router.get('/', asyncHandler(getNews));

module.exports = router;
