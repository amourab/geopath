export type EdgeType = 'land' | 'corner' | 'bridge' | 'tunnel' | 'ferry' | 'road';

export interface BoundaryEdge {
  from: string;
  to: string;
  types: EdgeType[];
  borderLengthKm?: number;
  transportLabel?: string;
  highwayCode?: string;
  verified: boolean;
  note?: string;
}

export interface TerritoryFact {
  capital: string;
  population: number;
  populationYear: number;
  areaKm2: number;
  languages: string[];
  geopoliticalZone?: string;
  rivers: string[];
  mountains: string[];
  landmarks: string[];
  climate: string;
  culturalFacts: string[];
  unescoSites: string[];
  flagEmoji?: string;
  isLandlocked: boolean;
  isIsland?: boolean;
  isEnclave?: boolean;
  isDisputedNote?: string;
  source: string;
  referenceDate: string;
}

export interface TerritoryNode {
  id: string;
  code: string;
  name: string;
  adminLevel: number;
  regionGroup?: string;
  centroid: [number, number]; // [lon, lat]
  bbox: [number, number, number, number]; // [minLon, minLat, maxLon, maxLat]
  areaKm2: number;
  isIsland?: boolean;
  isMainland: boolean;
  componentId: number;
  facts: TerritoryFact;
}

export type ImpossibleProofCategory =
  | 'disconnected'
  | 'too_many_leaves'
  | 'fixed_end_mismatch'
  | 'articulation_bottleneck'
  | 'bipartite_parity'
  | 'enclave_trap'
  | 'exhaustive_proof';

export interface ImpossibleChallengePreset {
  id: string;
  title: string;
  subtitle: string;
  regionId: string;
  territoryIds: string[];
  startId?: string;
  endId?: string;
  rules: ConnectivityRules;
  correctCategory: ImpossibleProofCategory;
  problematicTerritoryIds: string[];
  explanation: string;
  hint: string;
}

export interface RegionDataset {
  id: string;
  slug: string;
  name: string;
  subtitle: string;
  category: 'country' | 'continent' | 'world' | 'subregion';
  adminLevel: number;
  adminLevelLabel: string;
  version: string;
  source: string;
  license: string;
  sovereigntyNote?: string;
  geoJsonPath: string;
  defaultProjection: 'mercator' | 'albersUsa' | 'naturalEarth' | 'azimuthalSouth';
  territories: TerritoryNode[];
  edges: BoundaryEdge[];
  mainlandTerritoryIds: string[];
  precomputedSolutions: Record<string, string[]>;
  benchmarkSeconds: number;
}

export interface ConnectivityRules {
  allowLand: boolean;
  allowCorner: boolean;
  allowBridge: boolean;
  allowTunnel: boolean;
  allowFerry: boolean;
  roadOnly: boolean;
  mainlandOnly: boolean;
}

export type DifficultyLevel =
  | 'beginner'
  | 'intermediate'
  | 'advanced'
  | 'expert'
  | 'grandmaster';

export type GameMode =
  | 'classic'
  | 'fixed_destination'
  | 'blind'
  | 'survival'
  | 'time_attack'
  | 'geography_master'
  | 'daily'
  | 'multiplayer'
  | 'custom'
  | 'expedition'
  | 'road_warrior'
  | 'impossible';

export type TerritoryVisualStatus =
  | 'unvisited'
  | 'start'
  | 'visited'
  | 'current'
  | 'valid_neighbor'
  | 'invalid_selection'
  | 'revisited'
  | 'unreachable'
  | 'required_destination';

export type MoveErrorType =
  | 'revisited'
  | 'non_neighbor'
  | 'corner_forbidden'
  | 'road_forbidden'
  | 'checkpoint_order'
  | 'quiz_failed'
  | 'destination_premature'
  | 'excluded_territory';

export interface MoveRecord {
  step: number;
  fromId: string | null;
  toId: string;
  timestampMs: number;
  valid: boolean;
  edgeTypesUsed?: EdgeType[];
  highwayCode?: string;
  errorType?: MoveErrorType;
  scoreDelta: number;
  triggeredDeadEnd?: boolean;
  unreachableCaused?: string[];
  note?: string;
}

export interface GraphAnalysis {
  remainingCount: number;
  components: string[][];
  unreachableIds: string[];
  articulationPoints: string[];
  degreeOneUnvisited: string[];
  forcedNextIds: string[];
  mustVisitBefore: Array<{ before: string; target: string; reason: string }>;
  immediateDeadEnd: boolean;
  deadEndReason?: string;
}

