import { DEFAULT_CONFIG, DT, PART_COUNT } from './config';
import { dcos, dsin } from './math';
import { goalieEye } from './goalie';
import type { Sim } from './sim';

// Flat render snapshot. The renderer keeps two and blends them, without allocating.
export const S_PUCK = 0; // x y z
export const S_GOALIE = 3; // x y alpha
export const S_PARTS = 6; // per part: world center xyz, half extents (fwd, lat, z)
// carry x, y, face cos, face sin, phase, progress, hand (+1 R, -1 L), shot type index, skating (1/0)
export const S_SHOOTER = S_PARTS + PART_COUNT * 6;
export const S_EYE = S_SHOOTER + 9; // x y z
export const S_LOOK = S_EYE + 3; // extra head pitch down, radians
export const S_PUCK_TILT = S_LOOK + 1; // wobble tilt about two horizontal axes, radians
/**
 * Other skaters: per slot x, y, face cos, face sin, role (0 none, 1 screen, 2 tip, 3 passer, 4 defender),
 * animation 0..1, then the stick blade's x, y, z.
 */
export const S_SKATERS = S_PUCK_TILT + 2;
export const MAX_SKATERS = 2;
export const SKATER_FIELDS = 9;
export const S_SIZE = S_SKATERS + MAX_SKATERS * SKATER_FIELDS;

/** Indices that hold discrete values and must not be blended. */
export const S_DISCRETE = [
  S_SHOOTER + 4, S_SHOOTER + 6, S_SHOOTER + 7, S_SHOOTER + 8,
  ...Array.from({ length: MAX_SKATERS }, (_, i) => S_SKATERS + i * SKATER_FIELDS + 4),
] as const;

export const PHASE_CODE = { ready: 0, approach: 1, windup: 2, flight: 3, resolved: 3, done: 3 } as const;
const TYPE_CODE = { wrist: 0, snap: 1, slap: 2, backhand: 3 } as const;
const ROLE_CODE = { screen: 1, tip: 2, passer: 3, defender: 4 } as const;
const FOLLOW_TICKS = 120;
const TILT_MAX = 0.5;
const KNUCKLE_AMP = DEFAULT_CONFIG.puckMotion.knuckle.amp;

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
  // A one-timer shooter waits at the release point; otherwise the shooter carries the puck.
  const carried = phase < 3 && !sh.oneTimer;
  b[S_SHOOTER] = carried ? pk.x : sh.release.x;
  b[S_SHOOTER + 1] = carried ? pk.y : sh.release.y;
  b[S_SHOOTER + 2] = sh.faceCos; b[S_SHOOTER + 3] = sh.faceSin;
  b[S_SHOOTER + 4] = phase; b[S_SHOOTER + 5] = progress < 0 ? 0 : progress > 1 ? 1 : progress;
  b[S_SHOOTER + 6] = sh.handedness === 'R' ? 1 : -1;
  b[S_SHOOTER + 7] = TYPE_CODE[sh.type];
  b[S_SHOOTER + 8] = sh.oneTimer ? 0 : 1;
  goalieEye(g, b, S_EYE);
  b[S_LOOK] = g.look;
  // A wobbling puck rocks about two horizontal axes, in step with its swerve.
  if (pk.wobA > 0) {
    const tt = pk.age * DT, k = TILT_MAX * (pk.wobA / KNUCKLE_AMP);
    b[S_PUCK_TILT] = k * dsin(pk.wobW * tt + pk.wobP);
    b[S_PUCK_TILT + 1] = k * dcos(pk.wobW * 1.37 * tt + 2 * pk.wobP);
  } else {
    b[S_PUCK_TILT] = 0;
    b[S_PUCK_TILT + 1] = 0;
  }
  for (let i = 0; i < MAX_SKATERS; i++) {
    const o = S_SKATERS + i * SKATER_FIELDS;
    const k = i < sh.skaters.length ? sh.skaters[i] : null;
    if (!k) { b[o + 4] = 0; continue; }
    b[o] = k.x; b[o + 1] = k.y; b[o + 2] = k.faceCos; b[o + 3] = k.faceSin;
    b[o + 4] = ROLE_CODE[k.role];
    // Passer: the pass swing around the pass tick. Others: 0 before release, then 1.
    const passTick = sh.releaseTick - sh.passTicks;
    const anim = k.role === 'passer' ? (t - passTick + 30) / 60 : (t - sh.releaseTick) / 30;
    b[o + 5] = anim < 0 ? 0 : anim > 1 ? 1 : anim;
    if (sh.blade && (k.role === 'tip' || k.role === 'defender')) {
      b[o + 6] = sh.blade.x; b[o + 7] = sh.blade.y; b[o + 8] = sh.blade.z;
    } else if (k.role === 'passer') {
      b[o + 6] = sh.start.x; b[o + 7] = sh.start.y; b[o + 8] = 0.05 + 1.5 * b[o + 5] * b[o + 5];
    } else {
      b[o + 6] = k.x + k.faceCos * 1.8; b[o + 7] = k.y + k.faceSin * 1.8; b[o + 8] = 0.05;
    }
  }
}
