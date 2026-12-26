import { describe, expect, it } from 'vitest';
import { planChallenge } from '../../src/challenge/challenge';
import { planGame } from '../../src/fullgame/plan';
import { shotScenario } from '../../src/realgames/scenario';
import { DEFAULT_CONFIG } from '../../src/sim/config';
import { createGoalieAI, stepGoalieAI } from '../../src/sim/goalieAI';
import type { InputState } from '../../src/sim/input';
import { pickPossessionScenario } from '../../src/sim/possession';
import { createRng } from '../../src/sim/rng';
import { makeScenario } from '../../src/sim/scenario';
import { createSim, getResult, step } from '../../src/sim/sim';
import { planShot, type ModeId } from '../../src/ui/drills';

describe('cross-mode offensive & defensive AI consistency', () => {
  it('Full Game regulation shots use the unified dynamic possession engine with active skater movement', () => {
    const plan = planGame(7, 'pro', 'college');
    expect(plan.shots.length).toBeGreaterThanOrEqual(28);
    const seen = new Set<string>();
    for (const s of plan.shots.slice(0, 12)) {
      expect(s.scenario.possession).toBeTruthy();
      seen.add(s.scenario.possession!);
      const sim = createSim({ ...s.scenario, goalieHeightFt: DEFAULT_CONFIG.goalie.heightFt }, s.seed);
      const cp = sim.shot.play!;
      expect(cp).not.toBeNull();
      expect(cp.scenario).toBe(s.scenario.possession);
      expect(cp.n).toBeGreaterThanOrEqual(4); // 2-on-1 has 4 skaters, 3-on-2 has 5, 5v5 has 10

      // Verify both offense and defense move dynamically over the possession.
      const endOff = cp.releaseTick * cp.n * 4;
      let attMoved = 0, defMoved = 0;
      for (let i = 0; i < cp.n; i++) {
        const d = Math.hypot(cp.track[endOff + i * 4]! - cp.track[i * 4]!, cp.track[endOff + i * 4 + 1]! - cp.track[i * 4 + 1]!);
        if (d > 1.2) {
          if (cp.teams[i] === 'att') attMoved++;
          else defMoved++;
        }
      }
      expect(attMoved).toBeGreaterThanOrEqual(2);
      expect(defMoved).toBeGreaterThanOrEqual(1);
    }
    expect(seen.size).toBeGreaterThanOrEqual(4);
  });

  it('Challenge a Friend uses the unified dynamic possession engine on all non-breakaway shots', () => {
    const shots = planChallenge(11, 'pro', 'college');
    expect(shots).toHaveLength(10);
    const nonBreak = shots.filter((s) => s.scenario.preset !== 'breakaway');
    expect(nonBreak.length).toBe(9);
    for (const s of nonBreak) {
      expect(s.scenario.possession).toBeTruthy();
      const sim = createSim({ ...s.scenario, goalieHeightFt: DEFAULT_CONFIG.goalie.heightFt }, s.seed);
      expect(sim.shot.play).not.toBeNull();
      expect(sim.shot.play!.scenario).toBe(s.scenario.possession);
    }
  });

  it('All drill modes (warmup, daily, adaptive, angle, tracking, repeat, reading, pick) run dynamic possession AI', () => {
    const base = makeScenario('slot', 'college');
    const modes: ModeId[] = ['free', 'repeat', 'warmup', 'daily', 'adaptive', 'reading', 'angle', 'tracking', 'pick'];
    for (const mode of modes) {
      const planned = planShot(mode, base, 0, Date.UTC(2026, 5, 1), []);
      expect(planned).not.toBeNull();
      const seed = planned!.seed ?? 12345;
      const sc = (!planned!.scenario.play && !planned!.scenario.release && !planned!.scenario.possession && planned!.scenario.preset !== 'breakaway')
        ? { ...planned!.scenario, possession: pickPossessionScenario(planned!.scenario.preset, createRng(seed ^ 0x51a7)) }
        : planned!.scenario;
      const sim = createSim(sc, seed);
      if (sc.preset !== 'breakaway') {
        expect(sim.shot.play, `mode=${mode}`).not.toBeNull();
        expect(sim.shot.play!.n, `mode=${mode}`).toBeGreaterThanOrEqual(4);
      }

      const ai = createGoalieAI(0.7);
      const inp: InputState = { keys: 0, aimLat: 0, aimH: 0 };
      let safety = 0;
      while (sim.phase !== 'done' && safety++ < 3200) step(sim, stepGoalieAI(sim, ai, inp));
      expect(getResult(sim)).not.toBeNull();
    }
  });

  it('Real Games scenarios include coordinated teammates and defenders around the real NHL shooter', () => {
    const sc = shotScenario(
      { x: 74, y: 10, type: 'wrist', rawType: null, result: 'save', missReason: null, tag: 'cycle' },
      'R', 'real-test-1', DEFAULT_CONFIG.goalie.heightFt,
    );
    expect(sc.play).not.toBeNull();
    expect(sc.play!.skaters.length).toBeGreaterThanOrEqual(6);
    const att = sc.play!.skaters.filter((k) => k.team === 'att').length;
    const def = sc.play!.skaters.filter((k) => k.team === 'def').length;
    expect(att).toBeGreaterThanOrEqual(3);
    expect(def).toBeGreaterThanOrEqual(3);
  });
});
