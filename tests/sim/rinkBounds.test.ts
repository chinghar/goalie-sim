import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, RINK } from '../../src/sim/config';
import type { InputState } from '../../src/sim/input';
import { createRng } from '../../src/sim/rng';
import { compilePossession, POSSESSION_SCENARIOS } from '../../src/sim/possession';
import { clampPointToRink, isInsideRink, SKATER_WALL_MARGIN } from '../../src/sim/rinkBounds';
import { makeScenario } from '../../src/sim/scenario';
import { createSim, step } from '../../src/sim/sim';
import { S_SIZE, S_SKATERS, SKATER_FIELDS, MAX_SKATERS, writeSnapshot } from '../../src/sim/snapshot';

const ZERO_INPUT: InputState = { keys: 0, aimLat: 0, aimH: 0 };

describe('hard NHL rounded-corner rink wall boundaries', () => {
  it('projects corner points strictly inside all 4 rounded 28 ft corners and straight boards', () => {
    const out = new Float64Array(4);
    const probes: [number, number][] = [
      [96, 39], [96, -39], [-96, 39], [-96, -39], // deep outside rounded corners
      [105, 0], [-105, 0], [0, 48], [0, -48],     // outside straight end/side boards
    ];
    for (const [x, y] of probes) {
      const hit = clampPointToRink(x, y, SKATER_WALL_MARGIN, out);
      expect(hit).toBe(true);
      expect(isInsideRink(out[0]!, out[1]!, SKATER_WALL_MARGIN)).toBe(true);
      // Inward normal is unit-length
      const nLen = Math.sqrt(out[2]! * out[2]! + out[3]! * out[3]!);
      expect(nLen).toBeCloseTo(1, 5);
    }
    // Interior point is untouched
    expect(clampPointToRink(55, 10, SKATER_WALL_MARGIN, out)).toBe(false);
    expect(out[0]).toBe(55);
    expect(out[1]).toBe(10);
  });

  it('keeps every skater strictly inside the rounded boards across all 10 possession scenarios and loose-puck play', () => {
    const snap = new Float64Array(S_SIZE);
    for (let s = 0; s < POSSESSION_SCENARIOS.length; s++) {
      const sc = POSSESSION_SCENARIOS[s]!;
      const res = compilePossession(DEFAULT_CONFIG, sc, 'college', createRng(100 + s));
      const cp = res.play;
      // Check every compiled track tick
      for (let t = 0; t <= cp.releaseTick; t += 12) {
        for (let i = 0; i < cp.n; i++) {
          const o = (t * cp.n + i) * 4;
          expect(
            isInsideRink(cp.track[o]!, cp.track[o + 1]!, 2.0),
            `scenario=${sc} t=${t} skater=${i} pos=(${cp.track[o]!.toFixed(1)}, ${cp.track[o + 1]!.toFixed(1)})`,
          ).toBe(true);
        }
      }
      // Also run live simulation through loose-puck scramble and verify every rendered snapshot slot
      const sim = createSim({ ...makeScenario('slot', 'college'), possession: sc }, 200 + s);
      for (let t = 0; t < 360 && sim.phase !== 'done'; t++) {
        step(sim, ZERO_INPUT);
        if (t % 20 === 0) {
          writeSnapshot(sim, snap);
          for (let k = 0; k < MAX_SKATERS; k++) {
            const o = S_SKATERS + k * SKATER_FIELDS;
            if (snap[o + 4] === 0) continue;
            expect(isInsideRink(snap[o]!, snap[o + 1]!, 2.0)).toBe(true);
            expect(Math.abs(snap[o]!)).toBeLessThanOrEqual(RINK.halfLength - 2.0 + 1e-3);
            expect(Math.abs(snap[o + 1]!)).toBeLessThanOrEqual(RINK.halfWidth - 2.0 + 1e-3);
          }
        }
      }
    }
  });
});
