import { assetPath, IS_STATIC_EXPORT } from './assetPath';
import {
  buildImpossiblePresets,
  buildVerifiedGameConfig,
  ACHIEVEMENTS_CATALOG,
  EXPEDITION_STAGES,
  GAME_MODES,
} from '@/engine/modes';
import { createInitialSessionState } from '@/engine/gameEngine';
import { analyzeBoardState, buildActiveGraph } from '@/engine/graph';
import { solveHamiltonianPath } from '@/engine/solver';
import { generateTerritoryQuestion } from '@/engine/quizEngine';
import {
  ConnectivityRules,
  DEFAULT_CONNECTIVITY_RULES,
  DifficultyLevel,
  GameMode,
  GameSessionState,
  GeographyQuestion,
  ImpossibleChallengePreset,
  RegionDataset,
  SolvabilityVerdict,
} from '@/engine/types';

const LS_RUNS_KEY = 'geopath_runs_v1';
const LS_ACH_KEY = 'geopath_ach_v1';
const LS_QUIZ_KEY = 'geopath_quiz_v1';
const LS_PROFILE_KEY = 'geopath_profile_v1';

export interface StoredRun {
  id: string;
  player_name: string;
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
  daily_date?: string;
  completed_at: number;
}

const BENCHMARK_LEADERBOARD: StoredRun[] = [
  { id: 'bench-ng-1', player_name: 'EulerNavigator', region_id: 'nigeria-adm1', mode: 'classic', difficulty: 'expert', status: 'won', score: 16200, normalized_score: 4432, elapsed_seconds: 166, errors: 0, hints_used: 0, completed_count: 37, total_count: 37, completed_at: 1735000000000 },
  { id: 'bench-us-1', player_name: 'EulerNavigator', region_id: 'usa-adm1', mode: 'fixed_destination', difficulty: 'advanced', status: 'won', score: 13200, normalized_score: 4763, elapsed_seconds: 245, errors: 0, hints_used: 0, completed_count: 48, total_count: 48, completed_at: 1735000000000 },
  { id: 'bench-ng-2', player_name: 'LagosCartographer', region_id: 'nigeria-adm1', mode: 'classic', difficulty: 'advanced', status: 'won', score: 10640, normalized_score: 4373, elapsed_seconds: 198, errors: 0, hints_used: 1, completed_count: 37, total_count: 37, completed_at: 1735000000000 },
  { id: 'bench-br-1', player_name: 'LagosCartographer', region_id: 'brazil-adm1', mode: 'classic', difficulty: 'intermediate', status: 'won', score: 6450, normalized_score: 4138, elapsed_seconds: 175, errors: 0, hints_used: 0, completed_count: 27, total_count: 27, completed_at: 1735000000000 },
  { id: 'bench-ng-3', player_name: 'NaijaPathfinder', region_id: 'nigeria-adm1', mode: 'classic', difficulty: 'intermediate', status: 'won', score: 7820, normalized_score: 4285, elapsed_seconds: 224, errors: 1, hints_used: 1, completed_count: 37, total_count: 37, completed_at: 1735000000000 },
];

function readJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, val: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // Ignore storage quota issues
  }
}

function getTodayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

export function getLocalProfile(): { username: string; xp: number; level: number } {
  return readJson(LS_PROFILE_KEY, { username: 'Pathfinder', xp: 0, level: 1 });
}

export function setLocalProfileName(username: string) {
  const prev = getLocalProfile();
  writeJson(LS_PROFILE_KEY, { ...prev, username: username.trim() || 'Pathfinder' });
}

