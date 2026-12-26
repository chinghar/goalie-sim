import { beforeEach, describe, expect, it } from 'vitest';
import { analyzeShot } from '../../src/sim/analysis';
import { KEY } from '../../src/sim/input';
import { createSim, step } from '../../src/sim/sim';
import { bestChoice, hashSeed, pickScript, planShot, ROUTINE_LENGTH } from '../../src/ui/drills';
import { importedScenario } from '../../src/ui/importShots';
import { scenario } from '../sim/helpers';

// drills.ts reads history from localStorage (adaptive mode): give it an empty one.
beforeEach(() => {
  const mem = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); },
  };
});

describe('drills', () => {
  it('daily challenge: the same 10 shots for everyone on a day, different the next day, then done', () => {
    const day1 = Date.UTC(2026, 11, 17, 9), sameDay = Date.UTC(2026, 11, 17, 23), day2 = Date.UTC(2026, 11, 18, 9);
    for (let i = 0; i < ROUTINE_LENGTH; i++) {
      const a = planShot('daily', scenario(), i, day1)!, b = planShot('daily', scenario(), i, sameDay)!;
      expect(a.seed).toBe(b.seed);
      expect(a.scenario).toEqual(b.scenario);
      expect(planShot('daily', scenario(), i, day2)!.seed).not.toBe(a.seed);
    }
    expect(planShot('daily', scenario(), ROUTINE_LENGTH, day1)).toBeNull();
    expect(hashSeed('2026-12-17#0')).toBe(hashSeed('2026-12-17#0'));
  });

  it('warm-up runs 10 shots, starting easy', () => {
    expect(planShot('warmup', scenario(), 0, 0)!.scenario.difficulty).toBe('youth');
    expect(planShot('warmup', scenario(), 9, 0)).not.toBeNull();
    expect(planShot('warmup', scenario(), 10, 0)).toBeNull();
  });

  it('adaptive and tracking produce valid scenarios', () => {
    for (let i = 0; i < 50; i++) {
      const a = planShot('adaptive', scenario(), i, 0)!.scenario;
      expect(a.target!.y).toBeGreaterThan(-3);
      expect(a.target!.y).toBeLessThan(3);
      expect(a.target!.z).toBeGreaterThan(0);
      expect(a.target!.z).toBeLessThan(4);
      expect(planShot('tracking', scenario(), i, 0)!.scenario.traffic).toBe('screen');
    }
  });

  it('best pick follows the puck', () => {
    expect(bestChoice(-2, 3.3)).toBe('gloveHigh');
    expect(bestChoice(2, 3.3)).toBe('blockerHigh');
    expect(bestChoice(0.3, 0.4)).toBe('butterfly');
    expect(bestChoice(-2.5, 1.5)).toBe('gloveLow');
    expect(bestChoice(null, 1)).toBeNull();
  });

  it('pick-the-save autopilot gets the goalie onto the suggested angle before the release', () => {
    const sc = scenario({ release: { x: 66, y: -16 }, readySeconds: 2 });
    const sim = createSim(sc, 4);
    const script = pickScript(() => 'butterfly', (d) => Math.min(4.5, Math.max(1.5, 1 + 0.1 * d)));
    const inp = { keys: 0, aimLat: 0, aimH: 0 };
    while (sim.phase !== 'done') { script(sim, inp); step(sim, inp); }
    const a = analyzeShot(sim)!;
    expect(Math.abs(a.positioning.angleErr)).toBeLessThan(0.6);
    expect(Math.abs(a.positioning.depthErr)).toBeLessThan(0.6);
    // After the release the chosen save plays.
    expect(sim.input.keys & KEY.BUTTERFLY).toBe(KEY.BUTTERFLY);
  });
});

describe('shooter level in drills', () => {
  it('the daily challenge stays Pro (one shared best for everyone); imported shots keep the level', () => {
    const youth = { ...scenario(), level: 'youth' as const };
    expect(planShot('daily', youth, 0, Date.UTC(2026, 11, 19))!.scenario.level ?? 'pro').toBe('pro');
    expect(planShot('warmup', youth, 0, 0)!.scenario.level).toBe('youth');
    expect(importedScenario(youth, { x: 60, y: 5, type: 'wrist', mph: 50 }).level).toBe('youth');
  });
});
