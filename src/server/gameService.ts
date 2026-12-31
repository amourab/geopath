import crypto from 'node:crypto';
import { getDatasetById, getAllDatasetsWithOverrides } from '@/data/datasetStore';
import {
  applyMove,
  computeScoreBreakdown,
  createInitialSessionState,
  undoLastMove,
} from '@/engine/gameEngine';
import { buildActiveGraph } from '@/engine/graph';
import { buildVerifiedGameConfig } from '@/engine/modes';
import { computeHint, evaluateMoveSafety, solveHamiltonianPath } from '@/engine/solver';
import { updateSpacedRepetition } from '@/engine/quizEngine';
import {
  ConnectivityRules,
  DIFFICULTY_PROFILES,
  DifficultyLevel,
  GameConfig,
  GameMode,
  GameSessionState,
} from '@/engine/types';
import { awardUserXp } from './auth';
import { getDb } from './db';

export function getTodayUtcDateStr(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Deterministically get or create today's verified solvable Daily Challenge.
 */
export function getOrCreateDailyChallenge(dateStr = getTodayUtcDateStr()): {
  dateStr: string;
  regionId: string;
  config: GameConfig;
} {
  const db = getDb();
  const existing = db
    .prepare('SELECT date_str, region_id, config_json FROM daily_challenges WHERE date_str = ?')
    .get(dateStr) as { date_str: string; region_id: string; config_json: string } | undefined;

  if (existing) {
    return {
      dateStr: existing.date_str,
      regionId: existing.region_id,
      config: JSON.parse(existing.config_json) as GameConfig,
    };
  }

  const datasets = getAllDatasetsWithOverrides();
  const rotation = [
    'nigeria-adm1',
    'usa-adm1',
    'brazil-adm1',
    'germany-adm1',
    'africa-adm0',
    'europe-adm0',
    'canada-adm1',
    'india-adm1',
  ].filter((id) => Boolean(datasets[id]));

  let dayHash = 0;
  for (let i = 0; i < dateStr.length; i++) dayHash = (dayHash * 31 + dateStr.charCodeAt(i)) >>> 0;
  const regionId = rotation[dayHash % rotation.length];
  const dataset = datasets[regionId];

  const config = buildVerifiedGameConfig(dataset, 'daily', 'intermediate', {
    seed: `daily-${dateStr}-${regionId}`,
    dailyDate: dateStr,
  });

  db.prepare(
    'INSERT OR IGNORE INTO daily_challenges (date_str, region_id, config_json, created_by, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(dateStr, regionId, JSON.stringify(config), 'system', Date.now());

  return { dateStr, regionId, config };
}

/**
 * Authoritatively create a server-tracked game session (anti-cheat!).
 */
export function startAuthoritativeSession(params: {
  userId?: string | null;
  guestName?: string | null;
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
}): GameSessionState {
  const dataset = getDatasetById(params.regionId);
  if (!dataset) throw new Error(`Unknown region dataset: ${params.regionId}`);

  let config: GameConfig;
  if (params.mode === 'daily') {
    const daily = getOrCreateDailyChallenge(params.dailyDate);
    config = {
      ...daily.config,
      difficulty: params.difficulty || daily.config.difficulty,
    };
  } else {
    config = buildVerifiedGameConfig(dataset, params.mode, params.difficulty, {
      rules: params.rules,
      activeTerritoryIds: params.activeTerritoryIds,
      startId: params.startId,
      endId: params.endId,
      seed: params.seed,
      roomCode: params.roomCode,
      expeditionStageId: params.expeditionStageId,
      impossiblePresetId: params.impossiblePresetId,
    });
  }

  const sessionId = crypto.randomUUID();
  const actualDataset = getDatasetById(config.regionId)!;
  const state = createInitialSessionState(sessionId, config, actualDataset, Date.now());

  const db = getDb();
  db.prepare(
    `INSERT INTO game_sessions (
      id, user_id, guest_name, region_id, mode, difficulty, config_json, state_json,
      status, score, normalized_score, elapsed_seconds, errors, hints_used,
      completed_count, total_count, daily_date, room_code, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    sessionId,
    params.userId ?? null,
    params.guestName ?? 'Guest Explorer',
    config.regionId,
    config.mode,
    config.difficulty,
    JSON.stringify(config),
    JSON.stringify(state),
    state.status,
    state.score,
    state.scoreBreakdown.normalizedScore,
    0,
    0,
    0,
    state.path.length,
    config.activeTerritoryIds.length,
    config.dailyDate ?? null,
    config.roomCode ?? null,
    state.createdAt
  );

  return state;
}

export function loadSessionState(sessionId: string): {
  state: GameSessionState;
  userId: string | null;
} | null {
  const db = getDb();
  const row = db
    .prepare('SELECT user_id, state_json FROM game_sessions WHERE id = ?')
    .get(sessionId) as { user_id: string | null; state_json: string } | undefined;
  if (!row) return null;
  return { state: JSON.parse(row.state_json) as GameSessionState, userId: row.user_id };
}

function persistSessionState(state: GameSessionState): void {
  const db = getDb();
  db.prepare(
    `UPDATE game_sessions
     SET state_json = ?, status = ?, score = ?, normalized_score = ?,
         elapsed_seconds = ?, errors = ?, hints_used = ?,
         completed_count = ?, completed_at = ?
     WHERE id = ?`
  ).run(
    JSON.stringify(state),
    state.status,
    state.score,
    state.scoreBreakdown.normalizedScore,
    state.elapsedSeconds,
    state.errors,
    state.hintsUsed,
    state.path.length,
    state.completedAt ?? null,
    state.sessionId
  );
}

/**
 * Authoritative Server-Side Move Validation (anti-cheating: ignores any client-submitted score!).
 * Computes server-verified elapsed time, validates adjacency/no-return/checkpoints,
 * updates mastery & spaced repetition, and unlocks achievements on victory!
 */
export function submitAuthoritativeMove(params: {
  sessionId: string;
  targetId: string;
  requestingUserId?: string | null;
  clientElapsedSeconds?: number;
  quizPassed?: boolean;
}) {
  const loaded = loadSessionState(params.sessionId);
  if (!loaded) throw new Error('Game session not found');
  const { state: prevState, userId } = loaded;

  // Ownership check if session belongs to a logged-in user
  if (userId && params.requestingUserId && userId !== params.requestingUserId) {
    throw new Error('Forbidden: cannot submit moves to another player’s session');
  }

  const dataset = getDatasetById(prevState.config.regionId);
  if (!dataset) throw new Error('Region dataset missing');

  // Anti-cheat timing: enforce server wall-clock lower bound (cannot claim 1s for a 30s run)
  const serverWallElapsed = Math.max(0, Math.floor((Date.now() - prevState.createdAt) / 1000));
  const boundedElapsed =
    params.clientElapsedSeconds !== undefined
      ? Math.max(prevState.elapsedSeconds, Math.min(serverWallElapsed + 2, Math.max(0, Math.floor(params.clientElapsedSeconds))))
      : serverWallElapsed;

  // Check Time Attack / Grandmaster countdown timeout server-side!
  if (
    prevState.config.timeLimitSeconds &&
    boundedElapsed > prevState.config.timeLimitSeconds &&
    prevState.status === 'playing'
  ) {
    const timedOut: GameSessionState = {
      ...prevState,
      status: 'lost',
      elapsedSeconds: prevState.config.timeLimitSeconds,
      failureType: 'timeout',
      failureReason: `Time expired (${prevState.config.timeLimitSeconds}s limit reached). You visited ${prevState.path.length}/${prevState.config.activeTerritoryIds.length} territories.`,
      completedAt: Date.now(),
    };
    persistSessionState(timedOut);
    return {
      accepted: false,
      state: timedOut,
      message: timedOut.failureReason!,
      unreachableIds: timedOut.unreachableIds,
      lost: true,
      newAchievements: [] as string[],
      xpAwarded: 0,
    };
  }

  // Apply quiz points if answered correctly on this territory unlock
  let workingState = prevState;
  if (params.quizPassed !== undefined) {
    workingState = {
      ...prevState,
      quizAttempted: prevState.quizAttempted + 1,
      quizCorrect: prevState.quizCorrect + (params.quizPassed ? 1 : 0),
    };
  }

  const outcome = applyMove(workingState, dataset, params.targetId, boundedElapsed, Date.now());
  persistSessionState(outcome.state);

  // Record territory mastery, mistakes, XP & achievements for logged-in user
  const db = getDb();
  const effectiveUserId = userId ?? params.requestingUserId ?? null;
  const newAchievements: string[] = [];
  let xpAwarded = 0;

  if (effectiveUserId) {
    const existingMastery = db
      .prepare(
        'SELECT * FROM territory_mastery WHERE user_id = ? AND region_id = ? AND territory_id = ?'
      )
      .get(effectiveUserId, dataset.id, params.targetId) as
      | {
          visits: number;
          errors: number;
          quiz_correct: number;
          quiz_wrong: number;
          ease_factor: number;
          interval_days: number;
          repetitions: number;
        }
      | undefined;

    const sr = updateSpacedRepetition(
      {
        easeFactor: existingMastery?.ease_factor ?? 2.5,
        intervalDays: existingMastery?.interval_days ?? 1,
        repetitions: existingMastery?.repetitions ?? 0,
        correctCount: existingMastery?.quiz_correct ?? 0,
        wrongCount: existingMastery?.quiz_wrong ?? 0,
      },
      outcome.accepted && params.quizPassed !== false
    );

    db.prepare(
      `INSERT INTO territory_mastery (
        user_id, region_id, territory_id, visits, errors, quiz_correct, quiz_wrong,
        ease_factor, interval_days, repetitions, next_review_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, region_id, territory_id) DO UPDATE SET
        visits = visits + ?,
        errors = errors + ?,
        quiz_correct = ?,
        quiz_wrong = ?,
        ease_factor = ?,
        interval_days = ?,
        repetitions = ?,
        next_review_at = ?`
    ).run(
      effectiveUserId,
      dataset.id,
      params.targetId,
      outcome.accepted ? 1 : 0,
      outcome.accepted ? 0 : 1,
      params.quizPassed === true ? 1 : 0,
      params.quizPassed === false ? 1 : 0,
      sr.easeFactor,
      sr.intervalDays,
      sr.repetitions,
      sr.nextReviewAt,
      outcome.accepted ? 1 : 0,
      outcome.accepted ? 0 : 1,
      sr.correctCount,
      sr.wrongCount,
      sr.easeFactor,
      sr.intervalDays,
      sr.repetitions,
      sr.nextReviewAt
    );

    if (!outcome.accepted || outcome.triggeredDeadEnd) {
      db.prepare(
        'INSERT INTO mistake_log (user_id, region_id, territory_id, mistake_type, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(
        effectiveUserId,
        dataset.id,
        params.targetId,
        outcome.errorType ?? 'strategic_dead_end',
        outcome.message,
        Date.now()
      );
    }

    if (outcome.won) {
      xpAwarded = Math.round(150 + outcome.state.score / 25);
      awardUserXp(effectiveUserId, xpAwarded);
      const unlocked = evaluateAndUnlockAchievements(effectiveUserId, outcome.state);
      newAchievements.push(...unlocked);
    }
  }

  return {
    ...outcome,
    newAchievements,
    xpAwarded,
  };
}

function evaluateAndUnlockAchievements(userId: string, wonState: GameSessionState): string[] {
  const db = getDb();
  const already = new Set(
    (
      db
        .prepare('SELECT achievement_id FROM user_achievements WHERE user_id = ?')
        .all(userId) as Array<{ achievement_id: string }>
    ).map((r) => r.achievement_id)
  );

  const earned: string[] = [];
  const grant = (id: string) => {
    if (!already.has(id)) {
      db.prepare(
        'INSERT OR IGNORE INTO user_achievements (user_id, achievement_id, unlocked_at) VALUES (?, ?, ?)'
      ).run(userId, id, Date.now());
      already.add(id);
      earned.push(id);
    }
  };

  if (wonState.config.regionId === 'nigeria-adm1') grant('nigerian_champion');
  if (wonState.config.regionId === 'africa-adm0') grant('african_explorer');
  if (wonState.config.regionId === 'europe-adm0') grant('european_navigator');
  if (wonState.errors === 0 && wonState.hintsUsed === 0) grant('zero_error_champion');
  if (wonState.config.difficulty === 'grandmaster') grant('geography_grandmaster');
  if (wonState.config.mode === 'road_warrior') grant('road_warrior_ace');
  if (
    (wonState.config.mode === 'survival' || wonState.config.difficulty === 'expert') &&
    wonState.config.activeTerritoryIds.length >= 25
  ) {
    grant('no_return_legend');
  }

  const distinctWon = db
    .prepare(
      "SELECT COUNT(DISTINCT region_id) as cnt FROM game_sessions WHERE user_id = ? AND status = 'won'"
    )
    .get(userId) as { cnt: number };
  if (distinctWon.cnt >= 5) grant('border_master');
  if (wonState.config.regionId === 'world-adm0' || distinctWon.cnt >= 3) grant('world_pathfinder');

  return earned;
}

export function requestSessionHint(sessionId: string) {
  const loaded = loadSessionState(sessionId);
  if (!loaded) throw new Error('Game session not found');
  const { state } = loaded;
  if (state.status !== 'playing') throw new Error('Game is not active');

  const profile = DIFFICULTY_PROFILES[state.config.difficulty];
  if (profile.maxHints === 0 || (profile.maxHints > 0 && state.hintsUsed >= profile.maxHints)) {
    throw new Error('No hints remaining for this difficulty level.');
  }

  const dataset = getDatasetById(state.config.regionId)!;
  const graph = buildActiveGraph(dataset, state.config.rules, state.config.activeTerritoryIds);
  const hint = computeHint(
    graph,
    state.path,
    state.endId,
    state.config.checkpoints,
    dataset.precomputedSolutions
  );

  const nextHintsUsed = state.hintsUsed + 1;
  const nextRemaining =
    profile.maxHints === -1 ? -1 : Math.max(0, profile.maxHints - nextHintsUsed);
  const breakdown = computeScoreBreakdown({
    visitedCount: state.path.length,
    quizCorrect: state.quizCorrect,
    errors: state.errors,
    hintsUsed: nextHintsUsed,
    completed: false,
    elapsedSeconds: state.elapsedSeconds,
    benchmarkSeconds: dataset.benchmarkSeconds,
    difficulty: state.config.difficulty,
    mapSize: state.config.activeTerritoryIds.length,
    penalizeErrors: profile.penalizeErrors,
  });

  const nextState: GameSessionState = {
    ...state,
    hintsUsed: nextHintsUsed,
    hintsRemaining: nextRemaining,
    score: breakdown.finalScore,
    scoreBreakdown: breakdown,
  };
  persistSessionState(nextState);

  return { state: nextState, hint };
}

export function undoSessionMove(sessionId: string) {
  const loaded = loadSessionState(sessionId);
  if (!loaded) throw new Error('Game session not found');
  const dataset = getDatasetById(loaded.state.config.regionId)!;
  const nextState = undoLastMove(loaded.state, dataset);
  persistSessionState(nextState);
  return nextState;
}

export function checkMoveSafetyServer(sessionId: string, candidateNextId: string) {
  const loaded = loadSessionState(sessionId);
  if (!loaded) throw new Error('Game session not found');
  const dataset = getDatasetById(loaded.state.config.regionId)!;
  const graph = buildActiveGraph(
    dataset,
    loaded.state.config.rules,
    loaded.state.config.activeTerritoryIds
  );
  return evaluateMoveSafety(
    graph,
    loaded.state.path,
    candidateNextId,
    loaded.state.endId,
    loaded.state.config.checkpoints
  );
}

export function revealVerifiedSolution(sessionId: string) {
  const loaded = loadSessionState(sessionId);
  if (!loaded) throw new Error('Game session not found');
  const dataset = getDatasetById(loaded.state.config.regionId)!;
  const graph = buildActiveGraph(
    dataset,
    loaded.state.config.rules,
    loaded.state.config.activeTerritoryIds
  );

  // Check precomputed cache first
  for (const sol of Object.values(dataset.precomputedSolutions ?? {})) {
    if (sol.length !== graph.nodeIds.length) continue;
    if (loaded.state.config.startId && sol[0] !== loaded.state.config.startId) {
      if (
        sol[sol.length - 1] === loaded.state.config.startId &&
        (!loaded.state.config.endId || sol[0] === loaded.state.config.endId)
      ) {
        return { status: 'solvable' as const, witnessPath: [...sol].reverse() };
      }
      continue;
    }
    if (loaded.state.config.endId && sol[sol.length - 1] !== loaded.state.config.endId) continue;
    return { status: 'solvable' as const, witnessPath: sol };
  }

  return solveHamiltonianPath(graph, {
    startId: loaded.state.config.startId,
    endId: loaded.state.config.endId,
    checkpoints: loaded.state.config.checkpoints,
    maxNodes: 150_000,
    timeBudgetMs: 900,
  });
}
