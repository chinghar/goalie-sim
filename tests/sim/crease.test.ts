import { expect, it } from 'vitest';
import { createOvertimeSim, stepOvertime } from '../../src/ot/sim';
import { DEFAULT_CONFIG } from '../../src/sim/config';
import { POSSESSION_SCENARIOS } from '../../src/sim/possession';
import { clampPointOutsideCrease, creaseGap, puckInCrease } from '../../src/sim/rinkBounds';
import { makeScenario } from '../../src/sim/scenario';
import { createSim, step } from '../../src/sim/sim';

const INPUT = { keys: 0, aimLat: 0, aimH: 0 };
const ROOM = DEFAULT_CONFIG.skating.creaseRoomFt;

it('measures the distance to the painted crease', () => {
  expect(creaseGap(82, 0)).toBeCloseTo(1); // 7 ft out, the arc is at 6
  expect(creaseGap(88, 5)).toBeCloseTo(1); // beside the straight edge at 4
  expect(creaseGap(86, 0)).toBeCloseTo(-3);
  expect(puckInCrease(86, 0)).toBe(true);
  expect(puckInCrease(90, 0)).toBe(false); // behind the goal line
});

it('stops a skater at the crease, and eases out one who is already inside', () => {
  const out = new Float64Array(4);
  expect(clampPointOutsideCrease(83.5, 0.5, 81, 0.5, ROOM, 0.03, out)).toBe(true);
  expect(creaseGap(out[0]!, out[1]!)).toBeCloseTo(ROOM);
  expect(clampPointOutsideCrease(88, -4.1, 88, -6, ROOM, 0.03, out)).toBe(true);
  expect([out[0], out[1]]).toEqual([88, -4 - ROOM]);
  // Inside: only ever `ease` further out than before, never a jump to the edge.
  expect(clampPointOutsideCrease(86, 1, 86, 1, ROOM, 0.03, out)).toBe(true);
  expect(Math.hypot(out[0]! - 86, out[1]! - 1)).toBeCloseTo(0.03);
  expect(clampPointOutsideCrease(80, 0, 81, 0, ROOM, 0.03, out)).toBe(false);
});

it('keeps every skater out of the crease in all 5-on-5 plays, unless they went in for a puck there', () => {
  for (const possession of POSSESSION_SCENARIOS) for (let seed = 1; seed <= 6; seed++) {
    const sim = createSim({ ...makeScenario('slot', 'college'), possession }, seed * 101);
    let puckWasIn = false;
    for (let t = 0; t < 240 * 14 && sim.phase !== 'done'; t++) {
      step(sim, INPUT);
      puckWasIn ||= puckInCrease(sim.puck.x, sim.puck.y);
      const pos = sim.playPos!;
      if (!puckWasIn) for (let o = 0; o < pos.length; o += 4) {
        const gap = pos[o]! < 89 ? creaseGap(pos[o]!, pos[o + 1]!) : 1;
        expect(gap, `${possession} seed ${seed} tick ${t} skater ${o / 4}`).toBeGreaterThan(0);
      }
    }
  }
});

it('keeps overtime skaters out of both creases', () => {
  let inside = 0, ticks = 0;
  for (let seed = 1; seed <= 4; seed++) {
    const sim = createOvertimeSim(seed * 7919, 'college');
    for (let t = 0; t < 240 * 45 && !sim.winner; t++, ticks++) {
      stepOvertime(sim, null);
      if (!puckInCrease(Math.abs(sim.puck.x), sim.puck.y) && sim.skaters.some((k) => puckInCrease(Math.abs(k.x), k.y))) inside++;
    }
  }
  expect(inside / ticks).toBeLessThan(0.005); // only someone on the way out after a puck there
});
