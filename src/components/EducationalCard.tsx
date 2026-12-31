'use client';

import React from 'react';
import {
  BookOpen,
  Compass,
  Landmark,
  Languages,
  MapPin,
  Mountain,
  Sparkles,
  Users,
  Waves,
  AlertTriangle,
} from 'lucide-react';
import { TerritoryNode } from '@/engine/types';

interface EducationalCardProps {
  territory: TerritoryNode | null;
  neighborNames: string[];
  darkMode: boolean;
  hideName?: boolean;
}

export function EducationalCard({
  territory,
  neighborNames,
  darkMode,
  hideName = false,
}: EducationalCardProps) {
  if (!territory) {
    return (
      <div
        className={`rounded-2xl border p-4 text-sm ${
          darkMode
            ? 'bg-slate-900/70 border-slate-800 text-slate-400'
            : 'bg-white border-slate-200 text-slate-500'
        }`}
      >
        <div className="flex items-center gap-2 font-semibold text-blue-400 mb-1.5">
          <BookOpen className="w-4 h-4" />
          <span>Geography Field Guide</span>
        </div>
        <p className="text-xs leading-relaxed">
          Select your starting territory on the map to reveal verified facts, capitals, rivers,
          UNESCO World Heritage Sites, and border intelligence as you travel.
        </p>
      </div>
    );
  }

  const f = territory.facts;

  return (
    <div
      className={`rounded-2xl border p-4 space-y-3 transition-colors ${
        darkMode
          ? 'bg-slate-900/80 border-slate-800 text-slate-100'
          : 'bg-white border-slate-200 text-slate-900 shadow-sm'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-bold text-base leading-tight">
            {hideName ? 'Hidden Territory' : territory.name}
          </h3>
          <p className={`text-xs mt-0.5 ${darkMode ? 'text-slate-400' : 'text-slate-500'}`}>
            {f.geopoliticalZone ? `${f.geopoliticalZone} · ` : ''}
            {f.isLandlocked ? 'Landlocked' : f.isIsland ? 'Island Territory' : 'Coastal'}
            {f.isEnclave ? ' · Enclave' : ''}
          </p>
        </div>
        <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-blue-500/15 text-blue-400 border border-blue-500/30">
          {territory.code}
        </span>
      </div>

      {!hideName && (
        <>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className={`rounded-xl p-2 ${darkMode ? 'bg-slate-800/70' : 'bg-slate-50'}`}>
              <div className="flex items-center gap-1 text-[10px] uppercase tracking-wider opacity-60">
                <MapPin className="w-3 h-3" /> Capital
              </div>
              <div className="font-semibold mt-0.5 truncate" title={f.capital}>
                {f.capital}
              </div>
            </div>
            <div className={`rounded-xl p-2 ${darkMode ? 'bg-slate-800/70' : 'bg-slate-50'}`}>
              <div className="flex items-center gap-1 text-[10px] uppercase tracking-wider opacity-60">
                <Users className="w-3 h-3" /> Pop. ({f.populationYear})
              </div>
              <div className="font-semibold mt-0.5">{f.population.toLocaleString()}</div>
            </div>
            <div className={`rounded-xl p-2 ${darkMode ? 'bg-slate-800/70' : 'bg-slate-50'}`}>
              <div className="flex items-center gap-1 text-[10px] uppercase tracking-wider opacity-60">
                <Compass className="w-3 h-3" /> Land Area
              </div>
              <div className="font-semibold mt-0.5">{f.areaKm2.toLocaleString()} km²</div>
            </div>
            <div className={`rounded-xl p-2 ${darkMode ? 'bg-slate-800/70' : 'bg-slate-50'}`}>
              <div className="flex items-center gap-1 text-[10px] uppercase tracking-wider opacity-60">
                <Languages className="w-3 h-3" /> Languages
              </div>
              <div className="font-semibold mt-0.5 truncate" title={f.languages.join(', ')}>
                {f.languages.slice(0, 2).join(', ')}
              </div>
            </div>
          </div>

          {neighborNames.length > 0 && (
            <div className="text-xs">
              <div className="text-[10px] uppercase tracking-wider font-semibold opacity-60 mb-1">
                Bordering Territories ({neighborNames.length})
              </div>
              <div className="flex flex-wrap gap-1">
                {neighborNames.map((n) => (
                  <span
                    key={n}
                    className={`px-2 py-0.5 rounded-md text-[11px] ${
                      darkMode ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {n}
                  </span>
                ))}
              </div>
            </div>
          )}

          {(f.rivers.length > 0 || f.mountains.length > 0) && (
            <div className="space-y-1 text-xs">
              {f.rivers.length > 0 && (
                <div className="flex items-start gap-1.5">
                  <Waves className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
                  <span>
                    <strong className="opacity-75">Rivers:</strong> {f.rivers.join(', ')}
                  </span>
                </div>
              )}
              {f.mountains.length > 0 && (
                <div className="flex items-start gap-1.5">
                  <Mountain className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    <strong className="opacity-75">Terrain:</strong> {f.mountains.join(', ')}
                  </span>
                </div>
              )}
            </div>
          )}

          {f.landmarks.length > 0 && (
            <div className="text-xs flex items-start gap-1.5">
              <Landmark className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
              <span>
                <strong className="opacity-75">Landmarks:</strong> {f.landmarks.join(', ')}
              </span>
            </div>
          )}

          {f.unescoSites.length > 0 && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-2 text-xs">
              <div className="flex items-center gap-1 font-semibold text-amber-400 text-[11px]">
                <Sparkles className="w-3.5 h-3.5" /> UNESCO Heritage
              </div>
              <p className="mt-0.5 opacity-90">{f.unescoSites.join(' · ')}</p>
            </div>
          )}

          {f.culturalFacts.length > 0 && (
            <div className="text-xs space-y-1">
              <div className="text-[10px] uppercase tracking-wider font-semibold opacity-60">
                Cultural & Geographical Notes
              </div>
              {f.culturalFacts.map((fact, idx) => (
                <p key={idx} className="leading-relaxed opacity-90">
                  • {fact}
                </p>
              ))}
            </div>
          )}

          {f.isDisputedNote && (
            <div className="rounded-lg bg-slate-800/70 border border-slate-700 p-2 text-[11px] flex items-start gap-1.5 text-slate-300">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
              <span>{f.isDisputedNote}</span>
            </div>
          )}

          <div className="pt-2 border-t border-slate-700/40 text-[10px] opacity-60 flex justify-between">
            <span>Source: {f.source}</span>
            <span>Ref: {f.referenceDate}</span>
          </div>
        </>
      )}
    </div>
  );
}
