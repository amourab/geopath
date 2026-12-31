'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { geoNaturalEarth1, geoPath } from 'd3-geo';
import type { FeatureCollection } from 'geojson';
import { assetPath } from '@/lib/assetPath';

interface PersonalWorldMasteryMapProps {
  worldMastery: Record<string, number>;
}

export function PersonalWorldMasteryMap({ worldMastery }: PersonalWorldMasteryMapProps) {
  const [geo, setGeo] = useState<FeatureCollection | null>(null);
  const [hovered, setHovered] = useState<{ name: string; pct: number } | null>(null);

  useEffect(() => {
    fetch(assetPath('/geo/world-adm0.geojson'))
      .then((r) => r.json())
      .then(setGeo)
      .catch(() => undefined);
  }, []);

  const paths = useMemo(() => {
    if (!geo) return [];
    const proj = geoNaturalEarth1().fitExtent(
      [
        [10, 10],
        [890, 410],
      ],
      geo
    );
    const pg = geoPath(proj);
    return geo.features.map((f) => ({
      id: String(f.properties?.id || f.id),
      name: String(f.properties?.name || f.id),
      d: pg(f) || '',
    }));
  }, [geo]);

  const fillForPct = (pct: number) => {
    if (pct >= 95) return '#16A34A'; // Mastered emerald
    if (pct >= 65) return '#0D9488'; // Strong teal
    if (pct >= 30) return '#EAB308'; // In progress gold
    if (pct > 0) return '#3B82F6'; // Explored blue
    return '#1E293B'; // Unexplored slate
  };

  return (
    <div className="relative rounded-2xl border border-slate-800 bg-slate-950/80 p-3 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2 px-1">
        <div>
          <h3 className="text-sm font-bold text-slate-100">Personal World Mastery Map</h3>
          <p className="text-[11px] text-slate-400">
            Territories illuminate from slate to gold, teal, and emerald as you master countries and subdivisions.
          </p>
        </div>
        <div className="flex items-center gap-3 text-[10px] text-slate-300">
          <span className="inline-flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm bg-slate-800 inline-block" /> Unexplored</span>
          <span className="inline-flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm bg-blue-500 inline-block" /> Started</span>
          <span className="inline-flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm bg-amber-500 inline-block" /> Learning</span>
          <span className="inline-flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm bg-teal-600 inline-block" /> Proficient</span>
          <span className="inline-flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm bg-emerald-600 inline-block" /> Mastered</span>
        </div>
      </div>

      <svg viewBox="0 0 900 420" className="w-full h-auto max-h-[340px]">
        {paths.map((p) => {
          const pct = worldMastery[p.id] ?? 0;
          return (
            <path
              key={p.id}
              d={p.d}
              fill={fillForPct(pct)}
              stroke="#0F172A"
              strokeWidth={0.7}
              className="transition-colors hover:brightness-125 cursor-pointer"
              onMouseEnter={() => setHovered({ name: p.name, pct })}
              onMouseLeave={() => setHovered(null)}
            />
          );
        })}
      </svg>

      {hovered && (
        <div className="absolute bottom-4 right-4 rounded-xl bg-slate-900/95 border border-slate-700 px-3 py-1.5 text-xs text-slate-100 shadow-lg">
          <strong>{hovered.name}</strong>: {hovered.pct}% Mastery
        </div>
      )}
    </div>
  );
}
