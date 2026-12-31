'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Award,
  Brain,
  CheckCircle2,
  Clock,
  Compass,
  GraduationCap,
  RefreshCw,
  Target,
  Trophy,
} from 'lucide-react';
import { PersonalWorldMasteryMap } from '@/components/PersonalWorldMasteryMap';
import { GeographyQuestion, RegionDataset } from '@/engine/types';
import { IS_STATIC_EXPORT } from '@/lib/assetPath';
import {
  buildLocalDashboardSnapshot,
  buildLocalLeaderboard,
  fetchDatasetsBundle,
  fetchTerritoryQuizClient,
  recordQuizResultClient,
} from '@/lib/gameClient';

interface DashboardData {
  isDemoPreview: boolean;
  profile: { id: string; username: string; role: string; xp: number; level: number };
  globalRank: number;
  totalPlayers: number;
  summary: {
    totalRuns: number;
    wins: number;
    regionsMasteredCount: number;
    regionsMastered: string[];
    subdivisionsVisited: number;
    quizAccuracy: number;
    avgCompletionTime: number;
  };
  worldMastery: Record<string, number>;
  misidentified: Array<{
    region_id: string;
    territory_id: string;
    regionName: string;
    territoryName: string;
    errors: number;
    quiz_wrong: number;
  }>;
  reviewQueue: Array<{
    region_id: string;
    territory_id: string;
    regionName: string;
    territoryName: string;
    next_review_at: number;
  }>;
  commonMistakes: Array<{ mistake_type: string; count: number }>;
  recentRuns: Array<{
    id: string;
    region_id: string;
    mode: string;
    difficulty: string;
    status: string;
    score: number;
    elapsed_seconds: number;
    errors: number;
    completed_count: number;
    total_count: number;
  }>;
  achievements: Array<{
    id: string;
    name: string;
    description: string;
    unlockedAt: number | null;
  }>;
}

interface LeaderboardEntry {
  id: string;
  player_name: string;
  region_id: string;
  mode: string;
  difficulty: string;
  score: number;
  normalized_score: number;
  elapsed_seconds: number;
  errors: number;
}

