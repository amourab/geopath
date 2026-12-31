import crypto from 'node:crypto';
import { NextRequest } from 'next/server';
import { getDb } from './db';

const COOKIE_NAME = 'geopath_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 14; // 14 days

export interface AuthUser {
  id: string;
  username: string;
  email: string;
  role: 'player' | 'teacher' | 'admin';
  xp: number;
  level: number;
  is_banned: number;
}

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function createSessionToken(userId: string): { token: string; expiresAt: number } {
  const db = getDb();
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(token);
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;
  db.prepare(
    'INSERT INTO auth_sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
  ).run(tokenHash, userId, expiresAt, now);
  return { token, expiresAt };
}

export function revokeSessionToken(token: string): void {
  const db = getDb();
  db.prepare('DELETE FROM auth_sessions WHERE token_hash = ?').run(hashToken(token));
}

export function getUserByToken(token: string | undefined): AuthUser | null {
  if (!token) return null;
  const db = getDb();
  const tokenHash = hashToken(token);
  const row = db
    .prepare(
      `SELECT u.id, u.username, u.email, u.role, u.xp, u.level, u.is_banned, s.expires_at
       FROM auth_sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as (AuthUser & { expires_at: number }) | undefined;

  if (!row) return null;
  if (row.expires_at < Date.now() || row.is_banned) return null;
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    role: row.role,
    xp: row.xp,
    level: row.level,
    is_banned: row.is_banned,
  };
}

export function getSessionUser(req: NextRequest): AuthUser | null {
  const token = req.cookies.get(COOKIE_NAME)?.value;
  return getUserByToken(token);
}

export function buildSessionCookieHeader(token: string, maxAgeSeconds = SESSION_TTL_MS / 1000): string {
  return `${COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(maxAgeSeconds)}`;
}

export function buildClearSessionCookieHeader(): string {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

export function awardUserXp(userId: string, deltaXp: number): { xp: number; level: number } {
  const db = getDb();
  const user = db.prepare('SELECT xp FROM users WHERE id = ?').get(userId) as { xp: number } | undefined;
  if (!user) return { xp: 0, level: 1 };
  const nextXp = Math.max(0, user.xp + deltaXp);
  const nextLevel = Math.floor(Math.sqrt(nextXp / 120)) + 1;
  db.prepare('UPDATE users SET xp = ?, level = ? WHERE id = ?').run(nextXp, nextLevel, userId);
  return { xp: nextXp, level: nextLevel };
}
