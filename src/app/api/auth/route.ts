import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getDb, hashPassword, verifyPassword } from '@/server/db';
import {
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  createSessionToken,
  getSessionUser,
  revokeSessionToken,
} from '@/server/auth';

export async function GET(req: NextRequest) {
  const user = getSessionUser(req);
  if (!user) {
    return NextResponse.json({ user: null });
  }
  const db = getDb();
  const achievements = db
    .prepare('SELECT achievement_id, unlocked_at FROM user_achievements WHERE user_id = ?')
    .all(user.id);
  const completedCount = db
    .prepare("SELECT COUNT(*) as cnt FROM game_sessions WHERE user_id = ? AND status = 'won'")
    .get(user.id) as { cnt: number };

  return NextResponse.json({
    user: {
      ...user,
      achievements,
      winsCount: completedCount.cnt,
    },
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      action: 'login' | 'register' | 'logout';
      email?: string;
      username?: string;
      password?: string;
      role?: 'player' | 'teacher';
    };

    if (body.action === 'logout') {
      const token = req.cookies.get('geopath_session')?.value;
      if (token) revokeSessionToken(token);
      const res = NextResponse.json({ ok: true });
      res.headers.set('Set-Cookie', buildClearSessionCookieHeader());
      return res;
    }

    const db = getDb();

    if (body.action === 'register') {
      const email = (body.email || '').trim().toLowerCase();
      const username = (body.username || '').trim();
      const password = body.password || '';
      const role = body.role === 'teacher' ? 'teacher' : 'player';

      if (!email.includes('@') || username.length < 3 || password.length < 6) {
        return NextResponse.json(
          { error: 'Provide a valid email, username (3+ chars), and password (6+ chars).' },
          { status: 400 }
        );
      }

      const dup = db
        .prepare('SELECT id FROM users WHERE email = ? OR username = ?')
        .get(email, username);
      if (dup) {
        return NextResponse.json(
          { error: 'An account with that email or username already exists.' },
          { status: 409 }
        );
      }

      const id = crypto.randomUUID();
      db.prepare(
        'INSERT INTO users (id, username, email, password_hash, role, xp, level, created_at) VALUES (?, ?, ?, ?, ?, 0, 1, ?)'
      ).run(id, username, email, hashPassword(password), role, Date.now());

      const { token } = createSessionToken(id);
      const res = NextResponse.json({
        user: { id, username, email, role, xp: 0, level: 1 },
      });
      res.headers.set('Set-Cookie', buildSessionCookieHeader(token));
      return res;
    }

    if (body.action === 'login') {
      const identifier = (body.email || body.username || '').trim().toLowerCase();
      const password = body.password || '';
      const row = db
        .prepare(
          'SELECT id, username, email, password_hash, role, xp, level, is_banned FROM users WHERE LOWER(email) = ? OR LOWER(username) = ?'
        )
        .get(identifier, identifier) as
        | {
            id: string;
            username: string;
            email: string;
            password_hash: string;
            role: 'player' | 'teacher' | 'admin';
            xp: number;
            level: number;
            is_banned: number;
          }
        | undefined;

      if (!row || !verifyPassword(password, row.password_hash)) {
        return NextResponse.json({ error: 'Invalid credentials.' }, { status: 401 });
      }
      if (row.is_banned) {
        return NextResponse.json({ error: 'This account has been suspended.' }, { status: 403 });
      }

      const { token } = createSessionToken(row.id);
      const res = NextResponse.json({
        user: {
          id: row.id,
          username: row.username,
          email: row.email,
          role: row.role,
          xp: row.xp,
          level: row.level,
        },
      });
      res.headers.set('Set-Cookie', buildSessionCookieHeader(token));
      return res;
    }

    return NextResponse.json({ error: 'Unsupported auth action' }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Authentication failed' },
      { status: 500 }
    );
  }
}
