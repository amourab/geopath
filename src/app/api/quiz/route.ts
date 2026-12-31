import { NextRequest, NextResponse } from 'next/server';
import { getCustomQuestions, getDatasetById } from '@/data/datasetStore';
import { generateTerritoryQuestion, updateSpacedRepetition } from '@/engine/quizEngine';
import { DEFAULT_CONNECTIVITY_RULES, QuizQuestionType } from '@/engine/types';
import { getSessionUser } from '@/server/auth';
import { getDb } from '@/server/db';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const regionId = searchParams.get('regionId') || 'nigeria-adm1';
  const territoryId = searchParams.get('territoryId');
  const preferredType = searchParams.get('type') as QuizQuestionType | null;

  const dataset = getDatasetById(regionId);
  if (!dataset) {
    return NextResponse.json({ error: 'Unknown region' }, { status: 404 });
  }

  const user = getSessionUser(req);
  let targetId = territoryId;

  // If no explicit territoryId, use Spaced Repetition to pick the most urgent territory!
  if (!targetId) {
    if (user) {
      const db = getDb();
      const due = db
        .prepare(
          `SELECT territory_id FROM territory_mastery
           WHERE user_id = ? AND region_id = ?
           ORDER BY (quiz_wrong + errors) DESC, next_review_at ASC
           LIMIT 1`
        )
        .get(user.id, regionId) as { territory_id: string } | undefined;
      if (due && dataset.territories.some((t) => t.id === due.territory_id)) {
        targetId = due.territory_id;
      }
    }
    if (!targetId) {
      targetId =
        dataset.territories[Math.floor(Math.random() * dataset.territories.length)].id;
    }
  }

  const customBank = getCustomQuestions(regionId);
  const question = generateTerritoryQuestion(dataset, targetId, DEFAULT_CONNECTIVITY_RULES, {
    preferredTypes: preferredType ? [preferredType] : undefined,
    customBank,
  });

  return NextResponse.json({ question });
}

export async function POST(req: NextRequest) {
  try {
    const user = getSessionUser(req);
    const body = (await req.json()) as {
      regionId: string;
      territoryId: string;
      isCorrect: boolean;
    };

    if (!user) {
      return NextResponse.json({ recorded: false, guest: true });
    }

    const db = getDb();
    const existing = db
      .prepare(
        'SELECT * FROM territory_mastery WHERE user_id = ? AND region_id = ? AND territory_id = ?'
      )
      .get(user.id, body.regionId, body.territoryId) as
      | {
          ease_factor: number;
          interval_days: number;
          repetitions: number;
          quiz_correct: number;
          quiz_wrong: number;
        }
      | undefined;

    const sr = updateSpacedRepetition(
      {
        easeFactor: existing?.ease_factor ?? 2.5,
        intervalDays: existing?.interval_days ?? 1,
        repetitions: existing?.repetitions ?? 0,
        correctCount: existing?.quiz_correct ?? 0,
        wrongCount: existing?.quiz_wrong ?? 0,
      },
      body.isCorrect
    );

    db.prepare(
      `INSERT INTO territory_mastery (
        user_id, region_id, territory_id, visits, errors, quiz_correct, quiz_wrong,
        ease_factor, interval_days, repetitions, next_review_at
      ) VALUES (?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, region_id, territory_id) DO UPDATE SET
        quiz_correct = ?, quiz_wrong = ?, ease_factor = ?, interval_days = ?,
        repetitions = ?, next_review_at = ?`
    ).run(
      user.id,
      body.regionId,
      body.territoryId,
      sr.correctCount,
      sr.wrongCount,
      sr.easeFactor,
      sr.intervalDays,
      sr.repetitions,
      sr.nextReviewAt,
      sr.correctCount,
      sr.wrongCount,
      sr.easeFactor,
      sr.intervalDays,
      sr.repetitions,
      sr.nextReviewAt
    );

    return NextResponse.json({ recorded: true, nextReviewAt: sr.nextReviewAt });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to record quiz' },
      { status: 400 }
    );
  }
}
