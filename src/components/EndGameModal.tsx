'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  geoAlbersUsa,
  geoAzimuthalEqualArea,
  geoMercator,
  geoNaturalEarth1,
  geoPath,
  type GeoProjection,
} from 'd3-geo';
import type { FeatureCollection } from 'geojson';
import {
  Award,
  Check,
  Download,
  Eye,
  Play,
  RotateCcw,
  Share2,
  Trophy,
  X,
  XCircle,
} from 'lucide-react';
import { GameSessionState, RegionDataset } from '@/engine/types';
import { ACHIEVEMENTS_CATALOG } from '@/engine/modes';

interface EndGameModalProps {
  session: GameSessionState;
  dataset: RegionDataset;
  geoJson: FeatureCollection | null;
  newAchievements: string[];
  xpAwarded: number;
  onRetry: () => void;
  onRevealSolution: () => void;
  onReplayFailed: () => void;
  onCloseInspect: () => void;
  onDownloadShareMap: () => void;
}

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function EndGameModal({
  session,
  dataset,
  geoJson,
  newAchievements,
  xpAwarded,
  onRetry,
  onRevealSolution,
  onReplayFailed,
  onCloseInspect,
  onDownloadShareMap,
}: EndGameModalProps) {
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseInspect();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCloseInspect]);

  const isWon = session.status === 'won';
  const total = session.config.activeTerritoryIds.length;
  const pct = Math.round((session.path.length / Math.max(1, total)) * 100);
  const accuracy =
    session.moves.length > 0
      ? Math.round(
          (session.moves.filter((m) => m.valid).length / session.moves.length) * 100
        )
      : 100;

  const startName =
    dataset.territories.find((t) => t.id === session.startId)?.name ?? session.startId ?? '—';
  const lastId = session.path[session.path.length - 1];
  const endName =
    dataset.territories.find((t) => t.id === lastId)?.name ?? lastId ?? '—';

  // Mini-map projection showing exact route followed with connecting line & numbered circles (1, 2, 3...)
  const miniMap = useMemo(() => {
    if (!geoJson || geoJson.features.length === 0) return null;
    const W = 540;
    const H = 220;
    let proj: GeoProjection;
    if (dataset.defaultProjection === 'albersUsa') {
      proj = geoAlbersUsa().fitExtent([[12, 10], [W - 12, H - 10]], geoJson);
    } else if (dataset.defaultProjection === 'naturalEarth') {
      proj = geoNaturalEarth1().fitExtent([[10, 10], [W - 10, H - 10]], geoJson);
    } else if (dataset.defaultProjection === 'azimuthalSouth') {
      proj = geoAzimuthalEqualArea().rotate([0, 90]).fitExtent([[20, 10], [W - 20, H - 10]], geoJson);
    } else {
      proj = geoMercator().fitExtent([[14, 10], [W - 14, H - 10]], geoJson);
    }
    const pg = geoPath(proj);
    const activeSet = new Set(session.config.activeTerritoryIds);
    const visitedSet = new Set(session.path);
    const centroids = new Map<string, [number, number]>();

    const polys = geoJson.features
      .map((f) => {
        const id = String(f.properties?.id || f.id || '');
        const d = pg(f) || '';
        const c = pg.centroid(f);
        if (Number.isFinite(c[0]) && Number.isFinite(c[1])) {
          centroids.set(id, [c[0], c[1]]);
        }
        return { id, d, active: activeSet.has(id), visited: visitedSet.has(id) };
      })
      .filter((p) => p.d);

    const points = session.path
      .map((id, idx) => {
        const pt = centroids.get(id);
        return pt ? { id, idx, x: pt[0], y: pt[1] } : null;
      })
      .filter((x): x is { id: string; idx: number; x: number; y: number } => x !== null);

    const polyLine = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

    return { W, H, polys, points, polyLine };
  }, [geoJson, dataset, session.config.activeTerritoryIds, session.path]);

  const handleCopyChallenge = () => {
    const params = new URLSearchParams({
      region: session.config.regionId,
      mode: session.config.mode,
      difficulty: session.config.difficulty,
      ...(session.config.startId ? { start: session.config.startId } : {}),
      ...(session.config.endId ? { end: session.config.endId } : {}),
      ...(session.config.seed ? { seed: session.config.seed } : {}),
    });
    const url = `${window.location.origin}/?${params.toString()}`;
    navigator.clipboard?.writeText(url).catch(() => undefined);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  const b = session.scoreBreakdown;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4 overflow-y-auto"
      onClick={onCloseInspect}
    >
      <div
        className="w-full max-w-2xl rounded-2xl border border-white/10 bg-slate-900 text-slate-100 shadow-2xl overflow-hidden my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className={`px-6 py-4 border-b border-white/10 flex items-center justify-between gap-3 ${
            isWon
              ? 'bg-gradient-to-r from-emerald-600/25 via-teal-600/20 to-sky-600/25'
              : 'bg-gradient-to-r from-red-600/20 via-slate-900 to-slate-900'
          }`}
        >
          <div className="flex items-center gap-3">
            {isWon ? (
              <div className="p-2 rounded-xl bg-emerald-500/20 border border-emerald-500/40">
                <Trophy className="w-6 h-6 text-amber-400" />
              </div>
            ) : (
              <div className="p-2 rounded-xl bg-red-500/20 border border-red-500/40">
                <XCircle className="w-6 h-6 text-red-400" />
              </div>
            )}
            <div>
              <h2 className="text-lg font-extrabold tracking-tight">
                {isWon ? 'Journey Complete' : 'Out of Moves'}
              </h2>
              <p className="text-xs text-slate-300 mt-0.5">
                {dataset.name} · {session.config.mode.replace('_', ' ')} · {session.config.difficulty}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-4">
            <div className="text-right">
              <div className="text-2xl font-black font-mono text-white">
                {session.score.toLocaleString()}
              </div>
              <div className="text-[10px] uppercase tracking-wider text-slate-400">
                Score (×{b.multiplier})
              </div>
            </div>
            <button
              type="button"
              onClick={onCloseInspect}
              title="Close popup (Esc)"
              aria-label="Close popup"
              data-testid="modal-close-btn"
              className="p-2 rounded-xl bg-white/[0.06] hover:bg-white/15 border border-white/10 text-slate-300 hover:text-white transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-4">
          {/* Concise Loss Summary */}
          {!isWon && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-100">
              {session.failureReason || 'No valid neighboring territories remained.'}
            </div>
          )}

          {/* Visual Route Followed Mini-Map (Line + Numbered Circles 1, 2, 3...) */}
          {miniMap && miniMap.points.length > 0 && (
            <div className="rounded-xl border border-white/10 bg-[#080D18] p-2.5 space-y-2">
              <div className="flex items-center justify-between text-[11px] px-1">
                <span className="font-bold text-slate-200">
                  Route Followed ({session.path.length} {session.path.length === 1 ? 'state' : 'states'})
                </span>
                <span className="text-slate-400">
                  <strong className="text-teal-400">1</strong> {startName} →{' '}
                  <strong className={isWon ? 'text-emerald-400' : 'text-red-400'}>
                    {session.path.length}
                  </strong>{' '}
                  {endName}
                </span>
              </div>

              <svg
                viewBox={`0 0 ${miniMap.W} ${miniMap.H}`}
                className="w-full h-[195px] rounded-lg bg-[#0B1221]"
                role="img"
                aria-label="Numbered route followed on map"
                data-testid="endgame-route-svg"
              >
                {miniMap.polys.map((p) => {
                  const isStart = p.id === session.path[0];
                  const isLast = p.id === lastId;
                  const fill = isLast
                    ? isWon
                      ? '#0EA5E9'
                      : '#DC2626'
                    : isStart
                      ? '#0D9488'
                      : p.visited
                        ? '#16A34A'
                        : p.active
                          ? '#263449'
                          : '#131B2A';
                  return (
                    <path
                      key={p.id}
                      d={p.d}
                      fill={fill}
                      stroke="#080D18"
                      strokeWidth={0.75}
                    />
                  );
                })}

                {/* Connecting Route Line */}
                {miniMap.points.length >= 2 && (
                  <polyline
                    points={miniMap.polyLine}
                    fill="none"
                    stroke="#FFFFFF"
                    strokeWidth={2.2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeOpacity={0.95}
                  />
                )}

                {/* Numbered Circles 1, 2, 3... */}
                {miniMap.points.map((pt, i) => {
                  const isFirst = i === 0;
                  const isLast = i === miniMap.points.length - 1;
                  const r = miniMap.points.length > 28 ? 6.5 : 8;
                  const circleFill = isLast
                    ? isWon
                      ? '#0284C7'
                      : '#DC2626'
                    : isFirst
                      ? '#0D9488'
                      : '#15803D';
                  return (
                    <g key={`mini-node-${pt.id}`} transform={`translate(${pt.x}, ${pt.y})`}>
                      <circle r={r} fill={circleFill} stroke="#FFFFFF" strokeWidth={1.4} />
                      <text
                        textAnchor="middle"
                        dy="0.35em"
                        fill="#FFFFFF"
                        fontSize={miniMap.points.length > 28 ? 6.5 : 7.5}
                        fontWeight="900"
                      >
                        {i + 1}
                      </text>
                    </g>
                  );
                })}
              </svg>

              {/* Ordered Numbered Pill Trail */}
              <div className="flex flex-wrap gap-1 max-h-[64px] overflow-y-auto px-0.5 pt-0.5">
                {session.path.map((tid, i) => {
                  const name = dataset.territories.find((t) => t.id === tid)?.name ?? tid;
                  const isFirst = i === 0;
                  const isLast = i === session.path.length - 1;
                  return (
                    <span
                      key={`trail-${tid}-${i}`}
                      className="inline-flex items-center gap-1 rounded-full bg-slate-800/90 border border-white/10 pl-1 pr-2 py-0.5 text-[10px] text-slate-200"
                    >
                      <span
                        className={`w-4 h-4 rounded-full inline-flex items-center justify-center text-[9px] font-black text-white ${
                          isLast
                            ? isWon
                              ? 'bg-sky-500'
                              : 'bg-red-600'
                            : isFirst
                              ? 'bg-teal-600'
                              : 'bg-emerald-600'
                        }`}
                      >
                        {i + 1}
                      </span>
                      <span>{name}</span>
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          {/* KPI Summary Grid */}
          <div className="grid grid-cols-4 gap-2 text-center">
            <div className="rounded-xl bg-slate-800/60 p-2 border border-white/[0.06]">
              <div className="text-[10px] uppercase text-slate-400">Visited</div>
              <div className="text-sm font-bold font-mono mt-0.5">
                {session.path.length}/{total} ({pct}%)
              </div>
            </div>
            <div className="rounded-xl bg-slate-800/60 p-2 border border-white/[0.06]">
              <div className="text-[10px] uppercase text-slate-400">Time</div>
              <div className="text-sm font-bold font-mono mt-0.5">
                {formatTime(session.elapsedSeconds)}
              </div>
            </div>
            <div className="rounded-xl bg-slate-800/60 p-2 border border-white/[0.06]">
              <div className="text-[10px] uppercase text-slate-400">Accuracy</div>
              <div className="text-sm font-bold font-mono mt-0.5">{accuracy}%</div>
            </div>
            <div className="rounded-xl bg-slate-800/60 p-2 border border-white/[0.06]">
              <div className="text-[10px] uppercase text-slate-400">Normalized</div>
              <div className="text-sm font-bold font-mono mt-0.5 text-sky-400">
                {b.normalizedScore}
              </div>
            </div>
          </div>

          {/* Unlocked Achievements */}
          {newAchievements.length > 0 && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-amber-300 mb-1">
                <Award className="w-4 h-4" /> Achievements Unlocked (+{xpAwarded} XP)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {newAchievements.map((aid) => {
                  const meta = ACHIEVEMENTS_CATALOG.find((a) => a.id === aid);
                  return (
                    <span
                      key={aid}
                      className="px-2 py-0.5 rounded-lg bg-amber-500/20 text-amber-100 text-xs font-semibold"
                    >
                      {meta?.name ?? aid}
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap gap-2">
              {isWon ? (
                <>
                  <button
                    type="button"
                    onClick={onDownloadShareMap}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-white/10 text-xs font-semibold"
                  >
                    <Download className="w-3.5 h-3.5 text-teal-400" /> Save Map PNG
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyChallenge}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-white/10 text-xs font-semibold"
                  >
                    {copiedLink ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" /> Link Copied
                      </>
                    ) : (
                      <>
                        <Share2 className="w-3.5 h-3.5 text-sky-400" /> Challenge Friend
                      </>
                    )}
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onReplayFailed}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-white/10 text-xs font-semibold"
                  >
                    <Play className="w-3.5 h-3.5 text-amber-400" /> Replay Route
                  </button>
                  <button
                    type="button"
                    onClick={onRevealSolution}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-sky-600/20 hover:bg-sky-600/30 border border-sky-500/40 text-sky-200 text-xs font-semibold"
                  >
                    <Eye className="w-3.5 h-3.5" /> Show Winning Route
                  </button>
                </>
              )}
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={onCloseInspect}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold"
              >
                Inspect Map
              </button>
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold shadow-lg shadow-sky-600/25"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Play Again
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