export default function DashboardPage() {
  const [datasets, setDatasets] = useState<Record<string, RegionDataset>>({});
  const [data, setData] = useState<DashboardData | null>(null);
  const [lbScope, setLbScope] = useState<'global' | 'nigeria' | 'daily'>('global');
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [tournaments, setTournaments] = useState<
    Array<{ id: string; title: string; region_id: string; mode: string; difficulty: string; ends_at: number }>
  >([]);

  // Spaced-repetition quick practice quiz
  const [practiceQ, setPracticeQ] = useState<GeographyQuestion | null>(null);
  const [practiceAnswer, setPracticeAnswer] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const bundle = await fetchDatasetsBundle().catch(() => null);
      if (bundle) setDatasets(bundle.datasets);

      if (!IS_STATIC_EXPORT) {
        try {
          const res = await fetch('/api/dashboard');
          if (res.ok) {
            setData(await res.json());
            return;
          }
        } catch {
          // Fallback to local snapshot
        }
      }
      if (bundle) {
        setData(buildLocalDashboardSnapshot(bundle.datasets) as unknown as DashboardData);
      }
    })();
  }, []);

  useEffect(() => {
    (async () => {
      if (!IS_STATIC_EXPORT) {
        const url =
          lbScope === 'daily'
            ? '/api/leaderboard?scope=daily'
            : lbScope === 'nigeria'
              ? '/api/leaderboard?regionId=nigeria-adm1'
              : '/api/leaderboard?scope=global';
        try {
          const res = await fetch(url);
          if (res.ok) {
            const d = await res.json();
            setLeaderboard(d.entries || []);
            setTournaments(d.tournaments || []);
            return;
          }
        } catch {
          // Fallback
        }
      }
      const local = buildLocalLeaderboard(lbScope);
      setLeaderboard(local.entries as unknown as LeaderboardEntry[]);
      setTournaments(local.tournaments);
    })();
  }, [lbScope]);

  const loadSpacedRepQuestion = async (regionId = 'nigeria-adm1', territoryId?: string) => {
    setPracticeAnswer(null);
    const ds = datasets[regionId];
    if (ds) {
      const tid =
        territoryId ||
        ds.territories[Math.floor(Math.random() * ds.territories.length)].id;
      const q = await fetchTerritoryQuizClient(ds, tid);
      setPracticeQ(q);
      return;
    }
    if (!IS_STATIC_EXPORT) {
      const params = new URLSearchParams({ regionId });
      if (territoryId) params.set('territoryId', territoryId);
      const res = await fetch(`/api/quiz?${params.toString()}`);
      const d = await res.json();
      setPracticeQ(d.question || null);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-950/90 sticky top-0 z-20 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="p-2 rounded-xl bg-slate-900 border border-slate-800 hover:bg-slate-800 text-slate-300"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div>
              <h1 className="text-lg font-black tracking-tight flex items-center gap-2">
                <Trophy className="w-5 h-5 text-amber-400" /> Educational Mastery & Leaderboards
              </h1>
              <p className="text-xs text-slate-400">
                {data?.isDemoPreview
                  ? 'Showing sample Pathfinder telemetry · Sign in on the Play screen to save your personal history'
                  : `Signed in as ${data?.profile?.username ?? 'Explorer'} · Level ${data?.profile?.level ?? 1} (${data?.profile?.xp ?? 0} XP)`}
              </p>
            </div>
          </div>
          <div className="flex gap-2 text-xs">
            <Link
              href="/"
              className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold"
            >
              Back to Map
            </Link>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 py-6 space-y-6">
        {/* Top KPI Row */}
        {data && (
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            {[
              { label: 'Regions Mastered', value: data.summary.regionsMasteredCount, icon: Compass, color: 'text-emerald-400' },
              { label: 'Subdivisions Explored', value: data.summary.subdivisionsVisited, icon: Target, color: 'text-blue-400' },
              { label: 'Quiz Accuracy', value: `${data.summary.quizAccuracy}%`, icon: GraduationCap, color: 'text-teal-400' },
              { label: 'Avg Completion', value: `${data.summary.avgCompletionTime}s`, icon: Clock, color: 'text-amber-400' },
              { label: 'Global Rank', value: `#${data.globalRank} / ${data.totalPlayers}`, icon: Trophy, color: 'text-purple-400' },
            ].map((card) => (
              <div
                key={card.label}
                className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"
              >
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>{card.label}</span>
                  <card.icon className={`w-4 h-4 ${card.color}`} />
                </div>
                <div className={`text-2xl font-black font-mono mt-1 ${card.color}`}>
                  {card.value}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Personal World Mastery Map */}
        {data && <PersonalWorldMasteryMap worldMastery={data.worldMastery} />}

        {/* Two-Column Analytics & Spaced Repetition */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Spaced-Repetition Drill & Weak Territories */}
          <div className="lg:col-span-5 space-y-4">
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-bold text-sm">
                  <Brain className="w-4 h-4 text-teal-400" /> Spaced-Repetition Trainer
                </div>
                <button
                  type="button"
                  onClick={() => loadSpacedRepQuestion('nigeria-adm1')}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold"
                >
                  <RefreshCw className="w-3 h-3" /> Practice Drill
                </button>
              </div>
              <p className="text-xs text-slate-400">
                Prioritizes territories and geographical facts you previously missed using SM-2 scheduling.
              </p>

              {practiceQ && (
                <div className="rounded-xl border border-slate-700 bg-slate-950/70 p-3.5 space-y-2.5 text-xs">
                  <div className="font-semibold text-sm text-white">{practiceQ.prompt}</div>
                  <div className="grid grid-cols-2 gap-2">
                    {practiceQ.options.map((opt) => {
                      const chosen = practiceAnswer === opt;
                      const right = opt === practiceQ.correctAnswer;
                      return (
                        <button
                          key={opt}
                          type="button"
                          disabled={practiceAnswer !== null}
                          onClick={() => {
                            setPracticeAnswer(opt);
                            recordQuizResultClient(practiceQ.regionId, practiceQ.territoryId, right);
                          }}
                          className={`rounded-lg border px-2.5 py-2 text-left font-medium transition-colors ${
                            practiceAnswer === null
                              ? 'border-slate-700 bg-slate-800 hover:border-blue-500'
                              : right
                                ? 'border-emerald-500 bg-emerald-500/20 text-emerald-200'
                                : chosen
                                  ? 'border-red-500 bg-red-500/20 text-red-200'
                                  : 'border-slate-800 text-slate-500'
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                  {practiceAnswer && (
                    <p className="text-[11px] text-slate-300 pt-1">{practiceQ.explanation}</p>
                  )}
                </div>
              )}

              {data && data.misidentified.length > 0 && (
                <div className="space-y-1.5 pt-2 border-t border-slate-800">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-400">
                    Most Frequently Misidentified Territories
                  </div>
                  {data.misidentified.map((m) => (
                    <div
                      key={`${m.region_id}-${m.territory_id}`}
                      className="flex items-center justify-between rounded-lg bg-slate-800/50 px-2.5 py-1.5 text-xs"
                    >
                      <span>
                        <strong>{m.territoryName}</strong> ({m.regionName})
                      </span>
                      <button
                        type="button"
                        onClick={() => loadSpacedRepQuestion(m.region_id, m.territory_id)}
                        className="text-teal-400 hover:underline font-semibold"
                      >
                        Drill ({m.errors + m.quiz_wrong} misses)
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Common Strategic Mistakes */}
            {data && (
              <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-2.5">
                <h3 className="font-bold text-sm">Common Strategic Mistakes</h3>
                {data.commonMistakes.length === 0 ? (
                  <p className="text-xs text-slate-400">No strategic mistakes logged yet — clean pathfinding!</p>
                ) : (
                  <div className="space-y-1.5 text-xs">
                    {data.commonMistakes.map((cm) => (
                      <div
                        key={cm.mistake_type}
                        className="flex items-center justify-between rounded-lg bg-slate-800/50 px-3 py-2"
                      >
                        <span className="capitalize">{cm.mistake_type.replace('_', ' ')}</span>
                        <span className="font-mono font-bold text-orange-400">{cm.count}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Leaderboards & Tournaments */}
          <div className="lg:col-span-7 space-y-4">
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-bold text-sm flex items-center gap-2">
                  <Trophy className="w-4 h-4 text-amber-400" /> Verified Leaderboards
                </h3>
                <div className="flex rounded-xl bg-slate-800 p-1 text-xs font-semibold">
                  {(
                    [
                      ['global', 'Global (Normalized)'],
                      ['nigeria', 'Nigeria 37'],
                      ['daily', 'Daily Challenge'],
                    ] as const
                  ).map(([id, lbl]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setLbScope(id)}
                      className={`px-2.5 py-1 rounded-lg ${
                        lbScope === id ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="text-[10px] uppercase text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="py-2 pr-2">#</th>
                      <th className="py-2 pr-2">Player</th>
                      <th className="py-2 pr-2">Region</th>
                      <th className="py-2 pr-2">Difficulty</th>
                      <th className="py-2 pr-2 text-right">Score</th>
                      <th className="py-2 pr-2 text-right">Time</th>
                      <th className="py-2 text-right">Err</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {leaderboard.map((row, i) => (
                      <tr key={row.id} className="hover:bg-slate-800/30">
                        <td className="py-2 pr-2 font-mono font-bold text-amber-400">#{i + 1}</td>
                        <td className="py-2 pr-2 font-semibold">{row.player_name}</td>
                        <td className="py-2 pr-2 text-slate-400">{row.region_id}</td>
                        <td className="py-2 pr-2 capitalize text-blue-300">{row.difficulty}</td>
                        <td className="py-2 pr-2 text-right font-mono font-bold">
                          {row.score.toLocaleString()}
                        </td>
                        <td className="py-2 pr-2 text-right font-mono">{row.elapsed_seconds}s</td>
                        <td className="py-2 text-right font-mono">{row.errors}</td>
                      </tr>
                    ))}
                    {leaderboard.length === 0 && (
                      <tr>
                        <td colSpan={7} className="py-6 text-center text-slate-500">
                          No verified completions yet in this category — be the first!
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Active Weekly & Monthly Tournaments */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-2.5">
              <h3 className="font-bold text-sm">Active Tournaments</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                {tournaments.map((t) => (
                  <div
                    key={t.id}
                    className="rounded-xl border border-slate-800 bg-slate-800/40 p-3 flex flex-col justify-between gap-2"
                  >
                    <div>
                      <div className="font-bold text-slate-100">{t.title}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5 capitalize">
                        {t.region_id} · {t.mode.replace('_', ' ')} · {t.difficulty}
                      </div>
                    </div>
                    <Link
                      href={`/?region=${encodeURIComponent(t.region_id)}&mode=${encodeURIComponent(t.mode)}&difficulty=${encodeURIComponent(t.difficulty)}`}
                      className="inline-flex items-center justify-center py-1.5 rounded-lg bg-blue-600/20 hover:bg-blue-600/35 border border-blue-500/40 text-blue-300 font-semibold"
                    >
                      Enter Tournament
                    </Link>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Achievements Gallery */}
        {data && (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
            <h3 className="font-bold text-sm flex items-center gap-2">
              <Award className="w-4 h-4 text-amber-400" /> Achievements & Milestones
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
              {data.achievements.map((a) => (
                <div
                  key={a.id}
                  className={`rounded-xl border p-3 text-xs ${
                    a.unlockedAt
                      ? 'border-amber-500/40 bg-amber-500/10 text-amber-100'
                      : 'border-slate-800 bg-slate-900/50 text-slate-500'
                  }`}
                >
                  <div className="flex items-center justify-between font-bold">
                    <span>{a.name}</span>
                    {a.unlockedAt && <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0" />}
                  </div>
                  <p className="text-[11px] mt-1 opacity-80">{a.description}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
