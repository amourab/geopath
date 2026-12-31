'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  geoAlbersUsa,
  geoAzimuthalEqualArea,
  geoGraticule10,
  geoMercator,
  geoNaturalEarth1,
  geoPath,
  type GeoProjection,
} from 'd3-geo';
import { select } from 'd3-selection';
import { zoom, zoomIdentity, type ZoomBehavior } from 'd3-zoom';
import type { Feature, FeatureCollection } from 'geojson';
import { Maximize2, Minimize2, Plus, Minus, LocateFixed, Layers, X } from 'lucide-react';
import {
  ConnectivityRules,
  RegionDataset,
  TERRITORY_COLORS,
  TerritoryVisualStatus,
} from '@/engine/types';
import { buildActiveGraph, edgeKey } from '@/engine/graph';

export type MapStyleView = 'political' | 'minimal' | 'terrain' | 'satellite';
export type LabelSizeScale = 'normal' | 'large' | 'xl';

export interface FloatingMovePop {
  id: number;
  territoryId: string;
  text: string;
  kind: 'points' | 'streak' | 'error';
}

interface GeoPathMapProps {
  dataset: RegionDataset;
  geoJson: FeatureCollection | null;
  statuses: Record<string, TerritoryVisualStatus>;
  path: string[];
  activeTerritoryIds: string[];
  rules: ConnectivityRules;
  showLabels: boolean;
  labelSize: LabelSizeScale;
  onLabelSizeChange: (size: LabelSizeScale) => void;
  darkMode: boolean;
  colorBlindMode: boolean;
  onToggleColorBlind: () => void;
  mapView: MapStyleView;
  onMapViewChange: (v: MapStyleView) => void;
  hintTerritoryId?: string | null;
  solutionPath?: string[] | null;
  replayStepLimit?: number | null;
  checkpoints?: string[];
  nextCheckpointIndex?: number;
  customMode?: boolean;
  problematicIds?: string[];
  showVisitNumbers?: boolean;
  gameStatus?: 'ready' | 'playing' | 'paused' | 'won' | 'lost';
  floatingPop?: FloatingMovePop | null;
  onTerritoryClick: (territoryId: string) => void;
  svgRefExternal?: React.RefObject<SVGSVGElement | null>;
}

const VIEW_W = 1040;
const VIEW_H = 660;

// Clickable Atlantic Ocean callouts for compact US Northeast states
const US_NORTHEAST_CALLOUTS: Record<string, { x: number; y: number; short: string }> = {
  'US-VT': { x: 882, y: 112, short: 'VT' },
  'US-NH': { x: 938, y: 140, short: 'NH' },
  'US-MA': { x: 952, y: 180, short: 'MA' },
  'US-RI': { x: 956, y: 218, short: 'RI' },
  'US-CT': { x: 944, y: 256, short: 'CT' },
  'US-NJ': { x: 932, y: 294, short: 'NJ' },
  'US-DE': { x: 922, y: 332, short: 'DE' },
  'US-MD': { x: 908, y: 370, short: 'MD' },
};

// Micro-offsets for irregular/peninsula US states
const US_LABEL_OFFSETS: Record<string, [number, number]> = {
  'US-WI': [-10, 8],
  'US-MI': [22, 24],
  'US-FL': [14, 12],
  'US-LA': [-10, 4],
  'US-CA': [-6, 6],
  'US-ID': [0, 14],
  'US-WV': [-6, 6],
  'US-VA': [6, 4],
};

// Micro-offsets for tight Nigerian states
const NIGERIA_LABEL_OFFSETS: Record<string, [number, number]> = {
  'NG-LA': [0, 14],
  'NG-OG': [-10, -4],
  'NG-OS': [-6, -2],
  'NG-EK': [10, -6],
  'NG-AN': [-10, -8],
  'NG-IM': [-12, 8],
  'NG-AB': [10, 6],
  'NG-EB': [12, -4],
  'NG-AK': [10, 12],
  'NG-RI': [-8, 12],
  'NG-BY': [-12, 12],
  'NG-FC': [0, -2],
};

// Micro-offsets for German city-states
const GERMANY_LABEL_OFFSETS: Record<string, [number, number]> = {
  'DE-BE': [0, -2],
  'DE-HB': [-14, -10],
  'DE-HH': [12, -10],
  'DE-SL': [-12, 10],
};

