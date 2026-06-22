import axios from 'axios';

const API_BASE_URL = process.env.REACT_APP_API_URL || 'http://localhost:5000/api';

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: { 'Content-Type': 'application/json' },
});

// Request interceptor - attach JWT token
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Response interceptor — handle auth errors and retry transient 5xx failures
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const config = error.config;

    if (error.response?.status === 401) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      window.location.href = '/login';
      return Promise.reject(error);
    }

    // Subscription gate — broadcast so the app can prompt an upgrade + deep-link to pricing
    if (error.response?.status === 403 && error.response?.data?.upgrade) {
      window.dispatchEvent(new CustomEvent('plan:upgrade-required', { detail: error.response.data }));
      return Promise.reject(error);
    }

    // Retry once on 502/503/504 (transient server/gateway errors)
    const RETRYABLE = [502, 503, 504];
    if (RETRYABLE.includes(error.response?.status) && !config._retried) {
      config._retried = true;
      await new Promise((r) => setTimeout(r, 800));
      return api(config);
    }

    return Promise.reject(error);
  }
);

// ==========================================
// AUTH API
// ==========================================
export const authAPI = {
  register: (data) => api.post('/auth/register', data),
  login: (data) => api.post('/auth/login', data),
  getProfile: () => api.get('/auth/profile'),
  updateProfile: (data) => api.put('/auth/profile', data),
  changePassword: (data) => api.put('/auth/password', data),
  forgotPassword: (email) => api.post('/auth/forgot-password', { email }),
  resetPassword: (token, new_password) => api.post('/auth/reset-password', { token, new_password }),
  updateSubscription: (tier) => api.put('/auth/subscription', { tier }),
};

// Subscription plans + feature matrix (single source of truth from the backend)
export const plansAPI = {
  getPlans: () => api.get('/plans'),
};

// Demo payment gateway — card checkout for paid plans + invoice history
export const paymentsAPI = {
  checkout: (tier, card) => api.post('/payments/checkout', { tier, card }),
  history: () => api.get('/payments/history'),
};

// ==========================================
// NEWS API
// ==========================================
export const newsAPI = {
  getNews: () => api.get('/news'),
};

// ==========================================
// MATCHES API
// ==========================================
export const matchesAPI = {
  getLive: () => api.get('/matches/live'),
  getByDate: (date) => api.get(`/matches/date/${date}`),
  getById: (id) => api.get(`/matches/${id}`),
  getEvents: (id) => api.get(`/matches/${id}/events`),
  getStatistics: (id) => api.get(`/matches/${id}/statistics`),
  getLineups: (id) => api.get(`/matches/${id}/lineups`),
  getH2H: (team1, team2) => api.get(`/matches/h2h/${team1}/${team2}`),
  getByLeague: (leagueId, season) => api.get(`/matches/league/${leagueId}`, { params: { season } }),
};

// ==========================================
// TEAMS API
// ==========================================
export const teamsAPI = {
  getByLeague: (leagueId, season) => api.get(`/teams/league/${leagueId}`, { params: { season } }),
  getById: (id) => api.get(`/teams/${id}`),
  getStatistics: (id, league, season) => api.get(`/teams/${id}/statistics`, { params: { league, season } }),
  search: (q) => api.get('/teams/search', { params: { q } }),
  getFixtures: (id) => api.get(`/teams/${id}/fixtures`),
};

// ==========================================
// LEAGUES API
// ==========================================
export const leaguesAPI = {
  getAll: (params = {}) => api.get('/leagues', { params }),
  getSupported: () => api.get('/leagues', { params: { supported: 'true' } }),
  getById: (id) => api.get(`/leagues/${id}`),
  getByCountry: (code) => api.get(`/leagues/country/${code}`),
};

// ==========================================
// PLAYERS API
// ==========================================
export const playersAPI = {
  getByTeam: (teamId, season) => api.get(`/players/team/${teamId}`, { params: { season } }),
  getById: (id, season) => api.get(`/players/${id}`, { params: { season } }),
  getTopScorers: (leagueId, season) => api.get(`/players/top-scorers/${leagueId}`, { params: { season } }),
  getTopAssists: (leagueId, season) => api.get(`/players/top-assists/${leagueId}`, { params: { season } }),
  search: (q) => api.get('/players/search', { params: { q } }),
};

