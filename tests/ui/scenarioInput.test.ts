import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../../src/sim/config';
import { compilePlay, validatePlay, type Play } from '../../src/sim/play';
import { createRng } from '../../src/sim/rng';
import { makeScenario } from '../../src/sim/scenario';
import { createSim } from '../../src/sim/sim';
import { importedScenario, parseShots } from '../../src/ui/importShots';
import { parsePlayText } from '../../src/ui/textPlay';

function parsed(text: string) {
  const r = parsePlayText(text);
  if (typeof r === 'string') throw new Error(r);
  expect(typeof validatePlay(r.play), text).toBe('object');
  return r;
}

describe('text to scenario', () => {
  it('builds presets with shot details', () => {
    const r = parsed('2-on-1, snap shot glove high at 85 mph');
    expect(r.play.name).toBe('2-on-1');
    expect(r.shot).toEqual({ shotType: 'snap', speedMph: 85, target: null, puckMotion: null });
    expect(r.play.shooter.tendency).toBe('gloveHigh');
    const low = (hand?: 'L' | 'R') => { const p = parsePlayText('slot, glove low', hand); return typeof p === 'string' ? p : p.shot.target!.y; };
    expect([low(), low('R')]).toEqual([-2.4, 2.4]);
    expect(parsed('Power play one-timer').play.name).toBe('Power play');
    expect(parsed('wraparound backhand').shot.shotType).toBe('backhand');
    expect(parsed('shootout with a deke').play.events.some((e) => e.kind === 'deke')).toBe(true);
  });

  it('builds a single shooter from a place, with left and right from the shooter', () => {
    const left = parsed('wrist shot from the left circle');
    const right = parsed('wrist shot from the right circle');
    const yOf = (p: Play) => p.skaters[0]!.path.at(-1)!.y;
    expect(yOf(left.play)).toBeGreaterThan(15);
    expect(yOf(right.play)).toBeLessThan(-15);
    // The glove side / blocker side words describe targets and don't flip the side.
    expect(yOf(parsed('from the left circle blocker side low').play)).toBeGreaterThan(15);
  });

  it('one-timer, screen, block and lane modifiers make a working play', () => {
    const r = parsed('one-timer from the right point, screened, defender blocks, knuckle');
    expect(r.shot.puckMotion).toBe('knuckle');
    const p = r.play;
    expect(p.skaters.filter((s) => s.team === 'def' && s.job === 'block').length).toBe(1);
    expect(p.skaters.length).toBe(4);
    const cp = compilePlay(DEFAULT_CONFIG, validatePlay(p) as Play, createRng(3), null);
    expect(cp.oneTimer).toBe(true);
    expect(cp.ids[cp.shooter]).toBe('A1');
  });

  it('refuses text it does not understand', () => {
    expect(parsePlayText('hello there')).toBeTypeOf('string');
    expect(parsePlayText('')).toBeTypeOf('string');
  });
});

describe('shot-location import', () => {
  it('reads CSV with quoted cells and flips shots at the other end', () => {
    const csv = 'x,y,type,mph,note\n70,-10,Wrist Shot,80,"a, b"\n-60,12,slap,999,\n95,0,wrist,,behind\nfoo,1,,,\n';
    const r = parseShots(csv);
    if (typeof r === 'string') throw new Error(r);
    expect(r.shots).toEqual([
      { x: 70, y: -10, type: 'wrist', mph: 80 },
      { x: 60, y: -12, type: 'slap', mph: null },
    ]);
    expect(r.skipped).toBe(2);
  });

  it('reads JSON arrays and {shots: [...]}, and rejects bad files', () => {
    const a = parseShots('[{"X": 75, "Y": 3, "shotType": "backhand"}]');
    const b = parseShots('{"shots": [{"x": 75, "y": 3}]}');
    expect(a).toEqual({ shots: [{ x: 75, y: 3, type: 'backhand', mph: null }], skipped: 0 });
    expect(b).toEqual({ shots: [{ x: 75, y: 3, type: null, mph: null }], skipped: 0 });
    expect(parseShots('{"nope": 1}')).toBeTypeOf('string');
    expect(parseShots('[1, 2')).toBeTypeOf('string');
    expect(parseShots('a,b\n1,2')).toBeTypeOf('string');
    expect(parseShots('x'.repeat(1_000_001))).toBeTypeOf('string');
    const many = 'x,y\n' + Array.from({ length: 600 }, () => '70,0').join('\n');
    const m = parseShots(many);
    expect(typeof m === 'string' ? -1 : m.shots.length).toBe(500);
  });

  it('each imported shot releases from its spot', () => {
    const base = makeScenario('point', 'pro');
    const sc = importedScenario(base, { x: 66, y: 14, type: 'snap', mph: 77 });
    const sim = createSim(sc, 9);
    expect(sim.shot.release).toEqual({ x: 66, y: 14 });
    expect(sim.shot.type).toBe('snap');
    expect(sim.shot.speedMph).toBe(77);
  });
});
