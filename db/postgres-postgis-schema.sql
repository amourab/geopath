-- GeoPath: Production PostgreSQL 16 + PostGIS 3.4 Schema
-- Enables authoritative spatial geometry storage, deterministic ST_Touches/ST_Length
-- adjacency computation, multiplayer integrity, classroom analytics, and dataset versioning.

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Users & Role-Based Access Control
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username VARCHAR(40) UNIQUE NOT NULL,
  email VARCHAR(255) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role VARCHAR(20) NOT NULL DEFAULT 'player' CHECK (role IN ('player', 'teacher', 'admin')),
  xp INTEGER NOT NULL DEFAULT 0,
  level INTEGER NOT NULL DEFAULT 1,
  is_banned BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Versioned Authoritative Geographical Datasets (PostGIS Geometry)
CREATE TABLE IF NOT EXISTS region_datasets (
  id VARCHAR(64) PRIMARY KEY,
  slug VARCHAR(64) UNIQUE NOT NULL,
  name VARCHAR(120) NOT NULL,
  subtitle TEXT NOT NULL,
  category VARCHAR(24) NOT NULL CHECK (category IN ('country', 'continent', 'world', 'subregion')),
  admin_level SMALLINT NOT NULL,
  version VARCHAR(32) NOT NULL,
  source TEXT NOT NULL,
  license TEXT NOT NULL,
  sovereignty_note TEXT,
  benchmark_seconds INTEGER NOT NULL DEFAULT 180,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS territories (
  id VARCHAR(32) PRIMARY KEY,
  region_id VARCHAR(64) NOT NULL REFERENCES region_datasets(id) ON DELETE CASCADE,
  code VARCHAR(16) NOT NULL,
  name VARCHAR(120) NOT NULL,
  admin_level SMALLINT NOT NULL,
  region_group VARCHAR(64),
  geom GEOMETRY(MultiPolygon, 4326) NOT NULL,
  centroid GEOMETRY(Point, 4326) GENERATED ALWAYS AS (ST_PointOnSurface(geom)) STORED,
  area_km2 DOUBLE PRECISION NOT NULL,
  is_island BOOLEAN NOT NULL DEFAULT FALSE,
  is_mainland BOOLEAN NOT NULL DEFAULT TRUE,
  facts_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_territories_region ON territories(region_id);
CREATE INDEX IF NOT EXISTS idx_territories_geom ON territories USING GIST(geom);

CREATE TABLE IF NOT EXISTS boundary_edges (
  id BIGSERIAL PRIMARY KEY,
  region_id VARCHAR(64) NOT NULL REFERENCES region_datasets(id) ON DELETE CASCADE,
  from_territory_id VARCHAR(32) NOT NULL REFERENCES territories(id) ON DELETE CASCADE,
  to_territory_id VARCHAR(32) NOT NULL REFERENCES territories(id) ON DELETE CASCADE,
  edge_types TEXT[] NOT NULL, -- e.g. ARRAY['land','road'] or ARRAY['corner'] or ARRAY['bridge']
  border_length_km DOUBLE PRECISION,
  transport_label TEXT,
  highway_code TEXT,
  verified BOOLEAN NOT NULL DEFAULT TRUE,
  note TEXT,
  UNIQUE (region_id, from_territory_id, to_territory_id)
);

-- Helper PostGIS function: deterministically distinguish true shared land boundaries
-- (1D LineString intersection) from single-point diagonal corners (0D Point intersection)!
CREATE OR REPLACE FUNCTION compute_region_adjacency(p_region_id VARCHAR)
RETURNS TABLE(from_id VARCHAR, to_id VARCHAR, contact_dim INTEGER, shared_km DOUBLE PRECISION) AS $$
  SELECT
    a.id AS from_id,
    b.id AS to_id,
    ST_Dimension(ST_Intersection(a.geom, b.geom)) AS contact_dim,
    ROUND((ST_Length(ST_Intersection(a.geom, b.geom)::geography) / 1000.0)::numeric, 2)::double precision AS shared_km
  FROM territories a
  JOIN territories b
    ON a.region_id = p_region_id
   AND b.region_id = p_region_id
   AND a.id < b.id
   AND ST_Touches(a.geom, b.geom);
$$ LANGUAGE SQL STABLE;

-- 3. Authoritative Server-Validated Game Sessions & Leaderboards
CREATE TABLE IF NOT EXISTS game_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  guest_name VARCHAR(64),
  region_id VARCHAR(64) NOT NULL,
  mode VARCHAR(32) NOT NULL,
  difficulty VARCHAR(24) NOT NULL,
  config_json JSONB NOT NULL,
  state_json JSONB NOT NULL,
  status VARCHAR(16) NOT NULL CHECK (status IN ('ready', 'playing', 'paused', 'won', 'lost')),
  score INTEGER NOT NULL DEFAULT 0,
  normalized_score INTEGER NOT NULL DEFAULT 0,
  elapsed_seconds INTEGER NOT NULL DEFAULT 0,
  errors INTEGER NOT NULL DEFAULT 0,
  hints_used INTEGER NOT NULL DEFAULT 0,
  completed_count INTEGER NOT NULL DEFAULT 0,
  total_count INTEGER NOT NULL DEFAULT 0,
  daily_date DATE,
  room_code VARCHAR(16),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_sessions_leaderboard
  ON game_sessions(region_id, mode, status, score DESC);
CREATE INDEX IF NOT EXISTS idx_sessions_daily
  ON game_sessions(daily_date, status, score DESC);

-- 4. Educational Spaced Repetition, Mastery & Achievements
CREATE TABLE IF NOT EXISTS territory_mastery (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  region_id VARCHAR(64) NOT NULL,
  territory_id VARCHAR(32) NOT NULL,
  visits INTEGER NOT NULL DEFAULT 0,
  errors INTEGER NOT NULL DEFAULT 0,
  quiz_correct INTEGER NOT NULL DEFAULT 0,
  quiz_wrong INTEGER NOT NULL DEFAULT 0,
  ease_factor DOUBLE PRECISION NOT NULL DEFAULT 2.5,
  interval_days DOUBLE PRECISION NOT NULL DEFAULT 1,
  repetitions INTEGER NOT NULL DEFAULT 0,
  next_review_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, region_id, territory_id)
);

CREATE TABLE IF NOT EXISTS user_achievements (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  achievement_id VARCHAR(64) NOT NULL,
  unlocked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, achievement_id)
);

