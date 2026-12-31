import { ActiveGraph, checkBipartiteParityObstruction, getConnectedComponents } from './graph';
import { ImpossibleProofCategory, SolvabilityVerdict } from './types';

export interface SolverOptions {
  startId?: string | null;
  endId?: string | null;
  visitedPrefix?: string[]; // Ordered already-visited territories (last element = currentId)
  checkpoints?: string[]; // Ordered checkpoints that MUST be visited in order
  maxNodes?: number;
  timeBudgetMs?: number;
}

/**
 * Intelligent Hamiltonian Path Solver combining:
 *  - Connected-component pruning
 *  - Degree-0 / Degree-1 dead-end pruning (forced edges & leaf-count theorems)
 *  - Bipartite parity obstruction check
 *  - Warnsdorff minimum-remaining-degree heuristic ordering
 *  - Ordered checkpoint constraint propagation
 *  - Strict search budget reporting (NEVER claims impossible if budget is hit!)
 */
export function solveHamiltonianPath(
  graph: ActiveGraph,
  options: SolverOptions = {}
): SolvabilityVerdict {
  const t0 = Date.now();
  const maxNodes = options.maxNodes ?? 250_000;
  const timeBudgetMs = options.timeBudgetMs ?? 1200;

  const prefix = options.visitedPrefix ? [...options.visitedPrefix] : [];
  const startId = options.startId ?? (prefix.length > 0 ? prefix[0] : null);
  const endId = options.endId ?? null;
  const checkpoints = options.checkpoints ?? [];

  const totalCount = graph.nodeIds.length;
  if (totalCount === 0) {
    return {
      status: 'provably_unsolvable',
      proofCategory: 'disconnected',
      proofReason: 'No territories are selected in this puzzle.',
      nodesExplored: 0,
      elapsedMs: Date.now() - t0,
    };
  }

  if (totalCount === 1) {
    const only = graph.nodeIds[0];
    if ((startId && startId !== only) || (endId && endId !== only)) {
      return {
        status: 'provably_unsolvable',
        proofCategory: 'fixed_end_mismatch',
        proofReason: 'Start or end territory does not exist in the single-territory region.',
        nodesExplored: 0,
        elapsedMs: Date.now() - t0,
      };
    }
    return {
      status: 'solvable',
      witnessPath: [only],
      nodesExplored: 1,
      elapsedMs: Date.now() - t0,
    };
  }

  if (startId && !graph.nodeSet.has(startId)) {
    return {
      status: 'provably_unsolvable',
      proofCategory: 'fixed_end_mismatch',
      proofReason: `Starting territory "${startId}" is not part of the active map.`,
      nodesExplored: 0,
      elapsedMs: Date.now() - t0,
    };
  }

  if (endId && !graph.nodeSet.has(endId)) {
    return {
      status: 'provably_unsolvable',
      proofCategory: 'fixed_end_mismatch',
      proofReason: `Final destination "${endId}" is not part of the active map.`,
      nodesExplored: 0,
      elapsedMs: Date.now() - t0,
    };
  }

  if (startId && endId && startId === endId && totalCount > 1) {
    return {
      status: 'provably_unsolvable',
      proofCategory: 'fixed_end_mismatch',
      proofReason: 'Start and final destination cannot be the same territory in a no-return Hamiltonian path.',
      problematicTerritoryIds: [startId],
      nodesExplored: 0,
      elapsedMs: Date.now() - t0,
    };
  }

  // Validate prefix
  const visitedSet = new Set<string>();
  for (let i = 0; i < prefix.length; i++) {
    const id = prefix[i];
    if (!graph.nodeSet.has(id) || visitedSet.has(id)) {
      return {
        status: 'provably_unsolvable',
        proofCategory: 'exhaustive_proof',
        proofReason: 'The current journey already contains an invalid or duplicate territory.',
        nodesExplored: 0,
        elapsedMs: Date.now() - t0,
      };
    }
    if (i > 0 && !graph.adjacency.get(prefix[i - 1])?.has(id)) {
      return {
        status: 'provably_unsolvable',
        proofCategory: 'disconnected',
        proofReason: 'The current journey contains a non-adjacent move.',
        nodesExplored: 0,
        elapsedMs: Date.now() - t0,
      };
    }
    visitedSet.add(id);
  }

  if (prefix.length === totalCount) {
    if (endId && prefix[prefix.length - 1] !== endId) {
      return {
        status: 'provably_unsolvable',
        proofCategory: 'fixed_end_mismatch',
        proofReason: 'All territories visited, but did not end at the required destination.',
        nodesExplored: 1,
        elapsedMs: Date.now() - t0,
      };
    }
    return {
      status: 'solvable',
      witnessPath: prefix,
      nodesExplored: 1,
      elapsedMs: Date.now() - t0,
    };
  }

  // 1. Pre-search mathematical necessity checks (global when prefix is empty)
  if (prefix.length === 0) {
    const comps = getConnectedComponents(graph.nodeIds, graph.adjacency);
    if (comps.length > 1) {
      const sorted = [...comps].sort((a, b) => a.length - b.length);
      return {
        status: 'provably_unsolvable',
        proofCategory: 'disconnected',
        proofReason: `This map consists of ${comps.length} disconnected components (smallest isolated group has ${sorted[0].length} territory(ies)). No single continuous path can visit all of them under current boundary rules.`,
        problematicTerritoryIds: sorted[0],
        nodesExplored: 1,
        elapsedMs: Date.now() - t0,
      };
    }

    // Degree-1 (leaf) theorem: a Hamiltonian path can have AT MOST 2 vertices of degree 1 (the start and the end!)
    const deg1Nodes = graph.nodeIds.filter((id) => (graph.adjacency.get(id)?.size ?? 0) === 1);
    if (deg1Nodes.length > 2) {
      const enclaveLeaves = deg1Nodes.filter((id) => {
        const onlyNeighbor = Array.from(graph.adjacency.get(id) ?? [])[0];
        return onlyNeighbor !== undefined;
      });
      return {
        status: 'provably_unsolvable',
        proofCategory: 'too_many_leaves',
        proofReason: `Degree-1 dead-end theorem: ${deg1Nodes.length} territories have only 1 valid neighbor. A Hamiltonian path has only 2 endpoints (start and finish), so it can never visit more than 2 single-entrance territories without backtracking.`,
        problematicTerritoryIds: enclaveLeaves,
        nodesExplored: 1,
        elapsedMs: Date.now() - t0,
      };
    }

    // Check fixed endpoint vs degree-1 constraints
    if (deg1Nodes.length === 2) {
      if (startId && !deg1Nodes.includes(startId)) {
        return {
          status: 'provably_unsolvable',
          proofCategory: 'fixed_end_mismatch',
          proofReason: `Two territories have only 1 border each, so any valid path MUST start at one and end at the other — making this starting location impossible.`,
          problematicTerritoryIds: [...deg1Nodes, startId],
          nodesExplored: 1,
          elapsedMs: Date.now() - t0,
        };
      }
      if (endId && !deg1Nodes.includes(endId)) {
        return {
          status: 'provably_unsolvable',
          proofCategory: 'fixed_end_mismatch',
          proofReason: `Two territories have only 1 border each, forcing both to serve as endpoints; the required destination cannot be reached last.`,
          problematicTerritoryIds: [...deg1Nodes, endId],
          nodesExplored: 1,
          elapsedMs: Date.now() - t0,
        };
      }
    }
    if (deg1Nodes.length === 1 && startId && endId && startId !== deg1Nodes[0] && endId !== deg1Nodes[0]) {
      return {
        status: 'provably_unsolvable',
        proofCategory: 'fixed_end_mismatch',
        proofReason: `A single-entrance territory must be either the start or final destination, which conflicts with the chosen fixed endpoints.`,
        problematicTerritoryIds: [deg1Nodes[0], startId, endId],
        nodesExplored: 1,
        elapsedMs: Date.now() - t0,
      };
    }

    // Check articulation-point (cut-vertex) bottleneck theorem:
    // If removing ANY single vertex v splits the graph into >= 3 components, NO Hamiltonian path exists!
    // (Because a simple path can visit v at most once, entering from at most 1 component and leaving to at most 1 component!)
    for (const v of graph.nodeIds) {
      const compsWithoutV = getConnectedComponents(
        graph.nodeIds,
        graph.adjacency,
        new Set([v])
      );
      if (compsWithoutV.length >= 3) {
        return {
          status: 'provably_unsolvable',
          proofCategory: 'articulation_bottleneck',
          proofReason: `Cut-vertex bottleneck proof: removing "${v}" splits the map into ${compsWithoutV.length} disconnected regions. Because you may only pass through a territory once, you can bridge at most 2 of those regions — leaving the rest unreachable.`,
          problematicTerritoryIds: [v, ...compsWithoutV.map((c) => c[0])],
          nodesExplored: 1,
          elapsedMs: Date.now() - t0,
        };
      }
    }

    // Check bipartite parity obstruction
    const bipartite = checkBipartiteParityObstruction(
      graph.nodeIds,
      graph.adjacency,
      startId,
      endId
    );
    if (bipartite.obstructed) {
      return {
        status: 'provably_unsolvable',
        proofCategory: 'bipartite_parity',
        proofReason: bipartite.reason,
        problematicTerritoryIds: bipartite.color0,
        nodesExplored: 1,
        elapsedMs: Date.now() - t0,
      };
    }
  }

  // Index nodes densely [0..N-1] for blazing-fast integer array backtracking
  const n = totalCount;
  const idToIdx = new Map<string, number>();
  graph.nodeIds.forEach((id, i) => idToIdx.set(id, i));
  const idxToId = graph.nodeIds;

  const adj: number[][] = Array.from({ length: n }, () => []);
  for (let i = 0; i < n; i++) {
    const id = idxToId[i];
    for (const nb of graph.adjacency.get(id) ?? []) {
      const j = idToIdx.get(nb);
      if (j !== undefined) adj[i].push(j);
    }
  }

  const endIdx = endId ? idToIdx.get(endId)! : -1;

  // Map ordered checkpoints to sequence index
  const checkpointOrder = new Int32Array(n).fill(-1);
  const checkpointIdxs: number[] = [];
  for (let i = 0; i < checkpoints.length; i++) {
    const idx = idToIdx.get(checkpoints[i]);
    if (idx !== undefined) {
      checkpointOrder[idx] = i;
      checkpointIdxs.push(idx);
    }
  }

  // Determine candidate starting nodes
  let candidateStarts: number[];
  if (prefix.length > 0) {
    candidateStarts = [idToIdx.get(prefix[prefix.length - 1])!];
  } else if (startId) {
    candidateStarts = [idToIdx.get(startId)!];
  } else {
    // Prefer degree-1 nodes first, then low-degree nodes (Warnsdorff heuristic)
    const deg1 = [];
    const others = [];
    for (let i = 0; i < n; i++) {
      if (i === endIdx) continue;
      if (adj[i].length === 1) deg1.push(i);
      else others.push(i);
    }
    if (deg1.length === 2) {
      candidateStarts = deg1;
    } else if (deg1.length === 1 && endIdx === -1) {
      candidateStarts = [deg1[0], ...others.sort((a, b) => adj[a].length - adj[b].length)];
    } else {
      others.sort((a, b) => adj[a].length - adj[b].length);
      candidateStarts = [...deg1, ...others];
    }
  }

  const visited = new Uint8Array(n);
  const remDeg = new Int32Array(n);
  const pathIdx = new Int32Array(n);
  const bfsQueue = new Int32Array(n);
  const bfsSeen = new Uint32Array(n);
  let bfsStamp = 0;

  let nodesExplored = 0;
  let budgetExceeded = false;
  let foundSolution: string[] | null = null;

  // Helper: verify all unvisited vertices remain in a single connected component reachable from `curr`
  function isRemainingConnected(curr: number, remainingCount: number): boolean {
    if (remainingCount <= 1) return true;
    bfsStamp++;
    let head = 0;
    let tail = 0;
    let seenUnvisited = 0;

    // Seed from unvisited neighbors of curr
    const currAdj = adj[curr];
    for (let i = 0; i < currAdj.length; i++) {
      const nb = currAdj[i];
      if (!visited[nb] && bfsSeen[nb] !== bfsStamp) {
        bfsSeen[nb] = bfsStamp;
        bfsQueue[tail++] = nb;
        seenUnvisited++;
      }
    }
    if (tail === 0) return false;

    // Wait: we MUST check that the UNVISITED subgraph ITSELF is connected!
    // (Not just reachable from curr, because once we leave curr we can never return to curr!)
    bfsStamp++;
    head = 0;
    tail = 0;
    // Start BFS inside unvisited nodes from the first unvisited neighbor of curr
    let seed = -1;
    for (let i = 0; i < currAdj.length; i++) {
      if (!visited[currAdj[i]]) {
        seed = currAdj[i];
        break;
      }
    }
    if (seed === -1) return false;
    bfsSeen[seed] = bfsStamp;
    bfsQueue[tail++] = seed;
    seenUnvisited = 1;

    while (head < tail) {
      const u = bfsQueue[head++];
      const uAdj = adj[u];
      for (let i = 0; i < uAdj.length; i++) {
        const v = uAdj[i];
        if (!visited[v] && bfsSeen[v] !== bfsStamp) {
          bfsSeen[v] = bfsStamp;
          bfsQueue[tail++] = v;
          seenUnvisited++;
        }
      }
    }
    return seenUnvisited === remainingCount;
  }

  function dfs(curr: number, depth: number, nextCpIdx: number): boolean {
    nodesExplored++;
    if (nodesExplored >= maxNodes || (nodesExplored & 1023) === 0 && Date.now() - t0 > timeBudgetMs) {
      budgetExceeded = true;
      return false;
    }

    const remaining = n - depth;
    if (remaining === 0) {
      if (endIdx !== -1 && curr !== endIdx) return false;
      if (nextCpIdx < checkpointIdxs.length) return false;
      foundSolution = Array.from(pathIdx, (idx) => idxToId[idx]);
      return true;
    }

    // Check connectivity of remaining unvisited subgraph
    if (remaining > 1 && !isRemainingConnected(curr, remaining)) {
      return false;
    }

    // Degree-0 / Degree-1 pruning on unvisited nodes
    // Compute how many unvisited nodes have remDeg === 0 or remDeg === 1 (excluding curr's connections)
    let forcedNeighbor = -1;
    let remoteDeadEnds = 0;

    // Note: remDeg[u] currently holds the number of UNVISITED neighbors of u.
    // Every unvisited node u (except curr, which is already marked visited) has remDeg[u] equal to its degree inside the unvisited subgraph.
    const currAdj = adj[curr];
    for (let i = 0; i < n; i++) {
      if (visited[i]) continue;
      const d = remDeg[i];
      if (d === 0) {
        // An unvisited node has 0 unvisited neighbors:
        // Only possible if remaining === 1 and it's adjacent to curr!
        if (remaining > 1) return false;
      } else if (d === 1) {
        // If i is NOT adjacent to curr:
        //   It has total degree 1 in (unvisited + curr), so it MUST be the final vertex of the path!
        // If i IS adjacent to curr:
        //   If we don't visit i right now, i becomes a remote leaf (or terminal)!
        // Let's check adjacency to curr quickly
        let adjToCurr = false;
        for (let k = 0; k < currAdj.length; k++) {
          if (currAdj[k] === i) {
            adjToCurr = true;
            break;
          }
        }
        if (!adjToCurr) {
          if (endIdx !== -1 && i !== endIdx) return false;
          remoteDeadEnds++;
          if (remoteDeadEnds > 1) return false;
        }
      }
    }

    // If there is ALREADY 1 remote dead-end (must be the end), OR endIdx is fixed,
    // then any neighbor of curr with remDeg === 1 (other than endIdx) MUST be visited immediately!
    // Otherwise leaving curr leaves it with degree 1 as a SECOND leaf!
    let forcedCount = 0;
    const candidates: number[] = [];
    for (let i = 0; i < currAdj.length; i++) {
      const nb = currAdj[i];
      if (visited[nb]) continue;
      if (nb === endIdx && remaining > 1) continue; // Cannot visit required end prematurely
      // Ordered checkpoint constraint: cannot visit a later checkpoint before an earlier one
      const cpPos = checkpointOrder[nb];
      if (cpPos !== -1 && cpPos > nextCpIdx) continue;

      if (remDeg[nb] === 1 && remaining > 1 && (remoteDeadEnds > 0 || (endIdx !== -1 && nb !== endIdx))) {
        forcedNeighbor = nb;
        forcedCount++;
      }
      candidates.push(nb);
    }

    if (forcedCount > 1) return false;
    if (candidates.length === 0) return false;

    const ordered =
      forcedCount === 1
        ? [forcedNeighbor]
        : candidates.sort((a, b) => {
            // Warnsdorff heuristic: visit lowest remaining degree first; save endIdx for last
            if (a === endIdx) return 1;
            if (b === endIdx) return -1;
            return remDeg[a] - remDeg[b];
          });

    for (let i = 0; i < ordered.length; i++) {
      const next = ordered[i];
      visited[next] = 1;
      pathIdx[depth] = next;

      // Update remDeg of next's neighbors
      const nextAdj = adj[next];
      for (let j = 0; j < nextAdj.length; j++) {
        remDeg[nextAdj[j]]--;
      }

      const nextCp =
        nextCpIdx < checkpointIdxs.length && checkpointIdxs[nextCpIdx] === next
          ? nextCpIdx + 1
          : nextCpIdx;

      if (dfs(next, depth + 1, nextCp)) {
        return true;
      }

      // Backtrack
      for (let j = 0; j < nextAdj.length; j++) {
        remDeg[nextAdj[j]]++;
      }
      visited[next] = 0;

      if (budgetExceeded) return false;
    }

    return false;
  }

  for (const startCandidate of candidateStarts) {
    visited.fill(0);
    for (let i = 0; i < n; i++) remDeg[i] = adj[i].length;

    let initialDepth = 0;
    let initialCpIdx = 0;

    if (prefix.length > 0) {
      let validCpOrder = true;
      for (let i = 0; i < prefix.length; i++) {
        const idx = idToIdx.get(prefix[i])!;
        const cpPos = checkpointOrder[idx];
        if (cpPos !== -1) {
          if (cpPos !== initialCpIdx) {
            validCpOrder = false;
            break;
          }
          initialCpIdx++;
        }
        visited[idx] = 1;
        pathIdx[i] = idx;
        for (const nb of adj[idx]) remDeg[nb]--;
      }
      if (!validCpOrder) {
        return {
          status: 'provably_unsolvable',
          proofCategory: 'exhaustive_proof',
          proofReason: 'Ordered checkpoint sequence has already been violated.',
          nodesExplored: 1,
          elapsedMs: Date.now() - t0,
        };
      }
      initialDepth = prefix.length;
    } else {
      const cpPos = checkpointOrder[startCandidate];
      if (cpPos > 0) continue; // Can't start on checkpoint #2 before #1
      if (cpPos === 0) initialCpIdx = 1;
      visited[startCandidate] = 1;
      pathIdx[0] = startCandidate;
      for (const nb of adj[startCandidate]) remDeg[nb]--;
      initialDepth = 1;
    }

    if (dfs(startCandidate, initialDepth, initialCpIdx)) {
      return {
        status: 'solvable',
        witnessPath: foundSolution!,
        nodesExplored,
        elapsedMs: Date.now() - t0,
      };
    }

    if (budgetExceeded) {
      return {
        status: 'indeterminate_budget_exceeded',
        proofReason: `Solver reached its search limit (${nodesExplored.toLocaleString()} states in ${Date.now() - t0}ms) without finding a path or proving impossibility.`,
        nodesExplored,
        elapsedMs: Date.now() - t0,
      };
    }
  }

  return {
    status: 'provably_unsolvable',
    proofCategory: 'exhaustive_proof',
    proofReason:
      'Exhaustive mathematical search confirmed that no Hamiltonian path exists under these territory, boundary, and endpoint constraints.',
    nodesExplored,
    elapsedMs: Date.now() - t0,
  };
}