export function recordLocalRunOutcome(state: GameSessionState): {
  newAchievements: string[];
  xpAwarded: number;
} {
  const runs = readJson<StoredRun[]>(LS_RUNS_KEY, []);
  const profile = getLocalProfile();
  const entry: StoredRun = {
    id: state.sessionId,
    player_name: profile.username,
    region_id: state.config.regionId,
    mode: state.config.mode,
    difficulty: state.config.difficulty,
    status: state.status,
    score: state.score,
    normalized_score: state.scoreBreakdown.normalizedScore,
    elapsed_seconds: state.elapsedSeconds,
    errors: state.errors,
    hints_used: state.hintsUsed,
    completed_count: state.path.length,
    total_count: state.config.activeTerritoryIds.length,
    daily_date: state.config.dailyDate,
    completed_at: Date.now(),
  };

  const filtered = runs.filter((r) => r.id !== state.sessionId);
  filtered.unshift(entry);
  writeJson(LS_RUNS_KEY, filtered.slice(0, 100));

  const newAchievements: string[] = [];
  let xpAwarded = 0;

  if (state.status === 'won') {
    xpAwarded = Math.round(150 + state.score / 25);
    const nextXp = profile.xp + xpAwarded;
    const nextLevel = Math.floor(Math.sqrt(nextXp / 120)) + 1;
    writeJson(LS_PROFILE_KEY, { ...profile, xp: nextXp, level: nextLevel });

    const unlocked = readJson<Record<string, number>>(LS_ACH_KEY, {});
    const grant = (id: string) => {
      if (!unlocked[id]) {
        unlocked[id] = Date.now();
        newAchievements.push(id);
      }
    };
    if (state.config.regionId === 'nigeria-adm1') grant('nigerian_champion');
    if (state.config.regionId === 'africa-adm0') grant('african_explorer');
    if (state.config.regionId === 'europe-adm0') grant('european_navigator');
    if (state.errors === 0 && state.hintsUsed === 0) grant('zero_error_champion');
    if (state.config.difficulty === 'grandmaster') grant('geography_grandmaster');
    if (state.config.mode === 'road_warrior') grant('road_warrior_ace');
    if (
      (state.config.mode === 'survival' || state.config.difficulty === 'expert') &&
      state.config.activeTerritoryIds.length >= 25
    ) {
      grant('no_return_legend');
    }
    const distinctWon = new Set(filtered.filter((r) => r.status === 'won').map((r) => r.region_id));
    if (distinctWon.size >= 5) grant('border_master');
    if (state.config.regionId === 'world-adm0' || distinctWon.size >= 3) grant('world_pathfinder');
    writeJson(LS_ACH_KEY, unlocked);
  }

  return { newAchievements, xpAwarded };
}

export async function fetchDatasetsBundle(): Promise<{
  datasets: Record<string, RegionDataset>;
  impossiblePresets: ImpossibleChallengePreset[];
  daily: { dateStr: string; regionId: string };
}> {
  if (!IS_STATIC_EXPORT) {
    try {
      const res = await fetch('/api/datasets');
      if (res.ok) return await res.json();
    } catch {
      // Fallback to static bundle
    }
  }

  const res = await fetch(assetPath('/geo/datasets.json'));
  const datasets = (await res.json()) as Record<string, RegionDataset>;
  const impossiblePresets = buildImpossiblePresets(datasets);
  const dateStr = getTodayUtc();
  const rotation = [
    'usa-adm1',
    'nigeria-adm1',
    'brazil-adm1',
    'germany-adm1',
    'africa-adm0',
    'europe-adm0',
    'canada-adm1',
    'india-adm1',
  ].filter((id) => Boolean(datasets[id]));
  let dayHash = 0;
  for (let i = 0; i < dateStr.length; i++) dayHash = (dayHash * 31 + dateStr.charCodeAt(i)) >>> 0;
  const regionId = rotation[dayHash % Math.max(1, rotation.length)] || 'usa-adm1';

  return {
    datasets,
    impossiblePresets,
    daily: { dateStr, regionId },
  };
}

