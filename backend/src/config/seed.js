/**
 * Database Seed Script
 * Creates admin user and syncs initial data from Football API
 */
require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const bcrypt = require('bcryptjs');
const { pool, query } = require('./database');
const footballApi = require('../services/footballApi');

async function seed() {
  try {
    console.log('Seeding database...');

    // 1. Create admin user
    const salt = await bcrypt.genSalt(12);
    // Admin password MUST come from the environment — never hard-code a real one.
    const adminPassword = process.env.ADMIN_PASSWORD;
    if (!adminPassword) {
      throw new Error('ADMIN_PASSWORD is not set in the environment. Set it in backend/.env before seeding.');
    }
    const hash = await bcrypt.hash(adminPassword, salt);

    await query(
      `INSERT INTO users (email, password_hash, full_name, role, email_verified)
       VALUES ($1, $2, $3, 'admin', true)
       ON CONFLICT (email) DO NOTHING`,
      [process.env.ADMIN_EMAIL || 'admin@footballanalytics.com', hash, 'System Admin']
    );
    console.log('Admin user created');

    // 2. Sync countries
    console.log('Syncing countries...');
    const countries = await footballApi.getCountries();
    for (const country of (countries.response || [])) {
      await query(
        `INSERT INTO countries (name, code, flag_url)
         VALUES ($1, $2, $3)
         ON CONFLICT DO NOTHING`,
        [country.name, country.code, country.flag]
      );
    }
    console.log(`Synced ${countries.response?.length || 0} countries`);

    // 3. Sync major leagues (Premier League, La Liga, Serie A, Bundesliga, Ligue 1)
    const majorLeagueIds = [39, 140, 135, 78, 61]; // API IDs for top 5 leagues
    console.log('Syncing major leagues...');

    for (const leagueApiId of majorLeagueIds) {
      const leagueData = await footballApi.getLeagueById(leagueApiId);
      const item = leagueData.response?.[0];
      if (!item) continue;

      const { league, country } = item;

      // Get country ID
      const countryResult = await query('SELECT id FROM countries WHERE name = $1', [country.name]);
      const countryId = countryResult.rows[0]?.id;

      // Insert league
      await query(
        `INSERT INTO leagues (api_id, name, type, logo_url, country_id, season)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (api_id) DO UPDATE SET name=$2, logo_url=$4`,
        [league.id, league.name, league.type, league.logo, countryId, 2024]
      );

      // Sync teams for this league (use current or previous season)
      const season = 2024;
      const teamsData = await footballApi.getTeamsByLeague(leagueApiId, season);
      for (const teamItem of (teamsData.response || [])) {
        const { team, venue } = teamItem;

        await query(
          `INSERT INTO teams (api_id, name, code, logo_url, country_id, founded, venue_name, venue_capacity, venue_city)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           ON CONFLICT (api_id) DO UPDATE SET name=$2, logo_url=$4`,
          [team.id, team.name, team.code, team.logo, countryId,
           team.founded, venue?.name, venue?.capacity, venue?.city]
        );
      }
      console.log(`Synced ${teamsData.response?.length || 0} teams for ${league.name}`);
    }

    console.log('Seed completed successfully!');
  } catch (error) {
    console.error('Seed failed:', error.message);
  } finally {
    await pool.end();
  }
}

seed();
