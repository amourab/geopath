/// <reference lib="webworker" />
import { buildActiveGraph, analyzeBoardState } from '@/engine/graph';
import { solveHamiltonianPath, evaluateMoveSafety } from '@/engine/solver';
import type { ConnectivityRules, RegionDataset } from '@/engine/types';

export type SolverWorkerRequest =
  | {
      id: string;
      type: 'solve';
      dataset: RegionDataset;
      rules: ConnectivityRules;
      territoryIds?: string[];
      startId?: string | null;
      endId?: string | null;
      visitedPrefix?: string[];
      checkpoints?: string[];
      timeBudgetMs?: number;
    }
  | {
      id: string;
      type: 'check_move_safety';
      dataset: RegionDataset;
      rules: ConnectivityRules;
      territoryIds?: string[];
      currentPath: string[];
      candidateNextId: string;
      endId?: string | null;
      checkpoints?: string[];
    };

self.onmessage = (event: MessageEvent<SolverWorkerRequest>) => {
  const msg = event.data;
  try {
    const graph = buildActiveGraph(msg.dataset, msg.rules, msg.territoryIds);
    if (msg.type === 'solve') {
      const analysis = analyzeBoardState(
        graph,
        msg.visitedPrefix ?? [],
        msg.visitedPrefix?.length ? msg.visitedPrefix[msg.visitedPrefix.length - 1] : null,
        msg.endId
      );
      const verdict = solveHamiltonianPath(graph, {
        startId: msg.startId,
        endId: msg.endId,
        visitedPrefix: msg.visitedPrefix,
        checkpoints: msg.checkpoints,
        maxNodes: 150_000,
        timeBudgetMs: msg.timeBudgetMs ?? 900,
      });
      self.postMessage({ id: msg.id, ok: true, analysis, verdict });
    } else if (msg.type === 'check_move_safety') {
      const safety = evaluateMoveSafety(
        graph,
        msg.currentPath,
        msg.candidateNextId,
        msg.endId,
        msg.checkpoints,
        300
      );
      self.postMessage({ id: msg.id, ok: true, safety });
    }
  } catch (err) {
    self.postMessage({
      id: msg.id,
      ok: false,
      error: err instanceof Error ? err.message : 'Worker error',
    });
  }
};
