'use client';

import React, { useEffect, useState } from 'react';
import type { Feature } from 'geojson';
import { CheckCircle2, GraduationCap, X, XCircle } from 'lucide-react';
import { GeographyQuestion } from '@/engine/types';
import { recordQuizResultClient } from '@/lib/gameClient';
import { TerritoryOutlineSvg } from './TerritoryOutlineSvg';

interface QuizModalProps {
  question: GeographyQuestion;
  outlineFeature: Feature | null;
  targetName: string;
  onResolve: (passed: boolean) => void;
  onCancel: () => void;
}

export function QuizModal({
  question,
  outlineFeature,
  targetName,
  onResolve,
  onCancel,
}: QuizModalProps) {
  const [selected, setSelected] = useState<string | null>(null);
  const answered = selected !== null;
  const isCorrect = selected === question.correctAnswer;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  const handleChoose = (opt: string) => {
    if (answered) return;
    setSelected(opt);
    recordQuizResultClient(question.regionId, question.territoryId, opt === question.correctAnswer);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 bg-gradient-to-r from-blue-600/25 to-teal-600/25 border-b border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <GraduationCap className="w-5 h-5 text-amber-400" />
            <div>
              <h3 className="font-bold text-sm">Geography Gate · Unlock {targetName}</h3>
              <p className="text-[11px] text-slate-400">
                Answer correctly (+50 pts) to cross the border
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full bg-slate-800 text-blue-300 border border-slate-700">
              {question.type.replace('_', ' ')}
            </span>
            <button
              type="button"
              onClick={onCancel}
              title="Close popup (Esc)"
              aria-label="Close quiz popup"
              className="p-1.5 rounded-lg bg-white/[0.06] hover:bg-white/15 text-slate-300 hover:text-white transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-4">
          <p className="font-semibold text-base leading-snug">{question.prompt}</p>

          {question.type === 'outline_id' && (
            <div className="flex justify-center">
              <TerritoryOutlineSvg feature={outlineFeature} />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {question.options.map((opt) => {
              const isChosen = selected === opt;
              const isRight = opt === question.correctAnswer;
              let cls =
                'border-slate-700 bg-slate-800/70 hover:bg-slate-800 hover:border-blue-500/60 text-slate-100';
              if (answered) {
                if (isRight) cls = 'border-emerald-500 bg-emerald-500/20 text-emerald-200';
                else if (isChosen) cls = 'border-red-500 bg-red-500/20 text-red-200';
                else cls = 'border-slate-800 bg-slate-900/50 text-slate-500';
              }
              return (
                <button
                  key={opt}
                  type="button"
                  disabled={answered}
                  onClick={() => handleChoose(opt)}
                  className={`rounded-xl border px-3.5 py-2.5 text-left text-sm font-medium transition-all flex items-center justify-between gap-2 ${cls}`}
                >
                  <span>{opt}</span>
                  {answered && isRight && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />}
                  {answered && isChosen && !isRight && <XCircle className="w-4 h-4 text-red-400 shrink-0" />}
                </button>
              );
            })}
          </div>

          {answered && (
            <div
              className={`rounded-xl p-3 text-xs border ${
                isCorrect
                  ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-200'
                  : 'bg-red-500/10 border-red-500/40 text-red-200'
              }`}
            >
              <div className="font-bold mb-1">
                {isCorrect ? 'Correct! Border unlocked (+50 pts)' : 'Incorrect! Added to your spaced-repetition queue.'}
              </div>
              <p className="opacity-90">{question.explanation}</p>
              <p className="opacity-60 mt-1 text-[10px]">Source: {question.source}</p>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            {!answered ? (
              <button
                type="button"
                onClick={onCancel}
                className="px-3.5 py-2 rounded-xl text-xs font-medium text-slate-400 hover:text-white hover:bg-slate-800"
              >
                Cancel Move
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onResolve(isCorrect)}
                className={`px-4 py-2 rounded-xl text-xs font-bold text-white transition-colors ${
                  isCorrect ? 'bg-emerald-600 hover:bg-emerald-500' : 'bg-blue-600 hover:bg-blue-500'
                }`}
              >
                {isCorrect ? `Enter ${targetName}` : 'Return to Map'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
