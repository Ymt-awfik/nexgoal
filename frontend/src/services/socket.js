import { io } from 'socket.io-client';

const SOCKET_URL = process.env.REACT_APP_SOCKET_URL || 'http://localhost:5000';

let socket = null;

/**
 * Initialize socket connection
 */
export function connectSocket() {
  // Disconnect existing socket before creating a new one (e.g. after login)
  if (socket && socket.connected) {
    socket.disconnect();
  }

  const token = localStorage.getItem('token');

  socket = io(SOCKET_URL, {
    auth: { token },
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: 5,
    reconnectionDelay: 1000,
  });

  socket.on('connect', () => {
    console.log('Socket connected:', socket.id);
  });

  socket.on('disconnect', (reason) => {
    console.log('Socket disconnected:', reason);
  });

  socket.on('connect_error', (error) => {
    console.error('Socket connection error:', error.message);
  });

  return socket;
}

/**
 * Get the current socket instance
 */
export function getSocket() {
  if (!socket || !socket.connected) {
    return connectSocket();
  }
  return socket;
}

/**
 * Disconnect socket
 */
export function disconnectSocket() {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
}

/**
 * Subscribe to live matches feed
 */
export function subscribeLiveMatches(callback) {
  const s = getSocket();
  s.emit('join:live');
  s.on('live:update', callback);
  return () => {
    s.emit('leave:live');
    s.off('live:update', callback);
  };
}

/**
 * Subscribe to specific match updates
 */
export function subscribeMatch(matchId, callbacks = {}) {
  const s = getSocket();
  s.emit('join:match', matchId);

  if (callbacks.onUpdate) s.on('match:update', callbacks.onUpdate);
  if (callbacks.onEvent) s.on('match:event', callbacks.onEvent);

  return () => {
    s.emit('leave:match', matchId);
    if (callbacks.onUpdate) s.off('match:update', callbacks.onUpdate);
    if (callbacks.onEvent) s.off('match:event', callbacks.onEvent);
  };
}

/**
 * Subscribe to user notifications
 */
export function subscribeNotifications(callback) {
  const s = getSocket();
  s.on('notification', callback);
  return () => s.off('notification', callback);
}