export async function createGameSessionClient(
  datasets: Record<string, RegionDataset>,
  opts: {
    regionId: string;
    mode: GameMode;
    difficulty: DifficultyLevel;
    rules?: ConnectivityRules;
    activeTerritoryIds?: string[];
    startId?: string | null;
    endId?: string | null;
    seed?: string;
    dailyDate?: string;
    expeditionStageId?: string;
    impossiblePresetId?: string;
  }
): Promise<GameSessionState> {
  if (!IS_STATIC_EXPORT) {
    try {
      const res = await fetch('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(opts),
      });
      if (res.ok) {
        const d = await res.json();
        if (d.session) return d.session as GameSessionState;
      }
    } catch {
      // Fallback to local engine
    }
  }

  const dataset = datasets[opts.regionId];
  const cfg = buildVerifiedGameConfig(dataset, opts.mode, opts.difficulty, {
    rules: opts.rules,
    activeTerritoryIds: opts.activeTerritoryIds,
    startId: opts.startId,
    endId: opts.endId,
    seed: opts.seed ?? (opts.mode === 'daily' ? `daily-${opts.dailyDate || getTodayUtc()}-${opts.regionId}` : undefined),
    dailyDate: opts.mode === 'daily' ? opts.dailyDate || getTodayUtc() : undefined,
    expeditionStageId: opts.expeditionStageId,
    impossiblePresetId: opts.impossiblePresetId,
  });

  const sid =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  return createInitialSessionState(sid, cfg, dataset, Date.now());
}

export async function fetchTerritoryQuizClient(
  dataset: RegionDataset,
  territoryId: string
): Promise<GeographyQuestion> {
  if (!IS_STATIC_EXPORT) {
    try {
      const res = await fetch(
        `/api/quiz?regionId=${encodeURIComponent(dataset.id)}&territoryId=${encodeURIComponent(territoryId)}`
      );
      if (res.ok) {
        const d = await res.json();
        if (d.question) return d.question as GeographyQuestion;
      }
    } catch {
      // Fallback locally
    }
  }
  return generateTerritoryQuestion(dataset, territoryId, DEFAULT_CONNECTIVITY_RULES);
}

export function recordQuizResultClient(regionId: string, territoryId: string, isCorrect: boolean) {
  const stats = readJson<Record<string, { correct: number; wrong: number }>>(LS_QUIZ_KEY, {});
  const k = `${regionId}:${territoryId}`;
  const prev = stats[k] || { correct: 0, wrong: 0 };
  stats[k] = {
    correct: prev.correct + (isCorrect ? 1 : 0),
    wrong: prev.wrong + (isCorrect ? 0 : 1),
  };
  writeJson(LS_QUIZ_KEY, stats);

  if (!IS_STATIC_EXPORT) {
    fetch('/api/quiz', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ regionId, territoryId, isCorrect }),
    }).catch(() => undefined);
  }
}

export async function verifyPuzzleSolvabilityClient(
  dataset: RegionDataset,
  params: {
    territoryIds: string[];
    rules: ConnectivityRules;
    startId?: string | null;
    endId?: string | null;
  }
): Promise<SolvabilityVerdict> {
  if (!IS_STATIC_EXPORT) {
    try {
      const res = await fetch('/api/solver', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          regionId: dataset.id,
          territoryIds: params.territoryIds,
          rules: params.rules,
          startId: params.startId,
          endId: params.endId,
        }),
      });
      if (res.ok) {
        const d = await res.json();
        if (d.verdict) return d.verdict as SolvabilityVerdict;
      }
    } catch {
      // Fallback locally
    }
  }

  const graph = buildActiveGraph(dataset, params.rules, params.territoryIds);
  return solveHamiltonianPath(graph, {
    startId: params.startId,
    endId: params.endId,
    maxNodes: 100_000,
    timeBudgetMs: 900,
  });
}

