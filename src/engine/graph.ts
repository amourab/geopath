import {
  BoundaryEdge,
  ConnectivityRules,
  EdgeType,
  GraphAnalysis,
  RegionDataset,
} from './types';

export interface ActiveGraph {
  nodeIds: string[];
  nodeSet: Set<string>;
  adjacency: Map<string, Set<string>>;
  edgeMap: Map<string, BoundaryEdge>;
  rawEdgeMap: Map<string, BoundaryEdge>; // All edges regardless of rules (to explain corner/road rejections!)
}

export function edgeKey(a: string, b: string): string {
  return a < b ? `${a}::${b}` : `${b}::${a}`;
}

export function isEdgeAllowed(edge: BoundaryEdge, rules: ConnectivityRules): EdgeType[] {
  const matched: EdgeType[] = [];
  if (rules.roadOnly) {
    if (edge.types.includes('road')) matched.push('road');
    if (rules.allowBridge && edge.types.includes('bridge')) matched.push('bridge');
    if (rules.allowTunnel && edge.types.includes('tunnel')) matched.push('tunnel');
    if (rules.allowFerry && edge.types.includes('ferry')) matched.push('ferry');
    return matched;
  }
  if (rules.allowLand && edge.types.includes('land')) matched.push('land');
  if (rules.allowCorner && edge.types.includes('corner')) matched.push('corner');
  if (rules.allowBridge && edge.types.includes('bridge')) matched.push('bridge');
  if (rules.allowTunnel && edge.types.includes('tunnel')) matched.push('tunnel');
  if (rules.allowFerry && edge.types.includes('ferry')) matched.push('ferry');
  return matched;
}

export function buildActiveGraph(
  dataset: RegionDataset,
  rules: ConnectivityRules,
  customTerritoryIds?: string[]
): ActiveGraph {
  const selectedIds =
    customTerritoryIds && customTerritoryIds.length > 0
      ? customTerritoryIds
      : rules.mainlandOnly && dataset.mainlandTerritoryIds.length > 0
        ? dataset.mainlandTerritoryIds
        : dataset.territories.map((t) => t.id);

  const nodeSet = new Set(selectedIds);
  const nodeIds = Array.from(nodeSet);
  const adjacency = new Map<string, Set<string>>();
  for (const id of nodeIds) adjacency.set(id, new Set());

  const edgeMap = new Map<string, BoundaryEdge>();
  const rawEdgeMap = new Map<string, BoundaryEdge>();

  for (const edge of dataset.edges) {
    if (!nodeSet.has(edge.from) || !nodeSet.has(edge.to) || edge.from === edge.to) {
      continue;
    }
    const key = edgeKey(edge.from, edge.to);
    rawEdgeMap.set(key, edge);

    const allowed = isEdgeAllowed(edge, rules);
    if (allowed.length > 0) {
      adjacency.get(edge.from)!.add(edge.to);
      adjacency.get(edge.to)!.add(edge.from);
      edgeMap.set(key, edge);
    }
  }

  return { nodeIds, nodeSet, adjacency, edgeMap, rawEdgeMap };
}

