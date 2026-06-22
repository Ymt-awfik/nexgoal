const request = require('supertest');
const app = require('../src/app');

describe('AI API', () => {
  describe('GET /api/ai/status', () => {
    it('should return AI service status', async () => {
      const res = await request(app)
        .get('/api/ai/status')
        .expect(200);

      expect(res.body).toHaveProperty('service_available');
      expect(typeof res.body.service_available).toBe('boolean');
    });
  });

  describe('GET /api/ai/predict/match/:homeId/:awayId', () => {
    it('should return prediction or 503 when service down', async () => {
      const res = await request(app)
        .get('/api/ai/predict/match/33/40')
        .expect((r) => {
          expect([200, 503]).toContain(r.status);
        });

      if (res.status === 200) {
        expect(res.body).toHaveProperty('predicted_outcome');
        expect(res.body).toHaveProperty('predicted_class');
        expect(res.body).toHaveProperty('probabilities');
        expect(res.body).toHaveProperty('confidence');
        expect(['Home Win', 'Draw', 'Away Win']).toContain(res.body.predicted_outcome);
        expect(res.body.confidence).toBeGreaterThanOrEqual(0);
        expect(res.body.confidence).toBeLessThanOrEqual(1);
      }
    });
  });

  describe('POST /api/ai/predict/player', () => {
    it('should return player rating or 503', async () => {
      const payload = {
        appearances: 30,
        minutes: 2500,
        goals: 12,
        assists: 5,
        yellow_cards: 2,
        red_cards: 0,
        shots_total: 60,
        passes_total: 900,
        passes_key: 30,
        tackles_total: 20,
        dribbles_success: 40,
        position: 'F',
      };

      const res = await request(app)
        .post('/api/ai/predict/player')
        .send(payload)
        .expect((r) => {
          expect([200, 503]).toContain(r.status);
        });

      if (res.status === 200) {
        expect(res.body).toHaveProperty('predicted_rating');
        expect(res.body).toHaveProperty('rating_band');
        expect(res.body).toHaveProperty('percentile');
        expect(res.body.predicted_rating).toBeGreaterThanOrEqual(0);
        expect(res.body.predicted_rating).toBeLessThanOrEqual(10);
        expect(['Elite', 'Good', 'Average', 'Below Average']).toContain(res.body.rating_band);
      }
    });

    it('should return 503 gracefully when AI is down (not 500)', async () => {
      // Send a valid request - if AI is down it should return 503, not crash
      const res = await request(app)
        .post('/api/ai/predict/player')
        .send({ appearances: 0, minutes: 0, goals: 0 });

      expect([200, 503]).toContain(res.status);
    });
  });

  describe('GET /api/ai/predict/team-strength/:teamId', () => {
    it('should return team strength or 503', async () => {
      const res = await request(app)
        .get('/api/ai/predict/team-strength/33')
        .expect((r) => {
          expect([200, 503]).toContain(r.status);
        });

      if (res.status === 200) {
        expect(res.body).toHaveProperty('overall_strength');
        expect(res.body).toHaveProperty('band');
        expect(res.body.overall_strength).toBeGreaterThanOrEqual(0);
        expect(res.body.overall_strength).toBeLessThanOrEqual(100);
      }
    });
  });

  describe('GET /api/ai/models/metrics', () => {
    it('should return model metrics or 503', async () => {
      const res = await request(app)
        .get('/api/ai/models/metrics')
        .expect((r) => {
          expect([200, 503]).toContain(r.status);
        });

      if (res.status === 200) {
        expect(res.body).toHaveProperty('match_predictor');
        expect(res.body).toHaveProperty('player_rater');
        expect(res.body.match_predictor).toHaveProperty('accuracy');
        // AI service returns 'r2' key (not 'r2_score')
        const pr = res.body.player_rater;
        expect(pr.r2 ?? pr.r2_score).toBeDefined();
      }
    });
  });

  describe('POST /api/ai/train (admin only)', () => {
    it('should reject unauthenticated retraining request', async () => {
      await request(app)
        .post('/api/ai/train')
        .expect(401);
    });

    it('should reject non-admin user', async () => {
      const regRes = await request(app)
        .post('/api/auth/register')
        .send({
          email: `aiadmin${Date.now()}@example.com`,
          password: 'Test123456',
          full_name: 'AI Test User',
        });
      const userToken = regRes.body.token;

      await request(app)
        .post('/api/ai/train')
        .set('Authorization', `Bearer ${userToken}`)
        .expect(403);
    });
  });
});
