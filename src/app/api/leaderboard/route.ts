import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/server/db';
import { getTodayUtcDateStr } from '@/server/gameService';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const regionId = searchParams.get('regionId');
  const mode = searchParams.get('mode');
  const scope = searchParams.get('scope') || 'global'; // 'global' | 'daily' | 'region'

  const db = getDb();
  let rows: unknown[] = [];

  if (scope === 'daily') {
    const dateStr = searchParams.get('date') || getTodayUtcDateStr();
    rows = db
      .prepare(
        `SELECT g.id, COALESCE(u.username, g.guest_name, 'Explorer') as player_name,
                g.region_id, g.mode, g.difficulty, g.score, g.normalized_score,
                g.elapsed_seconds, g.errors, g.hints_used, g.completed_count, g.total_count, g.completed_at
         FROM game_sessions g
         LEFT JOIN users u ON u.id = g.user_id
         WHERE g.status = 'won' AND g.daily_date = ?
         ORDER BY g.score DESC, g.elapsed_seconds ASC
         LIMIT 50`
      )
      .all(dateStr);
  } else if (regionId) {
    rows = mode
      ? db
          .prepare(
            `SELECT g.id, COALESCE(u.username, g.guest_name, 'Explorer') as player_name,
                    g.region_id, g.mode, g.difficulty, g.score, g.normalized_score,
                    g.elapsed_seconds, g.errors, g.hints_used, g.completed_count, g.total_count, g.completed_at
             FROM game_sessions g
             LEFT JOIN users u ON u.id = g.user_id
             WHERE g.status = 'won' AND g.region_id = ? AND g.mode = ?
             ORDER BY g.score DESC, g.elapsed_seconds ASC
             LIMIT 50`
          )
          .all(regionId, mode)
      : db
          .prepare(
            `SELECT g.id, COALESCE(u.username, g.guest_name, 'Explorer') as player_name,
                    g.region_id, g.mode, g.difficulty, g.score, g.normalized_score,
                    g.elapsed_seconds, g.errors, g.hints_used, g.completed_count, g.total_count, g.completed_at
             FROM game_sessions g
             LEFT JOIN users u ON u.id = g.user_id
             WHERE g.status = 'won' AND g.region_id = ?
             ORDER BY g.score DESC, g.elapsed_seconds ASC
             LIMIT 50`
          )
          .all(regionId);
  } else {
    rows = db
      .prepare(
        `SELECT g.id, COALESCE(u.username, g.guest_name, 'Explorer') as player_name,
                g.region_id, g.mode, g.difficulty, g.score, g.normalized_score,
                g.elapsed_seconds, g.errors, g.hints_used, g.completed_count, g.total_count, g.completed_at
         FROM game_sessions g
         LEFT JOIN users u ON u.id = g.user_id
         WHERE g.status = 'won'
         ORDER BY g.normalized_score DESC, g.score DESC
         LIMIT 50`
      )
      .all();
  }

  const tournaments = db
    .prepare('SELECT * FROM tournaments ORDER BY starts_at DESC LIMIT 10')
    .all();

  return NextResponse.json({ entries: rows, tournaments });
}