export function getConnectedComponents(
  nodeIds: string[],
  adjacency: Map<string, Set<string>>,
  excluded: Set<string> = new Set()
): string[][] {
  const visited = new Set<string>();
  const components: string[][] = [];

  for (const id of nodeIds) {
    if (excluded.has(id) || visited.has(id)) continue;
    const comp: string[] = [];
    const queue: string[] = [id];
    visited.add(id);

    while (queue.length > 0) {
      const curr = queue.shift()!;
      comp.push(curr);
      const neighbors = adjacency.get(curr);
      if (!neighbors) continue;
      for (const next of neighbors) {
        if (!excluded.has(next) && !visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }
    components.push(comp);
  }
  return components;
}

/**
 * Tarjan's algorithm for articulation points (cut vertices) on an induced subgraph.
 */
export function findArticulationPoints(
  subgraphNodes: string[],
  adjacency: Map<string, Set<string>>
): string[] {
  const nodeSet = new Set(subgraphNodes);
  const disc = new Map<string, number>();
  const low = new Map<string, number>();
  const parent = new Map<string, string | null>();
  const ap = new Set<string>();
  let timer = 0;

  function dfs(u: string) {
    disc.set(u, timer);
    low.set(u, timer);
    timer++;
    let children = 0;

    const neighbors = adjacency.get(u);
    if (!neighbors) return;

    for (const v of neighbors) {
      if (!nodeSet.has(v)) continue;
      if (!disc.has(v)) {
        children++;
        parent.set(v, u);
        dfs(v);
        low.set(u, Math.min(low.get(u)!, low.get(v)!));

        if (parent.get(u) === null && children > 1) {
          ap.add(u);
        }
        if (parent.get(u) !== null && low.get(v)! >= disc.get(u)!) {
          ap.add(u);
        }
      } else if (v !== parent.get(u)) {
        low.set(u, Math.min(low.get(u)!, disc.get(v)!));
      }
    }
  }

  for (const u of subgraphNodes) {
    if (!disc.has(u)) {
      parent.set(u, null);
      dfs(u);
    }
  }

  return Array.from(ap);
}

/**
 * Analyze the remaining playable board from `currentId`, given `visitedSet`.
 * Detects:
 *  - Unreachable unvisited territories (colored ORANGE)
 *  - Disconnected remaining regions
 *  - Articulation points (bottlenecks)
 *  - Degree-1 dead-end vertices & forced next moves
 *  - Territories that must be visited before entering a bottleneck
 */
export function analyzeBoardState(
  graph: ActiveGraph,
  visitedIds: string[],
  currentId: string | null,
  requiredEndId?: string | null
): GraphAnalysis {
  const visitedSet = new Set(visitedIds);
  const unvisited = graph.nodeIds.filter((id) => !visitedSet.has(id));

  if (unvisited.length === 0) {
    return {
      remainingCount: 0,
      components: [],
      unreachableIds: [],
      articulationPoints: [],
      degreeOneUnvisited: [],
      forcedNextIds: [],
      mustVisitBefore: [],
      immediateDeadEnd: false,
    };
  }

  // If no move made yet, check overall graph connectivity
  if (!currentId) {
    const comps = getConnectedComponents(unvisited, graph.adjacency);
    const aps = findArticulationPoints(unvisited, graph.adjacency);
    const deg1 = unvisited.filter((id) => {
      let d = 0;
      for (const n of graph.adjacency.get(id) ?? []) {
        if (!visitedSet.has(n)) d++;
      }
      return d <= 1;
    });
    return {
      remainingCount: unvisited.length,
      components: comps,
      unreachableIds: comps.length > 1 ? comps.slice(1).flat() : [],
      articulationPoints: aps,
      degreeOneUnvisited: deg1,
      forcedNextIds: [],
      mustVisitBefore: [],
      immediateDeadEnd: comps.length > 1,
      deadEndReason:
        comps.length > 1
          ? `Region has ${comps.length} disconnected components under current boundary rules.`
          : undefined,
    };
  }

  // Reachability BFS starting from currentId through ONLY unvisited nodes
  const reachable = new Set<string>();
  const queue: string[] = [currentId];
  while (queue.length > 0) {
    const u = queue.shift()!;
    for (const v of graph.adjacency.get(u) ?? []) {
      if (!visitedSet.has(v) && !reachable.has(v)) {
        reachable.add(v);
        queue.push(v);
      }
    }
  }

  const unreachableIds = unvisited.filter((id) => !reachable.has(id));
  const components = getConnectedComponents(unvisited, graph.adjacency);
  const remainingPlusCurrent = [currentId, ...unvisited];
  const articulationPoints = findArticulationPoints(unvisited, graph.adjacency);

  // Degree in the unvisited+current remaining graph for each unvisited node
  const degreeOneUnvisited: string[] = [];
  const forcedNextIds: string[] = [];
  const currentNeighbors = graph.adjacency.get(currentId) ?? new Set<string>();

  for (const id of unvisited) {
    let degInRemaining = 0;
    let degInUnvisitedOnly = 0;
    for (const n of graph.adjacency.get(id) ?? []) {
      if (!visitedSet.has(n)) {
        degInUnvisitedOnly++;
        degInRemaining++;
      } else if (n === currentId) {
        degInRemaining++;
      }
    }
    if (degInRemaining === 1) {
      degreeOneUnvisited.push(id);
    }
    // If an unvisited neighbor of currentId has NO other unvisited neighbors except currentId,
    // wait: if degInUnvisitedOnly === 0 and it's not the last node, visiting it ends the path!
    // Conversely, if an unvisited neighbor of currentId has degree 1 in (unvisited + current),
    // wait: if degInRemaining === 1 and it's adjacent to currentId, it's ONLY connected to currentId!
    // So if we don't go there right now, we can NEVER reach it later (unless it's the final step).
    if (currentNeighbors.has(id) && degInUnvisitedOnly === 0 && unvisited.length > 1) {
      // Wait: if we step onto a leaf with 0 other unvisited neighbors while >1 remain, we get trapped!
      // And if we DON'T step onto it, it becomes isolated! That's a guaranteed dead end!
    } else if (currentNeighbors.has(id) && degInUnvisitedOnly === 1 && id !== requiredEndId) {
      // Neighbor has only 1 other exit; check if another node has degree 1 in unvisited (meaning ONLY 1 connection left)
    }
  }

  // Detect forced moves: if an unvisited node `w` (not currentId, not requiredEndId) has degree 1 in (unvisited) AND is NOT adjacent to currentId,
  // it MUST be the endpoint of the Hamiltonian path! If there are >= 2 such non-adjacent degree-1 nodes (or 1 that isn't requiredEndId when requiredEndId is set), it's a provable dead end!
  const nonTerminalLeaves: string[] = [];
  for (const id of unvisited) {
    let degInUnvisited = 0;
    for (const n of graph.adjacency.get(id) ?? []) {
      if (!visitedSet.has(n)) degInUnvisited++;
    }
    const adjToCurrent = currentNeighbors.has(id);
    const totalDeg = degInUnvisited + (adjToCurrent ? 1 : 0);

    if (totalDeg === 0) {
      // Completely isolated
    } else if (totalDeg === 1) {
      if (adjToCurrent) {
        // Only connected to currentId! If unvisited.length > 1, we can NEVER complete the puzzle because
        // going there traps us (0 exits) and leaving currentId isolates it forever!
        if (unvisited.length > 1) {
          nonTerminalLeaves.push(id);
        } else {
          forcedNextIds.push(id);
        }
      } else {
        // Degree 1 solely inside unvisited: MUST be the final terminal node of the path.
        if (requiredEndId && id !== requiredEndId) {
          nonTerminalLeaves.push(id);
        } else {
          nonTerminalLeaves.push(id);
        }
      }
    }
  }

  // Identify "must visit before" relationships via articulation points in remainingPlusCurrent
  const mustVisitBefore: Array<{ before: string; target: string; reason: string }> = [];
  const validNextFromCurrent = Array.from(currentNeighbors).filter((n) => !visitedSet.has(n));

  if (validNextFromCurrent.length === 1) {
    forcedNextIds.push(validNextFromCurrent[0]);
  } else {
    // Check if skipping any neighbor immediately disconnects it from the rest
    for (const cand of validNextFromCurrent) {
      let degInUnvisited = 0;
      for (const n of graph.adjacency.get(cand) ?? []) {
        if (!visitedSet.has(n)) degInUnvisited++;
      }
      if (degInUnvisited === 1 && cand !== requiredEndId && unvisited.length > 2) {
        // Check if removing currentId makes `cand` a leaf while another leaf already exists
        mustVisitBefore.push({
          before: cand,
          target: 'other branches',
          reason: `Only one remaining border exits this territory after leaving your current location.`,
        });
      }
    }
  }

  // Determine immediate dead end
  let immediateDeadEnd = false;
  let deadEndReason: string | undefined;

  if (validNextFromCurrent.length === 0) {
    immediateDeadEnd = true;
    deadEndReason = `No unvisited neighboring territories remain from your current location, leaving ${unvisited.length} territory(ies) unreachable.`;
  } else if (unreachableIds.length > 0) {
    immediateDeadEnd = true;
    deadEndReason = `${unreachableIds.length} unvisited territory(ies) are completely cut off from your current position without crossing visited territory.`;
  } else if (components.length > 1) {
    // Even if currentId bridges multiple unvisited components, a single path can only enter ONE component after leaving currentId!
    immediateDeadEnd = true;
    deadEndReason = `Your path has split the remaining unvisited map into ${components.length} separate regions; entering one permanently cuts off the others.`;
  } else if (
    requiredEndId &&
    unvisited.length > 1 &&
    validNextFromCurrent.length === 1 &&
    validNextFromCurrent[0] === requiredEndId
  ) {
    immediateDeadEnd = true;
    deadEndReason = `The only available neighbor is the required final destination, leaving ${unvisited.length - 1} other territory(ies) unvisited.`;
  } else {
    // Check leaf-count theorem on unvisited subgraph:
    // Any unvisited node whose ONLY remaining connection is currentId (degInUnvisited === 0) makes unvisited.length > 1 impossible.
    const strandedAdjacent = unvisited.filter((id) => {
      if (!currentNeighbors.has(id)) return false;
      let degU = 0;
      for (const n of graph.adjacency.get(id) ?? []) {
        if (!visitedSet.has(n)) degU++;
      }
      return degU === 0;
    });
    if (strandedAdjacent.length > 0 && unvisited.length > 1) {
      immediateDeadEnd = true;
      deadEndReason = `An adjacent territory has no exit into the remaining map: entering it traps you immediately, while moving elsewhere isolates it permanently.`;
    } else {
      // Count nodes with degree 1 in (unvisited + currentId) that are NOT adjacent to currentId
      const remoteLeaves = unvisited.filter((id) => {
        if (currentNeighbors.has(id)) return false;
        let degU = 0;
        for (const n of graph.adjacency.get(id) ?? []) {
          if (!visitedSet.has(n)) degU++;
        }
        return degU === 1;
      });
      if (remoteLeaves.length > 1) {
        immediateDeadEnd = true;
        deadEndReason = `${remoteLeaves.length} distant dead-end territories each have only 1 entrance left; a single no-return path can finish at most 1 of them.`;
      } else if (
        remoteLeaves.length === 1 &&
        requiredEndId &&
        remoteLeaves[0] !== requiredEndId
      ) {
        immediateDeadEnd = true;
        deadEndReason = `A dead-end territory with only 1 entrance forces the journey to end there instead of the required final destination.`;
      }
    }
  }

  return {
    remainingCount: unvisited.length,
    components,
    unreachableIds,
    articulationPoints,
    degreeOneUnvisited,
    forcedNextIds: Array.from(new Set(forcedNextIds)),
    mustVisitBefore,
    immediateDeadEnd,
    deadEndReason,
  };
}

/**
 * Bipartite 2-coloring parity check (useful mathematical proof of unsolvability on grid-like / tree-like / bipartite maps).
 */
export function checkBipartiteParityObstruction(
  nodeIds: string[],
  adjacency: Map<string, Set<string>>,
  startId?: string | null,
  endId?: string | null
): { obstructed: boolean; reason?: string; color0?: string[]; color1?: string[] } {
  const nodeSet = new Set(nodeIds);
  const color = new Map<string, number>();

  for (const start of nodeIds) {
    if (color.has(start)) continue;
    color.set(start, 0);
    const q = [start];
    while (q.length > 0) {
      const u = q.shift()!;
      const c = color.get(u)!;
      for (const v of adjacency.get(u) ?? []) {
        if (!nodeSet.has(v)) continue;
        if (!color.has(v)) {
          color.set(v, 1 - c);
          q.push(v);
        } else if (color.get(v) === c) {
          // Odd cycle found -> graph is NOT bipartite
          return { obstructed: false };
        }
      }
    }
  }

  const color0 = nodeIds.filter((id) => color.get(id) === 0);
  const color1 = nodeIds.filter((id) => color.get(id) === 1);
  const diff = Math.abs(color0.length - color1.length);

  if (diff > 1) {
    return {
      obstructed: true,
      color0,
      color1,
      reason: `Bipartite parity proof: this region splits cleanly into two alternating border groups of ${color0.length} and ${color1.length} territories (difference ${diff} > 1), making an alternating no-return Hamiltonian path mathematically impossible.`,
    };
  }

  if (startId && endId && color.has(startId) && color.has(endId)) {
    const n = nodeIds.length;
    const sameColor = color.get(startId) === color.get(endId);
    if (n % 2 === 0 && sameColor) {
      return {
        obstructed: true,
        color0,
        color1,
        reason: `Bipartite parity proof: with ${n} (even) territories, a Hamiltonian path must start and end on opposite alternating groups, but both endpoints lie in the same parity group.`,
      };
    }
    if (n % 2 === 1 && !sameColor) {
      return {
        obstructed: true,
        color0,
        color1,
        reason: `Bipartite parity proof: with ${n} (odd) territories, a Hamiltonian path must start and end in the larger parity group, which is violated by these fixed endpoints.`,
      };
    }
  }

  return { obstructed: false, color0, color1 };
}
