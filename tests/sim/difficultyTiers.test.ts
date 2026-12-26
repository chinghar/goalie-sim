import { describe, expect, it } from 'vitest';
import { createOvertimeSim } from '../../src/ot/sim';
import { DEFAULT_CONFIG, DIFFICULTIES, normalizeDifficulty } from '../../src/sim/config';
import { makeScenario } from '../../src/sim/scenario';
import { createSim } from '../../src/sim/sim';

describe('4-tier hockey difficulty (youth, junior, college, pro)', () => {
  it('migrates legacy easy/medium/hard values and preserves all 4 tiers', () => {
    expect(DIFFICULTIES).toEqual(['youth', 'junior', 'college', 'pro']);
    expect(normalizeDifficulty('easy')).toBe('youth');
    expect(normalizeDifficulty('medium')).toBe('college');
    expect(normalizeDifficulty('hard')).toBe('pro');
    for (const d of DIFFICULTIES) expect(normalizeDifficulty(d)).toBe(d);
    expect(normalizeDifficulty('unknown', 'junior')).toBe('junior');
  });

  it('scales shot speed, release windup, and 3-on-3 OT skater tempo strictly monotonically across all 4 tiers', () => {
    const avgSpeed: number[] = [];
    const avgWindup: number[] = [];
    const otMaxSpd: number[] = [];

    for (const d of DIFFICULTIES) {
      let spdSum = 0;
      let winSum = 0;
      const N = 30;
      for (let seed = 1; seed <= N; seed++) {
        const sim = createSim({ ...makeScenario('slot', d), ai5v5: false, possession: null, play: null }, seed);
        spdSum += sim.shot.speedMph;
        winSum += sim.shot.windupTicks;
      }
      avgSpeed.push(spdSum / N);
      avgWindup.push(winSum / N);
      const ot = createOvertimeSim(4042, d, DEFAULT_CONFIG);
      otMaxSpd.push(ot.skaters[0]!.maxSpeed);
    }

    // Strict monotonic increase in shot speed and OT skating speed.
    for (let i = 0; i < 3; i++) {
      expect(avgSpeed[i]!).toBeLessThan(avgSpeed[i + 1]!);
      expect(otMaxSpd[i]!).toBeLessThan(otMaxSpd[i + 1]!);
      // Windup gets faster (shorter) as hockey level increases.
      expect(avgWindup[i]!).toBeGreaterThan(avgWindup[i + 1]!);
    }

    // Youth shots feel genuinely approachable (< 45 mph average), Pro shots feel like NHL (> 65 mph average).
    expect(avgSpeed[0]!).toBeLessThan(45);
    expect(avgSpeed[3]!).toBeGreaterThan(65);
  });
});
