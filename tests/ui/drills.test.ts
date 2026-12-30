import { beforeEach, describe, expect, it } from 'vitest';
import { analyzeShot } from '../../src/sim/analysis';
import { KEY } from '../../src/sim/input';
import { DEFAULT_CONFIG, type PresetId } from '../../src/sim/config';
import { createRng } from '../../src/sim/rng';
import { resolveShot } from '../../src/sim/shot';
import { createSim, getResult, step } from '../../src/sim/sim';
import { bestChoice, drawPossession, fitsSetup, hashSeed, MODE_ORDER, OWN_SETUP, pickScript, planShot, ROUTINE_LENGTH, type SaveChoice } from '../../src/ui/drills';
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
  it('the menu offers exactly the choices each mode uses', () => {
    const random = Math.random;
    Math.random = () => 0.5;
    try {
      const shots = [{ x: 60, y: 5, type: 'wrist', mph: 70 }] as Parameters<typeof planShot>[4];
      const plan = (mode: (typeof MODE_ORDER)[number], preset: PresetId, difficulty: 'youth' | 'pro') => planShot(mode, scenario({ preset, difficulty }), 0, 0, shots)!.scenario;
      for (const mode of MODE_ORDER) {
        const usesShot = plan(mode, 'point', 'pro').preset !== plan(mode, 'breakaway', 'pro').preset;
        const usesLevel = plan(mode, 'point', 'youth').difficulty !== plan(mode, 'point', 'pro').difficulty;
        expect([usesShot, usesLevel], mode).toEqual([OWN_SETUP[mode] === undefined, OWN_SETUP[mode] !== 'both']);
      }
    } finally { Math.random = random; }
  });

  it('a shot fits the setup it was picked for, from more than one kind of play, and the same first seed gives the same shot', () => {
    for (const preset of ['slot', 'point', 'oneTimer'] as PresetId[]) {
      const kinds = new Set<unknown>();
      let unmatched = 0;
      for (let i = 1; i <= 40; i++) {
        const sc = scenario({ preset, traffic: null, puckMotion: null }), seed = Math.imul(i, 2654435761) >>> 0;
        const d = drawPossession(sc, seed, null, true);
        const shot = resolveShot(DEFAULT_CONFIG, d.scenario, createRng(d.seed));
        expect(fitsSetup(preset, shot), `${preset} ${i}`).toBe(true);
        expect(drawPossession(sc, seed, null, true)).toEqual(d);
        kinds.add(d.scenario.possession);
        const plain = drawPossession(sc, seed, null, false);
        expect(plain.seed).toBe(seed);
        if (!fitsSetup(preset, resolveShot(DEFAULT_CONFIG, plain.scenario, createRng(seed)))) unmatched++;
      }
      expect(kinds.size).toBeGreaterThan(3);
      expect(unmatched).toBeGreaterThan(0);
    }
  });

  it('a shot has the traffic that was asked for, and the tracking drill has a screen every time', () => {
    const drawn = (sc: ReturnType<typeof scenario>, i: number) => {
      const d = drawPossession(sc, Math.imul(i, 2654435761) >>> 0, null, true);
      return resolveShot(DEFAULT_CONFIG, d.scenario, createRng(d.seed));
    };
    for (let i = 1; i <= 25; i++) {
      const tracking = drawn(planShot('tracking', scenario(), i, 0)!.scenario, i);
      expect(tracking.traffic).toBe('screen');
      expect(fitsSetup('point', tracking)).toBe(true);
      for (const preset of ['slot', 'oneTimer'] as PresetId[]) for (const traffic of ['none', 'screen', 'tip'] as const) {
        expect(drawn(scenario({ preset, traffic }), i).traffic, `${preset} ${traffic} ${i}`).toBe(traffic);
      }
    }
  });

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
    expect([bestChoice(2, 3.3, 'R'), bestChoice(-2, 3.3, 'R'), bestChoice(2.5, 1.5, 'R')]).toEqual(['gloveHigh', 'blockerHigh', 'gloveLow']);
  });

  it.each(['L', 'R'] as const)('picking the right save beats always dropping, and beats the wrong side (catches %s)', (goalieCatches) => {
    const depth = (d: number) => Math.min(4.5, Math.max(1.5, 1 + 0.1 * d));
    const play = (sc: ReturnType<typeof scenario>, seed: number, c: SaveChoice | null) => {
      const sim = createSim(sc, seed), script = pickScript(() => c, depth), inp = { keys: 0, aimLat: 0, aimH: 0 };
      while (!sim.outcome && sim.phase !== 'done') { script(sim, inp); step(sim, inp); }
      return getResult(sim)!;
    };
    const saved = (sc: ReturnType<typeof scenario>, seed: number, c: SaveChoice) => play(sc, seed, c).outcome !== 'goal';
    const other: Record<SaveChoice, SaveChoice> = { gloveHigh: 'blockerHigh', blockerHigh: 'gloveHigh', gloveLow: 'blockerLow', blockerLow: 'gloveLow', butterfly: 'butterfly' };
    let n = 0, right = 0, drop = 0, wrong = 0;
    for (let i = 1; i <= 60; i++) {
      const d = drawPossession(planShot('pick', scenario({ traffic: null, goalieCatches }), i, 0)!.scenario, Math.imul(i, 2654435761) >>> 0, null, true);
      const still = play(d.scenario, d.seed, null); // the shot's path is settled at the release
      const best = bestChoice(still.netY, still.netZ, still.catches);
      if (still.outcome !== 'goal' || !best || best === 'butterfly') continue;
      n++;
      right += +saved(d.scenario, d.seed, best);
      drop += +saved(d.scenario, d.seed, 'butterfly');
      wrong += +saved(d.scenario, d.seed, other[best]);
    }
    expect(n).toBeGreaterThan(20);
    expect(right / n).toBeGreaterThan(0.8);
    expect(drop / n).toBeLessThan(0.75);
    expect(wrong / n).toBeLessThan(0.75);
  }, 30_000);

  it('shot reading and pick the save: nothing redirects the puck after the release, unless it was asked for', () => {
    for (const mode of ['reading', 'pick'] as const) {
      expect(planShot(mode, scenario({ traffic: null }), 0, 0)!.scenario.traffic).toBe('none');
      expect(planShot(mode, scenario({ traffic: 'tip' }), 0, 0)!.scenario.traffic).toBe('tip');
    }
    expect(planShot('free', scenario({ traffic: null }), 0, 0)!.scenario.traffic).toBeNull();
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
