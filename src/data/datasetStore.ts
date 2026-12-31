import fs from 'node:fs';
import path from 'node:path';
import { BoundaryEdge, GeographyQuestion, RegionDataset } from '@/engine/types';
import { edgeKey } from '@/engine/graph';
import { getDb } from '@/server/db';

let cachedBaseDatasets: Record<string, RegionDataset> | null = null;

export function getBaseDatasets(): Record<string, RegionDataset> {
  if (!cachedBaseDatasets) {
    const filePath = path.join(process.cwd(), 'src', 'data', 'generated', 'datasets.json');
    const raw = fs.readFileSync(filePath, 'utf8');
    cachedBaseDatasets = JSON.parse(raw) as Record<string, RegionDataset>;
  }
  return cachedBaseDatasets;
}

/**
 * Returns live datasets merged with any Administrator edge overrides & versioned custom imports.
 */
export function getAllDatasetsWithOverrides(): Record<string, RegionDataset> {
  const base = getBaseDatasets();
  const db = getDb();
  const overrides = db
    .prepare('SELECT region_id, from_id, to_id, action, edge_json FROM admin_edge_overrides')
    .all() as Array<{
    region_id: string;
    from_id: string;
    to_id: string;
    action: string;
    edge_json: string | null;
  }>;

  const customVersions = db
    .prepare(
      'SELECT region_id, version, custom_dataset_json FROM admin_dataset_versions ORDER BY updated_at ASC'
    )
    .all() as Array<{
    region_id: string;
    version: string;
    custom_dataset_json: string | null;
  }>;

  const result: Record<string, RegionDataset> = {};
  for (const [id, ds] of Object.entries(base)) {
    result[id] = {
      ...ds,
      territories: [...ds.territories],
      edges: [...ds.edges],
    };
  }

  for (const cv of customVersions) {
    if (cv.custom_dataset_json) {
      try {
        const parsed = JSON.parse(cv.custom_dataset_json) as RegionDataset;
        result[parsed.id] = parsed;
      } catch {
        // Ignore malformed legacy entry
      }
    } else if (result[cv.region_id]) {
      result[cv.region_id] = { ...result[cv.region_id], version: cv.version };
    }
  }

  for (const ov of overrides) {
    const ds = result[ov.region_id];
    if (!ds) continue;
    const targetKey = edgeKey(ov.from_id, ov.to_id);
    ds.edges = ds.edges.filter((e) => edgeKey(e.from, e.to) !== targetKey);
    if (ov.action === 'upsert' && ov.edge_json) {
      const parsed = JSON.parse(ov.edge_json) as BoundaryEdge;
      ds.edges.push(parsed);
    }
  }

  return result;
}

export function getDatasetById(regionId: string): RegionDataset | null {
  const all = getAllDatasetsWithOverrides();
  return all[regionId] ?? null;
}

export function getCustomQuestions(regionId?: string): GeographyQuestion[] {
  const db = getDb();
  const rows = regionId
    ? (db
        .prepare('SELECT question_json FROM admin_custom_questions WHERE region_id = ?')
        .all(regionId) as Array<{ question_json: string }>)
    : (db
        .prepare('SELECT question_json FROM admin_custom_questions')
        .all() as Array<{ question_json: string }>);

  return rows
    .map((r) => {
      try {
        return JSON.parse(r.question_json) as GeographyQuestion;
      } catch {
        return null;
      }
    })
    .filter((x): x is GeographyQuestion => x !== null);
}
