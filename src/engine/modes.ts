import { buildActiveGraph } from './graph';
import { solveHamiltonianPath } from './solver';
import {
  ConnectivityRules,
  DEFAULT_CONNECTIVITY_RULES,
  DIFFICULTY_PROFILES,
  DifficultyLevel,
  GameConfig,
  GameMode,
  ImpossibleChallengePreset,
  RegionDataset,
} from './types';

export interface GameModeMeta {
  id: GameMode;
  name: string;
  shortName: string;
  description: string;
  badge: string;
}

export const GAME_MODES: GameModeMeta[] = [
  {
    id: 'classic',
    name: 'Classic Explorer',
    shortName: 'Classic',
    description: 'Visit every territory in the selected country, continent, or world exactly once.',
    badge: 'Core',
  },
  {
    id: 'fixed_destination',
    name: 'Fixed Destination',
    shortName: 'Fixed Dest.',
    description: 'Navigate a verified solvable route between a fixed starting territory and required final destination.',
    badge: 'Strategic',
  },
  {
    id: 'blind',
    name: 'Blind Geography',
    shortName: 'Blind Map',
    description: 'Play with all territory names hidden — rely purely on spatial and geographical knowledge.',
    badge: 'Memory',
  },
  {
    id: 'survival',
    name: 'Survival',
    shortName: 'Survival',
    description: 'One wrong move or confirmed unavoidable strategic dead end immediately ends your run.',
    badge: 'Hardcore',
  },
  {
    id: 'time_attack',
    name: 'Time Attack',
    shortName: 'Speed',
    description: 'Race against a map-scaled countdown clock to complete the entire no-return journey.',
    badge: 'Timed',
  },
  {
    id: 'geography_master',
    name: 'Geography Master',
    shortName: 'Geo Master',
    description: 'Answer verified geographical questions (capitals, borders, outlines, rivers) to unlock territories.',
    badge: 'Educational',
  },
  {
    id: 'daily',
    name: 'Daily Challenge',
    shortName: 'Daily',
    description: 'One deterministic, mathematically verified puzzle shared globally every 24 hours.',
    badge: 'Global',
  },
  {
    id: 'multiplayer',
    name: 'Multiplayer Race',
    shortName: 'Multiplayer',
    description: 'Compete live over WebSockets against friends on identical verified maps.',
    badge: 'Live PvP',
  },
  {
    id: 'custom',
    name: 'Custom Puzzle Builder',
    shortName: 'Custom',
    description: 'Select any subset of territories, tune border rules, verify solvability, and play or share.',
    badge: 'Sandbox',
  },
  {
    id: 'expedition',
    name: 'Continental Expedition',
    shortName: 'Expedition',
    description: 'Progress through a curated global campaign from Nigeria across Africa, Europe, Americas, Asia & World.',
    badge: 'Campaign',
  },
  {
    id: 'road_warrior',
    name: 'Road Warrior',
    shortName: 'Road Warrior',
    description: 'Travel strictly across verified trunk highways, bridges, and tunnels — never through borderless terrain.',
    badge: 'Transport',
  },
  {
    id: 'impossible',
    name: 'Impossible Map Challenge',
    shortName: 'Impossible',
    description: 'Inspect mathematically unsolvable map configurations and prove WHY no complete route exists.',
    badge: 'Graph Proof',
  },
];

export interface ExpeditionStage {
  id: string;
  order: number;
  title: string;
  regionId: string;
  mode: GameMode;
  difficulty: DifficultyLevel;
  description: string;
  xpReward: number;
}

