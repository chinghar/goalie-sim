import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../../src/sim/config';
import { PLAY_PRESETS } from '../../src/sim/plays';
import { makeScenario } from '../../src/sim/scenario';
import type { InputState } from '../../src/sim/input';
import { createSim, step } from '../../src/sim/sim';
import { S_SIZE, S_SKATERS, SKATER_FIELDS, writeSnapshot } from '../../src/sim/snapshot';

const idle: InputState = { keys: 0, aimLat: 0, aimH: 0 };

describe('dynamic 5v5 skater movement', () => {
  it('non-breakaway presets move skaters smoothly pre-release, arrive on target, and glide post-release', () => {
    for (const preset of ['point', 'slot', 'oneTimer'] as const) {
      const sim = createSim(makeScenario(preset, 'medium'), 42);
      expect(sim.shot.skaters.length).toBeGreaterThanOrEqual(7);

      const s0 = new Float64Array(S_SIZE);
      const sRel = new Float64Array(S_SIZE);
      const sPost = new Float64Array(S_SIZE);
      writeSnapshot(sim, s0);

      while (sim.tick < sim.shot.releaseTick) step(sim, idle);
      writeSnapshot(sim, sRel);

      const postTarget = sim.shot.releaseTick + 120; // 0.5 s after release
      while (sim.tick < postTarget && sim.phase !== 'done') step(sim, idle);
      writeSnapshot(sim, sPost);

      let movedPre = 0;
      let movedPost = 0;
      for (let i = 0; i < sim.shot.skaters.length; i++) {
        const o = S_SKATERS + i * SKATER_FIELDS;
        const k = sim.shot.skaters[i]!;
        const dPre = Math.hypot(sRel[o]! - s0[o]!, sRel[o + 1]! - s0[o + 1]!);
        const dPost = Math.hypot(sPost[o]! - sRel[o]!, sPost[o + 1]! - sRel[o + 1]!);
        if (dPre > 1.0) movedPre++;
        if (dPost > 0.3) movedPost++;
        // At releaseTick, every skater arriving at releaseTick lands on their exact target (x, y).
        if (k.arriveTick === sim.shot.releaseTick) {
          expect(Math.hypot(sRel[o]! - k.x, sRel[o + 1]! - k.y)).toBeLessThan(1e-6);
        }
      }
      expect(movedPre).toBeGreaterThanOrEqual(6);
      expect(movedPost).toBeGreaterThanOrEqual(5);
    }
  });

  it('scripted plays glide non-rebounder skaters after release instead of freezing', () => {
    const sim = createSim({ ...makeScenario('slot', 'medium'), play: PLAY_PRESETS.crossIce }, 17);
    const sRel = new Float64Array(S_SIZE);
    const sPost = new Float64Array(S_SIZE);
    while (sim.tick < sim.shot.releaseTick) step(sim, idle);
    writeSnapshot(sim, sRel);

    const postTarget = sim.shot.releaseTick + 96; // 0.4 s after release
    while (sim.tick < postTarget && sim.phase !== 'done') step(sim, idle);
    writeSnapshot(sim, sPost);

    let glided = 0;
    for (let i = 0; i < 9; i++) {
      const o = S_SKATERS + i * SKATER_FIELDS;
      if (sRel[o + 4] === 0) continue;
      if (Math.hypot(sPost[o]! - sRel[o]!, sPost[o + 1]! - sRel[o + 1]!) > 0.2) glided++;
    }
    expect(glided).toBeGreaterThanOrEqual(2);
  });

  it('breakaway stays 1-on-0 and snapshots remain 100% deterministic', () => {
    const brk = createSim(makeScenario('breakaway', 'medium'), 7, { config: DEFAULT_CONFIG });
    expect(brk.shot.skaters.length).toBe(0);

    const a = createSim(makeScenario('slot', 'medium'), 99);
    const b = createSim(makeScenario('slot', 'medium'), 99);
    const sa = new Float64Array(S_SIZE);
    const sb = new Float64Array(S_SIZE);
    for (let t = 0; t < a.shot.releaseTick + 60; t++) {
      step(a, idle);
      step(b, idle);
    }
    writeSnapshot(a, sa);
    writeSnapshot(b, sb);
    expect(Array.from(sa)).toEqual(Array.from(sb));
  });
});
