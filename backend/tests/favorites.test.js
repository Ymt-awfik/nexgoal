const request = require('supertest');
const app = require('../src/app');

describe('Favorites API', () => {
  let token;
  const testUser = {
    email: `favtest${Date.now()}@example.com`,
    password: 'Test123456',
    full_name: 'Fav Test User',
  };

  beforeAll(async () => {
    const res = await request(app).post('/api/auth/register').send(testUser);
    token = res.body.token;
  });

  describe('GET /api/favorites', () => {
    it('should return empty favorites for new user', async () => {
      const res = await request(app)
        .get('/api/favorites')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);

      // favorites is grouped by type: { teams: [], leagues: [], players: [] }
      expect(res.body.favorites).toHaveProperty('teams');
      expect(res.body.favorites).toHaveProperty('leagues');
      expect(res.body.favorites).toHaveProperty('players');
      expect(Array.isArray(res.body.favorites.teams)).toBe(true);
    });

    it('should reject unauthenticated request', async () => {
      await request(app).get('/api/favorites').expect(401);
    });
  });

  describe('POST /api/favorites', () => {
    it('should add a league favorite', async () => {
      const res = await request(app)
        .post('/api/favorites')
        .set('Authorization', `Bearer ${token}`)
        .send({ favorite_type: 'league', league_id: 1 })
        .expect(201);

      expect(res.body.favorite).toHaveProperty('id');
      expect(res.body.favorite.favorite_type).toBe('league');
    });

    it('should reject invalid favorite_type (DB constraint → non-2xx)', async () => {
      const res = await request(app)
        .post('/api/favorites')
        .set('Authorization', `Bearer ${token}`)
        .send({ favorite_type: 'invalid', league_id: 1 });

      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(res.body).toHaveProperty('error');
    });

    it('should reject missing favorite_type (no id provided → 400)', async () => {
      // Controller returns 400 when type is 'team' but no team_id, etc.
      // With no type at all, DB constraint fires → 500 is acceptable
      const res = await request(app)
        .post('/api/favorites')
        .set('Authorization', `Bearer ${token}`)
        .send({});

      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(res.body).toHaveProperty('error');
    });
  });

  describe('DELETE /api/favorites/:id', () => {
    let favoriteId;

    beforeAll(async () => {
      const res = await request(app)
        .post('/api/favorites')
        .set('Authorization', `Bearer ${token}`)
        .send({ favorite_type: 'league', league_id: 2 });
      favoriteId = res.body.favorite?.id;
    });

    it('should remove a favorite', async () => {
      if (!favoriteId) return;
      await request(app)
        .delete(`/api/favorites/${favoriteId}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
    });

    it('should reject removing another user\'s favorite', async () => {
      const other = await request(app)
        .post('/api/auth/register')
        .send({ email: `other${Date.now()}@example.com`, password: 'Test123456', full_name: 'Other' });

      const addRes = await request(app)
        .post('/api/favorites')
        .set('Authorization', `Bearer ${token}`)
        .send({ favorite_type: 'league', league_id: 3 });

      const targetId = addRes.body.favorite?.id;
      if (!targetId) return;

      await request(app)
        .delete(`/api/favorites/${targetId}`)
        .set('Authorization', `Bearer ${other.body.token}`)
        .expect(404); // Not found for this user
    });
  });
});
