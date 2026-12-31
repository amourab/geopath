'use client';

import React, { useState } from 'react';
import { Brain, CheckCircle2, HelpCircle, Sparkles, XCircle } from 'lucide-react';
import { ImpossibleChallengePreset, ImpossibleProofCategory } from '@/engine/types';
import { IS_STATIC_EXPORT } from '@/lib/assetPath';

interface ImpossibleChallengePanelProps {
  presets: ImpossibleChallengePreset[];
  activePreset: ImpossibleChallengePreset | null;
  onSelectPreset: (preset: ImpossibleChallengePreset) => void;
  onHighlightProblematic: (ids: string[]) => void;
  sessionId: string;
  darkMode: boolean;
}

const PROOF_CHOICES: Array<{ id: ImpossibleProofCategory; label: string; desc: string }> = [
  {
    id: 'disconnected',
    label: 'Disconnected Components (Islands / Exclaves)',
    desc: 'One or more territories have zero allowed borders connecting them to the main region.',
  },
  {
    id: 'too_many_leaves',
    label: 'Too Many Degree-1 Dead Ends (> 2 Leaves)',
    desc: '3 or more territories have only 1 neighbor; a no-return path has only 2 endpoints (start & end).',
  },
  {
    id: 'fixed_end_mismatch',
    label: 'Fixed Endpoint Conflict with Degree-1 Territory',
    desc: 'A single-entrance territory must be an endpoint, conflicting with the assigned start/finish.',
  },
  {
    id: 'articulation_bottleneck',
    label: 'Cut-Vertex (Articulation Point) Bottleneck',
    desc: 'Removing one central territory splits the map into 3+ disconnected branches.',
  },
  {
    id: 'bipartite_parity',
    label: 'Bipartite Parity Imbalance',
    desc: 'Alternating border groups differ in count by more than 1.',
  },
];

export function ImpossibleChallengePanel({
  presets,
  activePreset,
  onSelectPreset,
  onHighlightProblematic,
  sessionId,
  darkMode,
}: ImpossibleChallengePanelProps) {
  const [selectedChoice, setSelectedChoice] = useState<ImpossibleProofCategory | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [result, setResult] = useState<{
    correct: boolean;
    explanation: string;
    correctCategory: string;
  } | null>(null);

  const handleVerify = async () => {
    if (!activePreset || !selectedChoice) return;
    if (!IS_STATIC_EXPORT) {
      try {
        const res = await fetch(`/api/sessions/${sessionId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'impossible_answer',
            presetId: activePreset.id,
            selectedCategory: selectedChoice,
          }),
        });
        if (res.ok) {
          const data = await res.json();
          setResult({
            correct: data.correct,
            explanation: data.explanation,
            correctCategory: data.correctCategory,
          });
          onHighlightProblematic(data.problematicTerritoryIds || activePreset.problematicTerritoryIds);
          return;
        }
      } catch {
        // Fallback locally
      }
    }
    const correct = activePreset.correctCategory === selectedChoice;
    setResult({
      correct,
      explanation: activePreset.explanation,
      correctCategory: activePreset.correctCategory,
    });
    onHighlightProblematic(activePreset.problematicTerritoryIds);
  };

  return (
    <div
      className={`rounded-2xl border p-4 space-y-3 ${
        darkMode
          ? 'bg-slate-900/90 border-rose-500/30 text-slate-100'
          : 'bg-white border-rose-200 text-slate-900 shadow-sm'
      }`}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Brain className="w-4 h-4 text-rose-400" />
          <h3 className="font-bold text-sm">Impossible Map Proof Lab</h3>
        </div>
        <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-400">
          Provably Unsolvable
        </span>
      </div>

      {/* Preset Selector */}
      <div className="space-y-1.5">
        <label className="text-[11px] font-semibold opacity-70">Select Challenge Case:</label>
        <div className="grid grid-cols-1 gap-1.5">
          {presets.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                setSelectedChoice(null);
                setResult(null);
                setShowHint(false);
                onHighlightProblematic([]);
                onSelectPreset(p);
              }}
              className={`text-left rounded-xl border px-3 py-2 text-xs transition-all ${
                activePreset?.id === p.id
                  ? 'border-rose-500 bg-rose-500/15 font-semibold'
                  : darkMode
                    ? 'border-slate-800 bg-slate-800/50 hover:border-slate-600'
                    : 'border-slate-200 bg-slate-50 hover:border-slate-300'
              }`}
            >
              <div>{p.title}</div>
              <div className="text-[10px] opacity-70">{p.subtitle}</div>
            </button>
          ))}
        </div>
      </div>

      {activePreset && (
        <div className="space-y-2.5 pt-2 border-t border-slate-800">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold">Why is NO Hamiltonian path possible here?</span>
            <button
              type="button"
              onClick={() => setShowHint((h) => !h)}
              className="inline-flex items-center gap-1 text-[11px] text-amber-400 hover:underline"
            >
              <HelpCircle className="w-3.5 h-3.5" /> Hint
            </button>
          </div>

          {showHint && (
            <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 p-2 text-xs text-amber-300">
              {activePreset.hint}
            </div>
          )}

          <div className="space-y-1.5">
            {PROOF_CHOICES.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedChoice(c.id)}
                className={`w-full text-left rounded-xl border p-2.5 text-xs transition-all ${
                  selectedChoice === c.id
                    ? 'border-blue-500 bg-blue-500/15'
                    : darkMode
                      ? 'border-slate-800 bg-slate-800/40 hover:border-slate-700'
                      : 'border-slate-200 bg-slate-50 hover:border-slate-300'
                }`}
              >
                <div className="font-semibold">{c.label}</div>
                <div className="text-[10px] opacity-70 mt-0.5">{c.desc}</div>
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={!selectedChoice}
            onClick={handleVerify}
            className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white text-xs font-bold flex items-center justify-center gap-1.5"
          >
            <Sparkles className="w-3.5 h-3.5" /> Submit Mathematical Proof
          </button>

          {result && (
            <div
              className={`rounded-xl p-3 text-xs border space-y-1 ${
                result.correct
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                  : 'bg-amber-500/15 border-amber-500/40 text-amber-200'
              }`}
            >
              <div className="flex items-center gap-1.5 font-bold">
                {result.correct ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" /> Proof Verified! (+180 XP)
                  </>
                ) : (
                  <>
                    <XCircle className="w-4 h-4 text-amber-400" /> Not quite — Key territories highlighted in red!
                  </>
                )}
              </div>
              <p className="leading-relaxed opacity-95">{result.explanation}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
