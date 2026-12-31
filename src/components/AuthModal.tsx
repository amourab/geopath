'use client';

import React, { useEffect, useState } from 'react';
import { LogIn, ShieldCheck, UserPlus, X } from 'lucide-react';
import { IS_STATIC_EXPORT } from '@/lib/assetPath';
import { getLocalProfile, setLocalProfileName } from '@/lib/gameClient';

export interface ClientUser {
  id: string;
  username: string;
  email: string;
  role: 'player' | 'teacher' | 'admin';
  xp: number;
  level: number;
}

interface AuthModalProps {
  onClose: () => void;
  onAuthenticated: (user: ClientUser) => void;
}

export function AuthModal({ onClose, onAuthenticated }: AuthModalProps) {
  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'player' | 'teacher'>('player');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const submitAuth = async (payload: Record<string, unknown>) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Authentication failed');
        return;
      }
      onAuthenticated(data.user);
      onClose();
    } catch {
      setError('Network error while authenticating');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (IS_STATIC_EXPORT) {
      const handle = (username || email.split('@')[0] || 'Pathfinder').trim();
      setLocalProfileName(handle);
      const prof = getLocalProfile();
      onAuthenticated({
        id: 'local',
        username: prof.username,
        email: email || 'local@player',
        role: 'player',
        xp: prof.xp,
        level: prof.level,
      });
      onClose();
      return;
    }
    if (tab === 'login') {
      submitAuth({ action: 'login', email, password });
    } else {
      submitAuth({ action: 'register', email, username, password, role });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold">
            <ShieldCheck className="w-5 h-5 text-blue-400" />
            <span>GeoPath Account</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            title="Close popup (Esc)"
            aria-label="Close sign-in popup"
            className="p-1.5 rounded-lg bg-white/[0.06] hover:bg-white/15 text-slate-300 hover:text-white transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-2 rounded-xl bg-slate-800 p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setTab('login')}
              className={`py-2 rounded-lg transition-colors flex items-center justify-center gap-1.5 ${
                tab === 'login' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              <LogIn className="w-3.5 h-3.5" /> Sign In
            </button>
            <button
              type="button"
              onClick={() => setTab('register')}
              className={`py-2 rounded-lg transition-colors flex items-center justify-center gap-1.5 ${
                tab === 'register' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              <UserPlus className="w-3.5 h-3.5" /> Create Account
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3 text-xs">
            {tab === 'register' && (
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Username</label>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="e.g. AtlasExplorer"
                  className="w-full rounded-xl bg-slate-800 border border-slate-700 px-3 py-2 text-sm text-white"
                />
              </div>
            )}

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                {tab === 'login' ? 'Email or Username' : 'Email'}
              </label>
              <input
                type={tab === 'login' ? 'text' : 'email'}
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="explorer@geopath.app"
                className="w-full rounded-xl bg-slate-800 border border-slate-700 px-3 py-2 text-sm text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Password</label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl bg-slate-800 border border-slate-700 px-3 py-2 text-sm text-white"
              />
            </div>

            {tab === 'register' && (
              <div className="hidden" />
            )}

            {error && (
              <div className="rounded-xl bg-red-500/15 border border-red-500/40 px-3 py-2 text-red-200">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold text-sm"
            >
              {loading ? 'Please wait…' : tab === 'login' ? 'Sign In' : 'Create Account'}
            </button>
          </form>

          <div className="pt-3 border-t border-slate-800 text-center">
            <button
              type="button"
              onClick={onClose}
              className="w-full py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold transition-colors"
            >
              Continue as Guest
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
