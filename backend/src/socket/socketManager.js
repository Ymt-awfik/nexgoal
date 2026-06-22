const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const { query } = require('../config/database');
const logger = require('../utils/logger');

let io;

/**
 * Initialize Socket.io server for real-time match updates
 */
function initializeSocket(server) {
  io = new Server(server, {
    cors: {
      origin: process.env.SOCKET_CORS_ORIGIN || 'http://localhost:3000',
      methods: ['GET', 'POST'],
      credentials: true,
    },
    pingTimeout: 60000,
    pingInterval: 25000,
  });

  // Authentication middleware for socket connections
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (token) {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        const result = await query(
          'SELECT id, email, full_name, role FROM users WHERE id = $1 AND is_active = true',
          [decoded.userId]
        );
        if (result.rows.length > 0) {
          socket.user = result.rows[0];
        }
      }
      // Allow unauthenticated connections for public match data
      next();
    } catch {
      next(); // Continue without auth
    }
  });

  io.on('connection', (socket) => {
    logger.info(`Client connected: ${socket.id} (User: ${socket.user?.email || 'anonymous'})`);

    // Join live match room
    socket.on('join:match', (matchId) => {
      socket.join(`match:${matchId}`);
      logger.debug(`${socket.id} joined match:${matchId}`);
    });

    // Leave match room
    socket.on('leave:match', (matchId) => {
      socket.leave(`match:${matchId}`);
      logger.debug(`${socket.id} left match:${matchId}`);
    });

    // Join live matches feed
    socket.on('join:live', () => {
      socket.join('live-matches');
      logger.debug(`${socket.id} joined live-matches`);
    });

    socket.on('leave:live', () => {
      socket.leave('live-matches');
    });

    // Join user-specific room for notifications
    if (socket.user) {
      socket.join(`user:${socket.user.id}`);
    }

    socket.on('disconnect', () => {
      logger.info(`Client disconnected: ${socket.id}`);
    });
  });

  logger.info('Socket.io initialized');
  return io;
}

/**
 * Get the Socket.io instance
 */
function getIO() {
  if (!io) {
    throw new Error('Socket.io not initialized');
  }
  return io;
}

/**
 * Broadcast live match update to all clients in the live-matches room
 */
function broadcastLiveMatches(matches) {
  if (io) {
    io.to('live-matches').emit('live:update', matches);
  }
}

/**
 * Broadcast specific match update (score, events, etc.)
 */
function broadcastMatchUpdate(matchId, data) {
  if (io) {
    io.to(`match:${matchId}`).emit('match:update', data);
  }
}

/**
 * Broadcast match event (goal, card, substitution)
 */
function broadcastMatchEvent(matchId, event) {
  if (io) {
    io.to(`match:${matchId}`).emit('match:event', event);
  }
}

/**
 * Send notification to specific user
 */
function sendUserNotification(userId, notification) {
  if (io) {
    io.to(`user:${userId}`).emit('notification', notification);
  }
}

module.exports = {
  initializeSocket,
  getIO,
  broadcastLiveMatches,
  broadcastMatchUpdate,
  broadcastMatchEvent,
  sendUserNotification,
};
