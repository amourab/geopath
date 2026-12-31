import { NextRequest, NextResponse } from 'next/server';
import { getAllDatasetsWithOverrides } from '@/data/datasetStore';
import { buildImpossiblePresets } from '@/engine/modes';
import { awardUserXp, getSessionUser } from '@/server/auth';
import { getDb } from '@/server/db';
import {
  checkMoveSafetyServer,
  loadSessionState,
  requestSessionHint,
  revealVerifiedSolution,
  submitAuthoritativeMove,
  undoSessionMove,
} from '@/server/gameService';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const loaded = loadSessionState(id);
  if (!loaded) {
    return NextResponse.json({ error: 'Session not found' }, { status: 404 });
  }
  return NextResponse.json({ session: loaded.state });
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const user = getSessionUser(req);
    const body = (await req.json()) as {
      action: 'move' | 'hint' | 'undo' | 'check_safety' | 'reveal_solution' | 'impossible_answer';
      targetId?: string;
      elapsedSeconds?: number;
      quizPassed?: boolean;
      presetId?: string;
      selectedCategory?: string;
    };

    if (body.action === 'move') {
      if (!body.targetId) {
        return NextResponse.json({ error: 'targetId is required' }, { status: 400 });
      }
      const outcome = submitAuthoritativeMove({
        sessionId: id,
        targetId: body.targetId,
        requestingUserId: user?.id ?? null,
        clientElapsedSeconds: body.elapsedSeconds,
        quizPassed: body.quizPassed,
      });
      return NextResponse.json(outcome);
    }

    if (body.action === 'hint') {
      const result = requestSessionHint(id);
      return NextResponse.json(result);
    }

    if (body.action === 'undo') {
      const state = undoSessionMove(id);
      return NextResponse.json({ state });
    }

    if (body.action === 'check_safety' && body.targetId) {
      const safety = checkMoveSafetyServer(id, body.targetId);
      return NextResponse.json(safety);
    }

    if (body.action === 'reveal_solution') {
      const verdict = revealVerifiedSolution(id);
      return NextResponse.json(verdict);
    }

    if (body.action === 'impossible_answer' && body.presetId && body.selectedCategory) {
      const presets = buildImpossiblePresets(getAllDatasetsWithOverrides());
      const preset = presets.find((p) => p.id === body.presetId);
      if (!preset) return NextResponse.json({ error: 'Preset not found' }, { status: 404 });
      const correct = preset.correctCategory === body.selectedCategory;
      if (correct && user) {
        awardUserXp(user.id, 180);
        const db = getDb();
        db.prepare(
          'INSERT OR IGNORE INTO user_achievements (user_id, achievement_id, unlocked_at) VALUES (?, ?, ?)'
        ).run(user.id, 'graph_theorist', Date.now());
      }
      return NextResponse.json({
        correct,
        correctCategory: preset.correctCategory,
        explanation: preset.explanation,
        problematicTerritoryIds: preset.problematicTerritoryIds,
      });
    }

    return NextResponse.json({ error: 'Invalid session action' }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Action failed' },
      { status: 400 }
    );
  }
}
