const axios = require('axios');
const logger = require('../utils/logger');

/**
 * Football API Service
 * Handles all external API calls to api-football.com (v3)
 */
class FootballApiService {
  constructor() {
    this.client = axios.create({
      baseURL: process.env.APIFOOTBALL_BASE_URL || 'https://v3.football.api-sports.io',
      headers: {
        'x-apisports-key': process.env.APIFOOTBALL_KEY,
      },
      timeout: 15000,
    });

    // Simple in-memory cache
    this.cache = new Map();
    this.CACHE_TTL = 5 * 60 * 1000; // 5 minutes default
    this.remainingCalls = 100;
    this.rateLimited = false;
  }

  /**
   * Make a cached API request
   */
  async request(endpoint, params = {}, cacheTTL = this.CACHE_TTL) {
    const cacheKey = `${endpoint}:${JSON.stringify(params)}`;

    // Check cache
    const cached = this.cache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < cacheTTL) {
      return cached.data;
    }

    // If rate limited, return stale cache if available rather than empty response
    if (this.rateLimited) {
      logger.warn(`Rate limited - skipping API call to ${endpoint}`);
      if (cached) {
        logger.info(`Returning stale cache for ${endpoint} (age: ${Math.round((Date.now() - cached.timestamp) / 1000)}s)`);
        return { ...cached.data, _rateLimited: true, _stale: true };
      }
      return { response: [], results: 0, _rateLimited: true };
    }

