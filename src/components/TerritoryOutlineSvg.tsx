'use client';

import React, { useMemo } from 'react';
import { geoMercator, geoPath } from 'd3-geo';
import type { Feature } from 'geojson';

interface TerritoryOutlineSvgProps {
  feature: Feature | null;
  className?: string;
}

export function TerritoryOutlineSvg({ feature, className = 'w-44 h-36' }: TerritoryOutlineSvgProps) {
  const d = useMemo(() => {
    if (!feature) return '';
    const proj = geoMercator().fitExtent(
      [
        [14, 14],
        [206, 156],
      ],
      feature
    );
    return geoPath(proj)(feature) || '';
  }, [feature]);

  if (!feature) {
    return (
      <div className={`${className} flex items-center justify-center rounded-xl bg-slate-800/40 text-xs text-slate-400`}>
        Loading shape…
      </div>
    );
  }

  return (
    <svg
      viewBox="0 0 220 170"
      className={`${className} rounded-xl border border-slate-700/60 bg-slate-900/70 shadow-inner`}
      aria-label="Territory outline silhouette"
    >
      <path
        d={d}
        fill="#3B82F6"
        fillOpacity={0.85}
        stroke="#93C5FD"
        strokeWidth={2}
        strokeLinejoin="round"
      />
    </svg>
  );
}
