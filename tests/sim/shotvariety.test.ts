import { describe, expect, it } from 'vitest';
import { AIM_UNITS_PER_FT, DEFAULT_CONFIG, GLOVE, PART_NAMES, RINK } from '../../src/sim/config';
import { KEY, type InputState } from '../../src/sim/input';
import { boardBounce, integratePuck, makePuck } from '../../src/sim/puck';
import { runReplay, type Replay } from '../../src/sim/replay';
import { createSim, getResult, step } from '../../src/sim/sim';
import { expectedGoal } from '../../src/sim/shot';
import type { Scenario } from '../../src/sim/scenario';
import { scenario } from './helpers';

const none: InputState = { keys: 0, aimLat: 0, aimH: 0 };
const run = (sc: Scenario, seed = 7, noGoalie = true, input: InputState = none) => {
  const sim = createSim(sc, seed, { noGoalie });
  while (sim.phase !== 'done' && sim.tick < 4000) step(sim, input);
  return sim;
};

describe('puck physics', () => {
  it('a fast landing bounces off the ice; a slow one settles', () => {
    const fast = makePuck(0, 0);
    fast.onIce = false; fast.z = 0.3; fast.vx = 40; fast.vz = -20;
    let bounced = false;
    for (let i = 0; i < 20; i++) if (integratePuck(fast, DEFAULT_CONFIG.physics) && !fast.onIce) bounced = fast.vz > 0;
    expect(bounced).toBe(true);
    const slow = makePuck(0, 0);
    slow.onIce = false; slow.z = 0.05; slow.vx = 40; slow.vz = -1;
    for (let i = 0; i < 20; i++) integratePuck(slow, DEFAULT_CONFIG.physics);
    expect(slow.onIce).toBe(true);
  });

  it('the boards reflect the puck and take speed off', () => {
    const pk = makePuck(0, RINK.halfWidth - 0.05);
    pk.vx = 10; pk.vy = 50;
    const hit = boardBounce(pk, DEFAULT_CONFIG.physics);
    expect(hit).toBeCloseTo(50, 6);
    expect(pk.vy).toBeLessThan(0);
    expect(Math.abs(pk.vy)).toBeCloseTo(50 * DEFAULT_CONFIG.physics.boardRestitution, 6);
    expect(pk.y).toBeLessThanOrEqual(RINK.halfWidth);
  });

  it('a puck shot at the end boards bounces back into the rink', () => {
    const pk = makePuck(95, 0);
    pk.vx = 80;
    for (let i = 0; i < 240; i++) { integratePuck(pk, DEFAULT_CONFIG.physics); boardBounce(pk, DEFAULT_CONFIG.physics); }
    expect(pk.vx).toBeLessThan(0);
    expect(pk.x).toBeLessThan(RINK.halfLength);
  });
});

describe('puck motion', () => {
  it('a spinning clean shot still lands on its aim point; a knuckler does not', () => {
    const target = { y: 1.5, z: 2.5 };
    const clean = run(scenario({ release: { x: 55, y: 8 }, target, speedMph: 70, puckMotion: 'clean' }));
    expect(Math.abs(clean.crossY - target.y)).toBeLessThan(0.06);
    expect(Math.abs(clean.crossZ - target.z)).toBeLessThan(0.06);
    let moved = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const k = run(scenario({ release: { x: 55, y: 8 }, target, speedMph: 70, puckMotion: 'knuckle' }), seed);
      const p = k.shot.predicted!;
      if (Math.abs(p.y - target.y) + Math.abs(p.z - target.z) > 0.15) moved++;
      // The predicted location is where it actually went (unless it rang off the frame first).
      if (k.lineCrossTick > 0) {
        expect(Math.abs(k.crossY - p.y)).toBeLessThan(0.02);
        expect(Math.abs(k.crossZ - p.z)).toBeLessThan(0.02);
      }
      // Knuckling moves it, but by inches to a foot or so, not feet.
      expect(Math.abs(p.y - target.y)).toBeLessThan(1.2);
      expect(Math.abs(p.z - target.z)).toBeLessThan(1.2);
    }
    expect(moved).toBeGreaterThan(10);
  });
});

