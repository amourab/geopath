import { NextRequest, NextResponse } from 'next/server';
import { getDatasetById } from '@/data/datasetStore';
import { analyzeBoardState, buildActiveGraph } from '@/engine/graph';
import { solveHamiltonianPath } from '@/engine/solver';
import { ConnectivityRules, DEFAULT_CONNECTIVITY_RULES } from '@/engine/types';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      regionId: string;
      territoryIds?: string[];
      rules?: Partial<ConnectivityRules>;
      startId?: string | null;
      endId?: string | null;
      visitedPrefix?: string[];
      checkpoints?: string[];
      timeBudgetMs?: number;
    };

    const dataset = getDatasetById(body.regionId);
    if (!dataset) {
      return NextResponse.json({ error: 'Unknown region' }, { status: 404 });
    }

    const rules: ConnectivityRules = {
      ...DEFAULT_CONNECTIVITY_RULES,
      ...(body.rules ?? {}),
    };

    const graph = buildActiveGraph(dataset, rules, body.territoryIds);
    const analysis = analyzeBoardState(
      graph,
      body.visitedPrefix ?? [],
      body.visitedPrefix?.length ? body.visitedPrefix[body.visitedPrefix.length - 1] : null,
      body.endId
    );
    const verdict = solveHamiltonianPath(graph, {
      startId: body.startId,
      endId: body.endId,
      visitedPrefix: body.visitedPrefix,
      checkpoints: body.checkpoints,
      maxNodes: 150_000,
      timeBudgetMs: Math.min(2000, body.timeBudgetMs ?? 900),
    });

    return NextResponse.json({
      nodeCount: graph.nodeIds.length,
      edgeCount: graph.edgeMap.size,
      analysis,
      verdict,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Solver error' },
      { status: 400 }
    );
  }
}
