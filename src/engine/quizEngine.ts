import { buildActiveGraph, edgeKey } from './graph';
import {
  ConnectivityRules,
  DEFAULT_CONNECTIVITY_RULES,
  GeographyQuestion,
  QuizQuestionType,
  RegionDataset,
  TerritoryNode,
} from './types';

function seededRand(seedStr: string): () => number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h += 0x6d2b79f5;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleWithRand<T>(arr: T[], rand: () => number): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Generates authentic, verified geography questions covering all 7 prompt archetypes:
 * 1. Border neighbor ("Which territory shares a boundary with X?")
 * 2. Capital city ("What is the capital of X?")
 * 3. Landlocked status ("Which of these territories is landlocked?")
 * 4. Cardinal direction ("Which territory lies immediately north of X?")
 * 5. Longest shared border ("Which neighbor shares the longest border with X?")
 * 6. Outline identification ("Identify this territory from its geographical outline.")
 * 7. Boundary river ("Which major river runs through or borders X?")
 */
export function generateTerritoryQuestion(
  dataset: RegionDataset,
  territoryId: string,
  rules: ConnectivityRules = DEFAULT_CONNECTIVITY_RULES,
  options?: {
    seed?: string;
    preferredTypes?: QuizQuestionType[];
    customBank?: GeographyQuestion[];
  }
): GeographyQuestion {
  const rand = seededRand(options?.seed ?? `${dataset.id}:${territoryId}:${Date.now()}`);

  // Check admin/curated custom question bank first if matching territoryId
  if (options?.customBank && options.customBank.length > 0) {
    const matches = options.customBank.filter(
      (q) => q.regionId === dataset.id && q.territoryId === territoryId
    );
    if (matches.length > 0) {
      return matches[Math.floor(rand() * matches.length)];
    }
  }

  const graph = buildActiveGraph(dataset, { ...rules, mainlandOnly: false });
  const target = dataset.territories.find((t) => t.id === territoryId) ?? dataset.territories[0];
  const neighbors = Array.from(graph.adjacency.get(target.id) ?? [])
    .map((id) => dataset.territories.find((t) => t.id === id))
    .filter((t): t is TerritoryNode => Boolean(t));
  const nonNeighbors = dataset.territories.filter(
    (t) => t.id !== target.id && !neighbors.some((n) => n.id === t.id)
  );

  const candidates: GeographyQuestion[] = [];

  // 1. Capital question
  if (target.facts.capital && target.facts.capital !== 'None') {
    const distractors = shuffleWithRand(
      dataset.territories
        .filter((t) => t.id !== target.id && t.facts.capital && t.facts.capital !== target.facts.capital)
        .map((t) => t.facts.capital),
      rand
    );
    const uniqueDistractors = Array.from(new Set(distractors)).slice(0, 3);
    if (uniqueDistractors.length === 3) {
      candidates.push({
        id: `q-cap-${target.id}`,
        regionId: dataset.id,
        territoryId: target.id,
        type: 'capital',
        prompt: `What is the capital or administrative headquarters of ${target.name}?`,
        options: shuffleWithRand([target.facts.capital, ...uniqueDistractors], rand),
        correctAnswer: target.facts.capital,
        explanation: `${target.facts.capital} is the official capital/headquarters of ${target.name}.`,
        source: target.facts.source,
      });
    }
  }

  // 2. Border neighbor question
  if (neighbors.length > 0 && nonNeighbors.length >= 3) {
    const correctNb = neighbors[Math.floor(rand() * neighbors.length)];
    const distractors = shuffleWithRand(nonNeighbors, rand)
      .slice(0, 3)
      .map((t) => t.name);
    candidates.push({
      id: `q-border-${target.id}-${correctNb.id}`,
      regionId: dataset.id,
      territoryId: target.id,
      type: 'border_neighbor',
      prompt: `Which of these territories shares a direct border with ${target.name}?`,
      options: shuffleWithRand([correctNb.name, ...distractors], rand),
      correctAnswer: correctNb.name,
      explanation: `${correctNb.name} directly borders ${target.name} (${neighbors.length} total neighboring territories).`,
      source: dataset.source,
    });
  }

  // 3. Cardinal direction (immediately north)
  const northernNeighbors = neighbors
    .filter((n) => n.centroid[1] > target.centroid[1] + 0.25)
    .sort((a, b) => b.centroid[1] - a.centroid[1]);
  const nonNorthern = dataset.territories.filter(
    (t) => t.id !== target.id && t.centroid[1] < target.centroid[1] - 0.1
  );
  if (northernNeighbors.length > 0 && nonNorthern.length >= 3) {
    const northChoice = northernNeighbors[0];
    const distractors = shuffleWithRand(nonNorthern, rand)
      .slice(0, 3)
      .map((t) => t.name);
    candidates.push({
      id: `q-north-${target.id}`,
      regionId: dataset.id,
      territoryId: target.id,
      type: 'cardinal_north',
      prompt: `Which bordering territory lies immediately north of ${target.name}?`,
      options: shuffleWithRand([northChoice.name, ...distractors], rand),
      correctAnswer: northChoice.name,
      explanation: `${northChoice.name} borders ${target.name} to the north (centroid ${northChoice.centroid[1].toFixed(1)}° vs ${target.centroid[1].toFixed(1)}°).`,
      source: dataset.source,
    });
  }

  // 4. Landlocked question
  const landlockedPool = dataset.territories.filter((t) => t.facts.isLandlocked);
  const coastalPool = dataset.territories.filter((t) => !t.facts.isLandlocked);
  if (target.facts.isLandlocked && coastalPool.length >= 3) {
    const distractors = shuffleWithRand(coastalPool, rand)
      .slice(0, 3)
      .map((t) => t.name);
    candidates.push({
      id: `q-landlocked-${target.id}`,
      regionId: dataset.id,
      territoryId: target.id,
      type: 'landlocked',
      prompt: `Which of these territories is completely landlocked (no ocean coastline)?`,
      options: shuffleWithRand([target.name, ...distractors], rand),
      correctAnswer: target.name,
      explanation: `${target.name} is landlocked, whereas the other choices have direct maritime coastlines.`,
      source: target.facts.source,
    });
  } else if (!target.facts.isLandlocked && landlockedPool.length >= 3) {
    const distractors = shuffleWithRand(landlockedPool, rand)
      .slice(0, 3)
      .map((t) => t.name);
    candidates.push({
      id: `q-coastal-${target.id}`,
      regionId: dataset.id,
      territoryId: target.id,
      type: 'landlocked',
      prompt: `Which of these territories has a direct ocean/sea coastline (is NOT landlocked)?`,
      options: shuffleWithRand([target.name, ...distractors], rand),
      correctAnswer: target.name,
      explanation: `${target.name} has maritime access, while the other choices are landlocked.`,
      source: target.facts.source,
    });
  }

  // 5. Longest shared border question
  if (neighbors.length >= 4) {
    const scored = neighbors
      .map((n) => {
        const e = graph.edgeMap.get(edgeKey(target.id, n.id));
        return { node: n, len: e?.borderLengthKm ?? 0 };
      })
      .filter((x) => x.len > 0)
      .sort((a, b) => b.len - a.len);

    if (scored.length >= 4 && scored[0].len > scored[1].len * 1.15) {
      const winner = scored[0];
      const distractors = scored.slice(1, 4).map((x) => x.node.name);
      candidates.push({
        id: `q-longest-${target.id}`,
        regionId: dataset.id,
        territoryId: target.id,
        type: 'longest_border',
        prompt: `Among these neighbors of ${target.name}, which shares the longest boundary with it?`,
        options: shuffleWithRand([winner.node.name, ...distractors], rand),
        correctAnswer: winner.node.name,
        explanation: `${winner.node.name} shares approximately ${Math.round(winner.len)} km of boundary with ${target.name}.`,
        source: dataset.source,
      });
    }
  }

  // 6. Outline identification question (renders the actual SVG silhouette of the territory!)
  if (dataset.territories.length >= 4) {
    const distractors = shuffleWithRand(
      dataset.territories.filter((t) => t.id !== target.id),
      rand
    )
      .slice(0, 3)
      .map((t) => t.name);
    candidates.push({
      id: `q-outline-${target.id}`,
      regionId: dataset.id,
      territoryId: target.id,
      type: 'outline_id',
      prompt: `Identify this territory from its geographical outline:`,
      options: shuffleWithRand([target.name, ...distractors], rand),
      correctAnswer: target.name,
      explanation: `This geographical shape belongs to ${target.name} (capital: ${target.facts.capital}).`,
      source: dataset.source,
      outlineTerritoryId: target.id,
    });
  }

  // 7. Boundary / major river question
  if (target.facts.rivers.length > 0) {
    const river = target.facts.rivers[0];
    const otherRivers = Array.from(
      new Set(
        dataset.territories
          .filter((t) => t.id !== target.id)
          .flatMap((t) => t.facts.rivers)
          .filter((r) => !target.facts.rivers.includes(r))
      )
    );
    if (otherRivers.length >= 3) {
      const distractors = shuffleWithRand(otherRivers, rand).slice(0, 3);
      candidates.push({
        id: `q-river-${target.id}`,
        regionId: dataset.id,
        territoryId: target.id,
        type: 'boundary_river',
        prompt: `Which major river flows through or forms part of the boundary of ${target.name}?`,
        options: shuffleWithRand([river, ...distractors], rand),
        correctAnswer: river,
        explanation: `${river} is a prominent waterway associated with ${target.name}.`,
        source: target.facts.source,
      });
    }
  }

  if (options?.preferredTypes && options.preferredTypes.length > 0) {
    const preferred = candidates.filter((c) => options.preferredTypes!.includes(c.type));
    if (preferred.length > 0) {
      return preferred[Math.floor(rand() * preferred.length)];
    }
  }

  if (candidates.length === 0) {
    return {
      id: `q-fallback-${target.id}`,
      regionId: dataset.id,
      territoryId: target.id,
      type: 'outline_id',
      prompt: `Which territory are you about to enter?`,
      options: [target.name],
      correctAnswer: target.name,
      explanation: `This territory is ${target.name}.`,
      source: dataset.source,
      outlineTerritoryId: target.id,
    };
  }

  return candidates[Math.floor(rand() * candidates.length)];
}

/**
 * SM-2 inspired spaced-repetition next review calculation.
 */
export function updateSpacedRepetition(prev: {
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  correctCount: number;
  wrongCount: number;
}, isCorrect: boolean): {
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  correctCount: number;
  wrongCount: number;
  nextReviewAt: number;
} {
  let { easeFactor, intervalDays, repetitions, correctCount, wrongCount } = prev;
  if (isCorrect) {
    correctCount++;
    repetitions++;
    if (repetitions === 1) intervalDays = 1;
    else if (repetitions === 2) intervalDays = 3;
    else intervalDays = Math.round(intervalDays * easeFactor);
    easeFactor = Math.min(2.8, easeFactor + 0.1);
  } else {
    wrongCount++;
    repetitions = 0;
    intervalDays = 0.25; // Review again soon (6 hours)
    easeFactor = Math.max(1.3, easeFactor - 0.25);
  }
  const nextReviewAt = Date.now() + Math.round(intervalDays * 24 * 60 * 60 * 1000);
  return { easeFactor, intervalDays, repetitions, correctCount, wrongCount, nextReviewAt };
}
