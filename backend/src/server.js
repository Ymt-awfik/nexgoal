require('dotenv').config();

// Validate required environment variables before anything else loads.
// Fail fast with a clear message rather than a cryptic runtime error later.
// Build DATABASE_URL from individual DB vars if not set directly
if (!process.env.DATABASE_URL && process.env.DB_HOST) {
  const { DB_USER, DB_PASSWORD, DB_HOST, DB_PORT, DB_NAME } = process.env;
  process.env.DATABASE_URL = `postgresql://${DB_USER}:${DB_PASSWORD}@${DB_HOST}:${DB_PORT}/${DB_NAME}`;
}

const REQUIRED_ENV = ['JWT_SECRET', 'DATABASE_URL'];
const missing = REQUIRED_ENV.filter((k) => !process.env[k]);
if (missing.length) {
  console.error(`[startup] Missing required environment variables: ${missing.join(', ')}`);
  process.exit(1);
}
if (process.env.JWT_SECRET.length < 32) {
  console.error('[startup] JWT_SECRET must be at least 32 characters. Generate one with: node -e "console.log(require(\'crypto\').randomBytes(64).toString(\'hex\'))"');
  process.exit(1);
}
if (!process.env.APIFOOTBALL_KEY) {
  console.warn('[startup] APIFOOTBALL_KEY is not set — Football API calls will fail.');
}

const http = require('http');
const app = require('./app');
const { initializeSocket } = require('./socket/socketManager');
const { startCronJobs } = require('./jobs/syncJobs');
const { initRedis } = require('./config/cache');
const { runMigrations } = require('./config/migrations');
const logger = require('./utils/logger');

const PORT = process.env.PORT || 5000;

const server = http.createServer(app);

// Initialize Socket.io
initializeSocket(server);

// Initialize Redis cache (non-blocking)
initRedis().catch(() => {});

// Ensure DB indexes exist (idempotent — safe to run every boot)
runMigrations().catch((err) => logger.warn('Migration error:', err.message));

// Start cron jobs for syncing football data
startCronJobs();

server.listen(PORT, () => {
  logger.info(`Server running on port ${PORT} in ${process.env.NODE_ENV} mode`);
  logger.info(`API docs: http://localhost:${PORT}/api`);
});

// Graceful shutdown
process.on('SIGTERM', () => {
  logger.info('SIGTERM received. Shutting down gracefully...');
  server.close(() => {
    logger.info('Process terminated');
    process.exit(0);
  });
});

process.on('unhandledRejection', (err) => {
  logger.error('Unhandled Rejection:', err);
  server.close(() => process.exit(1));
});
