const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const compression = require('compression');
const rateLimit = require('express-rate-limit');
const crypto = require('crypto');
const apiResponse = require('./utils/apiResponse');
const logger = require('./utils/logger');

// Route imports
const authRoutes = require('./routes/authRoutes');
const matchRoutes = require('./routes/matchRoutes');
const teamRoutes = require('./routes/teamRoutes');
const leagueRoutes = require('./routes/leagueRoutes');
const playerRoutes = require('./routes/playerRoutes');
const standingRoutes = require('./routes/standingRoutes');
const favoriteRoutes = require('./routes/favoriteRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const adminRoutes = require('./routes/adminRoutes');
const analyticsRoutes = require('./routes/analyticsRoutes');
const aiRoutes = require('./routes/aiRoutes');
const managerRoutes = require('./routes/managerRoutes');
const matchPredictionRoutes = require('./routes/matchPredictionRoutes');
const newsRoutes = require('./routes/newsRoutes');
const paymentRoutes = require('./routes/paymentRoutes');

const app = express();

// Security middleware
app.use(helmet());

// CORS — build whitelist from env; never allow entire private-network ranges
const _corsWhitelist = new Set([
  'http://localhost:3000',
  'http://localhost:5000',
  ...( process.env.SOCKET_CORS_ORIGIN ? [process.env.SOCKET_CORS_ORIGIN] : []),
  ...( process.env.CORS_EXTRA_ORIGINS ? process.env.CORS_EXTRA_ORIGINS.split(',').map(s => s.trim()) : []),
]);
app.use(cors({
  origin: (origin, callback) => {
    if (!origin) return callback(null, true); // non-browser clients (mobile, curl)
    if (_corsWhitelist.has(origin)) return callback(null, true);
    // Allow any localhost port for local Flutter web dev
    if (origin && /^http:\/\/localhost:\d+$/.test(origin)) return callback(null, true);
    callback(new Error(`CORS: origin ${origin} not allowed`));
  },
  credentials: true,
}));

// Request ID — attach a unique ID to every request for log tracing
app.use((req, _res, next) => {
  req.id = crypto.randomUUID();
  next();
});

// Attach standardised response helpers to every res object
app.use(apiResponse);

// Rate limiting — general API.
// Localhost is exempt: the web app + two mobile apps + live polling all share
// 127.0.0.1 in development/demo, so a per-IP cap starves them mid-session.
const isLocal = (req) =>
  req.ip === '::1' || req.ip === '127.0.0.1' || req.ip === '::ffff:127.0.0.1';
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 1000,
  skip: isLocal,
  message: { success: false, error: 'Too many requests, please try again later.' },
});
app.use('/api/', limiter);

// Stricter rate limit for auth endpoints (brute-force protection)
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 20,
  message: { success: false, error: 'Too many auth attempts, please try again later.' },
  skipSuccessfulRequests: true, // only count failed attempts
});
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);
app.use('/api/auth/forgot-password', authLimiter);

// Rate limit for AI prediction endpoints
const aiPredictLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 500,
  skip: isLocal,
  message: { success: false, error: 'Too many AI prediction requests. Please wait a few minutes.' },
  keyGenerator: (req) => req.ip,
});
app.use('/api/ai/predict', aiPredictLimiter);

// Body parsing
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(compression());
app.use(morgan('combined'));

// Health check — /api/health (detailed) and /healthz (standard liveness probe)
const healthHandler = (req, res) => {
  const footballApi = require('./services/footballApi');
  const { isRedisConnected } = require('./config/cache');
  res.json({
    status: 'OK',
    timestamp: new Date().toISOString(),
    apiRemaining: footballApi.getRemainingCalls(),
    apiRateLimited: footballApi.rateLimited,
    currentSeason: footballApi.getCurrentSeason(),
    cache: isRedisConnected() ? 'redis' : 'memory',
  });
};
app.get('/api/health', healthHandler);
app.get('/healthz', healthHandler);

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/matches', matchRoutes);
app.use('/api/teams', teamRoutes);
app.use('/api/leagues', leagueRoutes);
app.use('/api/players', playerRoutes);
app.use('/api/standings', standingRoutes);
app.use('/api/favorites', favoriteRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/manager', managerRoutes);
app.use('/api/predictions', matchPredictionRoutes);
app.use('/api/news', newsRoutes);

// Public subscription plans + feature matrix (single source of truth for the
// pricing/upgrade screens on web and mobile).
app.get('/api/plans', (req, res) => {
  const { publicPlans } = require('./config/tiers');
  res.json({ plans: publicPlans() });
});

// 404 handler
app.use((req, res) => {
  res.status(404).json({ success: false, error: 'Route not found' });
});

// Global error handler — asyncHandler forwards unhandled rejections here
app.use((err, req, res, _next) => {
  logger.error(`[${req.id}] ${req.method} ${req.path} — ${err.message}`, {
    stack: err.stack,
    status: err.status,
  });
  const status = err.status || 500;
  const message = process.env.NODE_ENV === 'production' && status === 500
    ? 'Internal server error'
    : err.message;
  res.status(status).json({ success: false, error: message });
});

module.exports = app;
