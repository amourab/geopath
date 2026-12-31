import { analyzeBoardState, buildActiveGraph, edgeKey, isEdgeAllowed } from './graph';
import { solveHamiltonianPath } from './solver';
import {
  DIFFICULTY_PROFILES,
  GameConfig,
  GameSessionState,
  MoveErrorType,
  MoveRecord,
  RegionDataset,
  ScoreBreakdown,
  TerritoryVisualStatus,
} from './types';

export function computeScoreBreakdown(params: {
  visitedCount: number;
  quizCorrect: number;
  errors: number;
  hintsUsed: number;
  completed: boolean;
  elapsedSeconds: number;
  benchmarkSeconds: number;
  difficulty: GameConfig['difficulty'];
  mapSize: number;
  penalizeErrors: boolean;
}): ScoreBreakdown {
  const profile = DIFFICULTY_PROFILES[params.difficulty];
  const visitPoints = params.visitedCount * 100;
  const quizPoints = params.quizCorrect * 50;
  const errorPenalties = params.penalizeErrors ? params.errors * 100 : 0;
  const hintPenalties = params.hintsUsed * 75;
  const completionBonus = params.completed ? 1000 : 0;
  const perfectBonus = params.completed && params.errors === 0 && params.hintsUsed === 0 ? 500 : 0;

  let timeBonus = 0;
  if (params.completed && params.benchmarkSeconds > 0) {
    const ratio = Math.max(0, 1 - params.elapsedSeconds / (params.benchmarkSeconds * 1.5));
    timeBonus = Math.round(ratio * 600);
  }

  const rawTotal = Math.max(
    0,
    visitPoints + quizPoints + completionBonus + perfectBonus + timeBonus - errorPenalties - hintPenalties
  );
  const multiplier = profile.multiplier;
  const finalScore = Math.round(rawTotal * multiplier);
  const sizeNorm = Math.max(0.5, Math.sqrt(Math.max(1, params.mapSize) / 25));
  const normalizedScore = Math.round(finalScore / (multiplier * sizeNorm));

  return {
    visitPoints,
    quizPoints,
    errorPenalties,
    hintPenalties,
    completionBonus,
    perfectBonus,
    timeBonus,
    rawTotal,
    multiplier,
    finalScore,
    normalizedScore,
  };
}

export function createInitialSessionState(
  sessionId: string,
  config: GameConfig,
  dataset: RegionDataset,
  nowMs = Date.now()
): GameSessionState {
  const profile = DIFFICULTY_PROFILES[config.difficulty];
  const initialPath = config.startId ? [config.startId] : [];
  const initialCurrent = config.startId ?? null;
  const initialMoves: MoveRecord[] = config.startId
    ? [
        {
          step: 1,
          fromId: null,
          toId: config.startId,
          timestampMs: nowMs,
          valid: true,
          scoreDelta: 100,
          note: 'Starting territory assigned',
        },
      ]
    : [];

  const breakdown = computeScoreBreakdown({
    visitedCount: initialPath.length,
    quizCorrect: 0,
    errors: 0,
    hintsUsed: 0,
    completed: false,
    elapsedSeconds: 0,
    benchmarkSeconds: dataset.benchmarkSeconds,
    difficulty: config.difficulty,
    mapSize: config.activeTerritoryIds.length,
    penalizeErrors: profile.penalizeErrors,
  });

  const nextCpIdx =
    config.startId && config.checkpoints && config.checkpoints[0] === config.startId ? 1 : 0;

  return {
    sessionId,
    config,
    status: 'playing',
    path: initialPath,
    visitedSet: [...initialPath],
    currentId: initialCurrent,
    startId: config.startId ?? null,
    endId: config.endId ?? null,
    nextCheckpointIndex: nextCpIdx,
    moves: initialMoves,
    errors: 0,
    hintsUsed: 0,
    hintsRemaining: profile.maxHints,
    quizCorrect: 0,
    quizAttempted: 0,
    elapsedSeconds: 0,
    score: breakdown.finalScore,
    scoreBreakdown: breakdown,
    unreachableIds: [],
    lastInvalidId: null,
    lastInvalidType: null,
    createdAt: nowMs,
  };
}

