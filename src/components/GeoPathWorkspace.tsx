'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import type { FeatureCollection } from 'geojson';
import {
  Award,
  BookOpen,
  Compass,
  Flame,
  History,
  Lightbulb,
  LogOut,
  Moon,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Sun,
  Trophy,
  Undo2,
  User,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { assetPath, IS_STATIC_EXPORT } from '@/lib/assetPath';
import {
  createGameSessionClient,
  fetchDatasetsBundle,
  fetchTerritoryQuizClient,
  getLocalProfile,
  recordLocalRunOutcome,
  revealSolutionClient,
} from '@/lib/gameClient';
import {
  ConnectivityRules,
  DEFAULT_CONNECTIVITY_RULES,
  DIFFICULTY_PROFILES,
  DifficultyLevel,
  GameMode,
  GameSessionState,
  GeographyQuestion,
  ImpossibleChallengePreset,
  MoveErrorType,
  RegionDataset,
  TERRITORY_COLORS,
} from '@/engine/types';
import {
  applyMove,
  computeTerritoryStatuses,
  undoLastMove,
} from '@/engine/gameEngine';
import { buildActiveGraph } from '@/engine/graph';
import { computeHint } from '@/engine/solver';
import { EXPEDITION_STAGES, GAME_MODES } from '@/engine/modes';
import { soundEngine } from '@/lib/sound';
import {
  FloatingMovePop,
  GeoPathMap,
  LabelSizeScale,
  MapStyleView,
} from './GeoPathMap';
import { EducationalCard } from './EducationalCard';
import { QuizModal } from './QuizModal';
import { EndGameModal } from './EndGameModal';
import { ImpossibleChallengePanel } from './ImpossibleChallengePanel';
import { CustomBuilderPanel } from './CustomBuilderPanel';
import { MultiplayerPanel, PublicMpRoom } from './MultiplayerPanel';
import { AuthModal, ClientUser } from './AuthModal';

function formatClock(sec: number): string {
  const clamped = Math.max(0, Math.floor(sec));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function GeoPathWorkspace() {
  const [datasets, setDatasets] = useState<Record<string, RegionDataset>>({});
  const [impossiblePresets, setImpossiblePresets] = useState<ImpossibleChallengePreset[]>([]);
  const [dailyInfo, setDailyInfo] = useState<{ dateStr: string; regionId: string } | null>(null);
  const [loadingBoot, setLoadingBoot] = useState(true);

  // User & preferences
  const [user, setUser] = useState<ClientUser | null>(null);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [darkMode, setDarkMode] = useState(true);
  const [audioOn, setAudioOn] = useState(true);
  const [colorBlindMode, setColorBlindMode] = useState(false);
  const [mapView, setMapView] = useState<MapStyleView>('political');
  const [labelSize, setLabelSize] = useState<LabelSizeScale>('large');
  const [showSidePanel, setShowSidePanel] = useState(true);
  const [rightTab, setRightTab] = useState<'guide' | 'history'>('guide');

  // Selected puzzle settings
  const [regionId, setRegionId] = useState<string>('usa-adm1');
  const [mode, setMode] = useState<GameMode>('classic');
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('beginner');
  const [rules, setRules] = useState<ConnectivityRules>(DEFAULT_CONNECTIVITY_RULES);
  const [showBordersMenu, setShowBordersMenu] = useState(false);

  // GeoJSON cache per region
  const [geoCache, setGeoCache] = useState<Record<string, FeatureCollection>>({});

  // Active Game Session State
  const [session, setSession] = useState<GameSessionState | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [toast, setToast] = useState<{ kind: 'info' | 'success' | 'error'; text: string } | null>(null);

  // Momentum Combo Streak state
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const lastValidMoveAtRef = useRef<number>(0);
  const [floatingPop, setFloatingPop] = useState<FloatingMovePop | null>(null);
  const syncQueueRef = useRef<Promise<void>>(Promise.resolve());
  const popCounterRef = useRef(0);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Transient Visual States
  const [transientInvalid, setTransientInvalid] = useState<{ id: string; type: MoveErrorType } | null>(null);
  const [hintTerritoryId, setHintTerritoryId] = useState<string | null>(null);
  const [solutionPath, setSolutionPath] = useState<string[] | null>(null);
  const [showEndModal, setShowEndModal] = useState(false);
  const [newAchievements, setNewAchievements] = useState<string[]>([]);
  const [xpAwarded, setXpAwarded] = useState(0);
  const [replayStepLimit, setReplayStepLimit] = useState<number | null>(null);

  // Geography Master / Grandmaster Quiz Gate
  const [pendingQuiz, setPendingQuiz] = useState<{
    targetId: string;
    targetName: string;
    question: GeographyQuestion;
  } | null>(null);

  // Impossible Map Challenge state
  const [activeImpossible, setActiveImpossible] = useState<ImpossibleChallengePreset | null>(null);
  const [problematicIds, setProblematicIds] = useState<string[]>([]);

  // Custom Builder state
  const [customBuilding, setCustomBuilding] = useState(false);
  const [customSelectedIds, setCustomSelectedIds] = useState<string[]>([]);
  const [customStartId, setCustomStartId] = useState<string | null>(null);
  const [customEndId, setCustomEndId] = useState<string | null>(null);

  // Multiplayer WebSocket state
  const wsRef = useRef<WebSocket | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [mpRoom, setMpRoom] = useState<PublicMpRoom | null>(null);
  const [mpPlayerId, setMpPlayerId] = useState<string | null>(null);

  const mapSvgRef = useRef<SVGSVGElement | null>(null);

  const dataset = datasets[regionId] ?? null;
  const geoJson = geoCache[regionId] ?? null;

  useEffect(() => {
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator && !IS_STATIC_EXPORT) {
      navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  useEffect(() => {
    soundEngine.enabled = audioOn;
  }, [audioOn]);

  const showToast = useCallback(
    (kind: 'info' | 'success' | 'error', text: string, autoHideMs = 3200) => {
      setToast({ kind, text });
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (autoHideMs > 0) {
        toastTimerRef.current = setTimeout(() => setToast(null), autoHideMs);
      }
    },
    []
  );

  const triggerFloatingPop = useCallback(
    (territoryId: string, text: string, kind: FloatingMovePop['kind']) => {
      const id = ++popCounterRef.current;
      setFloatingPop({ id, territoryId, text, kind });
      setTimeout(() => {
        setFloatingPop((curr) => (curr?.id === id ? null : curr));
      }, 900);
    },
    []
  );

  const datasetsRef = useRef<Record<string, RegionDataset>>({});
  useEffect(() => {
    datasetsRef.current = datasets;
  }, [datasets]);

  const startNewSession = useCallback(
    async (
      opts: {
        regionId: string;
        mode: GameMode;
        difficulty: DifficultyLevel;
        rules?: ConnectivityRules;
        activeTerritoryIds?: string[];
        startId?: string | null;
        endId?: string | null;
        seed?: string;
        dailyDate?: string;
        expeditionStageId?: string;
        impossiblePresetId?: string;
      },
      dsMapOverride?: Record<string, RegionDataset>
    ) => {
      setSolutionPath(null);
      setHintTerritoryId(null);
      setShowEndModal(false);
      setReplayStepLimit(null);
      setIsPaused(false);
      setElapsedSeconds(0);
      setPendingQuiz(null);
      setNewAchievements([]);
      setXpAwarded(0);
      setToast(null);
      setStreak(0);
      setBestStreak(0);
      setFloatingPop(null);
      lastValidMoveAtRef.current = 0;

      try {
        const nextSession = await createGameSessionClient(
          dsMapOverride ?? datasetsRef.current,
          opts
        );
        setSession(nextSession);
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : 'Could not start session');
      }
    },
    [showToast]
  );

  // Boot: load datasets + preload USA & Nigeria GeoJSON immediately
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [dsData, authData] = await Promise.all([
          fetchDatasetsBundle(),
          IS_STATIC_EXPORT
            ? Promise.resolve({ user: null })
            : fetch('/api/auth')
                .then((r) => (r.ok ? r.json() : { user: null }))
                .catch(() => ({ user: null })),
        ]);
        if (!mounted) return;

        datasetsRef.current = dsData.datasets || {};
        setDatasets(dsData.datasets || {});
        setImpossiblePresets(dsData.impossiblePresets || []);
        setDailyInfo(dsData.daily || null);
        if (authData.user) {
          setUser(authData.user);
        } else if (IS_STATIC_EXPORT) {
          const lp = getLocalProfile();
          if (lp.username && lp.username !== 'Pathfinder') {
            setUser({ id: 'local', username: lp.username, email: '', role: 'player', xp: lp.xp, level: lp.level });
          }
        }

        for (const heroId of ['usa-adm1', 'nigeria-adm1']) {
          const heroDs = dsData.datasets?.[heroId];
          if (heroDs) {
            fetch(assetPath(heroDs.geoJsonPath))
              .then((r) => r.json())
              .then((fc: FeatureCollection) => {
                if (mounted) setGeoCache((prev) => ({ ...prev, [heroId]: fc }));
              })
              .catch(() => undefined);
          }
        }

        const sp = new URLSearchParams(window.location.search);
        const urlRegion = sp.get('region');
        const urlMode = sp.get('mode') as GameMode | null;
        const urlDiff = sp.get('difficulty') as DifficultyLevel | null;
        const urlStart = sp.get('start');
        const urlEnd = sp.get('end');
        const urlSeed = sp.get('seed');
        const urlIds = sp.get('ids')?.split(',').filter(Boolean);
        const urlRoom = sp.get('room');

        const initialRegion =
          urlRegion && dsData.datasets[urlRegion]
            ? urlRegion
            : urlMode === 'daily' && dsData.daily?.regionId
              ? dsData.daily.regionId
              : 'usa-adm1';
        const initialMode: GameMode = urlMode || 'classic';
        const initialDiff: DifficultyLevel = urlDiff || 'beginner';
        const initialRules: ConnectivityRules = {
          ...DEFAULT_CONNECTIVITY_RULES,
          allowCorner: sp.get('corner') === '1',
          allowFerry: sp.get('ferry') === '1' || initialRegion === 'oceania-adm0',
          roadOnly: sp.get('road') === '1' || initialMode === 'road_warrior',
        };

        setRegionId(initialRegion);
        setMode(initialMode);
        setDifficulty(initialDiff);
        setRules(initialRules);
        setCustomSelectedIds(
          urlIds && urlIds.length > 0
            ? urlIds
            : dsData.datasets[initialRegion]?.mainlandTerritoryIds ?? []
        );

        if (initialMode === 'impossible' && dsData.impossiblePresets?.length > 0) {
          const p0 = dsData.impossiblePresets[0];
          setActiveImpossible(p0);
          setRegionId(p0.regionId);
          setRules(p0.rules);
          await startNewSession(
            {
              regionId: p0.regionId,
              mode: 'impossible',
              difficulty: 'intermediate',
              rules: p0.rules,
              activeTerritoryIds: p0.territoryIds,
              startId: p0.startId,
              endId: p0.endId,
              impossiblePresetId: p0.id,
            },
            dsData.datasets
          );
        } else if (initialMode !== 'multiplayer') {
          await startNewSession(
            {
              regionId: initialRegion,
              mode: initialMode,
              difficulty: initialDiff,
              rules: initialRules,
              activeTerritoryIds: urlIds,
              startId: urlStart,
              endId: urlEnd,
              seed: urlSeed || undefined,
            },
            dsData.datasets
          );
        } else if (urlRoom) {
          sessionStorage.setItem('geopath_pending_room', urlRoom);
        }
      } finally {
        if (mounted) setLoadingBoot(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [startNewSession]);

  // Fetch GeoJSON when switching region
  useEffect(() => {
    const ds = datasets[regionId];
    if (!ds || geoCache[regionId]) return;
    fetch(assetPath(ds.geoJsonPath))
      .then((r) => r.json())
      .then((fc: FeatureCollection) => {
        setGeoCache((prev) => ({ ...prev, [regionId]: fc }));
      })
      .catch(() => showToast('error', `Could not load boundaries for ${ds.name}`));
  }, [datasets, regionId, geoCache, showToast]);

  // Live Timer (starts on first move)
  useEffect(() => {
    if (
      !session ||
      session.status !== 'playing' ||
      session.path.length === 0 ||
      isPaused ||
      mode === 'impossible' ||
      customBuilding
    ) {
      return;
    }
    const timer = setInterval(() => {
      setElapsedSeconds((prev) => {
        const next = prev + 1;
        if (session.config.timeLimitSeconds && next >= session.config.timeLimitSeconds) {
          setSession((s) =>
            s && s.status === 'playing'
              ? {
                  ...s,
                  status: 'lost',
                  elapsedSeconds: session.config.timeLimitSeconds!,
                  failureType: 'timeout',
                  failureReason: `Time expired (${session.config.timeLimitSeconds}s). Visited ${s.path.length}/${s.config.activeTerritoryIds.length}.`,
                }
              : s
          );
          setShowEndModal(true);
          soundEngine.playInvalid();
        }
        return next;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [session, isPaused, mode, customBuilding]);

  // Multiplayer WebSocket lifecycle (active when server backend is running)
  useEffect(() => {
    if (mode !== 'multiplayer' || IS_STATIC_EXPORT) {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
        setWsConnected(false);
      }
      return;
    }
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/api/ws`);
    wsRef.current = ws;

    ws.onopen = () => {
      setWsConnected(true);
      const pendingRoom = sessionStorage.getItem('geopath_pending_room');
      if (pendingRoom) {
        sessionStorage.removeItem('geopath_pending_room');
        ws.send(
          JSON.stringify({
            type: 'join_room',
            code: pendingRoom,
            username: user?.username || 'Challenger',
          })
        );
      }
    };
    ws.onclose = () => setWsConnected(false);
    ws.onmessage = (evt) => {
      const msg = JSON.parse(evt.data);
      if (msg.type === 'joined') {
        setMpPlayerId(msg.playerId);
        setMpRoom(msg.room);
        setRegionId(msg.room.regionId);
        setDifficulty(msg.room.difficulty);
        if (msg.yourSession) setSession(msg.yourSession);
        showToast('success', `Joined room ${msg.room.code}`);
      } else if (msg.type === 'room_update') {
        setMpRoom(msg.room);
      } else if (msg.type === 'race_started') {
        setMpRoom(msg.room);
        setRegionId(msg.room.regionId);
        setSession(msg.yourSession);
        setElapsedSeconds(0);
        setStreak(0);
        setShowEndModal(false);
        soundEngine.playHint();
        showToast('success', 'Race live — go!');
      } else if (msg.type === 'move_result') {
        setSession(msg.yourSession);
        if (msg.outcome.accepted) {
          soundEngine.playValidMove(msg.yourSession.path.length, 2);
          if (msg.outcome.won) {
            soundEngine.playVictory();
            setShowEndModal(true);
          } else if (msg.outcome.lost) {
            soundEngine.playInvalid();
            setShowEndModal(true);
          }
        } else {
          soundEngine.playInvalid();
          setTransientInvalid({ id: msg.outcome.state.lastInvalidId, type: msg.outcome.errorType });
          setTimeout(() => setTransientInvalid(null), 1000);
          showToast('error', msg.outcome.message);
        }
      } else if (msg.type === 'error') {
        showToast('error', msg.message);
      }
    };

    return () => {
      ws.close();
    };
  }, [mode, user?.username, showToast]);

  // 0ms Optimistic Move Execution — zero dead-end interruptions so players play & lose naturally!
  const commitMove = useCallback(
    (targetId: string, quizPassed?: boolean) => {
      if (!session || !dataset) return;
      setHintTerritoryId(null);

      if (mode === 'multiplayer' && mpRoom && wsRef.current?.readyState === 1) {
        wsRef.current.send(JSON.stringify({ type: 'move', targetId }));
        return;
      }

      const now = Date.now();
      let working = session;
      if (quizPassed !== undefined) {
        working = {
          ...session,
          quizAttempted: session.quizAttempted + 1,
          quizCorrect: session.quizCorrect + (quizPassed ? 1 : 0),
        };
      }

      const outcome = applyMove(working, dataset, targetId, elapsedSeconds, now);
      const nextState = outcome.state;
      setSession(nextState);

      if (outcome.accepted) {
        const withinStreakWindow =
          lastValidMoveAtRef.current > 0 && now - lastValidMoveAtRef.current <= 4200;
        const nextStreak = withinStreakWindow ? streak + 1 : 1;
        lastValidMoveAtRef.current = now;
        setStreak(nextStreak);
        setBestStreak((b) => Math.max(b, nextStreak));

        if (outcome.won) {
          soundEngine.playVictory();
          triggerFloatingPop(targetId, 'COMPLETE!', 'streak');
          const localRes = recordLocalRunOutcome(nextState);
          if (IS_STATIC_EXPORT) {
            setNewAchievements(localRes.newAchievements);
            setXpAwarded(localRes.xpAwarded);
          }
          setShowEndModal(true);
        } else if (outcome.lost) {
          soundEngine.playInvalid();
          triggerFloatingPop(targetId, 'TRAPPED', 'error');
          recordLocalRunOutcome(nextState);
          setShowEndModal(true);
        } else {
          soundEngine.playValidMove(nextState.path.length, nextStreak);
          const ptsDelta = Math.round(100 * DIFFICULTY_PROFILES[session.config.difficulty].multiplier);
          triggerFloatingPop(
            targetId,
            nextStreak >= 3 ? `+${ptsDelta} ×${nextStreak}` : `+${ptsDelta}`,
            nextStreak >= 3 ? 'streak' : 'points'
          );
          if (outcome.highwayCode && mode === 'road_warrior') {
            showToast('info', `${outcome.highwayCode}`, 2000);
          } else {
            setToast(null);
          }
        }
      } else {
        setStreak(0);
        soundEngine.playInvalid();
        setTransientInvalid({
          id: targetId,
          type: (outcome.errorType as MoveErrorType) || 'non_neighbor',
        });
        triggerFloatingPop(
          targetId,
          outcome.errorType === 'revisited' ? 'VISITED' : 'INVALID',
          'error'
        );
        setTimeout(() => setTransientInvalid(null), 950);
        showToast('error', outcome.message, 2600);
        if (outcome.lost) {
          setShowEndModal(true);
        }
      }

      // Sequential authoritative server sync (skipped on static GitHub Pages)
      if (IS_STATIC_EXPORT) return;
      const sid = session.sessionId;
      const snapElapsed = elapsedSeconds;
      syncQueueRef.current = syncQueueRef.current.then(async () => {
        try {
          const res = await fetch(`/api/sessions/${sid}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'move',
              targetId,
              elapsedSeconds: snapElapsed,
              quizPassed,
            }),
          });
          if (!res.ok) return;
          const serverData = await res.json();
          if (serverData.won) {
            setNewAchievements(serverData.newAchievements || []);
            setXpAwarded(serverData.xpAwarded || 0);
            if (serverData.state) setSession(serverData.state);
          }
        } catch {
          // Works smoothly offline as PWA
        }
      });
    },
    [session, dataset, mode, mpRoom, elapsedSeconds, streak, showToast, triggerFloatingPop]
  );

  // Clean direct territory click (no blocking dead-end warning popups!)
  const handleTerritoryClick = useCallback(
    async (targetId: string) => {
      if (!dataset) return;

      if (mode === 'custom' && customBuilding) {
        setCustomSelectedIds((prev) =>
          prev.includes(targetId) ? prev.filter((x) => x !== targetId) : [...prev, targetId]
        );
        return;
      }

      if (mode === 'impossible') {
        const t = dataset.territories.find((x) => x.id === targetId);
        if (t) {
          const g = buildActiveGraph(dataset, rules, activeImpossible?.territoryIds);
          const deg = g.adjacency.get(targetId)?.size ?? 0;
          showToast('info', `${t.name} has ${deg} valid border${deg === 1 ? '' : 's'}.`);
        }
        return;
      }

      if (!session || session.status !== 'playing' || isPaused) return;

      const profile = DIFFICULTY_PROFILES[session.config.difficulty];
      const targetName = dataset.territories.find((t) => t.id === targetId)?.name ?? targetId;
      const graph = buildActiveGraph(dataset, session.config.rules, session.config.activeTerritoryIds);

      const isLocallyLegal =
        graph.nodeSet.has(targetId) &&
        !session.visitedSet.includes(targetId) &&
        (session.currentId === null || graph.adjacency.get(session.currentId)?.has(targetId));

      const needsQuizGate =
        isLocallyLegal &&
        (session.config.mode === 'geography_master' ||
          (profile.requireQuizGates && session.path.length > 0 && session.path.length % 3 === 0));

      if (needsQuizGate) {
        const question = await fetchTerritoryQuizClient(dataset, targetId);
        if (question) {
          setPendingQuiz({ targetId, targetName, question });
          return;
        }
      }

      commitMove(targetId);
    },
    [dataset, mode, customBuilding, activeImpossible, rules, session, isPaused, commitMove, showToast]
  );

  const handleHint = useCallback(() => {
    if (!session || !dataset || session.status !== 'playing') return;
    const profile = DIFFICULTY_PROFILES[session.config.difficulty];
    if (profile.maxHints === 0 || (profile.maxHints > 0 && session.hintsUsed >= profile.maxHints)) {
      showToast('error', 'No hints remaining.');
      return;
    }

    const graph = buildActiveGraph(dataset, session.config.rules, session.config.activeTerritoryIds);
    const hint = computeHint(
      graph,
      session.path,
      session.endId,
      session.config.checkpoints,
      dataset.precomputedSolutions
    );

    soundEngine.playHint();
    if (hint.recommendedNextId) {
      setHintTerritoryId(hint.recommendedNextId);
      const tName =
        dataset.territories.find((t) => t.id === hint.recommendedNextId)?.name ??
        hint.recommendedNextId;
      showToast('info', `Hint: try ${tName} (−75 pts)`, 3500);
    } else {
      showToast('error', 'No winning route remains from here — try Undo or Restart.', 3500);
    }

    if (IS_STATIC_EXPORT) return;
    syncQueueRef.current = syncQueueRef.current.then(async () => {
      const res = await fetch(`/api/sessions/${session.sessionId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'hint' }),
      });
      if (res.ok) {
        const d = await res.json();
        if (d.state) setSession(d.state);
      }
    });
  }, [session, dataset, showToast]);

  const handleUndo = useCallback(() => {
    if (!session || !dataset) return;
    const profile = DIFFICULTY_PROFILES[session.config.difficulty];
    if (!profile.allowUndo) return;
    if (session.path.length <= (session.config.startId ? 1 : 0)) return;

    const undone = undoLastMove(session, dataset);
    setSession(undone);
    setHintTerritoryId(null);
    setStreak(0);
    setToast(null);

    if (IS_STATIC_EXPORT) return;
    const sid = session.sessionId;
    syncQueueRef.current = syncQueueRef.current.then(async () => {
      await fetch(`/api/sessions/${sid}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'undo' }),
      }).catch(() => undefined);
    });
  }, [session, dataset]);

  const handleRevealSolution = async () => {
    if (!session || !dataset) return;
    const data = await revealSolutionClient(session, dataset);
    if (data.status === 'solvable' && data.witnessPath) {
      setSolutionPath(data.witnessPath);
      setShowEndModal(false);
      showToast('success', `Verified ${data.witnessPath.length}-territory route shown in cyan.`, 4000);
    } else {
      showToast('info', 'No full route verified within solver budget.');
    }
  };

  const handleReplayFailed = () => {
    if (!session) return;
    setShowEndModal(false);
    setReplayStepLimit(1);
    let step = 1;
    const interval = setInterval(() => {
      step++;
      if (step > session.path.length) {
        clearInterval(interval);
        setReplayStepLimit(null);
      } else {
        setReplayStepLimit(step);
      }
    }, 220);
  };

  const handleDownloadShareMap = () => {
    const svgEl = mapSvgRef.current;
    if (!svgEl || !dataset || !session) return;
    const serializer = new XMLSerializer();
    const svgStr = serializer.serializeToString(svgEl);
    const svgBlob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 1200;
      canvas.height = 840;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#080D18';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 90, 1200, 720);
        ctx.fillStyle = '#F8FAFC';
        ctx.font = 'bold 34px Inter, sans-serif';
        ctx.fillText(`GeoPath · ${dataset.name}`, 36, 52);
        ctx.fillStyle = '#94A3B8';
        ctx.font = '600 18px Inter, sans-serif';
        ctx.fillText(
          `${session.path.length}/${session.config.activeTerritoryIds.length} Visited · Score ${session.score.toLocaleString()} · Time ${formatClock(session.elapsedSeconds)}`,
          36,
          82
        );
        const pngUrl = canvas.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = pngUrl;
        a.download = `geopath-${dataset.slug}-${session.score}.png`;
        a.click();
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'z' || e.key === 'Z') {
        e.preventDefault();
        handleUndo();
      } else if (e.key === 'h' || e.key === 'H') {
        e.preventDefault();
        handleHint();
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        if (dataset) startNewSession({ regionId, mode, difficulty, rules });
      } else if (e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        setLabelSize((s) => (s === 'normal' ? 'large' : s === 'large' ? 'xl' : 'normal'));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleHint, dataset, regionId, mode, difficulty, rules, startNewSession]);

  const handleSelectRegion = (nextRegionId: string) => {
    const nextDs = datasets[nextRegionId];
    if (!nextDs) return;
    const nextRules: ConnectivityRules = {
      ...rules,
      allowFerry: nextRegionId === 'oceania-adm0' ? true : rules.allowFerry,
      roadOnly: mode === 'road_warrior',
    };
    setRegionId(nextRegionId);
    setRules(nextRules);
    setCustomSelectedIds(nextDs.mainlandTerritoryIds);
    setCustomStartId(null);
    setCustomEndId(null);
    if (mode !== 'custom' && mode !== 'multiplayer' && mode !== 'impossible') {
      startNewSession({ regionId: nextRegionId, mode, difficulty, rules: nextRules });
    }
  };

  const handleSelectMode = (nextMode: GameMode) => {
    setMode(nextMode);
    setProblematicIds([]);

    if (nextMode === 'custom') {
      setCustomBuilding(true);
      setShowSidePanel(true);
      setCustomSelectedIds(dataset?.mainlandTerritoryIds ?? []);
      return;
    }
    setCustomBuilding(false);

    if (nextMode === 'impossible') {
      setShowSidePanel(true);
      const p0 = impossiblePresets[0];
      if (p0) {
        setActiveImpossible(p0);
        setRegionId(p0.regionId);
        setRules(p0.rules);
        startNewSession({
          regionId: p0.regionId,
          mode: 'impossible',
          difficulty: 'intermediate',
          rules: p0.rules,
          activeTerritoryIds: p0.territoryIds,
          startId: p0.startId,
          endId: p0.endId,
          impossiblePresetId: p0.id,
        });
      }
      return;
    }

    if (nextMode === 'multiplayer' || nextMode === 'expedition') {
      setShowSidePanel(true);
      if (nextMode === 'multiplayer') return;
    }

    if (nextMode === 'daily' && dailyInfo) {
      setRegionId(dailyInfo.regionId);
      const nextRules = { ...DEFAULT_CONNECTIVITY_RULES };
      setRules(nextRules);
      startNewSession({
        regionId: dailyInfo.regionId,
        mode: 'daily',
        difficulty,
        rules: nextRules,
        dailyDate: dailyInfo.dateStr,
      });
      return;
    }

    const nextRules: ConnectivityRules = {
      ...rules,
      roadOnly: nextMode === 'road_warrior',
    };
    setRules(nextRules);
    startNewSession({ regionId, mode: nextMode, difficulty, rules: nextRules });
  };

  const handleSelectDifficulty = (nextDiff: DifficultyLevel) => {
    setDifficulty(nextDiff);
    if (mode !== 'custom' && mode !== 'multiplayer' && mode !== 'impossible') {
      startNewSession({ regionId, mode, difficulty: nextDiff, rules });
    }
  };

  const territoryStatuses = useMemo(() => {
    if (!dataset) return {};
    if (mode === 'custom' && customBuilding) {
      const map: Record<string, keyof typeof TERRITORY_COLORS> = {};
      for (const t of dataset.territories) {
        if (t.id === customStartId) map[t.id] = 'start';
        else if (t.id === customEndId) map[t.id] = 'required_destination';
        else if (customSelectedIds.includes(t.id)) map[t.id] = 'valid_neighbor';
        else map[t.id] = 'unvisited';
      }
      return map;
    }
    if (!session) return {};
    return computeTerritoryStatuses(session, dataset, {
      transientInvalidId: transientInvalid?.id,
      transientInvalidType: transientInvalid?.type,
    });
  }, [dataset, mode, customBuilding, customStartId, customEndId, customSelectedIds, session, transientInvalid]);

  const currentTerritory = useMemo(() => {
    if (!dataset || !session?.currentId) return null;
    return dataset.territories.find((t) => t.id === session.currentId) ?? null;
  }, [dataset, session?.currentId]);

  const currentNeighborNames = useMemo(() => {
    if (!dataset || !session?.currentId) return [];
    const g = buildActiveGraph(dataset, session.config.rules, session.config.activeTerritoryIds);
    return Array.from(g.adjacency.get(session.currentId) ?? [])
      .map((id) => dataset.territories.find((t) => t.id === id)?.name ?? id)
      .sort();
  }, [dataset, session]);

  const activeProfile = DIFFICULTY_PROFILES[session?.config.difficulty ?? difficulty];
  const showLabels = mode !== 'blind' && activeProfile.showLabels;

  const activeTerritoryIds =
    mode === 'custom' && customBuilding
      ? customSelectedIds
      : session?.config.activeTerritoryIds ?? dataset?.mainlandTerritoryIds ?? [];

  const totalTarget = activeTerritoryIds.length;
  const visitedCount = session?.path.length ?? 0;
  const progressPct = totalTarget > 0 ? Math.round((visitedCount / totalTarget) * 100) : 0;

  const displayTime =
    session?.config.timeLimitSeconds
      ? Math.max(0, session.config.timeLimitSeconds - elapsedSeconds)
      : elapsedSeconds;

  const isCountdownUrgent = Boolean(session?.config.timeLimitSeconds && displayTime <= 20);

  const countryRegions = useMemo(
    () => Object.values(datasets).filter((d) => d.category === 'country' || d.category === 'subregion'),
    [datasets]
  );
  const continentRegions = useMemo(
    () => Object.values(datasets).filter((d) => d.category === 'continent' || d.category === 'world'),
    [datasets]
  );

  const outlineFeature = useMemo(() => {
    if (!pendingQuiz?.question.outlineTerritoryId || !geoJson) return null;
    return (
      geoJson.features.find(
        (f) => String(f.properties?.id || f.id) === pendingQuiz.question.outlineTerritoryId
      ) ?? null
    );
  }, [pendingQuiz, geoJson]);

  if (loadingBoot || !dataset) {
    return (
      <div className="min-h-screen bg-[#080D18] text-slate-100 flex flex-col items-center justify-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-sky-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-sky-600/20">
          <Compass className="w-5 h-5 text-white animate-spin" />
        </div>
        <span className="text-sm font-semibold tracking-tight text-slate-300">Loading GeoPath…</span>
      </div>
    );
  }

  return (
    <div
      className={`h-screen flex flex-col overflow-hidden transition-colors ${
        darkMode ? 'bg-[#080D18] text-slate-100' : 'bg-slate-100 text-slate-900'
      }`}
    >
      {/* Single-Row Sleek Executive Header Bar */}
      <header
        className={`relative z-30 shrink-0 border-b ${
          darkMode
            ? 'bg-[#0B1120]/95 border-white/[0.07]'
            : 'bg-white/95 border-slate-200'
        }`}
      >
        <div className="max-w-[1800px] mx-auto px-3 sm:px-5 h-14 flex items-center justify-between gap-3">
          {/* Left: Clean Brand + Unified Game Config Selector */}
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex items-center gap-2 shrink-0">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-sky-500 to-indigo-600 flex items-center justify-center shadow-sm shadow-sky-500/25">
                <Compass className="w-4 h-4 text-white" />
              </div>
              <span className="text-base font-extrabold tracking-tight hidden sm:inline">
                GeoPath
              </span>
            </div>

            {/* Unified Segmented Selector Pill: Region | Mode | Difficulty */}
            <div
              className={`flex items-center rounded-xl border text-xs font-medium divide-x shrink-0 ${
                darkMode
                  ? 'bg-slate-900/90 border-white/10 divide-white/10 text-slate-100'
                  : 'bg-slate-50 border-slate-200 divide-slate-200 text-slate-800'
              }`}
            >
              <select
                aria-label="Select region"
                value={regionId}
                onChange={(e) => handleSelectRegion(e.target.value)}
                className="bg-transparent px-2.5 py-1.5 font-semibold focus:outline-none cursor-pointer w-[138px] sm:w-[154px] truncate"
              >
                <optgroup label="Countries" className="bg-slate-900 text-slate-100">
                  {countryRegions.map((r) => (
                    <option key={r.id} value={r.id} className="bg-slate-900 text-slate-100">
                      {r.name} ({r.mainlandTerritoryIds.length})
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Continents & World" className="bg-slate-900 text-slate-100">
                  {continentRegions.map((r) => (
                    <option key={r.id} value={r.id} className="bg-slate-900 text-slate-100">
                      {r.name} ({r.mainlandTerritoryIds.length})
                    </option>
                  ))}
                </optgroup>
              </select>

              <select
                aria-label="Select game mode"
                value={mode}
                onChange={(e) => handleSelectMode(e.target.value as GameMode)}
                className="bg-transparent px-2 py-1.5 focus:outline-none cursor-pointer w-[94px] sm:w-[104px] truncate"
              >
                {GAME_MODES.map((m) => (
                  <option key={m.id} value={m.id} className="bg-slate-900 text-slate-100">
                    {m.shortName}
                  </option>
                ))}
              </select>

              <select
                aria-label="Select difficulty"
                value={difficulty}
                onChange={(e) => handleSelectDifficulty(e.target.value as DifficultyLevel)}
                className="bg-transparent px-2 py-1.5 focus:outline-none cursor-pointer hidden md:block w-[108px] shrink-0"
              >
                {Object.values(DIFFICULTY_PROFILES).map((d) => (
                  <option key={d.level} value={d.level} className="bg-slate-900 text-slate-100">
                    {d.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Center: Quiet Typographic Telemetry Strip */}
          <div className="hidden lg:flex items-center gap-3.5 text-xs shrink-0 whitespace-nowrap">
            <div className="flex items-baseline gap-1.5">
              <span className="text-[10px] uppercase tracking-wider opacity-50 font-semibold">Visited</span>
              <span className="font-mono font-bold text-sm" data-testid="hud-visited">
                {visitedCount}<span className="opacity-45">/{totalTarget}</span>
              </span>
            </div>

            <div className="h-4 w-px bg-white/10" />

            <div className="flex items-baseline gap-1.5">
              <span className="text-[10px] uppercase tracking-wider opacity-50 font-semibold">Score</span>
              <span className="font-mono font-bold text-sm text-sky-400" data-testid="hud-score">
                {(session?.score ?? 0).toLocaleString()}
              </span>
            </div>

            <div className="h-4 w-px bg-white/10" />

            <div className="flex items-baseline gap-1.5">
              <span className="text-[10px] uppercase tracking-wider opacity-50 font-semibold">
                {session?.config.timeLimitSeconds ? 'Left' : 'Time'}
              </span>
              <span
                className={`font-mono font-bold text-sm ${isCountdownUrgent ? 'text-red-400 animate-pulse' : ''}`}
                data-testid="hud-time"
              >
                {formatClock(displayTime)}
              </span>
            </div>

            <div className="h-4 w-px bg-white/10" />

            <div className="flex items-baseline gap-1.5">
              <span className="text-[10px] uppercase tracking-wider opacity-50 font-semibold">Errors</span>
              <span
                className={`font-mono font-bold text-sm ${(session?.errors ?? 0) > 0 ? 'text-red-400' : 'text-emerald-400'}`}
                data-testid="hud-errors"
              >
                {session?.errors ?? 0}
              </span>
            </div>

            {streak >= 2 && (
              <span
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-orange-500/15 border border-orange-500/35 text-orange-300 font-mono font-bold text-[11px]"
                data-testid="hud-streak"
              >
                <Flame className="w-3 h-3 text-orange-400" />×{streak}
              </span>
            )}
          </div>

          {/* Right: Clean Minimal Controls */}
          <div className="flex items-center gap-1 text-xs">
            <button
              type="button"
              disabled={!session || !activeProfile.allowUndo || session.path.length <= (session.config.startId ? 1 : 0)}
              onClick={handleUndo}
              title="Undo (Z)"
              aria-label="Undo last move"
              className={`p-2 rounded-lg transition-colors disabled:opacity-30 ${
                darkMode ? 'hover:bg-white/10 text-slate-300' : 'hover:bg-slate-100 text-slate-700'
              }`}
            >
              <Undo2 className="w-4 h-4" />
            </button>

            <button
              type="button"
              disabled={!session || session.status !== 'playing' || session.hintsRemaining === 0}
              onClick={handleHint}
              title="Hint (H · −75 pts)"
              aria-label="Get hint"
              className={`p-2 rounded-lg transition-colors disabled:opacity-30 ${
                darkMode ? 'hover:bg-amber-500/15 text-amber-400' : 'hover:bg-amber-50 text-amber-600'
              }`}
            >
              <Lightbulb className="w-4 h-4" />
            </button>

            {activeProfile.allowPause && session?.status === 'playing' && (
              <button
                type="button"
                onClick={() => setIsPaused((p) => !p)}
                title={isPaused ? 'Resume' : 'Pause'}
                aria-label="Pause or resume"
                className={`p-2 rounded-lg transition-colors ${
                  darkMode ? 'hover:bg-white/10 text-slate-300' : 'hover:bg-slate-100 text-slate-700'
                }`}
              >
                {isPaused ? <Play className="w-4 h-4 text-emerald-400" /> : <Pause className="w-4 h-4" />}
              </button>
            )}

            <button
              type="button"
              onClick={() => startNewSession({ regionId, mode, difficulty, rules })}
              title="Restart (R)"
              aria-label="Restart challenge"
              className={`p-2 rounded-lg transition-colors ${
                darkMode ? 'hover:bg-white/10 text-slate-300' : 'hover:bg-slate-100 text-slate-700'
              }`}
            >
              <RotateCcw className="w-4 h-4" />
            </button>

            {/* Borders & Rules Popover */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowBordersMenu((v) => !v)}
                title="Boundary & crossing rules"
                aria-label="Boundary rules"
                className={`p-2 rounded-lg transition-colors ${
                  showBordersMenu
                    ? 'bg-sky-600 text-white'
                    : darkMode
                      ? 'hover:bg-white/10 text-slate-300'
                      : 'hover:bg-slate-100 text-slate-700'
                }`}
              >
                <SlidersHorizontal className="w-4 h-4" />
              </button>

              {showBordersMenu && (
                <div
                  className={`absolute right-0 mt-2 w-68 rounded-2xl border p-3.5 shadow-2xl z-40 space-y-2.5 ${
                    darkMode
                      ? 'bg-slate-900 border-white/10 text-slate-100'
                      : 'bg-white border-slate-200 text-slate-900'
                  }`}
                >
                  <div className="font-bold text-xs flex items-center justify-between pb-1 border-b border-white/10">
                    <span>Boundary Rules</span>
                    <button
                      type="button"
                      onClick={() => setShowBordersMenu(false)}
                      title="Close popup"
                      aria-label="Close boundary rules"
                      className="p-1 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white transition-colors"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {(
                    [
                      ['allowLand', 'Land Borders'],
                      ['allowBridge', 'Bridges'],
                      ['allowTunnel', 'Tunnels'],
                      ['allowFerry', 'Maritime Ferries'],
                      ['allowCorner', 'Diagonal Corners (Four Corners)'],
                      ['roadOnly', 'Verified Highways Only'],
                      ['mainlandOnly', 'Mainland Only'],
                    ] as const
                  ).map(([key, label]) => (
                    <label key={key} className="flex items-center justify-between gap-3 cursor-pointer text-xs">
                      <span>{label}</span>
                      <input
                        type="checkbox"
                        checked={rules[key]}
                        onChange={(e) => {
                          const updated = { ...rules, [key]: e.target.checked };
                          setRules(updated);
                          startNewSession({ regionId, mode, difficulty, rules: updated });
                        }}
                        className="accent-sky-500"
                      />
                    </label>
                  ))}
                </div>
              )}
            </div>

            <div className="h-4 w-px bg-white/10 mx-1 hidden sm:block" />

            <Link
              href="/dashboard"
              title="Leaderboards & Mastery"
              className={`p-2 rounded-lg transition-colors hidden sm:inline-flex ${
                darkMode ? 'hover:bg-white/10 text-amber-400' : 'hover:bg-slate-100 text-amber-600'
              }`}
            >
              <Trophy className="w-4 h-4" />
            </Link>

            <button
              type="button"
              onClick={() => setAudioOn((v) => !v)}
              title="Sound"
              aria-label="Toggle sound"
              className={`p-2 rounded-lg transition-colors hidden sm:inline-flex ${
                darkMode ? 'hover:bg-white/10 text-slate-300' : 'hover:bg-slate-100 text-slate-700'
              }`}
            >
              {audioOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4 opacity-50" />}
            </button>

            <button
              type="button"
              onClick={() => setDarkMode((v) => !v)}
              title="Theme"
              aria-label="Toggle dark or light theme"
              className={`p-2 rounded-lg transition-colors hidden sm:inline-flex ${
                darkMode ? 'hover:bg-white/10 text-slate-300' : 'hover:bg-slate-100 text-slate-700'
              }`}
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => setShowSidePanel((v) => !v)}
              title={showSidePanel ? 'Hide side panel' : 'Show side panel'}
              aria-label="Toggle side panel"
              className={`p-2 rounded-lg transition-colors hidden lg:inline-flex ${
                darkMode ? 'hover:bg-white/10 text-slate-300' : 'hover:bg-slate-100 text-slate-700'
              }`}
            >
              {showSidePanel ? <PanelRightClose className="w-4 h-4" /> : <PanelRightOpen className="w-4 h-4" />}
            </button>

            {user ? (
              <button
                type="button"
                onClick={async () => {
                  if (!IS_STATIC_EXPORT) {
                    await fetch('/api/auth', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ action: 'logout' }),
                    }).catch(() => undefined);
                  }
                  setUser(null);
                }}
                title={`Signed in as ${user.username} — Sign out`}
                className="ml-1 px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/10 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <span className="hidden xl:inline text-sky-400">{user.username}</span>
                <LogOut className="w-3.5 h-3.5 opacity-70" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowAuthModal(true)}
                className="ml-1 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <User className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Sign In</span>
              </button>
            )}
          </div>
        </div>

        {/* Mobile Compact Telemetry Strip (only on < lg screens) */}
        <div className="flex lg:hidden items-center justify-around border-t border-white/[0.06] py-1.5 text-xs font-mono">
          <span>
            <strong className="text-slate-400 font-sans text-[10px] mr-1">VISITED</strong>
            {visitedCount}/{totalTarget}
          </span>
          <span className="text-sky-400 font-bold">{(session?.score ?? 0).toLocaleString()} pts</span>
          <span>{formatClock(displayTime)}</span>
          <span className={(session?.errors ?? 0) > 0 ? 'text-red-400' : 'text-emerald-400'}>
            {session?.errors ?? 0} err
          </span>
        </div>

        {/* Seamless 2.5px Header Edge Progress Line */}
        <div className="h-[2.5px] w-full bg-white/[0.05]">
          <div
            className="h-full bg-gradient-to-r from-teal-400 via-emerald-400 to-sky-400 transition-all duration-200"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </header>

      {/* Main Viewport-Filling Map Workspace */}
      <main className="flex-1 min-h-0 max-w-[1800px] w-full mx-auto p-3 flex gap-3 overflow-hidden">
        {/* Dominant Map Canvas */}
        <section className="flex-1 min-w-0 flex flex-col gap-2 relative">
          {/* Compact Floating Feedback Toast with Close Button */}
          {toast && (
            <div
              role="status"
              className={`absolute top-3 left-1/2 -translate-x-1/2 z-30 rounded-full border pl-4 pr-2 py-1.5 text-xs font-semibold shadow-xl backdrop-blur-md pointer-events-auto inline-flex items-center gap-2 ${
                toast.kind === 'error'
                  ? 'bg-red-950/90 border-red-500/50 text-red-200'
                  : toast.kind === 'success'
                    ? 'bg-emerald-950/90 border-emerald-500/50 text-emerald-200'
                    : 'bg-slate-900/90 border-sky-500/40 text-sky-200'
              }`}
            >
              <span>{toast.text}</span>
              <button
                type="button"
                onClick={() => setToast(null)}
                title="Close notification"
                aria-label="Close notification"
                className="p-0.5 rounded-full hover:bg-white/15 opacity-75 hover:opacity-100 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="relative flex-1 min-h-0">
            <GeoPathMap
              dataset={dataset}
              geoJson={geoJson}
              statuses={territoryStatuses}
              path={session?.path ?? []}
              activeTerritoryIds={activeTerritoryIds}
              rules={session?.config.rules ?? rules}
              showLabels={showLabels}
              labelSize={labelSize}
              onLabelSizeChange={setLabelSize}
              darkMode={darkMode}
              colorBlindMode={colorBlindMode}
              onToggleColorBlind={() => setColorBlindMode((v) => !v)}
              mapView={mapView}
              onMapViewChange={setMapView}
              hintTerritoryId={hintTerritoryId}
              solutionPath={solutionPath}
              replayStepLimit={replayStepLimit}
              checkpoints={session?.config.checkpoints ?? []}
              nextCheckpointIndex={session?.nextCheckpointIndex ?? 0}
              customMode={mode === 'custom' && customBuilding}
              problematicIds={problematicIds}
              showVisitNumbers={true}
              gameStatus={session?.status ?? 'playing'}
              floatingPop={floatingPop}
              onTerritoryClick={handleTerritoryClick}
              svgRefExternal={mapSvgRef}
            />

            {isPaused && (
              <div className="absolute inset-0 z-30 rounded-2xl bg-slate-950/85 backdrop-blur-md flex flex-col items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => setIsPaused(false)}
                  title="Close pause overlay"
                  aria-label="Close pause overlay"
                  className="absolute top-4 right-4 p-2 rounded-xl bg-white/10 hover:bg-white/20 text-slate-200 hover:text-white transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
                <h2 className="text-xl font-bold text-white">Paused</h2>
                <button
                  type="button"
                  onClick={() => setIsPaused(false)}
                  className="px-5 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-semibold text-sm inline-flex items-center gap-2"
                >
                  <Play className="w-4 h-4" /> Resume
                </button>
              </div>
            )}
          </div>

          {/* Quiet Minimal Color Legend Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] opacity-70 shrink-0">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              {(
                [
                  ['unvisited', 'Unvisited', darkMode ? '#384862' : '#D6E1EE'],
                  ['start', 'Start', '#14B8A6'],
                  ['visited', 'Visited', '#22C55E'],
                  ['current', 'Current', '#0EA5E9'],
                  ['valid_neighbor', 'Valid Next', '#FACC15'],
                  ['required_destination', 'Finish', '#A855F7'],
                ] as const
              ).map(([key, label, hex]) => (
                <span key={key} className="inline-flex items-center gap-1.5">
                  <i
                    className={`w-2.5 h-2.5 rounded-sm inline-block ${
                      key === 'current' ? 'ring-1 ring-sky-200' : ''
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                  <span>{label}</span>
                </span>
              ))}
            </div>
            <span className="hidden md:inline font-mono text-[10px] opacity-75">
              Z Undo · H Hint · L Text · R Restart
            </span>
          </div>
        </section>

        {/* Sleek Optional Right Drawer (300px fixed width on desktop) */}
        {showSidePanel && (
          <aside className="hidden lg:flex w-[300px] xl:w-[320px] shrink-0 flex-col gap-2.5 min-h-0 overflow-y-auto pr-0.5">
            {mode === 'impossible' && (
              <ImpossibleChallengePanel
                presets={impossiblePresets}
                activePreset={activeImpossible}
                sessionId={session?.sessionId ?? 'demo'}
                darkMode={darkMode}
                onHighlightProblematic={setProblematicIds}
                onSelectPreset={(p) => {
                  setActiveImpossible(p);
                  setRegionId(p.regionId);
                  setRules(p.rules);
                  startNewSession({
                    regionId: p.regionId,
                    mode: 'impossible',
                    difficulty: 'intermediate',
                    rules: p.rules,
                    activeTerritoryIds: p.territoryIds,
                    startId: p.startId,
                    endId: p.endId,
                    impossiblePresetId: p.id,
                  });
                }}
              />
            )}

            {mode === 'custom' && (
              <CustomBuilderPanel
                dataset={dataset}
                selectedIds={customSelectedIds}
                rules={rules}
                startId={customStartId}
                endId={customEndId}
                onChangeSelectedIds={setCustomSelectedIds}
                onChangeRules={setRules}
                onChangeStartId={setCustomStartId}
                onChangeEndId={setCustomEndId}
                darkMode={darkMode}
                onLaunchCustomPuzzle={() => {
                  setCustomBuilding(false);
                  startNewSession({
                    regionId: dataset.id,
                    mode: 'custom',
                    difficulty,
                    rules,
                    activeTerritoryIds: customSelectedIds,
                    startId: customStartId,
                    endId: customEndId,
                  });
                }}
              />
            )}

            {mode === 'multiplayer' && (
              <MultiplayerPanel
                regionId={regionId}
                difficulty={difficulty}
                username={user?.username ?? 'Explorer'}
                datasets={datasets}
                room={mpRoom}
                playerId={mpPlayerId}
                wsConnected={wsConnected}
                darkMode={darkMode}
                onCreateRoom={(uname) => {
                  wsRef.current?.send(
                    JSON.stringify({ type: 'create_room', username: uname, regionId, difficulty })
                  );
                }}
                onJoinRoom={(code, uname) => {
                  wsRef.current?.send(
                    JSON.stringify({ type: 'join_room', code, username: uname })
                  );
                }}
                onStartRace={() => {
                  wsRef.current?.send(JSON.stringify({ type: 'start_race' }));
                }}
                onLeaveRoom={() => {
                  setMpRoom(null);
                  setMpPlayerId(null);
                }}
              />
            )}

            {mode === 'expedition' && (
              <div
                className={`rounded-2xl border p-3.5 space-y-2 text-xs ${
                  darkMode
                    ? 'bg-slate-900/75 border-white/10 text-slate-100'
                    : 'bg-white border-slate-200 text-slate-900'
                }`}
              >
                <div className="flex items-center gap-2 font-bold text-teal-400">
                  <Award className="w-4 h-4" /> Expedition Campaign
                </div>
                <div className="space-y-1.5 max-h-[240px] overflow-y-auto">
                  {EXPEDITION_STAGES.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => {
                        setRegionId(st.regionId);
                        setDifficulty(st.difficulty);
                        const nextRules = {
                          ...DEFAULT_CONNECTIVITY_RULES,
                          roadOnly: st.mode === 'road_warrior',
                        };
                        setRules(nextRules);
                        startNewSession({
                          regionId: st.regionId,
                          mode: st.mode,
                          difficulty: st.difficulty,
                          rules: nextRules,
                          expeditionStageId: st.id,
                        });
                      }}
                      className={`w-full text-left rounded-xl border p-2 transition-colors ${
                        session?.config.expeditionStageId === st.id
                          ? 'border-sky-500 bg-sky-500/15'
                          : darkMode
                            ? 'border-white/[0.06] bg-white/[0.02] hover:bg-white/[0.05]'
                            : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="font-semibold text-[11px]">{st.title}</div>
                      <p className="text-[10px] opacity-65 mt-0.5">{st.description}</p>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Clean 2-Tab Right Switcher: Field Guide | Moves */}
            <div
              className={`grid grid-cols-2 rounded-xl p-1 text-xs font-semibold border ${
                darkMode
                  ? 'bg-slate-900/75 border-white/[0.08]'
                  : 'bg-white border-slate-200'
              }`}
            >
              <button
                type="button"
                onClick={() => setRightTab('guide')}
                className={`py-1.5 rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors ${
                  rightTab === 'guide' ? 'bg-sky-600 text-white' : 'opacity-65 hover:opacity-100'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5" /> Field Guide
              </button>
              <button
                type="button"
                onClick={() => setRightTab('history')}
                className={`py-1.5 rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors ${
                  rightTab === 'history' ? 'bg-sky-600 text-white' : 'opacity-65 hover:opacity-100'
                }`}
              >
                <History className="w-3.5 h-3.5" /> Moves ({session?.moves.length ?? 0})
              </button>
            </div>

            {rightTab === 'guide' && (
              <EducationalCard
                territory={currentTerritory}
                neighborNames={currentNeighborNames}
                darkMode={darkMode}
                hideName={!showLabels}
              />
            )}

            {rightTab === 'history' && (
              <div
                className={`rounded-2xl border p-3 space-y-1.5 text-xs flex-1 overflow-y-auto ${
                  darkMode
                    ? 'bg-slate-900/70 border-white/[0.08]'
                    : 'bg-white border-slate-200'
                }`}
              >
                {(!session || session.moves.length === 0) && (
                  <p className="opacity-55 text-center py-6">No moves yet.</p>
                )}
                {session?.moves
                  .slice()
                  .reverse()
                  .map((m) => {
                    const toName = dataset.territories.find((t) => t.id === m.toId)?.name ?? m.toId;
                    return (
                      <div
                        key={m.step}
                        className={`rounded-lg border px-2.5 py-1.5 flex items-center justify-between gap-2 ${
                          m.valid
                            ? darkMode
                              ? 'border-white/[0.06] bg-white/[0.02]'
                              : 'border-slate-200 bg-slate-50'
                            : 'border-red-500/35 bg-red-500/10'
                        }`}
                      >
                        <div className="truncate">
                          <span className="opacity-50 font-mono mr-1.5">#{m.step}</span>
                          <span className="font-semibold">{showLabels ? toName : m.toId}</span>
                        </div>
                        <span
                          className={`font-mono font-bold shrink-0 ${
                            m.scoreDelta >= 0 ? 'text-emerald-400' : 'text-red-400'
                          }`}
                        >
                          {m.scoreDelta >= 0 ? `+${m.scoreDelta}` : m.scoreDelta}
                        </span>
                      </div>
                    );
                  })}
              </div>
            )}
          </aside>
        )}
      </main>

      {/* Geography Master / Grandmaster Quiz Gate */}
      {pendingQuiz && (
        <QuizModal
          question={pendingQuiz.question}
          outlineFeature={outlineFeature}
          targetName={pendingQuiz.targetName}
          onCancel={() => setPendingQuiz(null)}
          onResolve={(passed) => {
            const tid = pendingQuiz.targetId;
            setPendingQuiz(null);
            if (passed) {
              commitMove(tid, true);
            } else {
              soundEngine.playInvalid();
              showToast('error', `Quiz missed — ${pendingQuiz.targetName} remains locked.`);
            }
          }}
        />
      )}

      {/* Victory & End-of-Journey Modal */}
      {showEndModal && session && (session.status === 'won' || session.status === 'lost') && (
        <EndGameModal
          session={session}
          dataset={dataset}
          geoJson={geoJson}
          newAchievements={newAchievements}
          xpAwarded={xpAwarded}
          onRetry={() => startNewSession({ regionId, mode, difficulty, rules })}
          onRevealSolution={handleRevealSolution}
          onReplayFailed={handleReplayFailed}
          onCloseInspect={() => setShowEndModal(false)}
          onDownloadShareMap={handleDownloadShareMap}
        />
      )}

      {/* Account Auth Modal */}
      {showAuthModal && (
        <AuthModal
          onClose={() => setShowAuthModal(false)}
          onAuthenticated={(u) => {
            setUser(u);
            showToast('success', `Signed in as ${u.username}`);
          }}
        />
      )}
    </div>
  );
}
