import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = path.join(process.cwd(), 'data');
const DB_PATH = process.env.GEOPATH_DB_PATH || path.join(DATA_DIR, 'geopath.sqlite');

let dbInstance: DatabaseSync | null = null;

export function hashPassword(password: string, salt?: string): string {
  const actualSalt = salt ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, actualSalt, 64).toString('hex');
  return `${actualSalt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, key] = stored.split(':');
  if (!salt || !key) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  if (DB_PATH !== ':memory:') {
    fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  }
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'player',
      xp INTEGER NOT NULL DEFAULT 0,
      level INTEGER NOT NULL DEFAULT 1,
      is_banned INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS auth_sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS game_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      guest_name TEXT,
      region_id TEXT NOT NULL,
      mode TEXT NOT NULL,
      difficulty TEXT NOT NULL,
      config_json TEXT NOT NULL,
      state_json TEXT NOT NULL,
      status TEXT NOT NULL,
      score INTEGER NOT NULL DEFAULT 0,
      normalized_score INTEGER NOT NULL DEFAULT 0,
      elapsed_seconds INTEGER NOT NULL DEFAULT 0,
      errors INTEGER NOT NULL DEFAULT 0,
      hints_used INTEGER NOT NULL DEFAULT 0,
      completed_count INTEGER NOT NULL DEFAULT 0,
      total_count INTEGER NOT NULL DEFAULT 0,
      daily_date TEXT,
      room_code TEXT,
      created_at INTEGER NOT NULL,
      completed_at INTEGER
    );

    CREATE INDEX IF NOT EXISTS idx_gs_lb ON game_sessions(region_id, mode, status, score DESC);
    CREATE INDEX IF NOT EXISTS idx_gs_user ON game_sessions(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS user_achievements (
      user_id TEXT NOT NULL,
      achievement_id TEXT NOT NULL,
      unlocked_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, achievement_id)
    );

    CREATE TABLE IF NOT EXISTS territory_mastery (
      user_id TEXT NOT NULL,
      region_id TEXT NOT NULL,
      territory_id TEXT NOT NULL,
      visits INTEGER NOT NULL DEFAULT 0,
      errors INTEGER NOT NULL DEFAULT 0,
      quiz_correct INTEGER NOT NULL DEFAULT 0,
      quiz_wrong INTEGER NOT NULL DEFAULT 0,
      ease_factor REAL NOT NULL DEFAULT 2.5,
      interval_days REAL NOT NULL DEFAULT 1,
      repetitions INTEGER NOT NULL DEFAULT 0,
      next_review_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, region_id, territory_id)
    );

    CREATE TABLE IF NOT EXISTS mistake_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT,
      region_id TEXT NOT NULL,
      territory_id TEXT NOT NULL,
      mistake_type TEXT NOT NULL,
      detail TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS daily_challenges (
      date_str TEXT PRIMARY KEY,
      region_id TEXT NOT NULL,
      config_json TEXT NOT NULL,
      created_by TEXT,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tournaments (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      region_id TEXT NOT NULL,
      mode TEXT NOT NULL,
      difficulty TEXT NOT NULL,
      config_json TEXT NOT NULL,
      starts_at INTEGER NOT NULL,
      ends_at INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'active'
    );

    CREATE TABLE IF NOT EXISTS classrooms (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      teacher_id TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS classroom_members (
      classroom_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      display_alias TEXT NOT NULL,
      joined_at INTEGER NOT NULL,
      PRIMARY KEY (classroom_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS classroom_assignments (
      id TEXT PRIMARY KEY,
      classroom_id TEXT NOT NULL,
      title TEXT NOT NULL,
      region_id TEXT NOT NULL,
      mode TEXT NOT NULL,
      difficulty TEXT NOT NULL,
      config_json TEXT NOT NULL,
      due_at INTEGER,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_edge_overrides (
      id TEXT PRIMARY KEY,
      region_id TEXT NOT NULL,
      from_id TEXT NOT NULL,
      to_id TEXT NOT NULL,
      action TEXT NOT NULL,
      edge_json TEXT,
      updated_by TEXT,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_custom_questions (
      id TEXT PRIMARY KEY,
      region_id TEXT NOT NULL,
      territory_id TEXT NOT NULL,
      question_json TEXT NOT NULL,
      source TEXT NOT NULL,
      updated_by TEXT,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_dataset_versions (
      id TEXT PRIMARY KEY,
      region_id TEXT NOT NULL,
      version TEXT NOT NULL,
      notes TEXT NOT NULL,
      custom_dataset_json TEXT,
      updated_by TEXT,
      updated_at INTEGER NOT NULL
    );
  `);

  seedDefaults(db);
  dbInstance = db;
  return db;
}

