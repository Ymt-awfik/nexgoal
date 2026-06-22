const request = require('supertest');
const app = require('../src/app');

describe('Notifications API', () => {
  let token;

  beforeAll(async () => {
    const res = await request(app).post('/api/auth/register').send({
      email: `notif${Date.now()}@example.com`,
      password: 'Test123456',
      full_name: 'Notif User',
    });
    token = res.body.token;
  });

  describe('GET /api/notifications', () => {
    it('should return empty notifications for new user', async () => {
      const res = await request(app)
        .get('/api/notifications')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('notifications');
      expect(Array.isArray(res.body.notifications)).toBe(true);
    });

    it('should reject unauthenticated request', async () => {
      await request(app).get('/api/notifications').expect(401);
    });

    it('should support pagination param', async () => {
      const res = await request(app)
        .get('/api/notifications?page=1')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('notifications');
    });
  });

  describe('PUT /api/notifications/read-all', () => {
    it('should mark all as read', async () => {
      const res = await request(app)
        .put('/api/notifications/read-all')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('message');
    });
  });

  describe('Notification Preferences', () => {
    it('GET /api/notifications/preferences should return default prefs', async () => {
      const res = await request(app)
        .get('/api/notifications/preferences')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      expect(res.body).toHaveProperty('preferences');
      const prefs = res.body.preferences;
      expect(prefs).toHaveProperty('goals');
      expect(prefs).toHaveProperty('match_start');
    });

    it('PUT /api/notifications/preferences should update prefs', async () => {
      const res = await request(app)
        .put('/api/notifications/preferences')
        .set('Authorization', `Bearer ${token}`)
        .send({ goals: false, match_start: true, red_cards: false })
        .expect(200);

      expect(res.body).toHaveProperty('preferences');
      expect(res.body.preferences.goals).toBe(false);
    });

    it('should reject unauthenticated preference update', async () => {
      await request(app)
        .put('/api/notifications/preferences')
        .send({ goals: true })
        .expect(401);
    });
  });
});
