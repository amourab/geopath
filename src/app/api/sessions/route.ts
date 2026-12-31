import { NextRequest, NextResponse } from 'next/server';
import { getSessionUser } from '@/server/auth';
import { getDb } from '@/server/db';
import { startAuthoritativeSession } from '@/server/gameService';
import { ConnectivityRules, DifficultyLevel, GameMode } from '@/engine/types';

export async function GET(req: NextRequest) {
  const user = getSessionUser(req);
  if (!user) return NextResponse.json({ sessions: [] });
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, region_id, mode, difficulty, status, score, normalized_score,
              elapsed_seconds, errors, hints_used, completed_count, total_count, created_at, completed_at
       FROM game_sessions
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT 30`
    )
    .all(user.id);
  return NextResponse.json({ sessions: rows });
}

export async function POST(req: NextRequest) {
  try {
    const user = getSessionUser(req);
    const body = (await req.json()) as {
      regionId: string;
      mode: GameMode;
      difficulty: DifficultyLevel;
      rules?: Partial<ConnectivityRules>;
      activeTerritoryIds?: string[];
      startId?: string | null;
      endId?: string | null;
      seed?: string;
      dailyDate?: string;
      roomCode?: string;
      expeditionStageId?: string;
      impossiblePresetId?: string;
      guestName?: string;
    };

    const state = startAuthoritativeSession({
      userId: user?.id ?? null,
      guestName: user?.username ?? body.guestName ?? 'Guest Explorer',
      regionId: body.regionId || 'nigeria-adm1',
      mode: body.mode || 'classic',
      difficulty: body.difficulty || 'beginner',
      rules: body.rules,
      activeTerritoryIds: body.activeTerritoryIds,
      startId: body.startId,
      endId: body.endId,
      seed: body.seed,
      dailyDate: body.dailyDate,
      roomCode: body.roomCode,
      expeditionStageId: body.expeditionStageId,
      impossiblePresetId: body.impossiblePresetId,
    });

    return NextResponse.json({ session: state });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to start session' },
      { status: 400 }
    );
  }
}
