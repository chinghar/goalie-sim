import { describe, expect, it } from 'vitest';
import { AIM_UNITS_PER_FT, PART_NAMES, PUCK, RINK, type StanceId } from '../../src/sim/config';
import { KEY, type InputState } from '../../src/sim/input';
import { PUCK_REST_Z } from '../../src/sim/puck';
import { createRng, nextFloat, pick, range } from '../../src/sim/rng';
import { sdf, type Box } from '../../src/sim/shapes';
import { createSim, getResult, step } from '../../src/sim/sim';
import { scenario } from './helpers';

const STANCE_KEYS: Record<StanceId, number> = {
  standing: KEY.STAND, crouch: 0, butterfly: KEY.BUTTERFLY, postL: KEY.POST_L, postR: KEY.POST_R,
};
const TARGET_PARTS = ['padL', 'padR', 'torso', 'head', 'glove', 'blocker'] as const;

/** Independent check: does the no-goalie flight path, densely sampled, pass through the box? */
function pathBlocked(seed: number, sc: ReturnType<typeof scenario>, box: Box): boolean {
  const ghost = createSim(sc, seed, { noGoalie: true });
  const none: InputState = { keys: 0, aimLat: 0, aimH: 0 };
  let px = ghost.puck.x, py = ghost.puck.y, pz = ghost.puck.z;
  while (ghost.phase !== 'done' && ghost.tick < ghost.shot.releaseTick + 480) {
    step(ghost, none);
    if (ghost.tick > ghost.shot.releaseTick) {
      for (let k = 1; k <= 64; k++) {
        const f = k / 64;
        if (sdf(box, px + (ghost.puck.x - px) * f, py + (ghost.puck.y - py) * f, pz + (ghost.puck.z - pz) * f) <= PUCK.radius - 0.02) return true;
      }
    }
    px = ghost.puck.x; py = ghost.puck.y; pz = ghost.puck.z;
    if (ghost.outcome) break;
  }
  return false;
}

describe('swept collision', () => {
  it('1,000 shots at 100 mph aimed at blocked areas produce zero pass-throughs', () => {
    const r = createRng(2024);
    let shots = 0, attempts = 0, passThroughs = 0;
    const outcomes: Record<string, number> = {};
    while (shots < 1000) {
      attempts++;
      const seed = 1000 + attempts;
      const stance = pick(r, ['standing', 'crouch', 'butterfly', 'postL', 'postR'] as const);
      const input: InputState = {
        keys: STANCE_KEYS[stance] | (nextFloat(r) < 0.3 ? KEY.OUT : 0),
        aimLat: Math.round(range(r, -2.5, 2.5) * AIM_UNITS_PER_FT),
        aimH: Math.round(range(r, 0.5, 4.5) * AIM_UNITS_PER_FT),
      };
      const release = { x: range(r, 50, 80), y: range(r, -22, 22) };
      const partName = pick(r, TARGET_PARTS);
      const base = scenario({ speedMph: 100, shotType: 'snap', release, target: { y: 0, z: 1 }, readySeconds: 2 });

      // Find where the goalie part is at release, then aim through its center.
      const probe = createSim(base, seed);
      while (probe.tick < probe.shot.releaseTick) step(probe, input);
      const part = probe.goalie.boxes[PART_NAMES.indexOf(partName)];
      const box: Box = { ...part };
      const f = (RINK.goalLineX - release.x) / (box.cx - release.x);
      if (!(f > 1)) continue; // part not between shooter and goal line
      const target = { y: release.y + (box.cy - release.y) * f, z: PUCK_REST_Z + (box.cz - PUCK_REST_Z) * f };
      if (Math.abs(target.y) > 2.75 || target.z < 0.1 || target.z > 3.75) continue;
      const sc = { ...base, target };
      if (!pathBlocked(seed, sc, box)) continue; // not actually a blocked area

      const sim = createSim(sc, seed);
      while (sim.phase !== 'done') step(sim, input);
      const res = getResult(sim)!;
      outcomes[res.outcome] = (outcomes[res.outcome] ?? 0) + 1;
      // A pass-through is a shot the goalie never touched. (A rebound off the goalie can still go in.)
      if (res.contactPart === null) passThroughs++;
      shots++;
    }
    expect(passThroughs).toBe(0);
    expect(outcomes.save ?? 0).toBeGreaterThan(950);
  }, 30_000); // 1,000 full sims; can pass 5 s when the suite runs in parallel
});