export interface MoveOutcome {
  state: GameSessionState;
  accepted: boolean;
  errorType?: MoveErrorType;
  message: string;
  edgeTypesUsed?: MoveRecord['edgeTypesUsed'];
  highwayCode?: string;
  triggeredDeadEnd?: boolean;
  unreachableIds: string[];
  won?: boolean;
  lost?: boolean;
}

export function applyMove(
  prevState: GameSessionState,
  dataset: RegionDataset,
  targetId: string,
  elapsedSeconds: number,
  nowMs = Date.now()
): MoveOutcome {
  if (prevState.status !== 'playing') {
    return {
      state: prevState,
      accepted: false,
      message: `Game is already ${prevState.status}.`,
      unreachableIds: prevState.unreachableIds,
    };
  }

  const profile = DIFFICULTY_PROFILES[prevState.config.difficulty];
  const graph = buildActiveGraph(dataset, prevState.config.rules, prevState.config.activeTerritoryIds);
  const targetTerritory = dataset.territories.find((t) => t.id === targetId);
  const targetName = targetTerritory?.name ?? targetId;

  const isInstantFail =
    profile.instantFailOnInvalidMove || prevState.config.mode === 'survival';

  const makeInvalidOutcome = (errorType: MoveErrorType, message: string): MoveOutcome => {
    const newErrors = prevState.errors + 1;
    const scoreDelta = profile.penalizeErrors ? -100 : 0;
    const moveRecord: MoveRecord = {
      step: prevState.moves.length + 1,
      fromId: prevState.currentId,
      toId: targetId,
      timestampMs: nowMs,
      valid: false,
      errorType,
      scoreDelta,
      note: message,
    };

    const nextStatus = isInstantFail ? 'lost' : 'playing';
    const breakdown = computeScoreBreakdown({
      visitedCount: prevState.path.length,
      quizCorrect: prevState.quizCorrect,
      errors: newErrors,
      hintsUsed: prevState.hintsUsed,
      completed: false,
      elapsedSeconds,
      benchmarkSeconds: dataset.benchmarkSeconds,
      difficulty: prevState.config.difficulty,
      mapSize: prevState.config.activeTerritoryIds.length,
      penalizeErrors: profile.penalizeErrors,
    });

    const nextState: GameSessionState = {
      ...prevState,
      status: nextStatus,
      errors: newErrors,
      elapsedSeconds,
      moves: [...prevState.moves, moveRecord],
      score: breakdown.finalScore,
      scoreBreakdown: breakdown,
      lastInvalidId: targetId,
      lastInvalidType: errorType,
      failureReason: isInstantFail ? message : prevState.failureReason,
      failureType: isInstantFail ? 'invalid_move' : prevState.failureType,
      completedAt: isInstantFail ? nowMs : undefined,
    };

    return {
      state: nextState,
      accepted: false,
      errorType,
      message,
      unreachableIds: nextState.unreachableIds,
      lost: isInstantFail,
    };
  };

  // 1. Territory must be part of active puzzle
  if (!graph.nodeSet.has(targetId)) {
    return makeInvalidOutcome(
      'excluded_territory',
      `${targetName} is outside the active boundary set for this challenge.`
    );
  }

  // 2. No return! Previously visited territories are permanently sealed
  if (prevState.visitedSet.includes(targetId)) {
    return makeInvalidOutcome(
      'revisited',
      `No second visits! ${targetName} was already visited and is permanently closed.`
    );
  }

  // 3. Premature arrival at fixed final destination
  const totalRequired = graph.nodeIds.length;
  if (
    prevState.endId &&
    targetId === prevState.endId &&
    prevState.path.length < totalRequired - 1
  ) {
    const remainingOthers = totalRequired - prevState.path.length - 1;
    return makeInvalidOutcome(
      'destination_premature',
      `${targetName} is your required final destination — you must visit the remaining ${remainingOthers} territory(ies) before finishing there.`
    );
  }

  // 4. Ordered checkpoint validation (Grandmaster)
  const checkpoints = prevState.config.checkpoints ?? [];
  if (checkpoints.length > 0) {
    const cpIndex = checkpoints.indexOf(targetId);
    if (cpIndex !== -1 && cpIndex > prevState.nextCheckpointIndex) {
      const nextRequiredId = checkpoints[prevState.nextCheckpointIndex];
      const nextRequiredName =
        dataset.territories.find((t) => t.id === nextRequiredId)?.name ?? nextRequiredId;
      return makeInvalidOutcome(
        'checkpoint_order',
        `Checkpoint order violation: you must reach Checkpoint #${prevState.nextCheckpointIndex + 1} (${nextRequiredName}) before entering ${targetName}.`
      );
    }
  }

  // 5. Adjacency check (if not the very first move)
  let edgeTypesUsed: MoveRecord['edgeTypesUsed'];
  let highwayCode: string | undefined;

  if (prevState.currentId !== null) {
    const currentName =
      dataset.territories.find((t) => t.id === prevState.currentId)?.name ?? prevState.currentId;
    const key = edgeKey(prevState.currentId, targetId);
    const allowedEdge = graph.edgeMap.get(key);

    if (!allowedEdge) {
      const rawEdge = graph.rawEdgeMap.get(key);
      if (rawEdge) {
        if (rawEdge.types.includes('corner') && !prevState.config.rules.allowCorner) {
          return makeInvalidOutcome(
            'corner_forbidden',
            `${currentName} and ${targetName} meet only at a single diagonal corner point. Diagonal point crossings are disabled in this rule set.`
          );
        }
        if (prevState.config.rules.roadOnly && !rawEdge.types.includes('road')) {
          return makeInvalidOutcome(
            'road_forbidden',
            `${currentName} and ${targetName} share a border, but no verified Road Warrior highway or bridge crosses directly between them.`
          );
        }
        if (rawEdge.types.includes('ferry') && !prevState.config.rules.allowFerry) {
          return makeInvalidOutcome(
            'non_neighbor',
            `${currentName} and ${targetName} are separated by water. Enable maritime/ferry crossings to traverse ${rawEdge.transportLabel ?? 'this sea crossing'}.`
          );
        }
      }
      return makeInvalidOutcome(
        'non_neighbor',
        `Invalid move: ${targetName} does not share a valid boundary with ${currentName}. You cannot jump over territories.`
      );
    }

    edgeTypesUsed = isEdgeAllowed(allowedEdge, prevState.config.rules);
    highwayCode = allowedEdge.highwayCode ?? allowedEdge.transportLabel;
  }

  // Move is geographically LEGAL! Apply it!
  const nextPath = [...prevState.path, targetId];
  const nextStartId = prevState.startId ?? targetId;
  const nextCpIdx =
    checkpoints.length > 0 && checkpoints[prevState.nextCheckpointIndex] === targetId
      ? prevState.nextCheckpointIndex + 1
      : prevState.nextCheckpointIndex;

  const won = nextPath.length === totalRequired;

  // Analyze remaining board topology for unreachable territories & strategic dead ends
  const analysis = won
    ? {
        remainingCount: 0,
        components: [],
        unreachableIds: [],
        articulationPoints: [],
        degreeOneUnvisited: [],
        forcedNextIds: [],
        mustVisitBefore: [],
        immediateDeadEnd: false,
      }
    : analyzeBoardState(graph, nextPath, targetId, prevState.endId);

  let triggeredDeadEnd = analysis.immediateDeadEnd;
  let deadEndReason = analysis.deadEndReason;

  // In Survival mode, also check solver quickly to catch non-trivial confirmed dead ends
  if (!won && !triggeredDeadEnd && prevState.config.mode === 'survival') {
    const verdict = solveHamiltonianPath(graph, {
      visitedPrefix: nextPath,
      endId: prevState.endId,
      checkpoints,
      maxNodes: 35_000,
      timeBudgetMs: 180,
    });
    if (verdict.status === 'provably_unsolvable') {
      triggeredDeadEnd = true;
      deadEndReason = verdict.proofReason;
    }
  }

  const noValidExitsLeft =
    !won &&
    Array.from(graph.adjacency.get(targetId) ?? []).every((n) => nextPath.includes(n));

  const lostByDeadEnd =
    !won &&
    (noValidExitsLeft || (triggeredDeadEnd && prevState.config.mode === 'survival'));

  const nextStatus: GameSessionState['status'] = won
    ? 'won'
    : lostByDeadEnd
      ? 'lost'
      : 'playing';

  const breakdown = computeScoreBreakdown({
    visitedCount: nextPath.length,
    quizCorrect: prevState.quizCorrect,
    errors: prevState.errors,
    hintsUsed: prevState.hintsUsed,
    completed: won,
    elapsedSeconds,
    benchmarkSeconds: dataset.benchmarkSeconds,
    difficulty: prevState.config.difficulty,
    mapSize: totalRequired,
    penalizeErrors: profile.penalizeErrors,
  });

  const moveRecord: MoveRecord = {
    step: prevState.moves.length + 1,
    fromId: prevState.currentId,
    toId: targetId,
    timestampMs: nowMs,
    valid: true,
    edgeTypesUsed,
    highwayCode,
    scoreDelta: 100,
    triggeredDeadEnd,
    unreachableCaused: analysis.unreachableIds.length > 0 ? analysis.unreachableIds : undefined,
    note: won
      ? 'Journey complete!'
      : highwayCode
        ? `Via ${highwayCode}`
        : undefined,
  };

  let detailedFailureReason: string | undefined;
  if (lostByDeadEnd) {
    const remainingTotal = totalRequired - nextPath.length;
    detailedFailureReason = noValidExitsLeft
      ? `Trapped in ${targetName} with no unvisited neighbors left (${remainingTotal} remaining).`
      : `Dead end at ${targetName} — ${deadEndReason ?? `${remainingTotal} territories unreachable.`}`;
  }

  const nextState: GameSessionState = {
    ...prevState,
    status: nextStatus,
    path: nextPath,
    visitedSet: nextPath,
    currentId: targetId,
    startId: nextStartId,
    nextCheckpointIndex: nextCpIdx,
    elapsedSeconds,
    moves: [...prevState.moves, moveRecord],
    score: breakdown.finalScore,
    scoreBreakdown: breakdown,
    unreachableIds: analysis.unreachableIds,
    lastInvalidId: null,
    lastInvalidType: null,
    failureReason: lostByDeadEnd ? detailedFailureReason : undefined,
    failureType: lostByDeadEnd ? 'dead_end' : undefined,
    completedAt: won || lostByDeadEnd ? nowMs : undefined,
  };

  return {
    state: nextState,
    accepted: true,
    message: won
      ? `Complete! All ${totalRequired} territories visited.`
      : lostByDeadEnd
        ? detailedFailureReason!
        : `${targetName} (${nextPath.length}/${totalRequired})`,
    edgeTypesUsed,
    highwayCode,
    triggeredDeadEnd,
    unreachableIds: analysis.unreachableIds,
    won,
    lost: lostByDeadEnd,
  };
}

