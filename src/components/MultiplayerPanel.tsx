'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, Play, Radio, Share2, Users, Wifi, WifiOff } from 'lucide-react';
import { DifficultyLevel, GameSessionState, RegionDataset } from '@/engine/types';
import { IS_STATIC_EXPORT } from '@/lib/assetPath';

export interface PublicMpRoom {
  code: string;
  hostPlayerId: string;
  regionId: string;
  difficulty: DifficultyLevel;
  status: 'lobby' | 'racing' | 'finished';
  players: Array<{
    playerId: string;
    username: string;
    ready: boolean;
    connected: boolean;
    visitedCount: number;
    totalCount: number;
    score: number;
    errors: number;
    status: string;
  }>;
}

interface MultiplayerPanelProps {
  regionId: string;
  difficulty: DifficultyLevel;
  username: string;
  datasets: Record<string, RegionDataset>;
  room: PublicMpRoom | null;
  playerId: string | null;
  wsConnected: boolean;
  onCreateRoom: (username: string) => void;
  onJoinRoom: (code: string, username: string) => void;
  onStartRace: () => void;
  onLeaveRoom: () => void;
  darkMode: boolean;
}

export function MultiplayerPanel({
  regionId,
  difficulty,
  username,
  datasets,
  room,
  playerId,
  wsConnected,
  onCreateRoom,
  onJoinRoom,
  onStartRace,
  onLeaveRoom,
  darkMode,
}: MultiplayerPanelProps) {
  const [nameInput, setNameInput] = useState(username || 'Pathfinder');
  const [codeInput, setCodeInput] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (username) setNameInput(username);
  }, [username]);

  const handleCopyAsyncRace = () => {
    const seed = `race-${regionId}-${Date.now().toString(36)}`;
    const url = `${window.location.origin}${window.location.pathname}?region=${encodeURIComponent(regionId)}&mode=fixed_destination&difficulty=${encodeURIComponent(difficulty)}&seed=${encodeURIComponent(seed)}`;
    navigator.clipboard?.writeText(url).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  if (IS_STATIC_EXPORT) {
    return (
      <div
        className={`rounded-2xl border p-4 space-y-3 text-xs ${
          darkMode
            ? 'bg-slate-900/90 border-sky-500/30 text-slate-100'
            : 'bg-white border-sky-200 text-slate-900 shadow-sm'
        }`}
      >
        <div className="flex items-center gap-2 font-bold text-sm">
          <Radio className="w-4 h-4 text-sky-400" />
          <span>Head-to-Head Challenge</span>
        </div>
        <p className="text-[11px] opacity-80 leading-relaxed">
          Generate a verified identical map seed for <strong>{datasets[regionId]?.name}</strong> ({difficulty}) and send it to a friend to race scores and times!
        </p>
        <button
          type="button"
          onClick={handleCopyAsyncRace}
          className="w-full py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-bold flex items-center justify-center gap-1.5"
        >
          {copied ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
          {copied ? 'Challenge Link Copied!' : 'Copy Identical-Map Race Link'}
        </button>
        <p className="text-[10px] opacity-60">
          Real-time WebSocket rooms are also available when self-hosted with the Node server (`npm run dev` / Docker).
        </p>
      </div>
    );
  }

  const handleCopyInvite = () => {
    if (!room) return;
    const url = `${window.location.origin}/?mode=multiplayer&room=${room.code}`;
    navigator.clipboard?.writeText(url).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div
      className={`rounded-2xl border p-4 space-y-3 text-xs ${
        darkMode
          ? 'bg-slate-900/90 border-cyan-500/30 text-slate-100'
          : 'bg-white border-cyan-200 text-slate-900 shadow-sm'
      }`}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 font-bold text-sm">
          <Radio className="w-4 h-4 text-cyan-400" />
          <span>Multiplayer Race</span>
        </div>
        <span
          className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full ${
            wsConnected
              ? 'bg-emerald-500/15 text-emerald-400'
              : 'bg-amber-500/15 text-amber-400'
          }`}
        >
          {wsConnected ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
          {wsConnected ? 'Live WS' : 'Connecting…'}
        </span>
      </div>

      {!room ? (
        <div className="space-y-3">
          <div>
            <label className="block text-[10px] uppercase opacity-65 mb-1">Display Name</label>
            <input
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="Your racer handle"
              className={`w-full rounded-xl border px-3 py-2 text-xs ${
                darkMode ? 'bg-slate-800 border-slate-700' : 'bg-slate-50 border-slate-300'
              }`}
            />
          </div>

          <button
            type="button"
            onClick={() => onCreateRoom(nameInput.trim() || 'Explorer')}
            className="w-full py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold flex items-center justify-center gap-1.5"
          >
            <Users className="w-3.5 h-3.5" /> Create Private Room ({datasets[regionId]?.name})
          </button>

          <div className="flex gap-1.5">
            <input
              type="text"
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
              maxLength={6}
              placeholder="6-CHAR CODE"
              className={`flex-1 rounded-xl border px-3 py-2 font-mono uppercase tracking-widest text-xs ${
                darkMode ? 'bg-slate-800 border-slate-700' : 'bg-slate-50 border-slate-300'
              }`}
            />
            <button
              type="button"
              disabled={codeInput.trim().length < 4}
              onClick={() => onJoinRoom(codeInput.trim(), nameInput.trim() || 'Challenger')}
              className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white font-bold"
            >
              Join
            </button>
          </div>
          <p className="text-[10px] opacity-65">
            Every racer receives the exact same verified solvable map, start, and endpoints. Moves are validated server-side in real time.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between rounded-xl bg-slate-800/70 px-3 py-2 border border-slate-700">
            <div>
              <div className="text-[10px] uppercase opacity-65">Room Code</div>
              <div className="font-mono text-base font-black tracking-widest text-cyan-400">
                {room.code}
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopyInvite}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-[11px] font-semibold text-white"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied!' : 'Invite Link'}
            </button>
          </div>

          <div className="text-[11px] opacity-80">
            <strong>{datasets[room.regionId]?.name ?? room.regionId}</strong> · {room.difficulty} ·{' '}
            <span className="uppercase font-bold text-cyan-400">{room.status}</span>
          </div>

          {/* Live Racer Progress List */}
          <div className="space-y-2">
            {room.players.map((p, idx) => {
              const pct = Math.round((p.visitedCount / Math.max(1, p.totalCount)) * 100);
              return (
                <div
                  key={p.playerId}
                  className={`rounded-xl border p-2.5 ${
                    p.playerId === playerId
                      ? 'border-blue-500/60 bg-blue-500/10'
                      : 'border-slate-800 bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center justify-between font-semibold">
                    <span>
                      #{idx + 1} {p.username} {p.playerId === playerId ? '(You)' : ''}
                    </span>
                    <span className="font-mono text-blue-300">{p.score} pts</span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-700 overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 ${
                        p.status === 'won'
                          ? 'bg-emerald-500'
                          : p.status === 'lost'
                            ? 'bg-red-500'
                            : 'bg-cyan-400'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="mt-1 flex justify-between text-[10px] opacity-70">
                    <span>
                      {p.visitedCount}/{p.totalCount} territories ({pct}%)
                    </span>
                    <span>
                      {p.errors} err · {p.status}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex gap-2">
            {room.status === 'lobby' && room.hostPlayerId === playerId && (
              <button
                type="button"
                onClick={onStartRace}
                className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center justify-center gap-1.5"
              >
                <Play className="w-3.5 h-3.5" /> Start Race Now
              </button>
            )}
            <button
              type="button"
              onClick={onLeaveRoom}
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold"
            >
              Leave
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
