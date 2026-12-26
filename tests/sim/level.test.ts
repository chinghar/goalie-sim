import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, type ShotType } from '../../src/sim/config';
import { PLAY_PRESETS } from '../../src/sim/plays';
import { runReplay } from '../../src/sim/replay';
import { createRng } from '../../src/sim/rng';
import { makeScenario, type Scenario } from '../../src/sim/scenario';
import { resolveShot } from '../../src/sim/shot';

// Shooter levels (Milestone 6 part 9): Youth and Junior scale speed, windup and aim; Pro (or no level) is unchanged.
const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);
const shot = (sc: Partial<Scenario>, seed: number) => resolveShot(DEFAULT_CONFIG, { ...makeScenario('slot', 'college'), ...sc } as Scenario, createRng(seed));
const dist = (a: { y: number; z: number }, b: { y: number; z: number }) => Math.abs(a.y - b.y) + Math.abs(a.z - b.z);

describe('shooter levels', () => {
  it('pro and missing level are identical', () => {
    for (const s of SEEDS) expect(shot({ level: 'pro' }, s)).toEqual(shot({}, s));
    const base = { version: 1 as const, seed: 7, scenario: makeScenario('slot', 'college'), inputs: [] };
    expect(runReplay({ ...base, scenario: { ...base.scenario, level: 'pro' } }).result).toEqual(runReplay(base).result);
  });

  it('youth and junior scale speed and windup', () => {
    for (const s of SEEDS) {
      const pro = shot({}, s), youth = shot({ level: 'youth' }, s), junior = shot({ level: 'junior' }, s);
      expect(youth.speedMph).toBeCloseTo(pro.speedMph * 0.55, 1);
      expect(junior.speedMph).toBeCloseTo(pro.speedMph * 0.85, 1);
      expect(youth.windupTicks).toBeGreaterThanOrEqual(pro.windupTicks);
    }
    const ranges: [ShotType, number, number][] = [
      ['wrist', DEFAULT_CONFIG.shots.wrist.minMph * 0.55, DEFAULT_CONFIG.shots.wrist.maxMph * 0.55],
      ['slap', DEFAULT_CONFIG.shots.slap.minMph * 0.55, DEFAULT_CONFIG.shots.slap.maxMph * 0.55],
    ];
    for (const [shotType, lo, hi] of ranges) for (const s of SEEDS) {
      const v = shot({ level: 'youth', shotType }, s).speedMph;
      expect(v).toBeGreaterThanOrEqual(lo - 0.01);
      expect(v).toBeLessThanOrEqual(hi + 0.01);
    }
  });

  it('youth aims wider', () => {
    const mean = (level: 'youth' | 'junior') => SEEDS.reduce((m, s) => m + dist(shot({ level }, s).target, shot({}, s).target), 0) / SEEDS.length;
    expect(mean('youth')).toBeGreaterThan(0.1);
    expect(mean('junior')).toBeLessThan(mean('youth'));
  });

  it('hand-set speed is kept', () => {
    expect(shot({ speedMph: 60, level: 'youth' }, 3).speedMph).toBe(60);
  });

  it('plays are scaled too', () => {
    const play = Object.values(PLAY_PRESETS)[0]!;
    for (const s of SEEDS.slice(0, 10)) expect(shot({ play, level: 'youth' }, s).speedMph).toBeLessThan(shot({ play, level: 'pro' }, s).speedMph);
  });
});