export function undoLastMove(
  state: GameSessionState,
  dataset: RegionDataset
): GameSessionState {
  const profile = DIFFICULTY_PROFILES[state.config.difficulty];
  if (!profile.allowUndo) return state;
  if (state.path.length <= (state.config.startId ? 1 : 0)) return state;

  const nextPath = state.path.slice(0, -1);
  const nextCurrent = nextPath.length > 0 ? nextPath[nextPath.length - 1] : null;
  const graph = buildActiveGraph(dataset, state.config.rules, state.config.activeTerritoryIds);
  const analysis = analyzeBoardState(graph, nextPath, nextCurrent, state.endId);

  const checkpoints = state.config.checkpoints ?? [];
  let nextCpIdx = 0;
  for (const id of nextPath) {
    if (checkpoints[nextCpIdx] === id) nextCpIdx++;
  }

  const breakdown = computeScoreBreakdown({
    visitedCount: nextPath.length,
    quizCorrect: state.quizCorrect,
    errors: state.errors,
    hintsUsed: state.hintsUsed,
    completed: false,
    elapsedSeconds: state.elapsedSeconds,
    benchmarkSeconds: dataset.benchmarkSeconds,
    difficulty: state.config.difficulty,
    mapSize: state.config.activeTerritoryIds.length,
    penalizeErrors: profile.penalizeErrors,
  });

  return {
    ...state,
    status: 'playing',
    path: nextPath,
    visitedSet: nextPath,
    currentId: nextCurrent,
    startId: nextPath.length > 0 ? nextPath[0] : state.config.startId ?? null,
    nextCheckpointIndex: nextCpIdx,
    unreachableIds: analysis.unreachableIds,
    lastInvalidId: null,
    lastInvalidType: null,
    failureReason: undefined,
    failureType: undefined,
    completedAt: undefined,
    score: breakdown.finalScore,
    scoreBreakdown: breakdown,
  };
}

