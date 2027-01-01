import { bladeY } from './bench';
import { DEFAULT_CONFIG, DT, PART_COUNT } from './config';
import { dcos, dsin } from './math';
import { goalieEye } from './goalie';
import { clampPointOutsideGoal, clampPointToRink, SKATER_GOAL_MARGIN, SKATER_WALL_MARGIN } from './rinkBounds';
import { skaterAt } from './shot';
import { puckCarrier, type Sim } from './sim';

const skaterTmp = new Float64Array(4);
const snapWallTmp = new Float64Array(4);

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
export const MAX_SKATERS = 10; // a play has up to 11 skaters (6v5 empty net); one is the shooter
export const SKATER_FIELDS = 9;
/** 1 when the goalie catches with the right hand, else 0. */
export const S_CATCHES_RIGHT = S_SKATERS + MAX_SKATERS * SKATER_FIELDS;
/** After a goal: 1 celebrating, -1 beaten, 0 neither. The shooter first, then the other skaters' slots. */
export const S_MOOD = S_CATCHES_RIGHT + 1;
/** The light on a goal scorer: x, y, brightness 0..1. */
export const S_LIGHT = S_MOOD + 1 + MAX_SKATERS;
export const S_SIZE = S_LIGHT + 3;

/** Indices that hold discrete values and must not be blended. */
export const S_DISCRETE = [
  S_CATCHES_RIGHT,
  S_SHOOTER + 4, S_SHOOTER + 6, S_SHOOTER + 7, S_SHOOTER + 8,
  ...Array.from({ length: MAX_SKATERS }, (_, i) => S_SKATERS + i * SKATER_FIELDS + 4),
] as const;

export const PHASE_CODE = { ready: 0, approach: 1, windup: 2, flight: 3, resolved: 3, done: 3 } as const;
const TYPE_CODE = { wrist: 0, snap: 1, slap: 2, backhand: 3 } as const;
const ROLE_CODE = { screen: 1, tip: 2, passer: 3, defender: 4 } as const;
const FOLLOW_TICKS = 120;
const TILT_MAX = 0.5;
const KNUCKLE_AMP = DEFAULT_CONFIG.puckMotion.knuckle.amp;
const { carryForward: CF, carryLateral: CL } = DEFAULT_CONFIG.shooter;

export function writeSnapshot(sim: Sim, b: Float64Array): void {
  const pk = sim.puck, g = sim.goalie, sh = sim.shot;
  b[S_PUCK] = pk.x; b[S_PUCK + 1] = pk.y; b[S_PUCK + 2] = pk.z;
  b[S_GOALIE] = g.x; b[S_GOALIE + 1] = g.y; b[S_GOALIE + 2] = g.alpha;
  b[S_CATCHES_RIGHT] = g.catches === 'R' ? 1 : 0;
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
  b.fill(0, S_MOOD);
  if (sh.play) writePlay(sim, b, t, phase);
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
  if (sh.play) return;
  for (let i = 0; i < MAX_SKATERS; i++) {
    const o = S_SKATERS + i * SKATER_FIELDS;
    const k = i < sh.skaters.length ? sh.skaters[i] : null;
    if (!k) { b[o + 4] = 0; continue; }
    skaterAt(k, t, pk.x, pk.y, skaterTmp);
    const sx = skaterTmp[0]!, sy = skaterTmp[1]!, fc = skaterTmp[2]!, fs = skaterTmp[3]!;
    b[o] = sx; b[o + 1] = sy; b[o + 2] = fc; b[o + 3] = fs;
    b[o + 4] = ROLE_CODE[k.role];
    // Passer: the pass swing around the pass tick. Others: 0 before release, then 1.
    const passTick = sh.releaseTick - sh.passTicks;
    const anim = k.role === 'passer' ? (t - passTick + 30) / 60 : (t - sh.releaseTick) / 30;
    b[o + 5] = anim < 0 ? 0 : anim > 1 ? 1 : anim;
    const dxp = pk.x - sx, dyp = pk.y - sy;
    const distPuckSq = dxp * dxp + dyp * dyp;
    const inFront = dxp * fc + dyp * fs > -0.4;
    if (sh.blade && (k.role === 'tip' || k.role === 'defender') && t >= sh.releaseTick - 36 && (sx - sh.blade.x) * (sx - sh.blade.x) + (sy - sh.blade.y) * (sy - sh.blade.y) < 36) {
      b[o + 6] = sh.blade.x; b[o + 7] = sh.blade.y; b[o + 8] = sh.blade.z;
    } else if (k.role === 'passer' && sh.oneTimer && t >= passTick - 30 && t <= passTick + 30 && (sx - sh.start.x) * (sx - sh.start.x) + (sy - sh.start.y) * (sy - sh.start.y) < 36) {
      b[o + 6] = sh.start.x; b[o + 7] = sh.start.y; b[o + 8] = 0.05 + 1.5 * b[o + 5] * b[o + 5];
    } else if (distPuckSq < 3.4 * 3.4 && inFront && pk.z < 2.0) {
      b[o + 6] = pk.x; b[o + 7] = pk.y; b[o + 8] = Math.max(0.05, Math.min(1.6, pk.z));
    } else {
      const handSign = i % 2 === 0 ? 1 : -1;
      b[o + 6] = sx + fc * 1.5 + fs * handSign * 0.65;
      b[o + 7] = sy + fs * 1.5 - fc * handSign * 0.65;
      b[o + 8] = 0.05;
    }
  }
}