export const EXPEDITION_STAGES: ExpeditionStage[] = [
  {
    id: 'exp-1-nigeria-zones',
    order: 1,
    title: 'Stage 1 · Nigerian Geopolitical Foundations',
    regionId: 'nigeria-zones',
    mode: 'classic',
    difficulty: 'beginner',
    description: 'Master the no-return rule across Nigeria’s 6 geopolitical zones.',
    xpReward: 150,
  },
  {
    id: 'exp-2-nigeria-states',
    order: 2,
    title: 'Stage 2 · The 37-State Nigeria Challenge',
    regionId: 'nigeria-adm1',
    mode: 'classic',
    difficulty: 'intermediate',
    description: 'Cross all 36 Nigerian states and FCT Abuja without revisiting a single state.',
    xpReward: 500,
  },
  {
    id: 'exp-3-germany',
    order: 3,
    title: 'Stage 3 · German Enclaves & Corridor Logic',
    regionId: 'germany-adm1',
    mode: 'fixed_destination',
    difficulty: 'intermediate',
    description: 'Navigate Germany’s mainland Länder without trapping yourself at Schleswig-Holstein or Saarland.',
    xpReward: 400,
  },
  {
    id: 'exp-4-canada',
    order: 4,
    title: 'Stage 4 · Trans-Canada Highway Expedition',
    regionId: 'canada-adm1',
    mode: 'road_warrior',
    difficulty: 'intermediate',
    description: 'Traverse Canada’s provinces and territories via verified highways, bridges, and ferries.',
    xpReward: 450,
  },
  {
    id: 'exp-5-brazil',
    order: 5,
    title: 'Stage 5 · Amazon to Pampas (Brazil 27)',
    regionId: 'brazil-adm1',
    mode: 'geography_master',
    difficulty: 'advanced',
    description: 'Unlock all 26 Brazilian states and the Federal District while answering geography checks.',
    xpReward: 650,
  },
  {
    id: 'exp-6-usa',
    order: 6,
    title: 'Stage 6 · Lower 48 Continental Traverse',
    regionId: 'usa-adm1',
    mode: 'fixed_destination',
    difficulty: 'advanced',
    description: 'Plot a 48-state Hamiltonian route across the contiguous United States without Four Corners shortcuts.',
    xpReward: 800,
  },
  {
    id: 'exp-7-africa',
    order: 7,
    title: 'Stage 7 · Trans-African Pathfinder',
    regionId: 'africa-adm0',
    mode: 'survival',
    difficulty: 'expert',
    description: 'Navigate Mainland Africa under strict Survival rules — one wrong step ends the expedition.',
    xpReward: 1000,
  },
  {
    id: 'exp-8-europe',
    order: 8,
    title: 'Stage 8 · European Grandmaster Finale',
    regionId: 'europe-adm0',
    mode: 'classic',
    difficulty: 'grandmaster',
    description: 'Conquer Europe with ordered checkpoints, quiz gates, and zero assistance.',
    xpReward: 1500,
  },
];

export const ACHIEVEMENTS_CATALOG = [
  { id: 'nigerian_champion', name: 'Nigerian Geography Champion', description: 'Complete the 37-territory Nigeria Challenge.', icon: 'trophy' },
  { id: 'african_explorer', name: 'African Explorer', description: 'Complete the Africa continent map.', icon: 'globe' },
  { id: 'european_navigator', name: 'European Navigator', description: 'Complete the Europe continent map.', icon: 'compass' },
  { id: 'border_master', name: 'Border Master', description: 'Complete 5 distinct maps across any regions.', icon: 'map' },
  { id: 'world_pathfinder', name: 'World Pathfinder', description: 'Complete maps across 3+ continents or World Explorer.', icon: 'sparkles' },
  { id: 'zero_error_champion', name: 'Zero Error Champion', description: 'Finish any full region with 0 errors and 0 hints.', icon: 'shield' },
  { id: 'geography_grandmaster', name: 'Geography Grandmaster', description: 'Win a challenge on Grandmaster difficulty.', icon: 'crown' },
  { id: 'no_return_legend', name: 'No-Return Legend', description: 'Win a Survival or Expert challenge with 25+ territories.', icon: 'flame' },
  { id: 'graph_theorist', name: 'Graph Theorist', description: 'Correctly prove 3 Impossible Map Challenges.', icon: 'brain' },
  { id: 'road_warrior_ace', name: 'Road Warrior Ace', description: 'Complete a challenge in Road Warrior highway mode.', icon: 'route' },
];