/**
 * Deterministic 9-state Territory Visual Status mapper matching Section 4 exactly:
 * - Unvisited: Light grey
 * - Starting territory: Teal (when start === current we show current with start ring, or start Teal after leaving!)
 * - Successfully visited: Green
 * - Current territory: Royal blue
 * - Valid neighbor: Yellow/gold (when highlightValidNeighbors is enabled)
 * - Invalid selection: Red (transient flash)
 * - Revisited territory: Flashing red (transient flash)
 * - Unreachable unvisited territory: Orange
 * - Required final destination: Purple (until visited/current)
 */
export function computeTerritoryStatuses(
  state: GameSessionState,
  dataset: RegionDataset,
  options?: { transientInvalidId?: string | null; transientInvalidType?: MoveErrorType | null }
): Record<string, TerritoryVisualStatus> {
  const profile = DIFFICULTY_PROFILES[state.config.difficulty];
  const graph = buildActiveGraph(dataset, state.config.rules, state.config.activeTerritoryIds);
  const visitedSet = new Set(state.visitedSet);
  const unreachableSet = new Set(state.unreachableIds);

  const validNeighborSet = new Set<string>();
  if (state.currentId && state.status === 'playing') {
    for (const nb of graph.adjacency.get(state.currentId) ?? []) {
      if (!visitedSet.has(nb)) {
        // Don't highlight required end prematurely
        if (state.endId && nb === state.endId && state.path.length < graph.nodeIds.length - 1) {
          continue;
        }
        validNeighborSet.add(nb);
      }
    }
  }

  const invalidId = options?.transientInvalidId ?? (state.status === 'lost' ? state.lastInvalidId : null);
  const invalidType = options?.transientInvalidType ?? (state.status === 'lost' ? state.lastInvalidType : null);

  const result: Record<string, TerritoryVisualStatus> = {};

  for (const territory of dataset.territories) {
    const id = territory.id;

    // Highest priority: transient or terminal invalid / revisit flash
    if (invalidId && id === invalidId) {
      result[id] = invalidType === 'revisited' ? 'revisited' : 'invalid_selection';
      continue;
    }

    if (id === state.currentId) {
      result[id] = 'current';
      continue;
    }

    if (id === state.startId && visitedSet.has(id)) {
      result[id] = 'start';
      continue;
    }

    if (visitedSet.has(id)) {
      result[id] = 'visited';
      continue;
    }

    if (id === state.endId) {
      result[id] = 'required_destination';
      continue;
    }

    if (unreachableSet.has(id)) {
      result[id] = 'unreachable';
      continue;
    }

    if (profile.highlightValidNeighbors && validNeighborSet.has(id)) {
      result[id] = 'valid_neighbor';
      continue;
    }

    // Starting territory highlighted Teal before first click if pre-assigned
    if (id === state.startId) {
      result[id] = 'start';
      continue;
    }

    result[id] = 'unvisited';
  }

  return result;
}