/**
 * Evaluate whether a candidate move leads to a confirmed dead end (used for Beginner warnings & Survival mode).
 */
export function evaluateMoveSafety(
  graph: ActiveGraph,
  currentPath: string[],
  candidateNextId: string,
  endId?: string | null,
  checkpoints?: string[],
  budgetMs = 250
): {
  status: 'safe_verified' | 'confirmed_dead_end' | 'indeterminate';
  reason?: string;
  witnessPath?: string[];
} {
  const nextPath = [...currentPath, candidateNextId];
  const verdict = solveHamiltonianPath(graph, {
    visitedPrefix: nextPath,
    endId,
    checkpoints,
    maxNodes: 40_000,
    timeBudgetMs: budgetMs,
  });

  if (verdict.status === 'solvable') {
    return { status: 'safe_verified', witnessPath: verdict.witnessPath };
  }
  if (verdict.status === 'provably_unsolvable') {
    return { status: 'confirmed_dead_end', reason: verdict.proofReason };
  }
  return { status: 'indeterminate' };
}

/**
 * Pick an intelligent next-move hint from current state (returns a verified winning move when solvable!).
 */
export function computeHint(
  graph: ActiveGraph,
  currentPath: string[],
  endId?: string | null,
  checkpoints?: string[],
  precomputedSolutions?: Record<string, string[]>
): {
  recommendedNextId: string | null;
  verifiedWinning: boolean;
  explanation: string;
} {
  // Fast check: if currentPath matches prefix of any precomputed solution
  if (precomputedSolutions && (!checkpoints || checkpoints.length === 0)) {
    for (const sol of Object.values(precomputedSolutions)) {
      if (sol.length !== graph.nodeIds.length) continue;
      if (endId && sol[sol.length - 1] !== endId) continue;
      let matches = true;
      for (let i = 0; i < currentPath.length; i++) {
        if (sol[i] !== currentPath[i]) {
          matches = false;
          break;
        }
      }
      if (matches && currentPath.length < sol.length) {
        return {
          recommendedNextId: sol[currentPath.length],
          verifiedWinning: true,
          explanation: 'Verified winning continuation along a complete no-return path.',
        };
      }
    }
  }

  const verdict = solveHamiltonianPath(graph, {
    visitedPrefix: currentPath,
    endId,
    checkpoints,
    maxNodes: 80_000,
    timeBudgetMs: 450,
  });

  if (verdict.status === 'solvable' && verdict.witnessPath && verdict.witnessPath.length > currentPath.length) {
    return {
      recommendedNextId: verdict.witnessPath[currentPath.length],
      verifiedWinning: true,
      explanation: 'Solver-verified move that preserves at least one complete Hamiltonian path to victory.',
    };
  }

  if (verdict.status === 'provably_unsolvable') {
    return {
      recommendedNextId: null,
      verifiedWinning: false,
      explanation:
        verdict.proofReason ??
        'No winning continuation exists from this position — consider undoing or restarting.',
    };
  }

  // Fallback Warnsdorff heuristic when budget exceeded on huge map (e.g., World)
  const visitedSet = new Set(currentPath);
  const curr = currentPath[currentPath.length - 1];
  const candidates = curr
    ? Array.from(graph.adjacency.get(curr) ?? []).filter((id) => !visitedSet.has(id) && id !== endId)
    : graph.nodeIds;

  if (candidates.length === 0) {
    if (endId && curr && graph.adjacency.get(curr)?.has(endId) && !visitedSet.has(endId)) {
      return {
        recommendedNextId: endId,
        verifiedWinning: false,
        explanation: 'Move to your final destination.',
      };
    }
    return {
      recommendedNextId: null,
      verifiedWinning: false,
      explanation: 'No legal adjacent territories remain.',
    };
  }

  candidates.sort((a, b) => {
    const da = Array.from(graph.adjacency.get(a) ?? []).filter((x) => !visitedSet.has(x)).length;
    const db = Array.from(graph.adjacency.get(b) ?? []).filter((x) => !visitedSet.has(x)).length;
    return da - db;
  });

  return {
    recommendedNextId: candidates[0],
    verifiedWinning: false,
    explanation:
      'Strategic Warnsdorff heuristic: visit lower-degree border territories first to avoid stranding dead-end pockets.',
  };
}