export function GeoPathMap({
  dataset,
  geoJson,
  statuses,
  path,
  activeTerritoryIds,
  rules,
  showLabels,
  labelSize,
  onLabelSizeChange,
  darkMode,
  colorBlindMode,
  onToggleColorBlind,
  mapView,
  onMapViewChange,
  hintTerritoryId,
  solutionPath,
  replayStepLimit,
  checkpoints = [],
  nextCheckpointIndex = 0,
  customMode = false,
  problematicIds = [],
  showVisitNumbers = true,
  gameStatus = 'playing',
  floatingPop = null,
  onTerritoryClick,
  svgRefExternal,
}: GeoPathMapProps) {
  const internalSvgRef = useRef<SVGSVGElement | null>(null);
  const svgRef = svgRefExternal ?? internalSvgRef;
  const gRef = useRef<SVGGElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const zoomBehaviorRef = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null);

  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [zoomScale, setZoomScale] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showViewMenu, setShowViewMenu] = useState(false);

  const activeSet = useMemo(() => new Set(activeTerritoryIds), [activeTerritoryIds]);
  const problematicSet = useMemo(() => new Set(problematicIds), [problematicIds]);
  const visitedSet = useMemo(() => new Set(path), [path]);

  const graph = useMemo(
    () => buildActiveGraph(dataset, rules, activeTerritoryIds),
    [dataset, rules, activeTerritoryIds]
  );

  const { featurePaths, featurePathMap, projectedCentroids, featureBounds, graticulePath } = useMemo(() => {
    if (!geoJson || geoJson.features.length === 0) {
      return {
        featurePaths: [] as Array<{ id: string; name: string; d: string; feature: Feature }>,
        featurePathMap: new Map<string, string>(),
        projectedCentroids: new Map<string, [number, number]>(),
        featureBounds: new Map<string, { w: number; h: number }>(),
        graticulePath: '',
      };
    }

    let proj: GeoProjection;
    if (dataset.defaultProjection === 'albersUsa') {
      proj = geoAlbersUsa().fitExtent(
        [
          [22, 24],
          [VIEW_W - 110, VIEW_H - 22],
        ],
        geoJson
      );
    } else if (dataset.defaultProjection === 'naturalEarth') {
      proj = geoNaturalEarth1().fitExtent(
        [
          [16, 20],
          [VIEW_W - 16, VIEW_H - 20],
        ],
        geoJson
      );
    } else if (dataset.defaultProjection === 'azimuthalSouth') {
      proj = geoAzimuthalEqualArea()
        .rotate([0, 90])
        .fitExtent(
          [
            [60, 40],
            [VIEW_W - 60, VIEW_H - 40],
          ],
          geoJson
        );
    } else {
      proj = geoMercator().fitExtent(
        [
          [32, 28],
          [VIEW_W - 32, VIEW_H - 28],
        ],
        geoJson
      );
    }

    const pg = geoPath(proj);
    const fPaths: Array<{ id: string; name: string; d: string; feature: Feature }> = [];
    const fPathMap = new Map<string, string>();
    const centroids = new Map<string, [number, number]>();
    const bounds = new Map<string, { w: number; h: number }>();

    for (const feat of geoJson.features) {
      const fid = String(feat.properties?.id || feat.id || '');
      const fname = String(feat.properties?.name || fid);
      const d = pg(feat) || '';
      if (!d) continue;
      fPaths.push({ id: fid, name: fname, d, feature: feat });
      fPathMap.set(fid, d);

      const b = pg.bounds(feat);
      if (b && Number.isFinite(b[0][0]) && Number.isFinite(b[1][0])) {
        bounds.set(fid, { w: Math.abs(b[1][0] - b[0][0]), h: Math.abs(b[1][1] - b[0][1]) });
      }

      const c = pg.centroid(feat);
      if (Number.isFinite(c[0]) && Number.isFinite(c[1])) {
        centroids.set(fid, [c[0], c[1]]);
      } else {
        const tNode = dataset.territories.find((t) => t.id === fid);
        if (tNode) {
          const p = proj(tNode.centroid);
          if (p && Number.isFinite(p[0]) && Number.isFinite(p[1])) {
            centroids.set(fid, [p[0], p[1]]);
          }
        }
      }
    }

    const grat = dataset.defaultProjection !== 'albersUsa' ? pg(geoGraticule10()) || '' : '';

    return {
      featurePaths: fPaths,
      featurePathMap: fPathMap,
      projectedCentroids: centroids,
      featureBounds: bounds,
      graticulePath: grat,
    };
  }, [geoJson, dataset]);

  useEffect(() => {
    const svgEl = svgRef.current;
    const gEl = gRef.current;
    if (!svgEl || !gEl) return;

    const zb = zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.85, 10])
      .on('zoom', (event) => {
        select(gEl).attr('transform', event.transform.toString());
        setZoomScale(event.transform.k);
      });

    zoomBehaviorRef.current = zb;
    const sel = select(svgEl);
    sel.call(zb);
    sel.call(zb.transform, zoomIdentity);

    return () => {
      sel.on('.zoom', null);
    };
  }, [dataset.id, svgRef]);

  const handleZoomIn = () => {
    if (!svgRef.current || !zoomBehaviorRef.current) return;
    select(svgRef.current).call(zoomBehaviorRef.current.scaleBy, 1.4);
  };
  const handleZoomOut = () => {
    if (!svgRef.current || !zoomBehaviorRef.current) return;
    select(svgRef.current).call(zoomBehaviorRef.current.scaleBy, 0.72);
  };
  const handleResetZoom = () => {
    if (!svgRef.current || !zoomBehaviorRef.current) return;
    select(svgRef.current).call(zoomBehaviorRef.current.transform, zoomIdentity);
  };

  const toggleFullscreen = async () => {
    const el = containerRef.current;
    if (!el) return;
    try {
      if (!document.fullscreenElement) {
        await el.requestFullscreen();
        setIsFullscreen(true);
      } else {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch {
      setIsFullscreen((prev) => !prev);
    }
  };

  const displayedPath = useMemo(() => {
    if (replayStepLimit !== null && replayStepLimit !== undefined) {
      return path.slice(0, Math.max(0, replayStepLimit));
    }
    return path;
  }, [path, replayStepLimit]);

  const routeSegments = useMemo(() => {
    const segs: Array<{ x1: number; y1: number; x2: number; y2: number; cx: number; cy: number; key: string }> = [];
    for (let i = 1; i < displayedPath.length; i++) {
      const a = projectedCentroids.get(displayedPath[i - 1]);
      const b = projectedCentroids.get(displayedPath[i]);
      if (!a || !b) continue;
      const mx = (a[0] + b[0]) / 2;
      const my = (a[1] + b[1]) / 2;
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const dist = Math.hypot(dx, dy) || 1;
      const curve = Math.min(16, dist * 0.13);
      const cx = mx - (dy / dist) * curve;
      const cy = my + (dx / dist) * curve;
      segs.push({ x1: a[0], y1: a[1], x2: b[0], y2: b[1], cx, cy, key: `${i}-${displayedPath[i - 1]}-${displayedPath[i]}` });
    }
    return segs;
  }, [displayedPath, projectedCentroids]);

  const solutionSegments = useMemo(() => {
    if (!solutionPath || solutionPath.length < 2) return [];
    const segs: Array<{ x1: number; y1: number; x2: number; y2: number; key: string }> = [];
    for (let i = 1; i < solutionPath.length; i++) {
      const a = projectedCentroids.get(solutionPath[i - 1]);
      const b = projectedCentroids.get(solutionPath[i]);
      if (!a || !b) continue;
      segs.push({ x1: a[0], y1: a[1], x2: b[0], y2: b[1], key: `sol-${i}` });
    }
    return segs;
  }, [solutionPath, projectedCentroids]);

  const transportLinks = useMemo(() => {
    const showAllRoads = rules.roadOnly;
    const links: Array<{ x1: number; y1: number; x2: number; y2: number; kind: string; key: string }> = [];
    for (const edge of dataset.edges) {
      if (!activeSet.has(edge.from) || !activeSet.has(edge.to)) continue;
      const isSpecial =
        (rules.allowBridge && edge.types.includes('bridge')) ||
        (rules.allowTunnel && edge.types.includes('tunnel')) ||
        (rules.allowFerry && edge.types.includes('ferry'));
      const isRoad = showAllRoads && edge.types.includes('road');
      if (!isSpecial && !isRoad) continue;
      const a = projectedCentroids.get(edge.from);
      const b = projectedCentroids.get(edge.to);
      if (!a || !b) continue;
      const kind = edge.types.includes('ferry')
        ? 'ferry'
        : edge.types.includes('tunnel')
          ? 'tunnel'
          : edge.types.includes('bridge')
            ? 'bridge'
            : 'road';
      links.push({ x1: a[0], y1: a[1], x2: b[0], y2: b[1], kind, key: edgeKey(edge.from, edge.to) });
    }
    return links;
  }, [dataset.edges, activeSet, rules, projectedCentroids]);

  const backdropStyle = useMemo(() => {
    if (mapView === 'satellite') {
      return 'bg-[radial-gradient(ellipse_at_center,_#0b2238_0%,_#06111e_70%,_#030812_100%)]';
    }
    if (mapView === 'terrain') {
      return darkMode
        ? 'bg-[radial-gradient(ellipse_at_center,_#14272a_0%,_#0b181b_100%)]'
        : 'bg-[radial-gradient(ellipse_at_center,_#dbeafe_0%,_#bfdbfe_100%)]';
    }
    if (mapView === 'minimal') {
      return darkMode ? 'bg-[#090D16]' : 'bg-slate-50';
    }
    return darkMode
      ? 'bg-[radial-gradient(ellipse_at_top,_#111E33_0%,_#080D18_100%)]'
      : 'bg-[radial-gradient(ellipse_at_top,_#e2effd_0%,_#f1f5f9_100%)]';
  }, [mapView, darkMode]);

  const hoveredTerritory = useMemo(
    () => (hoveredId ? dataset.territories.find((t) => t.id === hoveredId) ?? null : null),
    [hoveredId, dataset.territories]
  );

  const hoveredUnvisitedExits = useMemo(() => {
    if (!hoveredId) return 0;
    let c = 0;
    for (const nb of graph.adjacency.get(hoveredId) ?? []) {
      if (!visitedSet.has(nb)) c++;
    }
    return c;
  }, [hoveredId, graph, visitedSet]);

  const currentId = displayedPath.length > 0 ? displayedPath[displayedPath.length - 1] : null;
  const currentCentroid = currentId ? projectedCentroids.get(currentId) : null;
  const currentPathD = currentId ? featurePathMap.get(currentId) ?? null : null;

  const labelMultiplier = labelSize === 'xl' ? 1.24 : labelSize === 'large' ? 1.08 : 0.92;
  const isUsa = dataset.id === 'usa-adm1';

  const popPos = floatingPop ? projectedCentroids.get(floatingPop.territoryId) : null;

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full min-h-[500px] rounded-2xl overflow-hidden border transition-colors select-none ${
        darkMode ? 'border-white/[0.08]' : 'border-slate-200/90'
      } ${backdropStyle}`}
    >
      {/* Subtle Bottom-Left Hover Readout or Minimal Start Cue */}
      <div className="absolute bottom-3 left-3 z-20 pointer-events-none">
        {hoveredTerritory ? (
          <div
            className={`inline-flex items-center gap-2.5 rounded-xl border px-3 py-1.5 shadow-lg backdrop-blur-md text-xs ${
              darkMode
                ? 'bg-slate-950/90 border-white/10 text-slate-100'
                : 'bg-white/95 border-slate-200 text-slate-900'
            }`}
          >
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{
                backgroundColor:
                  TERRITORY_COLORS[statuses[hoveredTerritory.id] ?? 'unvisited'].darkFill,
              }}
            />
            <span className="font-bold">
              {showLabels ? hoveredTerritory.name : 'Hidden'}
            </span>
            {showLabels && (
              <span className="opacity-65 hidden sm:inline">
                {hoveredTerritory.facts.capital}
              </span>
            )}
            <span className="opacity-40">·</span>
            <span className="font-medium opacity-80">
              {hoveredUnvisitedExits} {hoveredUnvisitedExits === 1 ? 'exit' : 'exits'}
            </span>
          </div>
        ) : path.length === 0 && !customMode ? (
          <div
            className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs backdrop-blur-md ${
              darkMode
                ? 'bg-slate-950/80 border-white/10 text-slate-300'
                : 'bg-white/90 border-slate-200 text-slate-700'
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-sky-400 animate-pulse" />
            <span>
              Click any {dataset.category === 'country' ? 'state' : 'territory'} to begin
            </span>
          </div>
        ) : null}
      </div>

      {/* Compact Bottom-Right Floating Map Controls Dock */}
      <div className="absolute bottom-3 right-3 z-20 flex items-center gap-1.5">
        <div className="relative">
          <button
            type="button"
            onClick={() => setShowViewMenu((v) => !v)}
            title="Map style & label size"
            aria-label="Map style and label options"
            className={`p-2 rounded-xl border backdrop-blur-md transition-colors ${
              showViewMenu
                ? 'bg-sky-600 border-sky-500 text-white'
                : darkMode
                  ? 'bg-slate-950/85 border-white/10 text-slate-300 hover:text-white hover:bg-slate-900'
                  : 'bg-white/90 border-slate-200 text-slate-700 hover:bg-slate-100 shadow-sm'
            }`}
          >
            <Layers className="w-4 h-4" />
          </button>

          {showViewMenu && (
            <div
              className={`absolute bottom-11 right-0 w-56 rounded-2xl border p-3 shadow-2xl space-y-3 text-xs ${
                darkMode
                  ? 'bg-slate-900/95 border-white/10 text-slate-100 backdrop-blur-md'
                  : 'bg-white border-slate-200 text-slate-900'
              }`}
            >
              <div className="flex items-center justify-between pb-1 border-b border-white/10">
                <span className="font-bold text-xs">Map Display</span>
                <button
                  type="button"
                  onClick={() => setShowViewMenu(false)}
                  title="Close popup"
                  aria-label="Close map options"
                  className="p-1 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider font-semibold opacity-60 mb-1.5">
                  Map Style
                </div>
                <div className="grid grid-cols-2 gap-1">
                  {(['political', 'minimal', 'terrain', 'satellite'] as MapStyleView[]).map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => onMapViewChange(v)}
                      className={`px-2 py-1.5 rounded-lg capitalize font-semibold text-[11px] transition-colors ${
                        mapView === v
                          ? 'bg-sky-600 text-white'
                          : darkMode
                            ? 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {v}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-[10px] uppercase tracking-wider font-semibold opacity-60 mb-1.5">
                  Label Size (Key: L)
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {(['normal', 'large', 'xl'] as LabelSizeScale[]).map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => onLabelSizeChange(sz)}
                      className={`py-1 rounded-lg uppercase font-bold text-[11px] ${
                        labelSize === sz
                          ? 'bg-sky-600 text-white'
                          : darkMode
                            ? 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex items-center justify-between pt-2 border-t border-white/10 cursor-pointer">
                <span className="font-medium text-[11px]">Color-Blind Patterns</span>
                <input
                  type="checkbox"
                  checked={colorBlindMode}
                  onChange={onToggleColorBlind}
                  className="accent-sky-500"
                />
              </label>
            </div>
          )}
        </div>

        <div
          className={`flex items-center rounded-xl border p-0.5 backdrop-blur-md ${
            darkMode
              ? 'bg-slate-950/85 border-white/10 text-slate-300'
              : 'bg-white/90 border-slate-200 text-slate-700 shadow-sm'
          }`}
        >
          <button
            type="button"
            onClick={handleZoomIn}
            title="Zoom in"
            aria-label="Zoom in"
            className="p-1.5 rounded-lg hover:bg-white/10 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleZoomOut}
            title="Zoom out"
            aria-label="Zoom out"
            className="p-1.5 rounded-lg hover:bg-white/10 transition-colors"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleResetZoom}
            title="Fit map"
            aria-label="Reset map zoom"
            className="p-1.5 rounded-lg hover:bg-white/10 transition-colors"
          >
            <LocateFixed className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            title="Toggle fullscreen"
            aria-label="Toggle fullscreen"
            className="p-1.5 rounded-lg hover:bg-white/10 transition-colors"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {!geoJson ? (
        <div className="w-full h-full flex flex-col items-center justify-center gap-3 text-slate-400">
          <div className="w-9 h-9 rounded-full border-2 border-sky-500 border-t-transparent animate-spin" />
          <p className="text-xs font-medium">Loading {dataset.name}…</p>
        </div>
      ) : (
        <svg
          ref={svgRef}
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          className="w-full h-full cursor-grab active:cursor-grabbing touch-none"
          role="img"
          aria-label={`Interactive GeoPath map of ${dataset.name}`}
          onClick={() => setShowViewMenu(false)}
        >
          <defs>
            {/* Luminous electric sky-cyan radial gradient for the currently selected territory */}
            <radialGradient id="current-state-grad" cx="50%" cy="45%" r="65%">
              <stop offset="0%" stopColor="#38BDF8" />
              <stop offset="65%" stopColor="#0EA5E9" />
              <stop offset="100%" stopColor="#0284C7" />
            </radialGradient>

            {/* Subtle diagonal shimmer pattern overlaid strictly on the current state */}
            <pattern
              id="current-shimmer"
              width="12"
              height="12"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(35)"
            >
              <line x1="0" y1="0" x2="0" y2="12" stroke="rgba(224,242,254,0.22)" strokeWidth="3" />
            </pattern>

            <marker
              id="arrow-route"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#F8FAFC" />
            </marker>
            <marker
              id="arrow-solution"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="5"
              markerHeight="5"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#38BDF8" />
            </marker>

            <pattern id="terrain-relief" width="24" height="24" patternUnits="userSpaceOnUse">
              <path
                d="M0 12 Q6 6 12 12 T24 12"
                fill="none"
                stroke={darkMode ? 'rgba(148,163,184,0.14)' : 'rgba(15,23,42,0.08)'}
                strokeWidth="1"
              />
            </pattern>

            {/* Color-Blind Accessibility Patterns */}
            <pattern id="pat-visited" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <line x1="0" y1="0" x2="0" y2="8" stroke="rgba(255,255,255,0.42)" strokeWidth="2.2" />
            </pattern>
            <pattern id="pat-valid" width="7" height="7" patternUnits="userSpaceOnUse">
              <circle cx="3.5" cy="3.5" r="1.4" fill="rgba(15,23,42,0.42)" />
            </pattern>
            <pattern id="pat-unreachable" width="8" height="8" patternUnits="userSpaceOnUse">
              <path d="M0 0 L8 8 M8 0 L0 8" stroke="rgba(124,45,18,0.55)" strokeWidth="1.5" />
            </pattern>
            <pattern id="pat-destination" width="10" height="10" patternUnits="userSpaceOnUse">
              <rect x="2" y="2" width="4" height="4" fill="rgba(255,255,255,0.35)" />
            </pattern>
            <pattern id="pat-start" width="8" height="8" patternUnits="userSpaceOnUse">
              <circle cx="4" cy="4" r="2" fill="none" stroke="rgba(255,255,255,0.5)" strokeWidth="1.2" />
            </pattern>
            <pattern id="pat-invalid" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
              <line x1="0" y1="0" x2="0" y2="6" stroke="rgba(255,255,255,0.65)" strokeWidth="2.5" />
            </pattern>
          </defs>

          <g ref={gRef}>
            {graticulePath && mapView !== 'minimal' && (
              <path
                d={graticulePath}
                fill="none"
                stroke={
                  mapView === 'satellite'
                    ? 'rgba(56,189,248,0.1)'
                    : darkMode
                      ? 'rgba(148,163,184,0.08)'
                      : 'rgba(100,116,139,0.14)'
                }
                strokeWidth={0.7 / zoomScale}
              />
            )}

            {/* Base Territory Polygons (0ms instant repaint) */}
            <g>
              {featurePaths.map(({ id, name, d }) => {
                const isActive = activeSet.has(id);
                const status: TerritoryVisualStatus = statuses[id] ?? 'unvisited';
                const colorSpec = TERRITORY_COLORS[status];
                const isHovered = hoveredId === id;
                const isHint = hintTerritoryId === id;
                const isProblematic = problematicSet.has(id);

                let fill: string;
                if (status === 'current') {
                  fill = 'url(#current-state-grad)';
                } else if (status === 'unvisited') {
                  fill = darkMode ? '#384862' : '#D6E1EE';
                } else {
                  fill = darkMode ? colorSpec.darkFill : colorSpec.fill;
                }

                if (!isActive && !customMode) {
                  fill = darkMode ? '#182234' : '#E2E8F0';
                }
                if (customMode && !isActive) {
                  fill = darkMode ? '#1E293B' : '#E2E8F0';
                }
                if (mapView === 'satellite' && status === 'unvisited' && isActive) {
                  fill = '#1F3F3F';
                }
                if (mapView === 'terrain' && status === 'unvisited' && isActive) {
                  fill = darkMode ? '#305548' : '#C8DEC5';
                }

                const stroke = isHint
                  ? '#38BDF8'
                  : isProblematic
                    ? '#F43F5E'
                    : isHovered
                      ? '#FFFFFF'
                      : darkMode
                        ? '#0F172A'
                        : '#FFFFFF';

                const strokeWidth =
                  (isHint || isProblematic
                    ? 3.2
                    : isHovered
                      ? 2.4
                      : status === 'valid_neighbor'
                        ? 1.9
                        : 1.25) / Math.sqrt(zoomScale);

                const isFlashingRevisit = status === 'revisited';

                return (
                  <g
                    key={id}
                    data-territory-id={id}
                    data-territory-name={name}
                    data-status={status}
                    className={`cursor-pointer ${
                      !isActive && !customMode ? 'opacity-30' : 'opacity-100'
                    }`}
                    onMouseEnter={() => setHoveredId(id)}
                    onMouseLeave={() => setHoveredId((prev) => (prev === id ? null : prev))}
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowViewMenu(false);
                      onTerritoryClick(id);
                    }}
                  >
                    <path
                      d={d}
                      data-territory-path={id}
                      fill={fill}
                      stroke={stroke}
                      strokeWidth={strokeWidth}
                      strokeLinejoin="round"
                      className={isFlashingRevisit ? 'animate-flash-red' : undefined}
                    />
                    {mapView === 'terrain' && isActive && (
                      <path d={d} fill="url(#terrain-relief)" pointerEvents="none" />
                    )}
                    {colorBlindMode && colorSpec.patternId && isActive && status !== 'current' && (
                      <path d={d} fill={`url(#${colorSpec.patternId})`} pointerEvents="none" />
                    )}
                  </g>
                );
              })}
            </g>

            {/* Dedicated Luminous Active-State Glow & Shimmer Overlay (Elevated above all neighbors!) */}
            {currentId && currentPathD && statuses[currentId] === 'current' && (
              <g pointerEvents="none">
                <path
                  d={currentPathD}
                  fill="url(#current-shimmer)"
                  stroke="#E0F2FE"
                  strokeWidth={3.2 / Math.sqrt(zoomScale)}
                  strokeLinejoin="round"
                  className="current-state-highlight"
                />
              </g>
            )}

            {/* Verified Bridges, Tunnels, Ferries & Road Warrior Links */}
            <g pointerEvents="none">
              {transportLinks.map((lnk) => (
                <line
                  key={lnk.key}
                  x1={lnk.x1}
                  y1={lnk.y1}
                  x2={lnk.x2}
                  y2={lnk.y2}
                  stroke={
                    lnk.kind === 'ferry'
                      ? '#38BDF8'
                      : lnk.kind === 'tunnel'
                        ? '#A855F7'
                        : lnk.kind === 'bridge'
                          ? '#F59E0B'
                          : 'rgba(251,191,36,0.45)'
                  }
                  strokeWidth={(lnk.kind === 'road' ? 1.4 : 2.2) / Math.sqrt(zoomScale)}
                  strokeDasharray={lnk.kind === 'ferry' ? '4 4' : lnk.kind === 'tunnel' ? '2 3' : '6 3'}
                />
              ))}
            </g>

            {/* Verified Solution Overlay (Line + Numbered Cyan Circles 1, 2, 3...) */}
            {solutionSegments.length > 0 && solutionPath && (
              <g pointerEvents="none" data-testid="solution-route-overlay">
                {solutionSegments.map((s) => (
                  <line
                    key={s.key}
                    x1={s.x1}
                    y1={s.y1}
                    x2={s.x2}
                    y2={s.y2}
                    stroke="#38BDF8"
                    strokeWidth={3.0 / Math.sqrt(zoomScale)}
                    strokeDasharray="6 4"
                    markerEnd="url(#arrow-solution)"
                    className="animate-dash-flow"
                  />
                ))}
                {solutionPath.map((tid, idx) => {
                  const pt = projectedCentroids.get(tid);
                  if (!pt) return null;
                  return (
                    <g key={`sol-num-${tid}`} transform={`translate(${pt[0]}, ${pt[1] - 11 / Math.sqrt(zoomScale)})`}>
                      <circle
                        r={8.5 / Math.sqrt(zoomScale)}
                        fill="#0284C7"
                        stroke="#E0F2FE"
                        strokeWidth={1.6 / Math.sqrt(zoomScale)}
                      />
                      <text
                        textAnchor="middle"
                        dy="0.35em"
                        fill="#FFFFFF"
                        fontSize={8.5 / Math.sqrt(zoomScale)}
                        fontWeight="900"
                      >
                        {idx + 1}
                      </text>
                    </g>
                  );
                })}
              </g>
            )}

            {/* Directional Route Path + Numbered Circles (1, 2, 3...) for Every Visited State */}
            <g pointerEvents="none" data-testid="player-route-overlay">
              {routeSegments.map((seg) => (
                <path
                  key={seg.key}
                  d={`M ${seg.x1} ${seg.y1 - 11 / Math.sqrt(zoomScale)} Q ${seg.cx} ${seg.cy - 11 / Math.sqrt(zoomScale)} ${seg.x2} ${seg.y2 - 11 / Math.sqrt(zoomScale)}`}
                  fill="none"
                  stroke="#FFFFFF"
                  strokeOpacity={0.95}
                  strokeWidth={2.8 / Math.sqrt(zoomScale)}
                  strokeLinecap="round"
                  markerEnd="url(#arrow-route)"
                />
              ))}
              {displayedPath.map((tid, idx) => {
                const pt = projectedCentroids.get(tid);
                if (!pt) return null;
                const isFirst = idx === 0;
                const isLast = idx === displayedPath.length - 1;
                const badgeFill = isLast
                  ? gameStatus === 'lost'
                    ? '#DC2626'
                    : gameStatus === 'won'
                      ? '#D97706'
                      : '#0284C7'
                  : isFirst
                    ? '#0D9488'
                    : '#15803D';

                return (
                  <g
                    key={`num-${tid}`}
                    data-route-step={idx + 1}
                    data-route-territory={tid}
                    transform={`translate(${pt[0]}, ${pt[1] - 11 / Math.sqrt(zoomScale)})`}
                  >
                    <circle
                      r={(showVisitNumbers ? 9.5 : 8) / Math.sqrt(zoomScale)}
                      fill={badgeFill}
                      stroke="#FFFFFF"
                      strokeWidth={1.8 / Math.sqrt(zoomScale)}
                    />
                    <text
                      textAnchor="middle"
                      dy="0.35em"
                      fill="#FFFFFF"
                      fontSize={9.2 / Math.sqrt(zoomScale)}
                      fontWeight="900"
                    >
                      {idx + 1}
                    </text>
                  </g>
                );
              })}
            </g>

            {/* Dual-Ring Radar Pulse Beacon on Current Selected State */}
            {currentCentroid && (
              <g transform={`translate(${currentCentroid[0]}, ${currentCentroid[1]})`} pointerEvents="none">
                <circle
                  r={14 / Math.sqrt(zoomScale)}
                  fill="none"
                  stroke="#E0F2FE"
                  strokeWidth={2.2 / Math.sqrt(zoomScale)}
                  className="animate-pulse-beacon"
                />
                <circle
                  r={9 / Math.sqrt(zoomScale)}
                  fill="rgba(56,189,248,0.45)"
                  className="animate-pulse-beacon"
                />
              </g>
            )}

            {/* Grandmaster Ordered Checkpoints */}
            {checkpoints.map((cpId, idx) => {
              const pt = projectedCentroids.get(cpId);
              if (!pt) return null;
              const reached = idx < nextCheckpointIndex;
              const isNext = idx === nextCheckpointIndex;
              return (
                <g
                  key={`cp-${cpId}`}
                  transform={`translate(${pt[0]}, ${pt[1] - 16 / Math.sqrt(zoomScale)})`}
                  pointerEvents="none"
                >
                  <rect
                    x={-18 / Math.sqrt(zoomScale)}
                    y={-10 / Math.sqrt(zoomScale)}
                    width={36 / Math.sqrt(zoomScale)}
                    height={19 / Math.sqrt(zoomScale)}
                    rx={5 / Math.sqrt(zoomScale)}
                    fill={reached ? '#16A34A' : isNext ? '#F59E0B' : '#475569'}
                    stroke="#FFFFFF"
                    strokeWidth={1.3 / Math.sqrt(zoomScale)}
                  />
                  <text
                    textAnchor="middle"
                    dy="0.35em"
                    fill="#FFFFFF"
                    fontSize={9.5 / Math.sqrt(zoomScale)}
                    fontWeight="800"
                  >
                    CP{idx + 1}
                  </text>
                </g>
              );
            })}

            {/* Studio-Grade High-Legibility Territory Labels */}
            {showLabels && (
              <g>
                {featurePaths.map(({ id, name }) => {
                  if (!activeSet.has(id) && !customMode) return null;
                  const pt = projectedCentroids.get(id);
                  if (!pt) return null;

                  // Clickable Atlantic Callout Badges for compact US Northeast states
                  if (isUsa && US_NORTHEAST_CALLOUTS[id] && zoomScale < 2.2) {
                    const c = US_NORTHEAST_CALLOUTS[id];
                    const status = statuses[id] ?? 'unvisited';
                    const colorSpec = TERRITORY_COLORS[status];
                    const badgeFill =
                      status === 'current'
                        ? '#0EA5E9'
                        : status === 'unvisited'
                          ? darkMode
                            ? '#1E293B'
                            : '#FFFFFF'
                          : darkMode
                            ? colorSpec.darkFill
                            : colorSpec.fill;
                    const badgeText =
                      status === 'valid_neighbor' || (status === 'unvisited' && !darkMode)
                        ? '#0F172A'
                        : '#FFFFFF';
                    const isHov = hoveredId === id;

                    return (
                      <g
                        key={`callout-${id}`}
                        className="cursor-pointer"
                        onMouseEnter={() => setHoveredId(id)}
                        onMouseLeave={() => setHoveredId((prev) => (prev === id ? null : prev))}
                        onClick={(e) => {
                          e.stopPropagation();
                          onTerritoryClick(id);
                        }}
                      >
                        <line
                          x1={pt[0]}
                          y1={pt[1]}
                          x2={c.x - 18}
                          y2={c.y}
                          stroke={isHov || status === 'current' ? '#E0F2FE' : 'rgba(148,163,184,0.55)'}
                          strokeWidth={(isHov || status === 'current' ? 1.8 : 1.1) / Math.sqrt(zoomScale)}
                        />
                        <circle
                          cx={pt[0]}
                          cy={pt[1]}
                          r={2.4 / Math.sqrt(zoomScale)}
                          fill="#F8FAFC"
                        />
                        <rect
                          x={c.x - 18}
                          y={c.y - 11}
                          width={36}
                          height={22}
                          rx={6}
                          fill={badgeFill}
                          stroke={status === 'current' ? '#E0F2FE' : isHov ? '#FFFFFF' : '#64748B'}
                          strokeWidth={status === 'current' ? 2.4 : isHov ? 2 : 1}
                        />
                        <text
                          x={c.x}
                          y={c.y}
                          textAnchor="middle"
                          dy="0.35em"
                          fontSize={11.5 * labelMultiplier}
                          fontWeight="800"
                          fill={badgeText}
                          style={{ fontFamily: 'Inter, system-ui, sans-serif' }}
                        >
                          {c.short}
                        </text>
                      </g>
                    );
                  }

                  const status = statuses[id] ?? 'unvisited';
                  const bounds = featureBounds.get(id);
                  const minDim = bounds ? Math.min(bounds.w, bounds.h) : 40;
                  const tNode = dataset.territories.find((t) => t.id === id);

                  let textLabel = name;
                  if (isUsa && zoomScale < 1.9) {
                    textLabel = minDim >= 68 ? name : tNode?.code ?? name;
                  } else if (dataset.territories.length > 42 && zoomScale < 1.8) {
                    textLabel = minDim >= 44 ? name : tNode?.code ?? name;
                  } else if (id === 'NG-FC') {
                    textLabel = 'Abuja';
                  }

                  const basePx =
                    isUsa && textLabel.length <= 2
                      ? 13.5
                      : minDim >= 85
                        ? 14
                        : minDim >= 50
                          ? 12.5
                          : minDim >= 30
                            ? 11.2
                            : 10;
                  const fontSize =
                    (basePx * labelMultiplier * (status === 'current' ? 1.08 : 1)) /
                    Math.sqrt(zoomScale);

                  const offset =
                    dataset.id === 'usa-adm1'
                      ? US_LABEL_OFFSETS[id] ?? [0, 0]
                      : dataset.id === 'nigeria-adm1'
                        ? NIGERIA_LABEL_OFFSETS[id] ?? [0, 0]
                        : dataset.id === 'germany-adm1'
                          ? GERMANY_LABEL_OFFSETS[id] ?? [0, 0]
                          : [0, 0];

                  const isBrightFill =
                    status === 'valid_neighbor' || (status === 'unvisited' && !darkMode);
                  const textColor = isBrightFill ? '#0F172A' : '#FFFFFF';
                  const haloColor = isBrightFill
                    ? 'rgba(255,255,255,0.92)'
                    : status === 'current'
                      ? 'rgba(3,105,161,0.95)'
                      : 'rgba(2,6,23,0.92)';

                  const isVisitedOnRoute = displayedPath.includes(id);
                  const routeLabelYOffset = isVisitedOnRoute ? 10 / Math.sqrt(zoomScale) : 0;

                  return (
                    <text
                      key={`lbl-${id}`}
                      x={pt[0] + offset[0] / zoomScale}
                      y={pt[1] + offset[1] / zoomScale + routeLabelYOffset}
                      textAnchor="middle"
                      dy="0.35em"
                      pointerEvents="none"
                      fontSize={fontSize}
                      fontWeight={status === 'current' ? '900' : '800'}
                      letterSpacing="0.02em"
                      fill={textColor}
                      stroke={haloColor}
                      strokeWidth={4.2 / Math.sqrt(zoomScale)}
                      strokeLinejoin="round"
                      paintOrder="stroke"
                      style={{ fontFamily: 'Inter, system-ui, -apple-system, sans-serif' }}
                    >
                      {textLabel}
                    </text>
                  );
                })}
              </g>
            )}

            {/* Crisp Floating Score / Streak Feedback */}
            {floatingPop && popPos && (
              <g
                key={floatingPop.id}
                transform={`translate(${popPos[0]}, ${popPos[1] - 24 / Math.sqrt(zoomScale)})`}
                pointerEvents="none"
              >
                <rect
                  x={-44 / Math.sqrt(zoomScale)}
                  y={-12 / Math.sqrt(zoomScale)}
                  width={88 / Math.sqrt(zoomScale)}
                  height={23 / Math.sqrt(zoomScale)}
                  rx={11.5 / Math.sqrt(zoomScale)}
                  fill={
                    floatingPop.kind === 'error'
                      ? '#DC2626'
                      : floatingPop.kind === 'streak'
                        ? '#EA580C'
                        : '#059669'
                  }
                  stroke="#FFFFFF"
                  strokeWidth={1.5 / Math.sqrt(zoomScale)}
                />
                <text
                  textAnchor="middle"
                  dy="0.35em"
                  fill="#FFFFFF"
                  fontSize={11 / Math.sqrt(zoomScale)}
                  fontWeight="900"
                >
                  {floatingPop.text}
                </text>
              </g>
            )}
          </g>
        </svg>
      )}
    </div>
  );
}
