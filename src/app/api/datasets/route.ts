import { NextResponse } from 'next/server';
import { getAllDatasetsWithOverrides } from '@/data/datasetStore';
import { ACHIEVEMENTS_CATALOG, buildImpossiblePresets, EXPEDITION_STAGES, GAME_MODES } from '@/engine/modes';
import { getOrCreateDailyChallenge } from '@/server/gameService';

export async function GET() {
  try {
    const datasets = getAllDatasetsWithOverrides();
    const impossiblePresets = buildImpossiblePresets(datasets);
    const daily = getOrCreateDailyChallenge();
    return NextResponse.json({
      datasets,
      impossiblePresets,
      expeditionStages: EXPEDITION_STAGES,
      gameModes: GAME_MODES,
      achievements: ACHIEVEMENTS_CATALOG,
      daily,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to load datasets' },
      { status: 500 }
    );
  }
}
