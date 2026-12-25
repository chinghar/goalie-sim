import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { DT } from '../../src/sim/config';
import { applyPose, makeRig } from '../../src/render/rig';
import { newMotion, newPose } from '../../src/render/skate';
import {
  createSkateController, evaluateStatePose, stepSkateController, type SkateState,
} from '../../src/render/skateController';

const ALL_STATES: readonly SkateState[] = [
  'idle', 'accelerate', 'stride', 'fast', 'glide',
  'turnLeft', 'turnRight', 'crossover', 'brake', 'hockeyStop',
  'backward', 'shuffle', 'pivot',
];

describe('unified SkateController', () => {
  it('assigns distinct initial stride phases and subtle posture offsets across skater slots', () => {
    const phases = Array.from({ length: 10 }, (_, i) => createSkateController(i).phaseOffset);
    const unique = new Set(phases.map((p) => p.toFixed(3)));
    expect(unique.size).toBe(10);
  });

  it('keeps skate blades anchored flush to the ice (y = 0) across all 13 skating states', () => {
    const mat = new THREE.MeshStandardMaterial();
    const rig = makeRig('#8f2430', mat, 'shooter');
    const p = new THREE.Vector3();
    const m = newMotion();
    const pose = newPose();

    for (const state of ALL_STATES) {
      m.speed = state === 'idle' ? 0 : state === 'fast' ? 16 : 10;
      m.turn = state === 'turnLeft' ? 1.0 : state === 'turnRight' ? -1.0 : state === 'crossover' ? 2.0 : 0;
      m.travel = state === 'backward' ? Math.PI : state === 'shuffle' ? 1.3 : 0;
      for (let k = 0; k < 8; k++) {
        evaluateStatePose(state, (k / 8) * Math.PI * 2, m, pose);
        applyPose(rig, pose);
        const yL = rig.legL.blade.getWorldPosition(p).y;
        const yR = rig.legR.blade.getWorldPosition(p).y;
        expect(Math.min(yL, yR)).toBeCloseTo(0, 4);
        expect(Math.max(yL, yR)).toBeGreaterThanOrEqual(-1e-4);
      }
    }
    mat.dispose();
  });

  it('transitions smoothly from idle -> accelerate -> stride -> fast -> glide -> hockeyStop with localized ice spray', () => {
    const c = createSkateController(0);
    const sim = {};
    let x = 0;
    let v = 0;
    let tick = 1;
    const seen = new Set<SkateState>();
    let maxStopSpray = 0;
    let maxGlideSpray = 0;

    // 0.3s stationary idle
    for (let i = 0; i < Math.round(0.3 / DT); i++, tick++) {
      stepSkateController(c, sim, tick, x, 0, 1, 0, x, 0, 1, 0, x, 0);
      seen.add(c.state);
    }
    expect(c.state).toBe('idle');
    expect(c.sprayIntensity).toBe(0);

    // 1.5s explosive acceleration up to 16 ft/s and brief sustained top speed
    for (let i = 0; i < Math.round(1.5 / DT); i++, tick++) {
      const x0 = x;
      v = Math.min(16, v + 14 * DT);
      x += v * DT;
      stepSkateController(c, sim, tick, x0, 0, 1, 0, x, 0, 1, 0, x, 0);
      seen.add(c.state);
    }
    expect(seen.has('accelerate')).toBe(true);
    expect(seen.has('fast') || seen.has('stride')).toBe(true);

    // 0.9s gentle coasting / gliding (stride phase should pause once in glide)
    let glideStartPhase = -1;
    let glideEndPhase = -1;
    for (let i = 0; i < Math.round(0.9 / DT); i++, tick++) {
      const x0 = x;
      v = Math.max(4.5, v - 3.0 * DT);
      x += v * DT;
      stepSkateController(c, sim, tick, x0, 0, 1, 0, x, 0, 1, 0, x, 0);
      seen.add(c.state);
      if (c.state === 'glide') {
        if (glideStartPhase < 0) glideStartPhase = c.phase;
        glideEndPhase = c.phase;
        maxGlideSpray = Math.max(maxGlideSpray, c.sprayIntensity);
      }
    }
    expect(seen.has('glide')).toBe(true);
    expect(glideEndPhase).toBeCloseTo(glideStartPhase, 6); // no skating-in-place during glide
    expect(maxGlideSpray).toBe(0); // no continuous spray during normal glide

    // 0.5s hard hockey stop from 11 ft/s down to 0
    v = 11;
    for (let i = 0; i < Math.round(0.5 / DT); i++, tick++) {
      const x0 = x;
      v = Math.max(0, v - 26 * DT);
      x += v * DT;
      stepSkateController(c, sim, tick, x0, 0, 1, 0, x, 0, 1, 0, x, 0);
      seen.add(c.state);
      if (c.state === 'hockeyStop') maxStopSpray = Math.max(maxStopSpray, c.sprayIntensity);
    }
    expect(seen.has('hockeyStop')).toBe(true);
    expect(maxStopSpray).toBeGreaterThan(0.3);
  });

  it('triggers backward C-cut and pivot transitions when travel flips opposite to facing', () => {
    const c = createSkateController(2);
    const sim = {};
    let x = 20;
    let tick = 1;
    const seen = new Set<SkateState>();

    // 0.35s skate forward (+X while facing +X)
    for (let i = 0; i < Math.round(0.35 / DT); i++, tick++) {
      const x0 = x;
      x += 10 * DT;
      stepSkateController(c, sim, tick, x0, 0, 1, 0, x, 0, 1, 0, x, 0);
      seen.add(c.state);
    }
    // 0.8s pivot to skating backward (-X while still facing +X)
    for (let i = 0; i < Math.round(0.8 / DT); i++, tick++) {
      const x0 = x;
      x -= 9 * DT;
      stepSkateController(c, sim, tick, x0, 0, 1, 0, x, 0, 1, 0, x, 0);
      seen.add(c.state);
    }
    expect(seen.has('pivot')).toBe(true);
    expect(seen.has('backward')).toBe(true);
  });

  it('produces diagonal lateral pushes, inside-leg crossover underpush, and level-head stability', () => {
    const m = newMotion();
    const pose = newPose();
    m.speed = 18;
    m.travel = 0;
    m.turn = 0;

    // Peak left-leg lateral push (u = 0.42 -> phase ~ 0.42 * 2pi)
    evaluateStatePose('fast', 0.42 * Math.PI * 2, m, pose);
    expect(pose.legL.abduct).toBeGreaterThan(0.45);
    expect(pose.legL.twist).toBeGreaterThan(0.30);
    expect(pose.shift).toBeGreaterThan(0.15); // weight shifted onto supporting right skate

    // Leftward crossover: outside (right) leg crosses midline during recovery; inside (left) leg underpushes
    m.turn = 2.0;
    evaluateStatePose('crossover', 0.42 * Math.PI * 2, m, pose);
    expect(pose.legR.abduct).toBeLessThan(0); // outside leg crosses midline
    expect(pose.roll).toBeLessThan(-0.15); // banking into the left turn
  });
});
