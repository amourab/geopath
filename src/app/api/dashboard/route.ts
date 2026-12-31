import { NextRequest, NextResponse } from 'next/server';
import { getAllDatasetsWithOverrides } from '@/data/datasetStore';
import { ACHIEVEMENTS_CATALOG } from '@/engine/modes';
import { getSessionUser } from '@/server/auth';
import { getDb } from '@/server/db';

export async function GET(req: NextRequest) {
  const user = getSessionUser(req);
  const db = getDb();
  const datasets = getAllDatasetsWithOverrides();

  // If guest, return demo showcase telemetry from explorer profile + clear sign-in prompt
  const targetUserId = user?.id ?? 'usr-explorer';
  const isDemoPreview = !user;

  const profile = db
    .prepare('SELECT id, username, role, xp, level, created_at FROM users WHERE id = ?')
    .get(targetUserId) as
    | { id: string; username: string; role: string; xp: number; level: number; created_at: number }
    | undefined;

  const runs = db
    .prepare(
      `SELECT id, region_id, mode, difficulty, status, score, normalized_score,
              elapsed_seconds, errors, hints_used, completed_count, total_count, created_at, completed_at
       FROM game_sessions
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT 100`
    )
    .all(targetUserId) as Array<{
    id: string;
    region_id: string;
    mode: string;
    difficulty: string;
    status: string;
    score: number;
    normalized_score: number;
    elapsed_seconds: number;
    errors: number;
    hints_used: number;
    completed_count: number;
    total_count: number;
    created_at: number;
    completed_at: number | null;
  }>;

  const wonRuns = runs.filter((r) => r.status === 'won');
  const regionsMastered = Array.from(new Set(wonRuns.map((r) => r.region_id)));
  const avgCompletionTime =
    wonRuns.length > 0
      ? Math.round(wonRuns.reduce((s, r) => s + r.elapsed_seconds, 0) / wonRuns.length)
      : 0;

  const masteryRows = db
    .prepare(
      `SELECT region_id, territory_id, visits, errors, quiz_correct, quiz_wrong,
              ease_factor, interval_days, repetitions, next_review_at
       FROM territory_mastery
       WHERE user_id = ?`
    )
    .all(targetUserId) as Array<{
    region_id: string;
    territory_id: string;
    visits: number;
    errors: number;
    quiz_correct: number;
    quiz_wrong: number;
    ease_factor: number;
    interval_days: number;
    repetitions: number;
    next_review_at: number;
  }>;

  const totalQuizCorrect = masteryRows.reduce((s, m) => s + m.quiz_correct, 0);
  const totalQuizWrong = masteryRows.reduce((s, m) => s + m.quiz_wrong, 0);
  const quizAccuracy =
    totalQuizCorrect + totalQuizWrong > 0
      ? Math.round((totalQuizCorrect / (totalQuizCorrect + totalQuizWrong)) * 100)
      : 100;

  const misidentified = [...masteryRows]
    .filter((m) => m.errors + m.quiz_wrong > 0)
    .sort((a, b) => b.errors + b.quiz_wrong - (a.errors + a.quiz_wrong))
    .slice(0, 10)
    .map((m) => {
      const ds = datasets[m.region_id];
      const t = ds?.territories.find((x) => x.id === m.territory_id);
      return {
        ...m,
        regionName: ds?.name ?? m.region_id,
        territoryName: t?.name ?? m.territory_id,
      };
    });

  const reviewQueue = [...masteryRows]
    .sort((a, b) => a.next_review_at - b.next_review_at)
    .slice(0, 8)
    .map((m) => {
      const ds = datasets[m.region_id];
      const t = ds?.territories.find((x) => x.id === m.territory_id);
      return {
        ...m,
        regionName: ds?.name ?? m.region_id,
        territoryName: t?.name ?? m.territory_id,
      };
    });

  const mistakes = db
    .prepare(
      `SELECT mistake_type, COUNT(*) as count
       FROM mistake_log
       WHERE user_id = ?
       GROUP BY mistake_type
       ORDER BY count DESC`
    )
    .all(targetUserId) as Array<{ mistake_type: string; count: number }>;

  const achievements = db
    .prepare('SELECT achievement_id, unlocked_at FROM user_achievements WHERE user_id = ?')
    .all(targetUserId) as Array<{ achievement_id: string; unlocked_at: number }>;

  // Personal World Mastery Map: map ISO3 country codes to mastery level (0..100)
  const worldMastery: Record<string, number> = {};
  const regionToIso3: Record<string, string> = {
    'nigeria-adm1': 'NGA',
    'nigeria-zones': 'NGA',
    'usa-adm1': 'USA',
    'canada-adm1': 'CAN',
    'germany-adm1': 'DEU',
    'brazil-adm1': 'BRA',
    'india-adm1': 'IND',
  };

  for (const r of wonRuns) {
    const iso = regionToIso3[r.region_id];
    if (iso) worldMastery[iso] = 100;
    const ds = datasets[r.region_id];
    if (ds && (ds.category === 'continent' || ds.category === 'world')) {
      for (const tid of ds.mainlandTerritoryIds) {
        worldMastery[tid] = Math.max(worldMastery[tid] ?? 0, 90);
      }
    }
  }
  for (const m of masteryRows) {
    const iso = regionToIso3[m.region_id] ?? (m.territory_id.length === 3 ? m.territory_id : null);
    if (iso && m.visits > 0) {
      worldMastery[iso] = Math.max(worldMastery[iso] ?? 0, Math.min(85, 30 + m.visits * 15));
    }
  }

  // Global rank
  const rankRows = db
    .prepare('SELECT id FROM users ORDER BY xp DESC')
    .all() as Array<{ id: string }>;
  const globalRank = Math.max(1, rankRows.findIndex((r) => r.id === targetUserId) + 1);

  return NextResponse.json({
    isDemoPreview,
    profile,
    globalRank,
    totalPlayers: rankRows.length,
    summary: {
      totalRuns: runs.length,
      wins: wonRuns.length,
      regionsMasteredCount: regionsMastered.length,
      regionsMastered,
      subdivisionsVisited: masteryRows.filter((m) => m.visits > 0).length,
      quizAccuracy,
      totalQuizCorrect,
      totalQuizWrong,
      avgCompletionTime,
    },
    worldMastery,
    misidentified,
    reviewQueue,
    commonMistakes: mistakes,
    recentRuns: runs.slice(0, 15),
    achievements: ACHIEVEMENTS_CATALOG.map((a) => ({
      ...a,
      unlockedAt: achievements.find((u) => u.achievement_id === a.id)?.unlocked_at ?? null,
    })),
  });
}