// ==========================================
// STANDINGS API
// ==========================================
export const standingsAPI = {
  get: (leagueId, season) => api.get(`/standings/${leagueId}`, { params: { season } }),
};

// ==========================================
// FAVORITES API
// ==========================================
export const favoritesAPI = {
  getAll: () => api.get('/favorites'),
  add: (data) => api.post('/favorites', data),
  remove: (id) => api.delete(`/favorites/${id}`),
};

// ==========================================
// NOTIFICATIONS API
// ==========================================
export const notificationsAPI = {
  getAll: (page) => api.get('/notifications', { params: { page } }),
  markRead: (id) => api.put(`/notifications/${id}/read`),
  markAllRead: () => api.put('/notifications/read-all'),
  getPreferences: () => api.get('/notifications/preferences'),
  updatePreferences: (data) => api.put('/notifications/preferences', data),
  getPushKey: () => api.get('/notifications/push-key'),
  pushSubscribe: (subscription) => api.post('/notifications/push-subscribe', { subscription }),
  pushUnsubscribe: (endpoint) => api.post('/notifications/push-unsubscribe', { endpoint }),
};

// ==========================================
// ANALYTICS API
// ==========================================
export const analyticsAPI = {
  leagueOverview: (leagueId, season) => api.get(`/analytics/league/${leagueId}/overview`, { params: { season } }),
  teamPerformance: (teamId, league, season) => api.get(`/analytics/team/${teamId}/performance`, { params: { league, season } }),
  playerStats: (playerId, season) => api.get(`/analytics/player/${playerId}/stats`, { params: { season } }),
  matchAnalysis: (matchId) => api.get(`/analytics/match/${matchId}/analysis`),
};

// ==========================================
// AI PREDICTIONS API
// ==========================================
export const aiAPI = {
  status: () => api.get('/ai/status'),
  predictMatch: (homeId, awayId, leagueId, matchApiId) =>
    api.get(`/ai/predict/match/${homeId}/${awayId}`, {
      params: { league_api_id: leagueId, ...(matchApiId ? { match_api_id: matchApiId } : {}) },
    }),
  predictPlayer: (stats) => api.post('/ai/predict/player', stats),
  teamStrength: (teamId) => api.get(`/ai/predict/team-strength/${teamId}`),
  leagueUpcoming: (leagueId) => api.get(`/ai/predict/league/${leagueId}/upcoming`),
  leaguePowerRankings: (leagueId) => api.get(`/ai/predict/league/${leagueId}/power-rankings`),
  leagueTitleRace: (leagueId) => api.get(`/ai/predict/league/${leagueId}/title-race`),
  playerFitness: (playerId) => api.get(`/ai/predict/player/${playerId}/fitness`),
  squadFitness: (teamId) => api.get(`/ai/predict/team/${teamId}/squad-fitness`),
  modelMetrics: () => api.get('/ai/models/metrics'),
  modelPerformance: () => api.get('/ai/models/performance'),
  train: () => api.post('/ai/train'),
  predictionAccuracy: () => api.get('/ai/predictions/accuracy'),
  predictLive: (stats) => api.post('/ai/predict/live', stats),
  trainLive: () => api.post('/ai/train-live'),
};

// ==========================================
// MANAGER DASHBOARD API
// ==========================================
export const managerAPI = {
  getLineup:   (teamId)                       => api.get(`/manager/lineup/${teamId}`),
  getRotation: (teamId)                       => api.get(`/manager/rotation/${teamId}`),
  getReport:   (teamId, opponentId, leagueId) =>
    api.get(`/manager/report/${teamId}/${opponentId}`, { params: { leagueId } }),
};

// ==========================================
// ADMIN API
// ==========================================
export const adminAPI = {
  getDashboard: () => api.get('/admin/dashboard'),
  getUsers: (page, search) => api.get('/admin/users', { params: { page, search } }),
  toggleUserStatus: (id) => api.put(`/admin/users/${id}/toggle-status`),
  updateUserRole: (id, role) => api.put(`/admin/users/${id}/role`, { role }),
  syncLeagues: () => api.post('/admin/sync/leagues'),
  clearCache: () => api.post('/admin/cache/clear'),
  predictionAccuracy: () => api.get('/admin/predictions/accuracy'),
};

export default api;