export interface SolvabilityVerdict {
  status: 'solvable' | 'provably_unsolvable' | 'indeterminate_budget_exceeded';
  witnessPath?: string[];
  proofReason?: string;
  proofCategory?: ImpossibleProofCategory;
  problematicTerritoryIds?: string[];
  nodesExplored: number;
  elapsedMs: number;
}

export interface GameConfig {
  regionId: string;
  mode: GameMode;
  difficulty: DifficultyLevel;
  rules: ConnectivityRules;
  activeTerritoryIds: string[];
  startId?: string | null;
  endId?: string | null;
  checkpoints?: string[]; // Ordered checkpoint IDs for Grandmaster
  timeLimitSeconds?: number | null;
  seed?: string;
  dailyDate?: string;
  roomCode?: string;
  expeditionStageId?: string;
  impossiblePresetId?: string;
}

export interface ScoreBreakdown {
  visitPoints: number;
  quizPoints: number;
  errorPenalties: number;
  hintPenalties: number;
  completionBonus: number;
  perfectBonus: number;
  timeBonus: number;
  rawTotal: number;
  multiplier: number;
  finalScore: number;
  normalizedScore: number;
}

export interface GameSessionState {
  sessionId: string;
  config: GameConfig;
  status: 'ready' | 'playing' | 'paused' | 'won' | 'lost';
  path: string[];
  visitedSet: string[];
  currentId: string | null;
  startId: string | null;
  endId: string | null;
  nextCheckpointIndex: number;
  moves: MoveRecord[];
  errors: number;
  hintsUsed: number;
  hintsRemaining: number; // -1 = unlimited
  quizCorrect: number;
  quizAttempted: number;
  elapsedSeconds: number;
  score: number;
  scoreBreakdown: ScoreBreakdown;
  failureReason?: string;
  failureType?: 'invalid_move' | 'dead_end' | 'timeout' | 'surrender';
  unreachableIds: string[];
  lastInvalidId?: string | null;
  lastInvalidType?: MoveErrorType | null;
  createdAt: number;
  completedAt?: number;
}

export type QuizQuestionType =
  | 'border_neighbor'
  | 'capital'
  | 'landlocked'
  | 'cardinal_north'
  | 'longest_border'
  | 'outline_id'
  | 'boundary_river';

export interface GeographyQuestion {
  id: string;
  regionId: string;
  territoryId: string;
  type: QuizQuestionType;
  prompt: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
  source: string;
  outlineTerritoryId?: string;
}

export interface DifficultyProfile {
  level: DifficultyLevel;
  label: string;
  tagline: string;
  multiplier: number;
  showLabels: boolean;
  highlightValidNeighbors: boolean;
  maxHints: number; // -1 = unlimited
  allowUndo: boolean;
  allowPause: boolean;
  warnDeadEndBeforeMove: boolean;
  penalizeErrors: boolean;
  instantFailOnInvalidMove: boolean;
  fixedEndpoints: boolean;
  orderedCheckpoints: number;
  requireQuizGates: boolean;
  timeLimitScale: number | null; // null = no countdown unless Time Attack
}

