import { PART_COUNT } from './config';
import { goalieEye } from './goalie';
import type { Sim } from './sim';

// Flat render snapshot. The renderer keeps two and blends them, without allocating.
export const S_PUCK = 0; // x y z
export const S_GOALIE = 3; // x y alpha
export const S_PARTS = 6; // per part: world center xyz, half extents (fwd, lat, z)
export const S_SHOOTER = S_PARTS + PART_COUNT * 6; // carry x, y, face cos, face sin, phase, progress, hand (+1 R, -1 L), shot type index
export const S_EYE = S_SHOOTER + 8; // x y z
export const S_LOOK = S_EYE + 3; // extra head pitch down, radians
export const S_SIZE = S_LOOK + 1;

/** Indices that hold discrete values and must not be blended. */
export const S_DISCRETE = [S_SHOOTER + 4, S_SHOOTER + 6, S_SHOOTER + 7] as const;

export const PHASE_CODE = { ready: 0, approach: 1, windup: 2, flight: 3, resolved: 3, done: 3 } as const;
const TYPE_CODE = { wrist: 0, snap: 1, slap: 2, backhand: 3 } as const;
const FOLLOW_TICKS = 120;

export function writeSnapshot(sim: Sim, b: Float64Array): void {
  const pk = sim.puck, g = sim.goalie, sh = sim.shot;
  b[S_PUCK] = pk.x; b[S_PUCK + 1] = pk.y; b[S_PUCK + 2] = pk.z;
  b[S_GOALIE] = g.x; b[S_GOALIE + 1] = g.y; b[S_GOALIE + 2] = g.alpha;
  for (let i = 0; i < PART_COUNT; i++) {
    const o = S_PARTS + i * 6;
    b[o] = g.world[i * 3]; b[o + 1] = g.world[i * 3 + 1]; b[o + 2] = g.world[i * 3 + 2];
    b[o + 3] = g.local[i * 6 + 3]; b[o + 4] = g.local[i * 6 + 4]; b[o + 5] = g.local[i * 6 + 5];
  }
  const t = sim.tick;
  const approachEnd = sh.readyTicks + sh.approachTicks;
  const phase = PHASE_CODE[sim.phase];
  let progress: number;
  if (phase === 0) progress = sh.readyTicks > 0 ? t / sh.readyTicks : 1;
  else if (phase === 1) progress = (t - sh.readyTicks) / Math.max(1, sh.approachTicks);
  else if (phase === 2) progress = (t - approachEnd) / Math.max(1, sh.windupTicks);
  else progress = Math.min(1, (t - sh.releaseTick) / FOLLOW_TICKS);
  const carried = phase < 3;
  b[S_SHOOTER] = carried ? pk.x : sh.release.x;
  b[S_SHOOTER + 1] = carried ? pk.y : sh.release.y;
  b[S_SHOOTER + 2] = sh.faceCos; b[S_SHOOTER + 3] = sh.faceSin;
  b[S_SHOOTER + 4] = phase; b[S_SHOOTER + 5] = progress < 0 ? 0 : progress > 1 ? 1 : progress;
  b[S_SHOOTER + 6] = sh.handedness === 'R' ? 1 : -1;
  b[S_SHOOTER + 7] = TYPE_CODE[sh.type];
  goalieEye(g, b, S_EYE);
  b[S_LOOK] = g.look;
}