describe('traffic', () => {
  it('a tip redirects the puck toward the tipped target', () => {
    let tipped = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const sim = run(scenario({ traffic: 'tip', target: { y: 0.5, z: 0.4 }, release: { x: 60, y: -10 } }), seed);
      if (sim.shot.traffic !== 'tip') continue;
      expect(sim.redirected).toBe(true);
      expect(sim.lineCrossTick).toBeGreaterThan(0);
      expect(Math.abs(sim.crossY - sim.shot.predicted!.y)).toBeLessThan(0.3);
      tipped++;
    }
    expect(tipped).toBeGreaterThan(20);
  });

  it('a screen stands near the shot path without blocking it', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const sim = run(scenario({ traffic: 'screen', release: { x: 55, y: 12 } }), seed);
      expect(sim.shot.skaters.some((k) => k.role === 'screen')).toBe(true);
      expect(sim.lineCrossTick).toBeGreaterThan(0);
      expect(Math.abs(sim.crossY - sim.shot.predicted!.y)).toBeLessThan(0.02);
    }
  });

  it('one-timer: the pass arrives at the release point on the release tick', () => {
    const sim = createSim(scenario({ preset: 'oneTimer' }), 3, { noGoalie: true });
    expect(sim.shot.oneTimer).toBe(true);
    expect(sim.shot.skaters[0].role).toBe('passer');
    while (sim.tick <= sim.shot.releaseTick - sim.shot.passTicks) step(sim, none);
    expect(sim.puck.x).toBeCloseTo(sim.shot.start.x, 6);
    while (sim.tick < sim.shot.releaseTick) step(sim, none);
    // One tick before release it is one tick's travel away; the release tick puts it on the stick.
    const pass = Math.hypot(sim.shot.release.x - sim.shot.start.x, sim.shot.release.y - sim.shot.start.y) / sim.shot.passTicks;
    expect(Math.hypot(sim.puck.x - sim.shot.release.x, sim.puck.y - sim.shot.release.y)).toBeCloseTo(pass, 6);
  });
});

describe('rebounds', () => {
  it('a shot into the pads rebounds out; a shot into the glove is caught', () => {
    // Butterfly, shot low near the center: pads.
    const pads = run(scenario({ release: { x: 65, y: 0 }, target: { y: 0.8, z: 0.3 }, speedMph: 70 }), 5, false, { keys: KEY.BUTTERFLY, aimLat: 0, aimH: 0 });
    const pr = getResult(pads)!;
    expect(pr.outcome).toBe('save');
    expect(pr.contactPart?.startsWith('pad')).toBe(true);
    expect(pr.rebound).toBe(true);
    expect(pr.reboundMph).toBeGreaterThan(5);
    expect(pads.puck.x).toBeLessThan(RINK.goalLineX - 1); // came back out

    // Glove up and out at the glove-side high target.
    const aim: InputState = { keys: 0, aimLat: Math.round(-1.6 * AIM_UNITS_PER_FT), aimH: Math.round(3.1 * AIM_UNITS_PER_FT) };
    let caught = 0;
    for (let y = -2.6; y <= -1.4; y += 0.2) {
      const sim = run(scenario({ release: { x: 60, y: 0 }, target: { y, z: 3.2 }, speedMph: 60 }), 5, false, aim);
      const r = getResult(sim)!;
      if (r.contactPart === PART_NAMES[GLOVE]) {
        caught++;
        expect(r.outcome).toBe('save');
        expect(r.rebound).toBe(false);
      }
    }
    expect(caught).toBeGreaterThan(0);
  });
});

describe('determinism with Milestone 2 shots', () => {
  it('every preset, traffic and puck motion replays identically', () => {
    for (const preset of ['point', 'slot', 'breakaway', 'oneTimer'] as const) {
      for (const traffic of [null, 'screen', 'tip', 'deflection'] as const) {
        for (const puckMotion of [null, 'wobble', 'knuckle'] as const) {
          const replay: Replay = {
            version: 1, seed: 424242,
            scenario: scenario({ preset, difficulty: 'hard', traffic, puckMotion }),
            inputs: [{ tick: 100, keys: KEY.BUTTERFLY, aimLat: 200, aimH: 300 }, { tick: 400, keys: KEY.LEFT, aimLat: -300, aimH: 700 }],
          };
          const a = runReplay(replay);
          const b = runReplay(JSON.parse(JSON.stringify(replay)) as Replay);
          expect(JSON.stringify({ r: b.result, p: b.sim.puck, e: b.sim.events })).toBe(JSON.stringify({ r: a.result, p: a.sim.puck, e: a.sim.events }));
        }
      }
    }
  });
});

describe('expected goals', () => {
  const base = { angleDeg: 0, speedMph: 70, type: 'wrist', traffic: 'none', puckMotion: 'clean', oneTimer: false } as const;
  it('closer, straighter, screened and tipped shots score more often', () => {
    const xg = (o: Partial<Parameters<typeof expectedGoal>[1]>) => expectedGoal(DEFAULT_CONFIG, { ...base, distanceFt: 20, ...o });
    expect(xg({ distanceFt: 10 })).toBeGreaterThan(xg({ distanceFt: 40 }));
    expect(xg({ angleDeg: 0 })).toBeGreaterThan(xg({ angleDeg: 50 }));
    expect(xg({ traffic: 'screen' })).toBeGreaterThan(xg({}));
    expect(xg({ traffic: 'tip' })).toBeGreaterThan(xg({}));
    for (const d of [3, 20, 60, 150]) {
      const v = xg({ distanceFt: d });
      expect(v).toBeGreaterThan(0);
      expect(v).toBeLessThan(1);
    }
  });
});