export const DIFFICULTY_PROFILES: Record<DifficultyLevel, DifficultyProfile> = {
  beginner: {
    level: 'beginner',
    label: 'Beginner',
    tagline: 'Labels on, valid neighbors highlighted, unlimited undo and hints.',
    multiplier: 1,
    showLabels: true,
    highlightValidNeighbors: true,
    maxHints: -1,
    allowUndo: true,
    allowPause: true,
    warnDeadEndBeforeMove: false,
    penalizeErrors: false,
    instantFailOnInvalidMove: false,
    fixedEndpoints: false,
    orderedCheckpoints: 0,
    requireQuizGates: false,
    timeLimitScale: null,
  },
  intermediate: {
    level: 'intermediate',
    label: 'Intermediate',
    tagline: 'Labels on, 5 hints, error penalties active, no advance dead-end warnings.',
    multiplier: 1.5,
    showLabels: true,
    highlightValidNeighbors: true,
    maxHints: 5,
    allowUndo: true,
    allowPause: true,
    warnDeadEndBeforeMove: false,
    penalizeErrors: true,
    instantFailOnInvalidMove: false,
    fixedEndpoints: false,
    orderedCheckpoints: 0,
    requireQuizGates: false,
    timeLimitScale: null,
  },
  advanced: {
    level: 'advanced',
    label: 'Advanced',
    tagline: 'No valid-move highlights, 3 hints max, fixed start & destination, time & error penalties.',
    multiplier: 2,
    showLabels: true,
    highlightValidNeighbors: false,
    maxHints: 3,
    allowUndo: false,
    allowPause: true,
    warnDeadEndBeforeMove: false,
    penalizeErrors: true,
    instantFailOnInvalidMove: false,
    fixedEndpoints: true,
    orderedCheckpoints: 0,
    requireQuizGates: false,
    timeLimitScale: null,
  },
  expert: {
    level: 'expert',
    label: 'Expert',
    tagline: 'Blind map, zero hints, zero undo, tough starting position — one invalid move ends the run.',
    multiplier: 3,
    showLabels: false,
    highlightValidNeighbors: false,
    maxHints: 0,
    allowUndo: false,
    allowPause: false,
    warnDeadEndBeforeMove: false,
    penalizeErrors: true,
    instantFailOnInvalidMove: true,
    fixedEndpoints: false,
    orderedCheckpoints: 0,
    requireQuizGates: false,
    timeLimitScale: null,
  },
  grandmaster: {
    level: 'grandmaster',
    label: 'Grandmaster',
    tagline: 'Strict no-return, ordered checkpoints, countdown timer & geography quiz gates with zero assistance.',
    multiplier: 5,
    showLabels: false,
    highlightValidNeighbors: false,
    maxHints: 0,
    allowUndo: false,
    allowPause: false,
    warnDeadEndBeforeMove: false,
    penalizeErrors: true,
    instantFailOnInvalidMove: true,
    fixedEndpoints: true,
    orderedCheckpoints: 3,
    requireQuizGates: true,
    timeLimitScale: 1.15,
  },
};

export const DEFAULT_CONNECTIVITY_RULES: ConnectivityRules = {
  allowLand: true,
  allowCorner: false,
  allowBridge: true,
  allowTunnel: true,
  allowFerry: false,
  roadOnly: false,
  mainlandOnly: true,
};

export const TERRITORY_COLORS: Record<
  TerritoryVisualStatus,
  { fill: string; darkFill: string; stroke: string; label: string; patternId?: string; description: string }
> = {
  unvisited: {
    fill: '#CBD5E1',
    darkFill: '#334155',
    stroke: '#64748B',
    label: 'Unvisited',
    description: 'Territory not yet entered',
  },
  start: {
    fill: '#0D9488',
    darkFill: '#14B8A6',
    stroke: '#115E59',
    label: 'Starting Territory',
    patternId: 'pat-start',
    description: 'Origin of your journey',
  },
  visited: {
    fill: '#16A34A',
    darkFill: '#22C55E',
    stroke: '#14532D',
    label: 'Visited (Closed)',
    patternId: 'pat-visited',
    description: 'Permanently closed — no return',
  },
  current: {
    fill: '#0284C7',
    darkFill: '#0EA5E9',
    stroke: '#E0F2FE',
    label: 'Current State',
    patternId: 'pat-current',
    description: 'Your active position',
  },
  valid_neighbor: {
    fill: '#EAB308',
    darkFill: '#FACC15',
    stroke: '#854D0E',
    label: 'Valid Neighbor',
    patternId: 'pat-valid',
    description: 'Permitted adjacent next step',
  },
  invalid_selection: {
    fill: '#DC2626',
    darkFill: '#EF4444',
    stroke: '#7F1D1D',
    label: 'Invalid Selection',
    patternId: 'pat-invalid',
    description: 'Not connected by an allowed border',
  },
  revisited: {
    fill: '#EF4444',
    darkFill: '#F87171',
    stroke: '#991B1B',
    label: 'Revisited (Forbidden)',
    patternId: 'pat-invalid',
    description: 'Already visited — permanently sealed',
  },
  unreachable: {
    fill: '#F97316',
    darkFill: '#FB923C',
    stroke: '#9A3412',
    label: 'Unreachable Territory',
    patternId: 'pat-unreachable',
    description: 'Cut off — cannot be reached without backtracking',
  },
  required_destination: {
    fill: '#9333EA',
    darkFill: '#A855F7',
    stroke: '#581C87',
    label: 'Final Destination',
    patternId: 'pat-destination',
    description: 'Must be visited as your final territory',
  },
};
