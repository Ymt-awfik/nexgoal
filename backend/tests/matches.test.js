const request = require('supertest');
const app = require('../src/app');

describe('Matches API', () => {
  describe('GET /api/matches/live', () => {
    it('should return live matches', async () => {
      const res = await request(app)
        .get('/api/matches/live')
        .expect(200);

      expect(res.body).toHaveProperty('matches');
      expect(Array.isArray(res.body.matches)).toBe(true);
    });
  });

  describe('GET /api/matches/date/:date', () => {
    it('should return matches for a specific date', async () => {
      const today = new Date().toISOString().split('T')[0];
      const res = await request(app)
        .get(`/api/matches/date/${today}`)
        .expect(200);

      expect(res.body).toHaveProperty('matches');
    });
  });

  describe('GET /api/health', () => {
    it('should return health status', async () => {
      const res = await request(app)
        .get('/api/health')
        .expect(200);

      expect(res.body).toHaveProperty('status', 'OK');
      expect(res.body).toHaveProperty('timestamp');
    });
  });
});

describe('Leagues API', () => {
  describe('GET /api/leagues', () => {
    it('should return leagues list', async () => {
      const res = await request(app)
        .get('/api/leagues')
        .expect(200);

      expect(res.body).toHaveProperty('leagues');
    });
  });
});

describe('Standings API', () => {
  describe('GET /api/standings/:leagueId', () => {
    it('should return standings for Premier League', async () => {
      const res = await request(app)
        .get('/api/standings/39')
        .expect(200);

      expect(res.body).toHaveProperty('standings');
    });
  });
});
