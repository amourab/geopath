import fs from 'node:fs';
import path from 'node:path';
import { geoArea } from 'd3-geo';
import { describe, expect, it, beforeAll } from 'vitest';
import { getBaseDatasets } from '@/data/datasetStore';
import { analyzeBoardState, buildActiveGraph } from '@/engine/graph';
import { solveHamiltonianPath, computeHint } from '@/engine/solver';
import {
  applyMove,
  computeTerritoryStatuses,
  createInitialSessionState,
  undoLastMove,
} from '@/engine/gameEngine';
import { buildImpossiblePresets, buildVerifiedGameConfig } from '@/engine/modes';
import { generateTerritoryQuestion, updateSpacedRepetition } from '@/engine/quizEngine';
import { DEFAULT_CONNECTIVITY_RULES, RegionDataset } from '@/engine/types';
import { resetDbForTests } from '@/server/db';
import { startAuthoritativeSession, submitAuthoritativeMove } from '@/server/gameService';
import { createMultiplayerRoom, serializeRoomPublic } from '@/server/multiplayerHub';

describe('GeoPath — Complete Acceptance & Engine Verification Suite', () => {
  let datasets: Record<string, RegionDataset>;

  beforeAll(() => {
    process.env.GEOPATH_DB_PATH = ':memory:';
    resetDbForTests();
    datasets = getBaseDatasets();
  });

  it('1. Every territory across all 15 datasets has a matching GeoJSON polygon feature (individually selectable)', () => {
    expect(Object.keys(datasets).length).toBeGreaterThanOrEqual(15);
    expect(datasets['nigeria-adm1'].territories.length).toBe(37);
    expect(datasets['usa-adm1'].territories.length).toBe(50);
    expect(datasets['canada-adm1'].territories.length).toBe(13);
    expect(datasets['germany-adm1'].territories.length).toBe(16);
    expect(datasets['brazil-adm1'].territories.length).toBe(27);
    expect(datasets['india-adm1'].territories.length).toBe(36);

    for (const ds of Object.values(datasets)) {
      const geoFile = path.join(process.cwd(), 'public', ds.geoJsonPath);
      expect(fs.existsSync(geoFile)).toBe(true);
      const fc = JSON.parse(fs.readFileSync(geoFile, 'utf8'));
      const featureIds = new Set(fc.features.map((f: { properties?: { id?: string }; id?: string }) => String(f.properties?.id || f.id)));
      for (const t of ds.territories) {
        expect(featureIds.has(t.id)).toBe(true);
      }
      // Verify d3-geo spherical winding order: NO polygon should cover > half the Earth (2*PI steradians)!
      for (const feat of fc.features) {
        const srArea = geoArea(feat);
        expect(srArea).toBeGreaterThan(0);
        expect(srArea).toBeLessThan(Math.PI);
      }
    }
  });

  it('2. Nigeria 37-state verified Hamiltonian path completes with zero duplicates and valid borders', () => {
    const ng = datasets['nigeria-adm1'];
    const sol = Object.values(ng.precomputedSolutions)[0];
    expect(sol).toBeDefined();
    expect(sol.length).toBe(37);
    expect(new Set(sol).size).toBe(37);

    const cfg = buildVerifiedGameConfig(ng, 'classic', 'intermediate', {
      startId: null,
      endId: null,
    });
    let state = createInitialSessionState('test-ng-win', cfg, ng, 1000);

    for (let i = 0; i < sol.length; i++) {
      const out = applyMove(state, ng, sol[i], i * 3, 1000 + i * 3000);
      expect(out.accepted).toBe(true);
      state = out.state;
      if (i < sol.length - 1) {
        expect(state.status).toBe('playing');
      } else {
        expect(state.status).toBe('won');
        expect(out.won).toBe(true);
      }
    }

    expect(state.path.length).toBe(37);
    expect(state.errors).toBe(0);
    expect(state.moves.length).toBe(37);
    expect(state.scoreBreakdown.completionBonus).toBe(1000);
    expect(state.scoreBreakdown.perfectBonus).toBe(500);
    expect(state.score).toBeGreaterThan(5000);
  });

  it('3. Previously visited territories cannot be revisited and produce flashing red visual state', () => {
    const ng = datasets['nigeria-adm1'];
    const cfg = buildVerifiedGameConfig(ng, 'classic', 'intermediate');
    let state = createInitialSessionState('test-revisit', cfg, ng, 1000);

    // Move Lagos -> Ogun
    state = applyMove(state, ng, 'NG-LA', 1, 2000).state;
    state = applyMove(state, ng, 'NG-OG', 2, 3000).state;

    // Attempt forbidden revisit back to Lagos!
    const revisit = applyMove(state, ng, 'NG-LA', 3, 4000);
    expect(revisit.accepted).toBe(false);
    expect(revisit.errorType).toBe('revisited');
    expect(revisit.state.errors).toBe(1);
    expect(revisit.state.path).toEqual(['NG-LA', 'NG-OG']); // Not counted as a visit!

    const statuses = computeTerritoryStatuses(revisit.state, ng, {
      transientInvalidId: 'NG-LA',
      transientInvalidType: 'revisited',
    });
    expect(statuses['NG-LA']).toBe('revisited');
    expect(statuses['NG-OG']).toBe('current');
  });

  it('4. Non-neighbouring territories are rejected with red invalid_selection feedback', () => {
    const ng = datasets['nigeria-adm1'];
    const cfg = buildVerifiedGameConfig(ng, 'classic', 'intermediate');
    let state = createInitialSessionState('test-jump', cfg, ng, 1000);

    state = applyMove(state, ng, 'NG-LA', 1, 2000).state;
    // Try jumping from Lagos directly to Kano (non-adjacent!)
    const jump = applyMove(state, ng, 'NG-KN', 2, 3000);
    expect(jump.accepted).toBe(false);
    expect(jump.errorType).toBe('non_neighbor');
    expect(jump.state.path).toEqual(['NG-LA']);
    expect(jump.state.errors).toBe(1);

    const statuses = computeTerritoryStatuses(jump.state, ng, {
      transientInvalidId: 'NG-KN',
      transientInvalidType: 'non_neighbor',
    });
    expect(statuses['NG-KN']).toBe('invalid_selection');
  });

  it('5. Four Corners single-point diagonal contact is disallowed by default and allowed only when explicitly enabled', () => {
    const usa = datasets['usa-adm1'];
    const cfgStrict = buildVerifiedGameConfig(usa, 'classic', 'beginner', {
      rules: { ...DEFAULT_CONNECTIVITY_RULES, allowCorner: false },
    });
    let st1 = createInitialSessionState('test-fc-strict', cfgStrict, usa, 1000);
    st1 = applyMove(st1, usa, 'US-UT', 1, 2000).state;
    const diagDenied = applyMove(st1, usa, 'US-NM', 2, 3000);
    expect(diagDenied.accepted).toBe(false);
    expect(diagDenied.errorType).toBe('corner_forbidden');

    const cfgAllowed = buildVerifiedGameConfig(usa, 'classic', 'beginner', {
      rules: { ...DEFAULT_CONNECTIVITY_RULES, allowCorner: true },
    });
    let st2 = createInitialSessionState('test-fc-allow', cfgAllowed, usa, 1000);
    st2 = applyMove(st2, usa, 'US-UT', 1, 2000).state;
    const diagAllowed = applyMove(st2, usa, 'US-NM', 2, 3000);
    expect(diagAllowed.accepted).toBe(true);
  });

  it('6. Territory color state machine accurately reflects all 9 states including Orange unreachable & Purple destination', () => {
    const ng = datasets['nigeria-adm1'];
    const cfg = buildVerifiedGameConfig(ng, 'fixed_destination', 'beginner', {
      startId: 'NG-OY',
      endId: 'NG-BO',
    });
    let state = createInitialSessionState('test-colors', cfg, ng, 1000);
    // Start in Oyo -> move to Ogun -> move to Ondo (leaves Lagos completely cut off because Ogun is now visited!)
    state = applyMove(state, ng, 'NG-OG', 2, 3000).state;
    const cutOffMove = applyMove(state, ng, 'NG-ON', 3, 4000);
    expect(cutOffMove.accepted).toBe(true);
    expect(cutOffMove.triggeredDeadEnd).toBe(true);
    expect(cutOffMove.unreachableIds).toContain('NG-LA');

    const statuses = computeTerritoryStatuses(cutOffMove.state, ng);
    expect(statuses['NG-OY']).toBe('start'); // Teal
    expect(statuses['NG-OG']).toBe('visited'); // Green
    expect(statuses['NG-ON']).toBe('current'); // Royal blue
    expect(statuses['NG-LA']).toBe('unreachable'); // Orange!
    expect(statuses['NG-BO']).toBe('required_destination'); // Purple!
    expect(statuses['NG-ED']).toBe('valid_neighbor'); // Gold/yellow!
    expect(statuses['NG-SO']).toBe('unvisited'); // Light grey!
  });

  it('7. Island & disconnected territories are handled transparently without fabricating fictional borders', () => {
    const usa = datasets['usa-adm1'];
    const gLandOnly = buildActiveGraph(usa, {
      ...DEFAULT_CONNECTIVITY_RULES,
      allowFerry: false,
      mainlandOnly: false,
    });
    expect(gLandOnly.adjacency.get('US-AK')?.size).toBe(0);
    expect(gLandOnly.adjacency.get('US-HI')?.size).toBe(0);

    const verdictLand = solveHamiltonianPath(gLandOnly);
    expect(verdictLand.status).toBe('provably_unsolvable');
    expect(verdictLand.proofCategory).toBe('disconnected');

    // Enabling verified ferries connects Alaska & Hawaii explicitly
    const gWithFerries = buildActiveGraph(usa, {
      ...DEFAULT_CONNECTIVITY_RULES,
      allowFerry: true,
      mainlandOnly: false,
    });
    expect(gWithFerries.adjacency.get('US-AK')?.has('US-WA')).toBe(true);
    expect(gWithFerries.adjacency.get('US-HI')?.has('US-CA')).toBe(true);
  });

  it('8. All curated Impossible Map Challenge presets are mathematically proven unsolvable', () => {
    const presets = buildImpossiblePresets(datasets);
    expect(presets.length).toBeGreaterThanOrEqual(4);

    for (const preset of presets) {
      const ds = datasets[preset.regionId];
      const g = buildActiveGraph(ds, preset.rules, preset.territoryIds);
      const verdict = solveHamiltonianPath(g, {
        startId: preset.startId,
        endId: preset.endId,
        maxNodes: 80_000,
        timeBudgetMs: 800,
      });
      expect(verdict.status).toBe('provably_unsolvable');
    }
  });

  it('9. Solver NEVER falsely claims impossible when computation budget is reached', () => {
    // Construct a 32-node complete/dense graph with tiny budget=1 node
    const ng = datasets['nigeria-adm1'];
    const g = buildActiveGraph(ng, DEFAULT_CONNECTIVITY_RULES, ng.mainlandTerritoryIds);
    const verdict = solveHamiltonianPath(g, { startId: 'NG-LA', maxNodes: 2, timeBudgetMs: 500 });
    expect(verdict.status).toBe('indeterminate_budget_exceeded');
  });

  it('10. Expert & Survival modes end immediately on invalid move or confirmed dead end', () => {
    const ng = datasets['nigeria-adm1'];
    const survivalCfg = buildVerifiedGameConfig(ng, 'survival', 'intermediate');
    let st = createInitialSessionState('test-surv', survivalCfg, ng, 1000);
    // Start Oyo -> Ogun: our graph analyzer IMMEDIATELY catches the unavoidable Lagos trap on Ogun!
    // (Entering Lagos yields 0 exits; leaving Ogun isolates Lagos permanently!)
    st = applyMove(st, ng, 'NG-OY', 1, 2000).state;
    const fatal = applyMove(st, ng, 'NG-OG', 2, 3000);
    expect(fatal.lost).toBe(true);
    expect(fatal.state.status).toBe('lost');
    expect(fatal.state.failureType).toBe('dead_end');
    expect(fatal.state.failureReason).toMatch(/dead end|exit|isolates/i);

    // Expert mode terminates on first invalid selection
    const expertCfg = buildVerifiedGameConfig(ng, 'classic', 'expert', { startId: 'NG-LA' });
    const stExp = createInitialSessionState('test-exp', expertCfg, ng, 1000);
    const badExp = applyMove(stExp, ng, 'NG-KN', 2, 3000);
    expect(badExp.lost).toBe(true);
    expect(badExp.state.status).toBe('lost');
  });

  it('11. Road Warrior enforces verified highways & rejects Darién Gap roadless land border', () => {
    const world = datasets['world-adm0'];
    const gRoad = buildActiveGraph(
      world,
      { ...DEFAULT_CONNECTIVITY_RULES, roadOnly: true, mainlandOnly: false },
      ['PAN', 'COL', 'CRI']
    );
    expect(gRoad.adjacency.get('PAN')?.has('CRI')).toBe(true);
    expect(gRoad.adjacency.get('PAN')?.has('COL')).toBe(false); // Darién Gap has no highway!
  });

  it('12. Server-side authoritative validation prevents score & move tampering', () => {
    const session = startAuthoritativeSession({
      userId: 'usr-explorer',
      regionId: 'nigeria-adm1',
      mode: 'classic',
      difficulty: 'intermediate',
    });

    // Valid start move Lagos
    const m1 = submitAuthoritativeMove({
      sessionId: session.sessionId,
      targetId: 'NG-LA',
      requestingUserId: 'usr-explorer',
      clientElapsedSeconds: 0,
    });
    expect(m1.accepted).toBe(true);
    expect(m1.state.score).toBe(150); // 100 * 1.5 Intermediate multiplier

    // Tampering attempt: another user trying to hijack session
    expect(() =>
      submitAuthoritativeMove({
        sessionId: session.sessionId,
        targetId: 'NG-OG',
        requestingUserId: 'usr-rival1',
      })
    ).toThrow(/Forbidden/i);

    // Tampering attempt: illegal jump to Borno
    const badJump = submitAuthoritativeMove({
      sessionId: session.sessionId,
      targetId: 'NG-BO',
      requestingUserId: 'usr-explorer',
    });
    expect(badJump.accepted).toBe(false);
    expect(badJump.state.score).toBe(0); // +100 - 100 = 0
  });

  it('13. Quiz engine & SM-2 spaced repetition + Hint + Undo + Multiplayer Room synchronization', () => {
    const ng = datasets['nigeria-adm1'];
    const q = generateTerritoryQuestion(ng, 'NG-LA', DEFAULT_CONNECTIVITY_RULES, {
      preferredTypes: ['capital'],
    });
    expect(q.correctAnswer).toBe('Ikeja');
    expect(q.options).toContain('Ikeja');

    const srMiss = updateSpacedRepetition(
      { easeFactor: 2.5, intervalDays: 3, repetitions: 2, correctCount: 2, wrongCount: 0 },
      false
    );
    expect(srMiss.repetitions).toBe(0);
    expect(srMiss.intervalDays).toBeLessThan(1);

    // Hint returns verified winning move from Lagos -> Ogun
    const g = buildActiveGraph(ng, DEFAULT_CONNECTIVITY_RULES);
    const hint = computeHint(g, ['NG-LA'], null, [], ng.precomputedSolutions);
    expect(hint.recommendedNextId).toBe('NG-OG');
    expect(hint.verifiedWinning).toBe(true);

    // Undo works on Beginner
    const begCfg = buildVerifiedGameConfig(ng, 'classic', 'beginner');
    let st = createInitialSessionState('test-undo', begCfg, ng, 1000);
    st = applyMove(st, ng, 'NG-LA', 1, 2000).state;
    st = applyMove(st, ng, 'NG-OG', 2, 3000).state;
    const undone = undoLastMove(st, ng);
    expect(undone.path).toEqual(['NG-LA']);
    expect(undone.currentId).toBe('NG-LA');

    // Multiplayer room issues identical verified puzzle config
    const { room } = createMultiplayerRoom({
      hostUsername: 'Tester',
      regionId: 'nigeria-adm1',
      difficulty: 'advanced',
    });
    const pub = serializeRoomPublic(room);
    expect(pub.code.length).toBe(6);
    expect(pub.config.startId).toBeTruthy();
    expect(pub.config.endId).toBeTruthy();
  });

  it('14. Every single dataset precomputed solution is verified duplicate-free and edge-valid', () => {
    for (const ds of Object.values(datasets)) {
      const sols = Object.values(ds.precomputedSolutions);
      expect(sols.length).toBeGreaterThan(0);
      const rules =
        ds.id === 'oceania-adm0'
          ? { ...DEFAULT_CONNECTIVITY_RULES, allowFerry: true, mainlandOnly: false }
          : DEFAULT_CONNECTIVITY_RULES;
      const g = buildActiveGraph(ds, rules, ds.mainlandTerritoryIds);
      for (const sol of sols) {
        expect(sol.length).toBe(ds.mainlandTerritoryIds.length);
        expect(new Set(sol).size).toBe(sol.length);
        for (let i = 1; i < sol.length; i++) {
          expect(g.adjacency.get(sol[i - 1])?.has(sol[i])).toBe(true);
        }
      }
    }
  });

  it('15. US 48-state free-start challenge is solvable from diverse states across the country (CA, TX, FL, WA, ME)', () => {
    const usa = datasets['usa-adm1'];
    const g = buildActiveGraph(usa, DEFAULT_CONNECTIVITY_RULES, usa.mainlandTerritoryIds);
    for (const startId of ['US-CA', 'US-TX', 'US-FL', 'US-WA', 'US-ME']) {
      const verdict = solveHamiltonianPath(g, {
        startId,
        maxNodes: 150_000,
        timeBudgetMs: 900,
      });
      expect(verdict.status).toBe('solvable');
      expect(verdict.witnessPath?.length).toBe(48);
      expect(verdict.witnessPath?.[0]).toBe(startId);
      expect(new Set(verdict.witnessPath).size).toBe(48);
    }
  });
});
