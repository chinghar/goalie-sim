import { describe, expect, it } from 'vitest';
import { validatePlay } from '../../src/sim/play';
import { createSim } from '../../src/sim/sim';
import { missTarget } from '../../src/shootout/daily';
import { realXg, shotScenario, shotSeed } from '../../src/realgames/scenario';
import { TAGS, type RealShot } from '../../src/realgames/types';

const shot = (o: Partial<RealShot> = {}) => ({
  x: 80, y: 5, type: 'wrist' as const, rawType: null, result: 'save' as const, missReason: null, tag: 'rush' as const, ...o,
});
const SPOTS: [number, number][] = [[80, 3], [40, -4], [78, 30], [10, 20], [-40, -10]];

describe('real shot scenario', () => {
  it('every tag gives a valid play, even from the far end', () => {
    for (const tag of TAGS) for (const [x, y] of SPOTS) for (const rawType of [null, 'wrap-around']) {
      const sc = shotScenario(shot({ tag, x, y, rawType }), 'L', `k#${tag}#${x}`, 6);
      const v = validatePlay(JSON.parse(JSON.stringify(sc.play)));
      expect(typeof v).not.toBe('string'); // validatePlay returns the Play, or an error string
      expect(v).toMatchObject({ carrier: 'S' });
      expect(sc.play!.events.filter((e) => e.kind === 'shot')).toHaveLength(1);
    }
  });

  it('only the odd shot types deke, not a plain backhand', () => {
    const dekes = (o: Partial<RealShot>) => shotScenario(shot(o), 'L', 'a', 6).play!.events.filter((e) => e.kind === 'deke').length;
    expect(dekes({ type: 'backhand', rawType: null })).toBe(0);
    expect(dekes({ type: 'backhand', rawType: 'wrap-around' })).toBe(1);
  });

  it('release spot stays real', () => {
    for (const tag of TAGS) for (const [x, y] of [[80, 3], [40, -4], [78, 22]] as const) {
      const sim = createSim(shotScenario(shot({ tag, x, y }), 'R', 'a', 6), 7);
      expect(Math.abs(sim.shot.release.x - x)).toBeLessThan(2);
      expect(Math.abs(sim.shot.release.y - y)).toBeLessThan(2);
    }
  });

  it('far-end shots are clamped to a long point shot', () => {
    const sim = createSim(shotScenario(shot({ x: -40, y: -60 }), 'L', 'a', 6), 7);
    expect(sim.shot.release.x).toBeGreaterThan(27);
    expect(Math.abs(sim.shot.release.y)).toBeLessThan(40);
  });

  it('real misses aim at the real miss point; goals and saves are not forced', () => {
    expect(shotScenario(shot({ result: 'miss', missReason: 'wide-left', y: 5 }), 'L', 'a', 6).target).toEqual(missTarget('wide-left', 1));
    expect(shotScenario(shot({ result: 'miss', missReason: 'wide-left', y: -5 }), 'L', 'a', 6).target).toEqual(missTarget('wide-left', -1));
    expect(shotScenario(shot({ result: 'goal' }), 'L', 'a', 6).target).toBeNull();
    expect(shotScenario(shot({ result: 'save' }), 'L', 'a', 6).target).toBeNull();
  });

  it('point shots get seeded traffic', () => {
    const n = (x: number) => Array.from({ length: 200 }, (_, i) => shotScenario(shot({ x }), 'L', `s${i}`, 6).traffic);
    const pt = n(40).filter((t) => t !== 'none').length;
    expect(pt).toBeGreaterThan(60);
    expect(pt).toBeLessThan(140);
    expect(n(80).every((t) => t === 'none')).toBe(true);
  });

  it('realXg falls with distance and rises for rebounds', () => {
    expect(realXg(shot({ x: 84 }))).toBeGreaterThan(realXg(shot({ x: 50 })));
    expect(realXg(shot({ tag: 'rebound' }))).toBeGreaterThan(realXg(shot({ tag: 'cycle' })));
  });

  it('same seedKey, same scenario', () => {
    expect(shotScenario(shot(), 'L', 'q', 6)).toEqual(shotScenario(shot(), 'L', 'q', 6));
    expect(shotSeed('g#1', 2)).toBe(shotSeed('g#1', 2));
    expect(shotSeed('g#1', 2)).not.toBe(shotSeed('g#1', 3));
  });
});
