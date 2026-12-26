import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, DT } from '../../src/sim/config';
import { createGoalieAI, stepGoalieAI } from '../../src/sim/goalieAI';
import type { InputState } from '../../src/sim/input';
import { compilePossession, pickPossessionScenario, POSSESSION_SCENARIOS, type PossessionScenario } from '../../src/sim/possession';
import { createRng } from '../../src/sim/rng';
import { makeScenario } from '../../src/sim/scenario';
import { createSim, getResult, step, type SaveKind } from '../../src/sim/sim';

describe('NHL 10-scenario offensive possession & goalie interaction system', () => {
  it('compiles and runs all 10 offensive possession scenarios cleanly with valid outcomes', () => {
    for (let i = 0; i < POSSESSION_SCENARIOS.length; i++) {
      const scenario = POSSESSION_SCENARIOS[i]!;
      const sim = createSim({ ...makeScenario('slot', 'college'), possession: scenario }, 100 + i);
      expect(sim.shot.play).not.toBeNull();
      expect(sim.shot.play!.scenario).toBe(scenario);

      const ai = createGoalieAI(0.7);
      const inp: InputState = { keys: 0, aimLat: 0, aimH: 0 };
      let safety = 0;
      while (sim.phase !== 'done' && safety++ < 4200) {
        step(sim, stepGoalieAI(sim, ai, inp));
      }
      const res = getResult(sim);
      expect(res).not.toBeNull();
      expect(res!.scenario).toBe(scenario);
      expect(res!.shooterId.length).toBeGreaterThan(0);
      expect(res!.shotStyle.length).toBeGreaterThan(0);
      expect(['save', 'goal', 'post', 'crossbar', 'miss']).toContain(res!.outcome);
    }
  });

  it('prevents puck teleportation, skater overlap, and ensures shots originate from the shooter stick', () => {
    for (const scenario of ['standardZone', 'twoOnOne', 'threeOnTwo', 'crossCrease', 'wraparound', 'sustainedPressure'] as PossessionScenario[]) {
      const { play: cp } = compilePossession(DEFAULT_CONFIG, scenario, 'college', createRng(42));
      // 1. Continuous puck motion (no teleport jumps > 1.5 ft per 1/240s tick).
      let maxPuckStep = 0;
      for (let t = 1; t <= cp.releaseTick; t++) {
        const d = Math.hypot(cp.puck[t * 2]! - cp.puck[(t - 1) * 2]!, cp.puck[t * 2 + 1]! - cp.puck[(t - 1) * 2 + 1]!);
        if (d > maxPuckStep) maxPuckStep = d;
      }
      expect(maxPuckStep).toBeLessThan(1.5);

      // 2. No skaters skating through one another (reasonable separation maintained).
      let minDist = 999;
      for (let t = 24; t <= cp.releaseTick; t += 24) {
        const o = t * cp.n * 4;
        for (let i = 0; i < cp.n; i++) {
          for (let j = i + 1; j < cp.n; j++) {
            const d = Math.hypot(cp.track[o + i * 4]! - cp.track[o + j * 4]!, cp.track[o + i * 4 + 1]! - cp.track[o + j * 4 + 1]!);
            if (d < minDist) minDist = d;
          }
        }
      }
      expect(minDist).toBeGreaterThan(1.5);

      // 3. Shot release originates right off the shooter's stick (within 4.5 ft of shooter body at release).
      const ro = cp.releaseTick * cp.n * 4 + cp.shooter * 4;
      const shDist = Math.hypot(cp.release.x - cp.track[ro]!, cp.release.y - cp.track[ro + 1]!);
      expect(shDist).toBeLessThan(4.5);

      // 4. Every skater moves (none frozen).
      const endOff = cp.releaseTick * cp.n * 4;
      let moved = 0;
      for (let i = 0; i < cp.n; i++) {
        if (Math.hypot(cp.track[endOff + i * 4]! - cp.track[i * 4]!, cp.track[endOff + i * 4 + 1]! - cp.track[i * 4 + 1]!) > 1.0) moved++;
      }
      expect(moved).toBeGreaterThanOrEqual(Math.max(2, Math.floor(cp.n * 0.7)));
    }
  });

  it('produces varied decisions on 2-on-1 rushes (both direct shots and cross-ice passes) and never repeats scenarios back-to-back', () => {
    let directShots = 0;
    let passedShots = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const res = compilePossession(DEFAULT_CONFIG, 'twoOnOne', 'college', createRng(seed));
      if (res.passCount > 0) passedShots++;
      else directShots++;
    }
    expect(directShots).toBeGreaterThan(2);
    expect(passedShots).toBeGreaterThan(2);

    const rng = createRng(99);
    let prev: PossessionScenario | null = null;
    const seen = new Set<PossessionScenario>();
    for (let i = 0; i < 40; i++) {
      const next = pickPossessionScenario('slot', rng, prev);
      expect(next).not.toBe(prev);
      seen.add(next);
      prev = next;
    }
    expect(seen.size).toBeGreaterThanOrEqual(7);
  });

  it('produces realistic goalie reactions, varied save kinds, saves & goals, and rebound scrambles', () => {
    const saveKinds = new Set<SaveKind>();
    let saves = 0;
    let goals = 0;
    let rebounds = 0;
    let maxGoalieTrack = 0;

    for (let seed = 1; seed <= 30; seed++) {
      const scenario = POSSESSION_SCENARIOS[seed % POSSESSION_SCENARIOS.length]!;
      const sim = createSim({ ...makeScenario('slot', 'college'), possession: scenario }, seed * 17);
      const ai = createGoalieAI(0.68);
      const inp: InputState = { keys: 0, aimLat: 0, aimH: 0 };
      const startY = sim.goalie.y;
      let safety = 0;
      while (sim.phase !== 'done' && safety++ < 4200) {
        step(sim, stepGoalieAI(sim, ai, inp));
        const movedY = Math.abs(sim.goalie.y - startY);
        if (movedY > maxGoalieTrack) maxGoalieTrack = movedY;
      }
      const res = getResult(sim);
      expect(res).not.toBeNull();
      if (res!.outcome === 'save') {
        saves++;
        if (res!.saveKind) saveKinds.add(res!.saveKind);
      }
      if (res!.outcome === 'goal') goals++;
      if (res!.rebound) rebounds++;
    }

    expect(maxGoalieTrack).toBeGreaterThan(1.0); // goalie actively tracks lateral play
    expect(saves).toBeGreaterThan(3);
    expect(goals).toBeGreaterThan(1); // breakaways/shots are not 100% auto-saved or auto-goals
    expect(saveKinds.size).toBeGreaterThanOrEqual(2);
    expect(rebounds).toBeGreaterThan(0);
    expect(DT).toBeCloseTo(1 / 240, 6);
  });
});
