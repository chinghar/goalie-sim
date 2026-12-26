import { describe, expect, it } from 'vitest';
import { compileAi5v5, type OffensivePattern } from '../../src/sim/ai5v5';
import { DEFAULT_CONFIG } from '../../src/sim/config';
import { planGame } from '../../src/fullgame/plan';
import { createRng } from '../../src/sim/rng';
import { makeScenario } from '../../src/sim/scenario';
import { createSim, step } from '../../src/sim/sim';
import type { InputState } from '../../src/sim/input';
import { S_SIZE, writeSnapshot } from '../../src/sim/snapshot';

const idle: InputState = { keys: 0, aimLat: 0, aimH: 0 };

describe('coordinated 5v5 offensive-zone AI', () => {
  it('spawns 5 offensive roles (C, LW, RW, LD, RD) and 5 defenders with continuous off-puck movement', () => {
    const res = compileAi5v5(DEFAULT_CONFIG, 'slot', 'college', createRng(11));
    const cp = res.play;
    expect(cp.n).toBe(10);
    expect(cp.ids.slice(0, 5)).toEqual(['C', 'LW', 'RW', 'LD', 'RD']);
    expect(cp.teams.slice(0, 5)).toEqual(['att', 'att', 'att', 'att', 'att']);
    expect(cp.teams.slice(5, 10)).toEqual(['def', 'def', 'def', 'def', 'def']);
    expect(cp.releaseTick).toBeGreaterThan(240); // > 1 s of live possession

    // Every skater moves meaningfully over the possession (none frozen).
    let moved = 0;
    const endOff = cp.releaseTick * cp.n * 4;
    for (let i = 0; i < cp.n; i++) {
      const dx = cp.track[endOff + i * 4]! - cp.track[i * 4]!;
      const dy = cp.track[endOff + i * 4 + 1]! - cp.track[i * 4 + 1]!;
      if (Math.hypot(dx, dy) > 1.5) moved++;
    }
    expect(moved).toBeGreaterThanOrEqual(8);
  });

  it('produces all 5 offensive patterns, coordinated passes, and role rotations across seeds', () => {
    const seen = new Set<OffensivePattern>();
    let totalPasses = 0;
    let totalRotations = 0;
    for (const preset of ['point', 'slot', 'oneTimer'] as const) {
      for (let seed = 1; seed <= 25; seed++) {
        const res = compileAi5v5(DEFAULT_CONFIG, preset, 'college', createRng(seed));
        seen.add(res.pattern);
        totalPasses += res.passCount;
        totalRotations += res.rotations;
      }
    }
    expect(seen.size).toBe(5);
    expect(totalPasses).toBeGreaterThan(50);
    expect(totalRotations).toBeGreaterThan(5);
  });

  it('maintains teammate spacing without clustering or overlapping', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const { play: cp } = compileAi5v5(DEFAULT_CONFIG, 'slot', 'college', createRng(seed));
      let minAttDist = 999;
      for (let t = 24; t <= cp.releaseTick; t += 24) {
        const o = t * cp.n * 4;
        for (let i = 0; i < 5; i++) {
          for (let j = i + 1; j < 5; j++) {
            const d = Math.hypot(
              cp.track[o + i * 4]! - cp.track[o + j * 4]!,
              cp.track[o + i * 4 + 1]! - cp.track[o + j * 4 + 1]!,
            );
            if (d < minAttDist) minAttDist = d;
          }
        }
      }
      expect(minAttDist).toBeGreaterThan(2.5);
    }
  });

  it('is 100% deterministic for the same seed and varies across different seeds', () => {
    const a = createSim(makeScenario('slot', 'college'), 77);
    const b = createSim(makeScenario('slot', 'college'), 77);
    const c = createSim(makeScenario('slot', 'college'), 78);
    expect(a.shot.play).not.toBeNull();
    const sa = new Float64Array(S_SIZE);
    const sb = new Float64Array(S_SIZE);
    for (let t = 0; t <= a.shot.releaseTick + 30; t++) {
      step(a, idle);
      step(b, idle);
    }
    writeSnapshot(a, sa);
    writeSnapshot(b, sb);
    expect(Array.from(sa)).toEqual(Array.from(sb));
    expect(a.shot.release.x !== c.shot.release.x || a.shot.release.y !== c.shot.release.y).toBe(true);
  });

  it('Full Game non-breakaway preset shots run the coordinated 10-skater 5v5 AI', () => {
    const plan = planGame(7, 'pro', 'college');
    const presetShots = plan.shots.filter((s) => !s.scenario.play && s.scenario.preset !== 'breakaway');
    expect(presetShots.length).toBeGreaterThan(5);
    for (const s of presetShots.slice(0, 6)) {
      const sim = createSim({ ...s.scenario, goalieHeightFt: DEFAULT_CONFIG.goalie.heightFt }, s.seed);
      expect(sim.shot.play).not.toBeNull();
      // Full Game uses 5v4 PK (9), 5v5 (10), or 6v5 empty net (11) coordinated formations.
      expect(sim.shot.play!.n).toBeGreaterThanOrEqual(9);
      expect(sim.shot.play!.n).toBeLessThanOrEqual(11);
    }
  });
});