CREATE TABLE IF NOT EXISTS mistake_log (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  region_id VARCHAR(64) NOT NULL,
  territory_id VARCHAR(32) NOT NULL,
  mistake_type VARCHAR(32) NOT NULL,
  detail TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Daily Challenges, Tournaments & Classroom Mode
CREATE TABLE IF NOT EXISTS daily_challenges (
  date_str DATE PRIMARY KEY,
  region_id VARCHAR(64) NOT NULL,
  config_json JSONB NOT NULL,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tournaments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title VARCHAR(160) NOT NULL,
  region_id VARCHAR(64) NOT NULL,
  mode VARCHAR(32) NOT NULL,
  difficulty VARCHAR(24) NOT NULL,
  config_json JSONB NOT NULL,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'active'
);

CREATE TABLE IF NOT EXISTS classrooms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(12) UNIQUE NOT NULL,
  name VARCHAR(120) NOT NULL,
  teacher_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS classroom_members (
  classroom_id UUID NOT NULL REFERENCES classrooms(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  display_alias VARCHAR(64) NOT NULL, -- Privacy-safe alias for teacher dashboards
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (classroom_id, user_id)
);

CREATE TABLE IF NOT EXISTS classroom_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  classroom_id UUID NOT NULL REFERENCES classrooms(id) ON DELETE CASCADE,
  title VARCHAR(160) NOT NULL,
  region_id VARCHAR(64) NOT NULL,
  mode VARCHAR(32) NOT NULL,
  difficulty VARCHAR(24) NOT NULL,
  config_json JSONB NOT NULL,
  due_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