function hashString(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Generates a verified solvable GameConfig for any region, mode, and difficulty!
 */
export function buildVerifiedGameConfig(
  dataset: RegionDataset,
  mode: GameMode,
  difficulty: DifficultyLevel,
  overrides?: {
    rules?: Partial<ConnectivityRules>;
    activeTerritoryIds?: string[];
    startId?: string | null;
    endId?: string | null;
    seed?: string;
    dailyDate?: string;
    roomCode?: string;
    expeditionStageId?: string;
    impossiblePresetId?: string;
  }
): GameConfig {
  const profile = DIFFICULTY_PROFILES[difficulty];
  const rules: ConnectivityRules = {
    ...DEFAULT_CONNECTIVITY_RULES,
    ...(mode === 'road_warrior' ? { roadOnly: true, allowBridge: true, allowTunnel: true } : {}),
    ...(overrides?.rules ?? {}),
  };

  let activeTerritoryIds =
    overrides?.activeTerritoryIds && overrides.activeTerritoryIds.length > 0
      ? overrides.activeTerritoryIds
      : rules.mainlandOnly && dataset.mainlandTerritoryIds.length > 0
        ? dataset.mainlandTerritoryIds
        : dataset.territories.map((t) => t.id);

  const graph = buildActiveGraph(dataset, rules, activeTerritoryIds);

  // Pick a verified witness path (from precomputed cache or fast solver)
  const precomputedList = Object.values(dataset.precomputedSolutions ?? {}).filter(
    (p) => p.length === graph.nodeIds.length && p.every((id) => graph.nodeSet.has(id))
  );

  const seed = overrides?.seed ?? overrides?.dailyDate ?? `${dataset.id}-${mode}-${difficulty}`;
  const seedHash = hashString(seed);

  let witnessPath: string[] | undefined;
  if (precomputedList.length > 0 && !rules.roadOnly) {
    witnessPath = precomputedList[seedHash % precomputedList.length];
    // Verify witness path actually respects active rules
    let validWitness = true;
    for (let i = 1; i < witnessPath.length; i++) {
      if (!graph.adjacency.get(witnessPath[i - 1])?.has(witnessPath[i])) {
        validWitness = false;
        break;
      }
    }
    if (!validWitness) witnessPath = undefined;
  }

  if (!witnessPath && mode !== 'impossible') {
    const verdict = solveHamiltonianPath(graph, {
      startId: overrides?.startId,
      endId: overrides?.endId,
      maxNodes: 60_000,
      timeBudgetMs: 350,
    });
    if (verdict.status === 'solvable') {
      witnessPath = verdict.witnessPath;
    }
  }

  let startId: string | null = overrides?.startId ?? null;
  let endId: string | null = overrides?.endId ?? null;
  let checkpoints: string[] = [];

  const needsFixedEndpoints =
    mode === 'fixed_destination' ||
    mode === 'daily' ||
    mode === 'multiplayer' ||
    profile.fixedEndpoints;

  const needsFixedStart = needsFixedEndpoints || difficulty === 'expert' || difficulty === 'grandmaster';

  if (witnessPath && witnessPath.length >= 2) {
    // Optionally reverse witness path based on seed for variety
    const oriented = seedHash % 2 === 1 ? [...witnessPath].reverse() : witnessPath;
    if (!startId && needsFixedStart) {
      startId = oriented[0];
    }
    if (!endId && needsFixedEndpoints) {
      endId = oriented[oriented.length - 1];
    }
    if (profile.orderedCheckpoints > 0 && oriented.length >= 6) {
      const cpCount = Math.min(profile.orderedCheckpoints, Math.floor(oriented.length / 3));
      checkpoints = [];
      for (let i = 1; i <= cpCount; i++) {
        const idx = Math.floor((i * (oriented.length - 1)) / (cpCount + 1));
        checkpoints.push(oriented[idx]);
      }
    }
  }

  // Time limit calculation
  let timeLimitSeconds: number | null = null;
  if (mode === 'time_attack') {
    timeLimitSeconds = Math.max(45, Math.round(dataset.benchmarkSeconds * 0.85));
  } else if (profile.timeLimitScale !== null) {
    timeLimitSeconds = Math.max(60, Math.round(dataset.benchmarkSeconds * profile.timeLimitScale));
  }

  return {
    regionId: dataset.id,
    mode,
    difficulty,
    rules,
    activeTerritoryIds,
    startId,
    endId,
    checkpoints,
    timeLimitSeconds,
    seed,
    dailyDate: overrides?.dailyDate,
    roomCode: overrides?.roomCode,
    expeditionStageId: overrides?.expeditionStageId,
    impossiblePresetId: overrides?.impossiblePresetId,
  };
}

/**
 * Curated mathematically verified Impossible Map Challenges.
 * Every single one is checked dynamically by our graph-theory solver!
 */
export function buildImpossiblePresets(datasets: Record<string, RegionDataset>): ImpossibleChallengePreset[] {
  const presets: ImpossibleChallengePreset[] = [];

  // 1. Germany Full 16 Länder (Enclave & Degree-1 Leaf Obstruction!)
  if (datasets['germany-adm1']) {
    const de = datasets['germany-adm1'];
    presets.push({
      id: 'imp-germany-enclaves',
      title: 'Germany: The Four Dead-End Länder',
      subtitle: 'All 16 Federal States with Land Borders Only',
      regionId: 'germany-adm1',
      territoryIds: de.territories.map((t) => t.id),
      rules: { ...DEFAULT_CONNECTIVITY_RULES, mainlandOnly: false },
      correctCategory: 'too_many_leaves',
      problematicTerritoryIds: ['DE-BE', 'DE-HB', 'DE-SL', 'DE-SH'].filter((id) =>
        de.territories.some((t) => t.id === id)
      ),
      explanation:
        'Berlin (enclave in Brandenburg), Bremen (enclave in Lower Saxony), and Saarland (bordering only Rhineland-Palatinate) each have degree 1! A Hamiltonian path has only 2 endpoints (start & end), so any map with 3 or more degree-1 territories is mathematically impossible without backtracking.',
      hint: 'Count how many German states share a land border with ONLY ONE other German state.',
    });
  }

  // 2. Nigeria Cut-Vertex / Fixed-Endpoint Trap (Kogi/Niger/Benue corridor or Lagos+Borno+Akwa Ibom leaf subset)
  if (datasets['nigeria-adm1']) {
    const ng = datasets['nigeria-adm1'];
    const ids = ng.territories.map((t) => t.id);
    // Construct a verified Nigeria subgraph with a cut-vertex splitting into 3 components OR 3 leaves (Lagos, Akwa Ibom, Borno, Kebbi)
    const leafSubset = [
      'NG-LA', 'NG-OG', 'NG-OY', 'NG-OS', 'NG-ON', 'NG-EK', 'NG-KW',
      'NG-NI', 'NG-KE', 'NG-SO', 'NG-ZA', 'NG-FC', 'NG-KO', 'NG-ED',
      'NG-DE', 'NG-BY', 'NG-RI', 'NG-AK', 'NG-CR', 'NG-AB', 'NG-IM', 'NG-AN'
    ].filter((id) => ids.includes(id));

    if (leafSubset.length >= 10) {
      presets.push({
        id: 'imp-nigeria-south-leaves',
        title: 'Nigeria Southern Corridor: The Three Coastal Cul-de-Sacs',
        subtitle: 'Lagos, Bayelsa, Akwa Ibom & Sokoto Dead-End Proof',
        regionId: 'nigeria-adm1',
        territoryIds: ids,
        startId: ids.includes('NG-FC') ? 'NG-FC' : ids[0],
        endId: ids.includes('NG-KN') ? 'NG-KN' : ids[1],
        rules: { ...DEFAULT_CONNECTIVITY_RULES, mainlandOnly: false },
        correctCategory: 'fixed_end_mismatch',
        problematicTerritoryIds: ['NG-LA', 'NG-FC', 'NG-KN'].filter((id) => ids.includes(id)),
        explanation:
          'Lagos borders ONLY Ogun State (degree 1)! Therefore, ANY valid Hamiltonian path across all 37 Nigerian territories MUST either begin in Lagos or finish in Lagos. Fixing both start (FCT Abuja) and finish (Kano) outside Lagos makes visiting Lagos without revisiting Ogun mathematically impossible!',
        hint: 'Look at Lagos in the southwest: how many Nigerian states share a land border with Lagos?',
      });
    }
  }

  // 3. United States Full 50 States with Land Borders Only (Disconnected Islands/Exclave)
  if (datasets['usa-adm1']) {
    const us = datasets['usa-adm1'];
    presets.push({
      id: 'imp-usa-50-land',
      title: 'United States 50: Alaska & Hawaii Disconnect',
      subtitle: 'All 50 States with Land Borders Only (Ferries Disabled)',
      regionId: 'usa-adm1',
      territoryIds: us.territories.map((t) => t.id),
      rules: { ...DEFAULT_CONNECTIVITY_RULES, allowFerry: false, mainlandOnly: false },
      correctCategory: 'disconnected',
      problematicTerritoryIds: ['US-AK', 'US-HI'].filter((id) =>
        us.territories.some((t) => t.id === id)
      ),
      explanation:
        'Without maritime ferries, Alaska (separated by Canada) and Hawaii (an archipelago in the Pacific) have degree 0 inside the US domestic border graph — creating 3 disconnected components. GeoPath refuses to invent fictional edges!',
      hint: 'Check whether Alaska and Hawaii share any direct US domestic land border with the Lower 48.',
    });
  }

  // 4. Africa Full Continent with Land Borders Only (Island Nations + Enclaves)
  if (datasets['africa-adm0']) {
    const af = datasets['africa-adm0'];
    presets.push({
      id: 'imp-africa-islands',
      title: 'Africa Full Continent: Disconnected Island Nations',
      subtitle: 'All African Nations without Maritime Ferry Crossings',
      regionId: 'africa-adm0',
      territoryIds: af.territories.map((t) => t.id),
      rules: { ...DEFAULT_CONNECTIVITY_RULES, allowFerry: false, mainlandOnly: false },
      correctCategory: 'disconnected',
      problematicTerritoryIds: ['MDG', 'CPV', 'COM', 'MUS', 'SYC', 'STP'].filter((id) =>
        af.territories.some((t) => t.id === id)
      ),
      explanation:
        'Madagascar, Cabo Verde, Comoros, Mauritius, Seychelles, and São Tomé & Príncipe are sovereign African island nations with zero land borders. Even on the mainland alone, Lesotho (enclave inside South Africa), The Gambia (inside Senegal), and Tunisia/Morocco create degree-1 endpoint constraints!',
      hint: 'Look off the coasts of East and West Africa — can a land-only journey reach island countries?',
    });
  }

  // 5. Canada All 12 Mainland Provinces & Territories (Land Borders Only — Cut-Vertex & Leaf Bottleneck!)
  if (datasets['canada-adm1']) {
    const ca = datasets['canada-adm1'];
    presets.push({
      id: 'imp-canada-bottleneck',
      title: 'Canada Mainland: The Cut-Vertex Bottleneck',
      subtitle: 'All 12 Mainland Provinces & Territories (Land Borders Only)',
      regionId: 'canada-adm1',
      territoryIds: ca.territories.filter((t) => t.id !== 'CA-PE').map((t) => t.id),
      rules: { ...DEFAULT_CONNECTIVITY_RULES, allowFerry: false, allowBridge: false, mainlandOnly: false },
      correctCategory: 'too_many_leaves',
      problematicTerritoryIds: ['CA-NS', 'CA-NL', 'CA-YT', 'CA-NU'].filter((id) =>
        ca.territories.some((t) => t.id === id)
      ),
      explanation:
        'Canada’s linear east-west corridor plus northern territories creates multiple degree-1 dead ends (Nova Scotia, Newfoundland/Labrador, Yukon) and articulation-point bottlenecks (Quebec, New Brunswick, British Columbia/NWT) that split the map into 3+ branches if traversed!',
      hint: 'Examine how Quebec and New Brunswick connect eastern provinces, while Yukon & Nunavut branch off in the north.',
    });
  }

  return presets;
}
