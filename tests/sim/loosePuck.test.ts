import { describe, expect, it } from 'vitest';
import { planChallenge } from '../../src/challenge/challenge';
import { planGame } from '../../src/fullgame/plan';
import { DEFAULT_CONFIG, DT } from '../../src/sim/config';
import { KEY, type InputState } from '../../src/sim/input';
import { classifyLooseContext, createLoosePuckState, stepLoosePuck } from '../../src/sim/loosePuck';
import { compilePossession } from '../../src/sim/possession';
import { makePuck } from '../../src/sim/puck';
import { createRng } from '../../src/sim/rng';
import { makeScenario, type Scenario } from '../../src/sim/scenario';
import { createSim, getResult, step } from '../../src/sim/sim';

describe('coordinated team-level loose-puck AI', () => {
  it('eliminates beehive swarming on boards and behind-net loose pucks while preserving team shape', () => {
    const { play: cp } = compilePossession(DEFAULT_CONFIG, 'standardZone', 'college', createRng(17));
    const pos = cp.track.slice(cp.releaseTick * cp.n * 4, (cp.releaseTick + 1) * cp.n * 4);
    const st = createLoosePuckState(cp, null);

    // 1. Loose puck along the side boards
    const pkBoards = makePuck(72, 36);
    pkBoards.vx = -4; pkBoards.vy = 2;
    stepLoosePuck(DEFAULT_CONFIG, cp, pos, pkBoards, 0, false, st, 1000, -1, false);
    expect(st.context).toBe('boards');

    let attPursuers = 0, defPursuers = 0;
    const attRoles = new Set<string>();
    const defRoles = new Set<string>();
    for (let i = 0; i < cp.n; i++) {
      const r = st.roles[i]!;
      const p = r === 'primaryPursuer' || r === 'secondaryPursuer';
      if (cp.teams[i] === 'att') {
        attRoles.add(r);
        if (p) attPursuers++;
      } else {
        defRoles.add(r);
        if (p) defPursuers++;
      }
    }
    // Only 1-2 pursuers per team, never all 5 swarming the boards!
    expect(attPursuers).toBeGreaterThanOrEqual(1);
    expect(attPursuers).toBeLessThanOrEqual(2);
    expect(defPursuers).toBe(1);
    // Remaining teammates hold distinct tactical roles (not identical targets).
    expect(attRoles.size).toBeGreaterThanOrEqual(3);
    expect(defRoles.size).toBeGreaterThanOrEqual(3);
    expect(defRoles.has('netFront')).toBe(true);
    expect(defRoles.has('slotCoverage')).toBe(true);

    // 2. Loose puck behind the net: only 1 defender goes behind, net-front stays protected
    const pkBehind = makePuck(93, -8);
    stepLoosePuck(DEFAULT_CONFIG, cp, pos, pkBehind, 0, false, st, 1100, -1, false);
    expect(st.context).toBe('behindNet');
    const defBehindPursuers = st.roles.filter((r, i) => cp.teams[i] === 'def' && (r === 'primaryPursuer' || r === 'secondaryPursuer')).length;
    expect(defBehindPursuers).toBe(1);
  });

  it('classifies all loose-puck contexts accurately and maintains role stability without oscillation', () => {
    expect(classifyLooseContext(makePuck(93, 4), false)).toBe('behindNet');
    expect(classifyLooseContext(makePuck(83, 2), false)).toBe('creaseRebound');
    expect(classifyLooseContext(makePuck(70, 35), false)).toBe('boards');
    expect(classifyLooseContext(makePuck(42, -5), false)).toBe('blueLine');
    expect(classifyLooseContext(makePuck(68, 4), true)).toBe('blocked');
    expect(classifyLooseContext(makePuck(68, 4), false)).toBe('openIce');

    // Run 1.5 seconds (360 ticks) of a moving loose puck and verify stability + skater separation.
    const { play: cp } = compilePossession(DEFAULT_CONFIG, 'sustainedPressure', 'college', createRng(23));
    const pos = cp.track.slice(cp.releaseTick * cp.n * 4, (cp.releaseTick + 1) * cp.n * 4);
    const st = createLoosePuckState(cp, null);
    const pk = makePuck(66, -14);
    pk.vx = 6; pk.vy = 8;

    let minDist = 999;
    for (let t = 0; t < 360; t++) {
      pk.x = Math.min(86, pk.x + pk.vx * (1 / 240));
      pk.y = Math.min(34, pk.y + pk.vy * (1 / 240));
      stepLoosePuck(DEFAULT_CONFIG, cp, pos, pk, 0, false, st, 500 + t, 400, false);
      if (t % 24 === 0) {
        for (let i = 0; i < cp.n; i++) {
          for (let j = i + 1; j < cp.n; j++) {
            const d = Math.hypot(pos[i * 4]! - pos[j * 4]!, pos[i * 4 + 1]! - pos[j * 4 + 1]!);
            if (d < minDist) minDist = d;
          }
        }
      }
    }
    expect(minDist).toBeGreaterThan(1.8);
    expect(st.roleSwitches).toBeLessThanOrEqual(6);
  });

  it('applies coordinated loose-puck AI consistently across Free Play, Full Game, and Challenge modes', () => {
    const fg = planGame(9, 'pro', 'college').shots[0]!;
    const ch = planChallenge(9, 'pro', 'college')[0]!;
    const scenarios = [
      { sc: { ...makeScenario('slot', 'college'), possession: 'reboundScramble' }, seed: 5 },
      { sc: { ...fg.scenario, goalieHeightFt: DEFAULT_CONFIG.goalie.heightFt }, seed: fg.seed },
      { sc: { ...ch.scenario, goalieHeightFt: DEFAULT_CONFIG.goalie.heightFt }, seed: ch.seed },
    ];
    for (const { sc, seed } of scenarios) {
      const sim = createSim(sc, seed);
      expect(sim.loosePuck).not.toBeNull();
      const inp: InputState = { keys: KEY.BUTTERFLY, aimLat: 0, aimH: 0 };
      let safety = 0;
      while (sim.phase !== 'done' && safety++ < 2600) step(sim, inp);
      expect(sim.outcome).not.toBeNull();
    }
  });

  it('never moves a skater sideways in one jump: at the start, in flight, when a loose puck starts or after the result', () => {
    const most = 40 * DT; // ft in one tick: top speed plus a push
    const shots = [
      ...Array.from({ length: 6 }, (_, k) => planGame(7919 * (k + 1) + 3, 'pro', 'junior').shots).flat().map((s) => ({ sc: { ...s.scenario, goalieHeightFt: DEFAULT_CONFIG.goalie.heightFt } as Scenario, seed: s.seed })),
      ...(['reboundScramble', 'crossCrease', 'wraparound', 'emptyNet6v5', 'powerPlay5v4', 'twoOnOne'] as const).flatMap((possession) =>
        [1, 2, 3, 4, 5].map((seed) => ({ sc: { ...makeScenario('slot', 'college'), possession }, seed }))),
    ];
    let worst = 0;
    for (const { sc, seed } of shots) {
      const sim = createSim(sc, seed), pos = sim.playPos!;
      let prev = pos.slice();
      for (let t = 0; t < 2400 && !(sim.phase === 'done' && sim.tick > sim.resolvedTick + 720); t++) {
        step(sim, { keys: 0, aimLat: 0, aimH: 0 }, true);
        for (let o = 0; o < pos.length; o += 4) worst = Math.max(worst, Math.hypot(pos[o]! - prev[o]!, pos[o + 1]! - prev[o + 1]!));
        prev = pos.slice();
      }
    }
    expect(worst).toBeLessThan(most);
  });

  it('keeps the skaters moving after the result only when asked to, and changes no result', () => {
    const none: InputState = { keys: 0, aimLat: 0, aimH: 0 };
    for (const s of planGame(23760, 'pro', 'junior').shots) {
      const sc = { ...s.scenario, goalieHeightFt: DEFAULT_CONFIG.goalie.heightFt } as Scenario;
      const sim = createSim(sc, s.seed);
      while (sim.phase !== 'done') step(sim, none);
      const result = JSON.stringify(getResult(sim)), tick = sim.tick;
      step(sim, none);
      expect(sim.tick).toBe(tick); // without playOn a finished shot stands still, as it always has
      const was = sim.playPos!.slice();
      for (let t = 0; t < 7 * 240; t++) step(sim, none, true);
      expect(JSON.stringify(getResult(sim))).toBe(result);
      for (let o = 0; o < was.length; o += 4) expect(Math.hypot(sim.playPos![o]! - was[o]!, sim.playPos![o + 1]! - was[o + 1]!)).toBeGreaterThan(1); // where to: playOn.test.ts
    }
  });
});
