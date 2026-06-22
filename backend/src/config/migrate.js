/**
 * Database Migration Script
 * Creates all tables for the Football Analytics system
 */
require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });
const { pool } = require('./database');

const migration = `
-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ============================================
-- USERS TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  email VARCHAR(255) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  full_name VARCHAR(100) NOT NULL,
  avatar_url VARCHAR(500),
  role VARCHAR(20) DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  is_active BOOLEAN DEFAULT true,
  email_verified BOOLEAN DEFAULT false,
  last_login TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ============================================
-- COUNTRIES TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS countries (
  id SERIAL PRIMARY KEY,
  api_id INTEGER UNIQUE,
  name VARCHAR(100) NOT NULL,
  code VARCHAR(10),
  flag_url VARCHAR(500),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ============================================
-- LEAGUES TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS leagues (
  id SERIAL PRIMARY KEY,
  api_id INTEGER UNIQUE NOT NULL,
  name VARCHAR(200) NOT NULL,
  type VARCHAR(50),
  logo_url VARCHAR(500),
  country_id INTEGER REFERENCES countries(id) ON DELETE SET NULL,
  season INTEGER,
  is_current BOOLEAN DEFAULT true,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ============================================
-- TEAMS TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS teams (
  id SERIAL PRIMARY KEY,
  api_id INTEGER UNIQUE NOT NULL,
  name VARCHAR(200) NOT NULL,
  code VARCHAR(10),
  logo_url VARCHAR(500),
  country_id INTEGER REFERENCES countries(id) ON DELETE SET NULL,
  founded INTEGER,
  venue_name VARCHAR(200),
  venue_capacity INTEGER,
  venue_city VARCHAR(100),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ============================================
-- PLAYERS TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS players (
  id SERIAL PRIMARY KEY,
  api_id INTEGER UNIQUE NOT NULL,
  name VARCHAR(200) NOT NULL,
  first_name VARCHAR(100),
  last_name VARCHAR(100),
  age INTEGER,
  nationality VARCHAR(100),
  height VARCHAR(20),
  weight VARCHAR(20),
  photo_url VARCHAR(500),
  team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL,
  position VARCHAR(50),
  number INTEGER,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ============================================
-- MATCHES (FIXTURES) TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS matches (
  id SERIAL PRIMARY KEY,
  api_id INTEGER UNIQUE NOT NULL,
  league_id INTEGER REFERENCES leagues(id) ON DELETE CASCADE,
  season INTEGER,
  round VARCHAR(100),
  home_team_id INTEGER REFERENCES teams(id) ON DELETE CASCADE,
  away_team_id INTEGER REFERENCES teams(id) ON DELETE CASCADE,
  home_score INTEGER,
  away_score INTEGER,
  home_score_halftime INTEGER,
  away_score_halftime INTEGER,
  status VARCHAR(50),
  status_short VARCHAR(10),
  elapsed INTEGER,
  match_date TIMESTAMP NOT NULL,
  venue VARCHAR(200),
  referee VARCHAR(100),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ============================================
-- MATCH EVENTS TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS match_events (
  id SERIAL PRIMARY KEY,
  match_id INTEGER REFERENCES matches(id) ON DELETE CASCADE,
  team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL,
  player_id INTEGER REFERENCES players(id) ON DELETE SET NULL,
  assist_player_id INTEGER REFERENCES players(id) ON DELETE SET NULL,
  event_type VARCHAR(50) NOT NULL,
  detail VARCHAR(100),
  elapsed INTEGER,
  extra_time INTEGER,
  comments TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ============================================
-- MATCH STATISTICS TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS match_statistics (
  id SERIAL PRIMARY KEY,
  match_id INTEGER REFERENCES matches(id) ON DELETE CASCADE,
  team_id INTEGER REFERENCES teams(id) ON DELETE CASCADE,
  shots_on_goal INTEGER DEFAULT 0,
  shots_off_goal INTEGER DEFAULT 0,
  total_shots INTEGER DEFAULT 0,
  blocked_shots INTEGER DEFAULT 0,
  shots_inside_box INTEGER DEFAULT 0,
  shots_outside_box INTEGER DEFAULT 0,
  fouls INTEGER DEFAULT 0,
  corner_kicks INTEGER DEFAULT 0,
  offsides INTEGER DEFAULT 0,
  possession DECIMAL(5,2) DEFAULT 0,
  yellow_cards INTEGER DEFAULT 0,
  red_cards INTEGER DEFAULT 0,
  goalkeeper_saves INTEGER DEFAULT 0,
  total_passes INTEGER DEFAULT 0,
  passes_accurate INTEGER DEFAULT 0,
  pass_accuracy DECIMAL(5,2) DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(match_id, team_id)
);

-- ============================================
-- MATCH LINEUPS TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS match_lineups (
  id SERIAL PRIMARY KEY,
  match_id INTEGER REFERENCES matches(id) ON DELETE CASCADE,
  team_id INTEGER REFERENCES teams(id) ON DELETE CASCADE,
  player_id INTEGER REFERENCES players(id) ON DELETE SET NULL,
  player_name VARCHAR(200),
  player_number INTEGER,
  position VARCHAR(10),
  grid VARCHAR(10),
  is_starter BOOLEAN DEFAULT true,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ============================================
-- STANDINGS TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS standings (
  id SERIAL PRIMARY KEY,
  league_id INTEGER REFERENCES leagues(id) ON DELETE CASCADE,
  season INTEGER,
  team_id INTEGER REFERENCES teams(id) ON DELETE CASCADE,
  rank INTEGER,
  points INTEGER DEFAULT 0,
  goals_diff INTEGER DEFAULT 0,
  group_name VARCHAR(50),
  form VARCHAR(20),
  played INTEGER DEFAULT 0,
  win INTEGER DEFAULT 0,
  draw INTEGER DEFAULT 0,
  lose INTEGER DEFAULT 0,
  goals_for INTEGER DEFAULT 0,
  goals_against INTEGER DEFAULT 0,
  home_played INTEGER DEFAULT 0,
  home_win INTEGER DEFAULT 0,
  home_draw INTEGER DEFAULT 0,
  home_lose INTEGER DEFAULT 0,
  home_goals_for INTEGER DEFAULT 0,
  home_goals_against INTEGER DEFAULT 0,
  away_played INTEGER DEFAULT 0,
  away_win INTEGER DEFAULT 0,
  away_draw INTEGER DEFAULT 0,
  away_lose INTEGER DEFAULT 0,
  away_goals_for INTEGER DEFAULT 0,
  away_goals_against INTEGER DEFAULT 0,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(league_id, season, team_id)
);

-- ============================================
-- USER FAVORITES TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS user_favorites (
  id SERIAL PRIMARY KEY,
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  favorite_type VARCHAR(20) NOT NULL CHECK (favorite_type IN ('team', 'league', 'player')),
  team_id INTEGER REFERENCES teams(id) ON DELETE CASCADE,
  league_id INTEGER REFERENCES leagues(id) ON DELETE CASCADE,
  player_id INTEGER REFERENCES players(id) ON DELETE CASCADE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(user_id, favorite_type, team_id),
  UNIQUE(user_id, favorite_type, league_id),
  UNIQUE(user_id, favorite_type, player_id)
);

-- ============================================
-- NOTIFICATIONS TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY,
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  title VARCHAR(200) NOT NULL,
  message TEXT NOT NULL,
  type VARCHAR(50) DEFAULT 'general',
  match_id INTEGER REFERENCES matches(id) ON DELETE SET NULL,
  is_read BOOLEAN DEFAULT false,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ============================================
-- NOTIFICATION PREFERENCES TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS notification_preferences (
  id SERIAL PRIMARY KEY,
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  match_start BOOLEAN DEFAULT true,
  goals BOOLEAN DEFAULT true,
  halftime BOOLEAN DEFAULT true,
  fulltime BOOLEAN DEFAULT true,
  red_cards BOOLEAN DEFAULT true,
  favorite_team_only BOOLEAN DEFAULT false,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(user_id)
);

-- ============================================
-- PLAYER SEASON STATISTICS TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS player_statistics (
  id SERIAL PRIMARY KEY,
  player_id INTEGER REFERENCES players(id) ON DELETE CASCADE,
  league_id INTEGER REFERENCES leagues(id) ON DELETE CASCADE,
  team_id INTEGER REFERENCES teams(id) ON DELETE CASCADE,
  season INTEGER,
  appearances INTEGER DEFAULT 0,
  lineups INTEGER DEFAULT 0,
  minutes INTEGER DEFAULT 0,
  goals INTEGER DEFAULT 0,
  assists INTEGER DEFAULT 0,
  yellow_cards INTEGER DEFAULT 0,
  red_cards INTEGER DEFAULT 0,
  rating DECIMAL(4,2),
  shots_total INTEGER DEFAULT 0,
  shots_on INTEGER DEFAULT 0,
  passes_total INTEGER DEFAULT 0,
  passes_key INTEGER DEFAULT 0,
  passes_accuracy DECIMAL(5,2),
  tackles_total INTEGER DEFAULT 0,
  duels_won INTEGER DEFAULT 0,
  dribbles_attempts INTEGER DEFAULT 0,
  dribbles_success INTEGER DEFAULT 0,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(player_id, league_id, season)
);

-- ============================================
-- PLAYER MATCH STATS TABLE (per-fixture performance)
-- ============================================
CREATE TABLE IF NOT EXISTS player_match_stats (
  id SERIAL PRIMARY KEY,
  player_id INTEGER REFERENCES players(id) ON DELETE CASCADE,
  match_id  INTEGER REFERENCES matches(id)  ON DELETE CASCADE,
  team_id   INTEGER REFERENCES teams(id)    ON DELETE CASCADE,
  season    INTEGER,
  minutes   INTEGER DEFAULT 0,
  rating    DECIMAL(4,2),
  goals     INTEGER DEFAULT 0,
  assists   INTEGER DEFAULT 0,
  shots_total  INTEGER DEFAULT 0,
  shots_on     INTEGER DEFAULT 0,
  passes_key   INTEGER DEFAULT 0,
  tackles      INTEGER DEFAULT 0,
  dribbles_success INTEGER DEFAULT 0,
  yellow_cards INTEGER DEFAULT 0,
  red_cards    INTEGER DEFAULT 0,
  match_date   DATE,
  updated_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(player_id, match_id)
);

CREATE INDEX IF NOT EXISTS idx_pms_player_date ON player_match_stats(player_id, match_date DESC);
CREATE INDEX IF NOT EXISTS idx_pms_team_date   ON player_match_stats(team_id,   match_date DESC);

-- ============================================
-- PREDICTION HISTORY TABLE
-- ============================================
CREATE TABLE IF NOT EXISTS prediction_history (
  id SERIAL PRIMARY KEY,
  match_id INTEGER REFERENCES matches(id) ON DELETE CASCADE,
  home_team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL,
  away_team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL,
  predicted_outcome VARCHAR(20) NOT NULL,
  predicted_class VARCHAR(20) NOT NULL,
  home_win_prob DECIMAL(5,4),
  draw_prob DECIMAL(5,4),
  away_win_prob DECIMAL(5,4),
  confidence DECIMAL(5,4),
  actual_outcome VARCHAR(20),
  is_correct BOOLEAN,
  match_date DATE,
  resolved_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_prediction_history_match ON prediction_history(match_id);
CREATE INDEX IF NOT EXISTS idx_prediction_history_resolved ON prediction_history(resolved_at);
CREATE INDEX IF NOT EXISTS idx_prediction_history_created ON prediction_history(created_at);

-- ============================================
-- PUSH SUBSCRIPTIONS TABLE (Web Push API)
-- ============================================
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id          SERIAL PRIMARY KEY,
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint    TEXT NOT NULL,
  p256dh      TEXT,
  auth        TEXT,
  created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(user_id, endpoint)
);
CREATE INDEX IF NOT EXISTS idx_push_subs_user ON push_subscriptions(user_id);

-- ============================================
-- INDEXES FOR PERFORMANCE
-- ============================================
CREATE INDEX IF NOT EXISTS idx_matches_date ON matches(match_date);
CREATE INDEX IF NOT EXISTS idx_matches_status ON matches(status_short);
CREATE INDEX IF NOT EXISTS idx_matches_league ON matches(league_id);
CREATE INDEX IF NOT EXISTS idx_matches_teams ON matches(home_team_id, away_team_id);
CREATE INDEX IF NOT EXISTS idx_standings_league_season ON standings(league_id, season);
CREATE INDEX IF NOT EXISTS idx_players_team ON players(team_id);
CREATE INDEX IF NOT EXISTS idx_match_events_match ON match_events(match_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read);
CREATE INDEX IF NOT EXISTS idx_user_favorites_user ON user_favorites(user_id);
CREATE INDEX IF NOT EXISTS idx_player_statistics_player ON player_statistics(player_id);

-- ============================================
-- UPDATED_AT TRIGGER FUNCTION
-- ============================================
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = CURRENT_TIMESTAMP;
  RETURN NEW;
END;
$$ language 'plpgsql';

-- Apply trigger to relevant tables
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOR tbl IN SELECT unnest(ARRAY['users','leagues','teams','players','matches','standings'])
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS update_%s_updated_at ON %s', tbl, tbl);
    EXECUTE format(
      'CREATE TRIGGER update_%s_updated_at BEFORE UPDATE ON %s FOR EACH ROW EXECUTE FUNCTION update_updated_at_column()',
      tbl, tbl
    );
  END LOOP;
END;
$$;
`;

async function migrate() {
  try {
    console.log('Running database migrations...');
    await pool.query(migration);
    console.log('Migrations completed successfully!');
  } catch (error) {
    console.error('Migration failed:', error.message);
  } finally {
    await pool.end();
  }
}

migrate();