export async function revealSolutionClient(
  session: GameSessionState,
  dataset: RegionDataset
): Promise<SolvabilityVerdict> {
  if (!IS_STATIC_EXPORT) {
    try {
      const res = await fetch(`/api/sessions/${session.sessionId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reveal_solution' }),
      });
      if (res.ok) return (await res.json()) as SolvabilityVerdict;
    } catch {
      // Fallback locally
    }
  }

  const graph = buildActiveGraph(dataset, session.config.rules, session.config.activeTerritoryIds);
  for (const sol of Object.values(dataset.precomputedSolutions ?? {})) {
    if (sol.length !== graph.nodeIds.length) continue;
    if (session.config.startId && sol[0] !== session.config.startId) {
      if (
        sol[sol.length - 1] === session.config.startId &&
        (!session.config.endId || sol[0] === session.config.endId)
      ) {
        return { status: 'solvable', witnessPath: [...sol].reverse(), nodesExplored: 1, elapsedMs: 0 };
      }
      continue;
    }
    if (session.config.endId && sol[sol.length - 1] !== session.config.endId) continue;
    return { status: 'solvable', witnessPath: sol, nodesExplored: 1, elapsedMs: 0 };
  }

  return solveHamiltonianPath(graph, {
    startId: session.config.startId,
    endId: session.config.endId,
    checkpoints: session.config.checkpoints,
    maxNodes: 120_000,
    timeBudgetMs: 900,
  });
}

export function buildLocalDashboardSnapshot(datasets: Record<string, RegionDataset>) {
  const runs = readJson<StoredRun[]>(LS_RUNS_KEY, []);
  const wonRuns = runs.filter((r) => r.status === 'won');
  const regionsMastered = Array.from(new Set(wonRuns.map((r) => r.region_id)));
  const avgCompletionTime =
    wonRuns.length > 0
      ? Math.round(wonRuns.reduce((s, r) => s + r.elapsed_seconds, 0) / wonRuns.length)
      : 0;
  const profile = getLocalProfile();
  const quizMap = readJson<Record<string, { correct: number; wrong: number }>>(LS_QUIZ_KEY, {});
  const totalQCorrect = Object.values(quizMap).reduce((s, x) => s + x.correct, 0);
  const totalQWrong = Object.values(quizMap).reduce((s, x) => s + x.wrong, 0);
  const quizAccuracy =
    totalQCorrect + totalQWrong > 0
      ? Math.round((totalQCorrect / (totalQCorrect + totalQWrong)) * 100)
      : 100;

  const unlockedMap = readJson<Record<string, number>>(LS_ACH_KEY, {});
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
  for (const r of runs) {
    const iso = regionToIso3[r.region_id];
    if (iso && r.completed_count > 0) {
      const pct = Math.min(85, Math.round((r.completed_count / Math.max(1, r.total_count)) * 85));
      worldMastery[iso] = Math.max(worldMastery[iso] ?? 0, pct);
    }
  }

  return {
    isDemoPreview: runs.length === 0,
    profile: { id: 'local', username: profile.username, role: 'player', xp: profile.xp, level: profile.level },
    globalRank: 1,
    totalPlayers: BENCHMARK_LEADERBOARD.length + 1,
    summary: {
      totalRuns: runs.length,
      wins: wonRuns.length,
      regionsMasteredCount: regionsMastered.length,
      regionsMastered,
      subdivisionsVisited: runs.reduce((s, r) => s + r.completed_count, 0),
      quizAccuracy,
      avgCompletionTime,
    },
    worldMastery,
    misidentified: [],
    reviewQueue: [],
    commonMistakes: [],
    recentRuns: runs.slice(0, 15),
    achievements: ACHIEVEMENTS_CATALOG.map((a) => ({
      ...a,
      unlockedAt: unlockedMap[a.id] ?? null,
    })),
  };
}

export function buildLocalLeaderboard(scope: 'global' | 'nigeria' | 'daily') {
  const localWon = readJson<StoredRun[]>(LS_RUNS_KEY, []).filter((r) => r.status === 'won');
  const combined = [...localWon, ...BENCHMARK_LEADERBOARD];
  const today = getTodayUtc();
  const filtered =
    scope === 'daily'
      ? combined.filter((r) => r.daily_date === today)
      : scope === 'nigeria'
        ? combined.filter((r) => r.region_id === 'nigeria-adm1')
        : combined;

  filtered.sort((a, b) => b.score - a.score || a.elapsed_seconds - b.elapsed_seconds);

  return {
    entries: filtered.slice(0, 30),
    tournaments: [
      { id: 'trn-us', title: 'United States 48-State Challenge', region_id: 'usa-adm1', mode: 'classic', difficulty: 'intermediate', ends_at: Date.now() + 86400_000 * 7 },
      { id: 'trn-ng', title: 'Nigeria 37-State No-Return Cup', region_id: 'nigeria-adm1', mode: 'fixed_destination', difficulty: 'advanced', ends_at: Date.now() + 86400_000 * 7 },
    ],
  };
}

export { EXPEDITION_STAGES, GAME_MODES, analyzeBoardState };
