/**
 * Cache Module
 * Attempts to use Redis for distributed caching.
 * Falls back to in-memory Map when Redis is unavailable.
 * This ensures the system works in development without Redis running.
 */

const { createClient } = require('redis');
const logger = require('../utils/logger');

let redisClient = null;
let redisAvailable = false;

// In-memory fallback cache
const memoryCache = new Map();

/**
 * Initialize Redis connection (called at startup).
 * Non-blocking: server starts regardless of Redis availability.
 */
async function initRedis() {
  try {
    const client = createClient({
      socket: {
        host: process.env.REDIS_HOST || 'localhost',
        port: parseInt(process.env.REDIS_PORT) || 6379,
        connectTimeout: 3000,
        reconnectStrategy: (retries) => {
          if (retries > 3) return false;  // Stop retrying after 3 attempts
          return Math.min(retries * 500, 2000);
        },
      },
    });

    client.on('error', () => {
      if (redisAvailable) {
        logger.warn('Redis disconnected. Falling back to in-memory cache.');
        redisAvailable = false;
      }
    });

    client.on('ready', () => {
      redisAvailable = true;
      logger.info('Redis connected and ready.');
    });

    await client.connect();
    redisClient = client;
  } catch (err) {
    logger.warn(`Redis unavailable (${err.message}). Using in-memory cache.`);
    redisAvailable = false;
  }
}

/**
 * Get a cached value by key.
 * @returns {any|null}
 */
async function get(key) {
  if (redisAvailable && redisClient) {
    try {
      const val = await redisClient.get(key);
      return val ? JSON.parse(val) : null;
    } catch {
      redisAvailable = false;
    }
  }
  // Memory fallback
  const entry = memoryCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    memoryCache.delete(key);
    return null;
  }
  return entry.value;
}

/**
 * Set a cached value with TTL in seconds.
 */
async function set(key, value, ttlSeconds = 300) {
  if (redisAvailable && redisClient) {
    try {
      await redisClient.setEx(key, ttlSeconds, JSON.stringify(value));
      return;
    } catch {
      redisAvailable = false;
    }
  }
  // Memory fallback
  memoryCache.set(key, {
    value,
    expiresAt: Date.now() + ttlSeconds * 1000,
  });
}

/**
 * Delete a cached value.
 */
async function del(key) {
  if (redisAvailable && redisClient) {
    try { await redisClient.del(key); } catch { redisAvailable = false; }
  }
  memoryCache.delete(key);
}

/**
 * Flush all cache entries (used for admin cache clear).
 */
async function flush() {
  if (redisAvailable && redisClient) {
    try { await redisClient.flushDb(); } catch { redisAvailable = false; }
  }
  memoryCache.clear();
  logger.info('Cache flushed');
}

/**
 * Check if Redis is currently connected.
 */
function isRedisConnected() {
  return redisAvailable;
}

module.exports = { initRedis, get, set, del, flush, isRedisConnected };