/** Scripted play: the shooter from its track (with fake windups), the other skaters in the slots. */
function writePlay(sim: Sim, b: Float64Array, t: number, phase: number): void {
  const sh = sim.shot, cp = sh.play!, pos = sim.playPos!;
  const tt = t < cp.releaseTick ? t : cp.releaseTick;
  const i = cp.shooter, o = i * 4;
  const fc = pos[o + 2]!, fs = pos[o + 3]!;
  const hand = sh.handedness === 'R' ? 1 : -1;
  const ps = sh.type === 'backhand' ? -hand : hand;
  // The renderer places the body from the carry point, so keep the body strictly inside the rink boards.
  let sbx = pos[o]!, sby = pos[o + 1]!;
  const inside = !sim.playOn?.bench; // on the way to the bench they climb over the boards
  if (inside && clampPointToRink(sbx, sby, SKATER_WALL_MARGIN, snapWallTmp)) { sbx = snapWallTmp[0]!; sby = snapWallTmp[1]!; }
  if (clampPointOutsideGoal(sbx, sby, SKATER_GOAL_MARGIN, snapWallTmp)) { sbx = snapWallTmp[0]!; sby = snapWallTmp[1]!; }
  b[S_SHOOTER] = sbx + fc * CF + fs * ps * CL;
  b[S_SHOOTER + 1] = sby + fs * CF - fc * ps * CL;
  b[S_SHOOTER + 2] = fc; b[S_SHOOTER + 3] = fs;
  const p = tt > 0 ? ((tt - 1) * cp.n + i) * 4 : o;
  const dx = cp.track[(tt * cp.n + i) * 4]! - cp.track[p]!, dy = cp.track[(tt * cp.n + i) * 4 + 1]! - cp.track[p + 1]!;
  b[S_SHOOTER + 8] = phase < 3 && (dx * dx + dy * dy) / (DT * DT) > 4 ? 1 : 0;
  for (const f of cp.fakes) {
    if (t >= f.t0 && t < f.t1) {
      const u = (t - f.t0) / (f.t1 - f.t0);
      b[S_SHOOTER + 4] = 2;
      b[S_SHOOTER + 5] = 0.6 * (u < 0.5 ? u * 2 : (1 - u) * 2);
    }
  }
  const lpCarrier = phase === 3 ? puckCarrier(sim) : -1;
  const after = sim.playOn, span = sim.cfg.skating.shotAnimSeconds / DT;
  if (after) {
    b[S_MOOD] = after.mood[i]!;
    const k = after.scorer * 4;
    b[S_LIGHT] = pos[k]!; b[S_LIGHT + 1] = pos[k + 1]!;
    b[S_LIGHT + 2] = after.kind === 'goal' || after.kind === 'whistle' ? Math.max(0, after.mood[after.scorer]!) : 0;
  }
  if (after && t < after.animUntil[i]!) b[S_SHOOTER + 5] = 1 - (after.animUntil[i]! - t) / span; // a pass: the follow-through again
  let slot = 0;
  for (let k = 0; k < cp.n && slot < MAX_SKATERS; k++) {
    if (k === i) continue;
    const curSlot = slot;
    const s = S_SKATERS + slot++ * SKATER_FIELDS, q = k * 4;
    let x = pos[q]!, y = pos[q + 1]!;
    if (inside && clampPointToRink(x, y, SKATER_WALL_MARGIN, snapWallTmp)) { x = snapWallTmp[0]!; y = snapWallTmp[1]!; }
    if (clampPointOutsideGoal(x, y, SKATER_GOAL_MARGIN, snapWallTmp)) { x = snapWallTmp[0]!; y = snapWallTmp[1]!; }
    const c = pos[q + 2]!, sn = pos[q + 3]!;
    b[s] = x; b[s + 1] = y; b[s + 2] = c; b[s + 3] = sn;
    b[s + 4] = cp.teams[k] === 'def' ? ROLE_CODE.defender : ROLE_CODE.passer;
    if (after) b[S_MOOD + 1 + curSlot] = after.mood[k]!;
    let anim = 0, pt = -1;
    for (const ps2 of cp.passes) if (ps2.who === k && t - ps2.tick > -30 && t - ps2.tick < 30) pt = ps2.tick;
    if (pt >= 0) {
      anim = (t - pt + 30) / 60;
    } else if (phase === 3) {
      const until = Math.max(sim.loosePuck ? sim.loosePuck.animUntil[k]! : 0, after ? after.animUntil[k]! : 0);
      if (t < until) anim = Math.min(1, (until - t) / span);
    }
    b[s + 5] = anim;
    const dxp = sim.puck.x - x, dyp = sim.puck.y - y;
    const distPuckSq = dxp * dxp + dyp * dyp;
    const inFront = dxp * c + dyp * sn > -0.4;
    if (pt >= 0) {
      b[s + 6] = cp.puck[pt * 2]!; b[s + 7] = cp.puck[pt * 2 + 1]!; b[s + 8] = 0.05 + 1.5 * anim * anim;
    } else if (lpCarrier === k || (phase < 3 && cp.holder[tt] === k)) {
      b[s + 6] = sim.puck.x; b[s + 7] = sim.puck.y; b[s + 8] = Math.max(0.05, sim.puck.z);
    } else if (distPuckSq < 3.4 * 3.4 && inFront && sim.puck.z < 2.0) {
      b[s + 6] = sim.puck.x; b[s + 7] = sim.puck.y; b[s + 8] = Math.max(0.05, Math.min(1.6, sim.puck.z));
    } else {
      const handSign = curSlot % 2 === 0 ? 1 : -1;
      b[s + 6] = x + c * 1.5 + sn * handSign * 0.65;
      b[s + 7] = bladeY(y, y + sn * 1.5 - c * handSign * 0.65);
      b[s + 8] = 0.05;
    }
  }
  if (after?.solo && slot < MAX_SKATERS) { // a shootout: the player's team's skater
    const s = S_SKATERS + slot * SKATER_FIELDS, q = after.solo.pos, near = (sim.puck.x - q[0]!) * (sim.puck.x - q[0]!) + (sim.puck.y - q[1]!) * (sim.puck.y - q[1]!) < 3.4 * 3.4 && sim.puck.z < 2;
    b[s] = q[0]!; b[s + 1] = q[1]!; b[s + 2] = q[2]!; b[s + 3] = q[3]!;
    b[s + 4] = ROLE_CODE.defender; b[s + 5] = after.solo.anim;
    b[s + 6] = near ? sim.puck.x : q[0]! + q[2]! * 1.5 + q[3]! * 0.65; b[s + 7] = near ? sim.puck.y : q[1]! + q[3]! * 1.5 - q[2]! * 0.65; b[s + 8] = near ? Math.max(0.05, sim.puck.z) : 0.05;
    b[S_MOOD + 1 + slot] = after.solo.mood;
    if (after.solo.mood > 0) { b[S_LIGHT] = q[0]!; b[S_LIGHT + 1] = q[1]!; b[S_LIGHT + 2] = after.solo.mood; }
    slot++;
  }
  const end = after?.bench;
  for (let k = cp.n; end && k < end.team.length - 2 && slot < MAX_SKATERS; k++, slot++) { // and whoever came off the bench to celebrate
    const s = S_SKATERS + slot * SKATER_FIELDS, q = k * 4, x = end.pos[q]!, y = end.pos[q + 1]!, c = end.pos[q + 2]!, sn = end.pos[q + 3]!, side = slot % 2 === 0 ? 0.65 : -0.65;
    b[s] = x; b[s + 1] = y; b[s + 2] = c; b[s + 3] = sn;
    b[s + 4] = end.team[k]! < 0 ? ROLE_CODE.defender : ROLE_CODE.passer; b[s + 5] = 0;
    b[s + 6] = x + c * 1.5 + sn * side; b[s + 7] = bladeY(y, y + sn * 1.5 - c * side); b[s + 8] = 0.05;
    b[S_MOOD + 1 + slot] = end.mood[k]!;
  }
  for (; slot < MAX_SKATERS; slot++) b[S_SKATERS + slot * SKATER_FIELDS + 4] = 0;
}