    try {
      const response = await this.client.get(endpoint, { params });
      const data = response.data;

      // Check if API returned a rate limit error in the response body
      if (data.errors && Object.keys(data.errors).length > 0) {
        const errorMsg = Object.values(data.errors).join(', ');
        logger.warn(`API error for [${endpoint}]: ${errorMsg}`);
        if (errorMsg.includes('request limit')) {
          this.rateLimited = true;
          // Reset rate limit flag after 1 hour (daily limit resets at midnight UTC)
          setTimeout(() => { this.rateLimited = false; }, 60 * 60 * 1000);
        }
        return { response: [], results: 0, _rateLimited: true };
      }

      // Only cache successful responses with data
      if (data.results > 0) {
        this.cache.set(cacheKey, { data, timestamp: Date.now() });
      }

      // Track remaining API calls and expose in response for callers (e.g. syncJobs)
      const remaining = response.headers['x-ratelimit-remaining'];
      if (remaining !== undefined) {
        this.remainingCalls = parseInt(remaining);
        if (this.remainingCalls <= 10) {
          logger.warn(`CRITICAL: API calls nearly exhausted — ${remaining} remaining`);
        } else if (this.remainingCalls <= 500) {
          logger.warn(`Low API calls remaining: ${remaining}`);
        } else {
          logger.info(`API calls remaining today: ${remaining}`);
        }
      }
      data._remaining = this.remainingCalls;

      return data;
    } catch (error) {
      logger.error(`Football API error [${endpoint}]:`, error.message);
      // Return empty response instead of throwing - let controllers fall back to DB
      return { response: [], results: 0, _error: error.message };
    }
  }

  // ==========================================
  // LEAGUES
  // ==========================================
  async getLeagues(params = {}) {
    return this.request('/leagues', params, 6 * 60 * 60 * 1000);
  }

  async getLeagueById(leagueId) {
    return this.request('/leagues', { id: leagueId }, 24 * 60 * 60 * 1000);
  }

  // ==========================================
  // TEAMS
  // ==========================================
  async getTeamsByLeague(leagueId, season) {
    return this.request('/teams', { league: leagueId, season }, 12 * 60 * 60 * 1000);
  }

  async getTeamById(teamId) {
    return this.request('/teams', { id: teamId }, 12 * 60 * 60 * 1000);
  }

  async getTeamStatistics(teamId, season, leagueId) {
    return this.request('/teams/statistics', {
      team: teamId, season, league: leagueId,
    });
  }

  // ==========================================
  // PLAYERS
  // ==========================================
  async getPlayersByTeam(teamId, season) {
    return this.request('/players', { team: teamId, season }, 6 * 60 * 60 * 1000);
  }

  async getPlayerById(playerId, season) {
    return this.request('/players', { id: playerId, season });
  }

  async searchPlayers(name, season, leagueIds = null) {
    // API requires a league (or team) alongside `search`. Cover the top club
    // leagues plus the live internationals (World Cup, Copa) so national-team
    // stars are findable too. Internationals use the 2026 season; clubs use the
    // requested season.
    const leagues = leagueIds || [39, 140, 135, 78, 61, 2, 3, 1, 9];
    const results = await Promise.all(
      leagues.map(league => {
        const s = league === 1 ? 2026 : league === 9 ? 2024 : season; // WC 2026 / Copa 2024
        return this.request('/players', { search: name, season: s, league }, 5 * 60 * 1000)
          .catch(() => ({ response: [] }));
      })
    );
    const seen = new Set();
    const merged = [];
    for (const res of results) {
      for (const item of (res.response || [])) {
        if (!seen.has(item.player.id)) {
          seen.add(item.player.id);
          merged.push(item);
        }
      }
    }
    return { response: merged, results: merged.length };
  }

  async getTopScorers(leagueId, season) {
    return this.request('/players/topscorers', { league: leagueId, season });
  }

  async getTopAssists(leagueId, season) {
    return this.request('/players/topassists', { league: leagueId, season });
  }

  // ==========================================
  // FIXTURES / MATCHES
  // ==========================================
  async getLiveMatches() {
    return this.request('/fixtures', { live: 'all' }, 30 * 1000);
  }

  async getMatchById(fixtureId) {
    return this.request('/fixtures', { id: fixtureId }, 60 * 1000);
  }

  async getMatchesByDate(date) {
    return this.request('/fixtures', { date }, 2 * 60 * 1000);
  }

  async getMatchesByLeague(leagueId, season) {
    return this.request('/fixtures', { league: leagueId, season });
  }

  async getHeadToHead(teamId1, teamId2, last = 10) {
    return this.request('/fixtures/headtohead', {
      h2h: `${teamId1}-${teamId2}`, last,
    });
  }

  // ==========================================
  // MATCH DETAILS
  // ==========================================
  async getMatchEvents(fixtureId) {
    return this.request('/fixtures/events', { fixture: fixtureId }, 60 * 1000);
  }

  async getMatchLineups(fixtureId) {
    return this.request('/fixtures/lineups', { fixture: fixtureId }, 60 * 1000);
  }

  async getMatchStatistics(fixtureId) {
    return this.request('/fixtures/statistics', { fixture: fixtureId }, 60 * 1000);
  }

  async getTeamFixtures(teamId, season) {
    return this.request('/fixtures', { team: teamId, season }, 30 * 60 * 1000);
  }

  // Most recent fixtures across all competitions (ignores season) — used to
  // derive a probable XI from the team's last match that had a lineup.
  async getTeamRecentFixtures(teamId, last = 8) {
    return this.request('/fixtures', { team: teamId, last }, 30 * 60 * 1000);
  }

  // ==========================================
  // STANDINGS
  // ==========================================
  async getStandings(leagueId, season) {
    return this.request('/standings', { league: leagueId, season }, 30 * 60 * 1000);
  }

  // ==========================================
  // ODDS (pre-match bookmaker odds)
  // ==========================================
  /**
   * Get pre-match odds for a fixture.
   * Returns bookmaker implied probabilities (home/draw/away).
   * Cached for 30 minutes — odds change closer to kickoff.
   */
  async getFixtureOdds(fixtureId) {
    return this.request('/odds', { fixture: fixtureId, bookmaker: 1 }, 30 * 60 * 1000);
  }

  /**
   * Get pre-match odds for all fixtures in a league on a given date.
   */
  async getOddsByLeague(leagueId, season, date) {
    const params = { league: leagueId, season };
    if (date) params.date = date;
    return this.request('/odds', params, 30 * 60 * 1000);
  }

  // ==========================================
  // INJURIES
  // ==========================================
  /**
   * Get current injuries/suspensions for both teams in a fixture.
   * Cached for 1 hour — injuries don't change that frequently.
   */
  async getFixtureInjuries(fixtureId) {
    return this.request('/injuries', { fixture: fixtureId }, 60 * 60 * 1000);
  }

  /**
   * Get injuries for a team in a league/season.
   */
  async getTeamInjuries(teamId, leagueId, season) {
    return this.request('/injuries', { team: teamId, league: leagueId, season }, 60 * 60 * 1000);
  }

  // ==========================================
  // COUNTRIES
  // ==========================================
  async getCountries() {
    return this.request('/countries', {}, 7 * 24 * 60 * 60 * 1000);
  }

  // ==========================================
  // UTILITY
  // ==========================================
  clearCache() {
    this.cache.clear();
    this.rateLimited = false;
    logger.info('API cache cleared');
  }

  /**
   * Get the current football season year.
   * API-Football uses the start year as the season identifier.
   * Most leagues start in Aug/Sep, so before August we use previous year.
   */
  getCurrentSeason() {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth();
    return month < 7 ? year - 1 : year;
  }

  getRemainingCalls() {
    return this.remainingCalls;
  }
}

module.exports = new FootballApiService();
