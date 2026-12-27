import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, RINK } from '../../src/sim/config';
import { KEY, type InputState } from '../../src/sim/input';
import { compilePlay, segDist, validatePlay, type Play } from '../../src/sim/play';
import { PLAY_PRESET_IDS, PLAY_PRESETS } from '../../src/sim/plays';
import { runReplay } from '../../src/sim/replay';
import { createRng } from '../../src/sim/rng';
import { createSim, getResult, step } from '../../src/sim/sim';
import { scenario } from './helpers';

const still: InputState = { keys: 0, aimLat: 0, aimH: 0 };
const playScenario = (play: Play, over = {}) => scenario({ play, puckMotion: 'clean', ...over });

function run(play: Play, seed: number, over = {}) {
  const sim = createSim(playScenario(play, over), seed);
  let guard = 0;
  while (sim.phase !== 'done' && guard++ < 240 * 12) step(sim, still);
  return { sim, result: getResult(sim) };
}

function clone(p: Play): Play {
  return JSON.parse(JSON.stringify(p)) as Play;
}

describe('scripted plays', () => {
  it('every preset validates, survives JSON, and resolves deterministically', () => {
    for (const id of PLAY_PRESET_IDS) {
      const v = validatePlay(JSON.parse(JSON.stringify(PLAY_PRESETS[id])));
      expect(typeof v, id).toBe('object');
      for (const seed of [1, 77, 4242]) {
        const a = run(v as Play, seed).result!;
        const b = run(v as Play, seed).result!;
        expect(a, `${id} ${seed}`).not.toBeNull();
        expect(b).toEqual(a);
        // A replay (scenario + seed + input log) through JSON gives the same result.
        const rep = JSON.parse(JSON.stringify({ version: 1, seed, scenario: playScenario(v as Play), inputs: [] }));
        expect(runReplay(rep).result).toEqual(a);
      }
    }
  });

  it('rejects bad play data', () => {
    const good = clone(PLAY_PRESETS.twoOnOne);
    expect(typeof validatePlay(good)).toBe('object');
    expect(validatePlay(null)).toBeTypeOf('string');
    expect(validatePlay({ ...good, carrier: 'D1' })).toBeTypeOf('string');
    expect(validatePlay({ ...good, events: [...good.events, { kind: 'shot', t: 3, by: 'A2' }] })).toBeTypeOf('string');
    const nan = clone(good);
    nan.skaters[0]!.path[0]!.x = Number.NaN;
    expect(validatePlay(nan)).toBeTypeOf('string');
    const many = clone(good);
    many.skaters = Array.from({ length: 11 }, (_, i) => ({ id: `S${i}`, team: 'att' as const, path: [{ x: 0, y: 0, t: 0 }] }));
    expect(validatePlay(many)).toBeTypeOf('string');
    const back = clone(good);
    back.skaters[0]!.path = [{ x: 40, y: 0, t: 2 }, { x: 50, y: 0, t: 1 }];
    expect(validatePlay(back)).toBeTypeOf('string');
    // Unknown fields are dropped.
    const extra = validatePlay({ ...good, evil: '<script>' }) as Play & { evil?: string };
    expect(extra.evil).toBeUndefined();
  });

  it('pass-or-shoot passes less when a defender covers the lane', () => {
    const open = clone(PLAY_PRESETS.twoOnOne);
    open.skaters = open.skaters.filter((s) => s.team === 'att');
    const lane = clone(PLAY_PRESETS.twoOnOne);
    let passOpen = 0, passLane = 0, coveredCount = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const a = compilePlay(DEFAULT_CONFIG, open, createRng(seed), null);
      const b = compilePlay(DEFAULT_CONFIG, lane, createRng(seed), null);
      if (a.passed) passOpen++;
      if (b.passed) passLane++;
      if (b.covered) coveredCount++;
    }
    expect(passOpen).toBeGreaterThan(120); // ~55%
    expect(coveredCount).toBeGreaterThan(150);
    expect(passLane).toBeLessThan(passOpen * 0.6);
  });

  it('a pass ends in a one-timer from the receiver', () => {
    const cp = compilePlay(DEFAULT_CONFIG, PLAY_PRESETS.crossIce, createRng(5), null);
    expect(cp.ids[cp.shooter]).toBe('A2');
    expect(cp.oneTimer).toBe(true);
    expect(cp.passes.length).toBe(1);
    expect(cp.release.y).toBeGreaterThan(10);
    expect(cp.release.x).toBeLessThan(RINK.goalLineX);
  });

  it('a deke moves the release point sideways', () => {
    const base = clone(PLAY_PRESETS.shootout);
    base.random = { pos: 0, time: 0 };
    base.events = base.events.filter((e) => e.kind === 'shot');
    const dk = clone(base);
    dk.events.unshift({ kind: 'deke', t: 3.3, by: 'A1', dy: 3, chance: 1 });
    const a = compilePlay(DEFAULT_CONFIG, base, createRng(9), 'wrist');
    const b = compilePlay(DEFAULT_CONFIG, dk, createRng(9), 'wrist');
    expect(b.release.y - a.release.y).toBeCloseTo(3, 0);
  });

  it('a blocking defender ends up on the shot line and blocks low shots', () => {
    const play: Play = {
      name: 'block', carrier: 'A1',
      skaters: [
        { id: 'A1', team: 'att', path: [{ x: 60, y: -10, t: 0 }, { x: 62, y: -10, t: 1.5 }] },
        { id: 'D1', team: 'def', job: 'block', path: [{ x: 66, y: -2, t: 0 }] },
      ],
      events: [{ kind: 'shot', t: 1.5, by: 'A1' }],
      shooter: { skill: 3, tendency: 'low' }, random: { pos: 0, time: 0 },
    };
    let blocked = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const { sim, result } = run(play, seed, { target: { y: 0, z: 0.3 } });
      const cp = sim.shot.play!;
      const o = (cp.releaseTick * cp.n + 1) * 4;
      expect(segDist(cp.track[o]!, cp.track[o + 1]!, cp.release.x, cp.release.y, RINK.goalLineX, 0)).toBeLessThan(DEFAULT_CONFIG.play.blockJitter + 0.01);
      if (result!.outcome === 'miss' && result!.contactPart === null) blocked++;
    }
    expect(blocked).toBeGreaterThan(10);
  });

  it('a net-front scramble shoots rebounds', () => {
    // A goalie down in the butterfly stops the low point shot, so the puck comes loose.
    const fly: InputState = { keys: KEY.BUTTERFLY, aimLat: 0, aimH: 0 };
    let touched = 0, scrambles = 0;
    for (let seed = 1; seed <= 1000; seed++) {
      const sim = createSim(playScenario(PLAY_PRESETS.scramble), seed);
      while (sim.phase !== 'done') step(sim, fly);
      const r = getResult(sim)!;
      if (r.rebound) touched++;
      if (r.reboundShots > 0) {
        scrambles++;
        expect(['save', 'goal', 'post', 'crossbar', 'miss']).toContain(r.outcome);
      }
    }
    // About a third of the pucks the goalie leaves loose get shot again (35% over 3,000 seeds).
    expect(touched).toBeGreaterThan(150);
    expect(scrambles / touched).toBeGreaterThanOrEqual(0.3);
  }, 30_000);

  it('shooter tendency picks the target area', () => {
    const p = clone(PLAY_PRESETS.crossIce);
    p.shooter = { skill: 5, tendency: 'gloveHigh' };
    for (let seed = 1; seed <= 20; seed++) {
      const sim = createSim(playScenario(p), seed);
      expect(sim.shot.target.y).toBeLessThan(-1.5);
      expect(sim.shot.target.z).toBeGreaterThan(2.4);
    }
  });

  it('scenarios without a play resolve exactly as before', () => {
    const a = createSim(scenario(), 123);
    const b = createSim({ ...scenario(), play: null }, 123);
    expect(b.shot.release).toEqual(a.shot.release);
    expect(b.shot.launch).toEqual(a.shot.launch);
    expect(a.shot.play).toBeNull();
  });
});