export function resetDbForTests() {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

function seedDefaults(db: DatabaseSync) {
  const existing = db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number };
  if (existing.cnt > 0) return;

  const now = Date.now();
  const insertUser = db.prepare(
    'INSERT INTO users (id, username, email, password_hash, role, xp, level, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  );

  // Sample NPC leaderboard profiles use unguessable runtime-generated hashes (no hardcoded credentials!)
  const randomHash = () => hashPassword(crypto.randomBytes(24).toString('hex'));

  insertUser.run(
    'usr-explorer',
    'NaijaPathfinder',
    'pathfinder@example.invalid',
    randomHash(),
    'player',
    1950,
    5,
    now - 86400_000 * 14
  );
  insertUser.run(
    'usr-rival1',
    'LagosCartographer',
    'cartographer@example.invalid',
    randomHash(),
    'player',
    3600,
    8,
    now - 86400_000 * 10
  );
  insertUser.run(
    'usr-rival2',
    'EulerNavigator',
    'euler@example.invalid',
    randomHash(),
    'player',
    5100,
    11,
    now - 86400_000 * 8
  );

  // Seed sample verified completed runs for global/regional leaderboards
  const insertSession = db.prepare(`
    INSERT INTO game_sessions (
      id, user_id, guest_name, region_id, mode, difficulty, config_json, state_json,
      status, score, normalized_score, elapsed_seconds, errors, hints_used,
      completed_count, total_count, daily_date, room_code, created_at, completed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const sampleRuns = [
    ['seed-ng-1', 'usr-rival2', 'EulerNavigator', 'nigeria-adm1', 'classic', 'expert', 16200, 4432, 166, 0, 0, 37, 37],
    ['seed-ng-2', 'usr-rival1', 'LagosCartographer', 'nigeria-adm1', 'classic', 'advanced', 10640, 4373, 198, 0, 1, 37, 37],
    ['seed-ng-3', 'usr-explorer', 'NaijaPathfinder', 'nigeria-adm1', 'classic', 'intermediate', 7820, 4285, 224, 1, 1, 37, 37],
    ['seed-us-1', 'usr-rival2', 'EulerNavigator', 'usa-adm1', 'fixed_destination', 'advanced', 13200, 4763, 245, 0, 0, 48, 48],
    ['seed-br-1', 'usr-rival1', 'LagosCartographer', 'brazil-adm1', 'classic', 'intermediate', 6450, 4138, 175, 0, 0, 27, 27],
    ['seed-de-1', 'usr-explorer', 'NaijaPathfinder', 'germany-adm1', 'classic', 'beginner', 3180, 4250, 82, 0, 0, 14, 14],
    ['seed-af-1', 'usr-rival2', 'EulerNavigator', 'africa-adm0', 'survival', 'expert', 17400, 4690, 232, 0, 0, 36, 36],
  ] as const;

  for (const r of sampleRuns) {
    insertSession.run(
      r[0], r[1], r[2], r[3], r[4], r[5],
      JSON.stringify({ regionId: r[3], mode: r[4], difficulty: r[5] }),
      JSON.stringify({ status: 'won', score: r[6] }),
      'won', r[6], r[7], r[8], r[9], r[10], r[11], r[12],
      null, null, now - 86400_000 * 2, now - 86400_000 * 2 + r[8] * 1000
    );
  }

  // Seed Weekly & Monthly Tournaments
  const insertTourney = db.prepare(
    'INSERT INTO tournaments (id, title, region_id, mode, difficulty, config_json, starts_at, ends_at, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  insertTourney.run(
    'trn-weekly-ng',
    'Weekly Nigeria Hamiltonian Cup',
    'nigeria-adm1',
    'fixed_destination',
    'advanced',
    JSON.stringify({ regionId: 'nigeria-adm1', mode: 'fixed_destination', difficulty: 'advanced' }),
    now - 86400_000 * 2,
    now + 86400_000 * 5,
    'active'
  );
  insertTourney.run(
    'trn-monthly-af',
    'Monthly Continental Pathfinder Championship',
    'africa-adm0',
    'survival',
    'expert',
    JSON.stringify({ regionId: 'africa-adm0', mode: 'survival', difficulty: 'expert' }),
    now - 86400_000 * 5,
    now + 86400_000 * 25,
    'active'
  );

  // Seed achievement for sample leaderboard profile
  db.prepare('INSERT OR IGNORE INTO user_achievements (user_id, achievement_id, unlocked_at) VALUES (?, ?, ?)').run(
    'usr-explorer',
    'nigerian_champion',
    now - 86400_000 * 2
  );
}
