'use client';

import React, { useState } from 'react';
import { Check, CheckCircle2, Copy, Play, ShieldAlert, Sliders, Sparkles } from 'lucide-react';
import { ConnectivityRules, RegionDataset, SolvabilityVerdict } from '@/engine/types';
import { verifyPuzzleSolvabilityClient } from '@/lib/gameClient';

interface CustomBuilderPanelProps {
  dataset: RegionDataset;
  selectedIds: string[];
  rules: ConnectivityRules;
  startId: string | null;
  endId: string | null;
  onChangeSelectedIds: (ids: string[]) => void;
  onChangeRules: (r: ConnectivityRules) => void;
  onChangeStartId: (id: string | null) => void;
  onChangeEndId: (id: string | null) => void;
  onLaunchCustomPuzzle: () => void;
  darkMode: boolean;
}

export function CustomBuilderPanel({
  dataset,
  selectedIds,
  rules,
  startId,
  endId,
  onChangeSelectedIds,
  onChangeRules,
  onChangeStartId,
  onChangeEndId,
  onLaunchCustomPuzzle,
  darkMode,
}: CustomBuilderPanelProps) {
  const [verifying, setVerifying] = useState(false);
  const [verdict, setVerdict] = useState<SolvabilityVerdict | null>(null);
  const [copied, setCopied] = useState(false);

  const handleVerify = async () => {
    setVerifying(true);
    try {
      const v = await verifyPuzzleSolvabilityClient(dataset, {
        territoryIds: selectedIds,
        rules,
        startId,
        endId,
      });
      setVerdict(v);
    } finally {
      setVerifying(false);
    }
  };

  const handleCopyShare = () => {
    const params = new URLSearchParams({
      region: dataset.id,
      mode: 'custom',
      ids: selectedIds.join(','),
      ...(startId ? { start: startId } : {}),
      ...(endId ? { end: endId } : {}),
      corner: rules.allowCorner ? '1' : '0',
      ferry: rules.allowFerry ? '1' : '0',
      road: rules.roadOnly ? '1' : '0',
    });
    navigator.clipboard?.writeText(`${window.location.origin}/?${params.toString()}`).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      className={`rounded-2xl border p-4 space-y-3 text-xs ${
        darkMode
          ? 'bg-slate-900/90 border-indigo-500/30 text-slate-100'
          : 'bg-white border-indigo-200 text-slate-900 shadow-sm'
      }`}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 font-bold text-sm">
          <Sliders className="w-4 h-4 text-indigo-400" />
          <span>Custom Puzzle Builder</span>
        </div>
        <span className="font-mono text-[11px] text-indigo-400">
          {selectedIds.length} / {dataset.territories.length} selected
        </span>
      </div>

      <p className="opacity-75 leading-relaxed">
        Click territories directly on the map to add or remove them from your custom puzzle.
      </p>

      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => onChangeSelectedIds(dataset.mainlandTerritoryIds)}
          className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium"
        >
          Mainland Preset
        </button>
        <button
          type="button"
          onClick={() => onChangeSelectedIds(dataset.territories.map((t) => t.id))}
          className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium"
        >
          Select All
        </button>
        <button
          type="button"
          onClick={() => onChangeSelectedIds([])}
          className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium"
        >
          Clear
        </button>
      </div>

      {/* Optional Start & End Selectors */}
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="block text-[10px] uppercase opacity-65 mb-1">Optional Start (Teal)</label>
          <select
            value={startId ?? ''}
            onChange={(e) => onChangeStartId(e.target.value || null)}
            className={`w-full rounded-lg border px-2 py-1.5 text-xs ${
              darkMode ? 'bg-slate-800 border-slate-700' : 'bg-slate-50 border-slate-300'
            }`}
          >
            <option value="">Any territory</option>
            {dataset.territories
              .filter((t) => selectedIds.includes(t.id))
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
          </select>
        </div>
        <div>
          <label className="block text-[10px] uppercase opacity-65 mb-1">Optional Finish (Purple)</label>
          <select
            value={endId ?? ''}
            onChange={(e) => onChangeEndId(e.target.value || null)}
            className={`w-full rounded-lg border px-2 py-1.5 text-xs ${
              darkMode ? 'bg-slate-800 border-slate-700' : 'bg-slate-50 border-slate-300'
            }`}
          >
            <option value="">Any territory</option>
            {dataset.territories
              .filter((t) => selectedIds.includes(t.id) && t.id !== startId)
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
          </select>
        </div>
      </div>

      {/* Boundary & Transport Connectivity Toggles */}
      <div className="space-y-1.5 pt-1 border-t border-slate-800">
        <div className="text-[10px] uppercase font-semibold opacity-65">Connectivity Rules</div>
        <div className="grid grid-cols-2 gap-1.5">
          {(
            [
              ['allowLand', 'Land Borders'],
              ['allowBridge', 'Bridges'],
              ['allowTunnel', 'Tunnels'],
              ['allowFerry', 'Maritime Ferries'],
              ['allowCorner', 'Diagonal Corners'],
              ['roadOnly', 'Road Warrior Only'],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={rules[key]}
                onChange={(e) => onChangeRules({ ...rules, [key]: e.target.checked })}
                className="rounded border-slate-600 accent-blue-600"
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </div>

      <div className="flex gap-2">
        <button
          type="button"
          disabled={selectedIds.length < 2 || verifying}
          onClick={handleVerify}
          className="flex-1 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-bold flex items-center justify-center gap-1.5"
        >
          <Sparkles className="w-3.5 h-3.5" />
          {verifying ? 'Verifying…' : 'Verify Solvability'}
        </button>
        <button
          type="button"
          disabled={selectedIds.length < 2}
          onClick={handleCopyShare}
          className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold flex items-center gap-1"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          Share
        </button>
      </div>

      {verdict && (
        <div
          className={`rounded-xl border p-2.5 space-y-1 ${
            verdict.status === 'solvable'
              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
              : verdict.status === 'provably_unsolvable'
                ? 'bg-red-500/15 border-red-500/40 text-red-200'
                : 'bg-amber-500/15 border-amber-500/40 text-amber-200'
          }`}
        >
          <div className="font-bold flex items-center gap-1.5">
            {verdict.status === 'solvable' ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-emerald-400" /> Verified Solvable! ({verdict.elapsedMs}ms)
              </>
            ) : verdict.status === 'provably_unsolvable' ? (
              <>
                <ShieldAlert className="w-4 h-4 text-red-400" /> Provably Unsolvable
              </>
            ) : (
              <>
                <ShieldAlert className="w-4 h-4 text-amber-400" /> Search Limit Reached (Indeterminate)
              </>
            )}
          </div>
          {verdict.proofReason && <p className="text-[11px] opacity-90">{verdict.proofReason}</p>}
        </div>
      )}

      <button
        type="button"
        disabled={selectedIds.length < 2}
        onClick={onLaunchCustomPuzzle}
        className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold flex items-center justify-center gap-1.5"
      >
        <Play className="w-3.5 h-3.5" /> Play This Custom Puzzle
      </button>
    </div>
  );
}
