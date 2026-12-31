// The other end of the ice in a full game: the shot that scores for the player's team, the goalie there, and the
// player's team's attempts in a shootout. Drawing only: what they lead to is already in the game's plan.
import { DT, PUCK, RINK, TICK_HZ, type SimConfig } from './config';
import type { GoalieSpot } from './bench';
import { approach, clamp } from './math';
import { launchPuck, PUCK_REST_Z, type Puck } from './puck';
import { containPuckInsideGoal } from './rinkBounds';
import { blendSkaterFacing, stepSkaterVelocity } from './skaterMove';

const GX = RINK.goalLineX;
const v2 = new Float64Array(2);

export const createFarGoalie = (pk: Puck): GoalieSpot => ({ x: -GX + 3.2, y: clamp(pk.y * 0.04, -1.6, 1.6), yaw: clamp(pk.y * 0.004, -0.18, 0.18), down: 0 });

/** Across with the puck, more so when it is close; down for a shot. */
export function stepFarGoalie(f: GoalieSpot, pk: Puck, down: boolean): void {
  const near = pk.x < -50 && pk.x > -GX ? 1 : 0, ease = DT / 0.45;
  f.y += (clamp(pk.y * (near ? 0.14 : 0.04), -1.6, 1.6) - f.y) * ease;
  f.yaw += (clamp(pk.y * (near ? 0.02 : 0.004), -0.4, 0.4) - f.yaw) * ease;
  f.down = approach(f.down, down ? 1 : 0, 4 / TICK_HZ);
}

/** A shot at the far net that crosses the line (or reaches the goalie) at height `z`. */
export function shootFar(cfg: SimConfig, pk: Puck, toX: number, y: number, z: number): void {
  const v = cfg.skating.ours.shotFts, s = Math.max(0.05, (pk.x - toX) / v);
  launchPuck(pk, -v, (y - pk.y) / s, (z - pk.z) / s + 0.5 * cfg.physics.gravity * s);
  pk.onIce = false;
}

/** Keep a shot on its way to `y`. True once it is there. */
export function steerFar(pk: Puck, toX: number, y: number): boolean {
  if (pk.x <= toX) return true;
  const s = (pk.x - toX) / Math.max(40, -pk.vx);
  if (s > DT) pk.vy = (y - pk.y) / s;
  if (pk.vx > -40) pk.vx = -40;
  return false;
}

/** The corner away from the goalie. */
export const farCorner = (pk: Puck): number => (pk.y > 0 ? -2.1 : 2.1);

/** One skater of the player's team alone against the far goalie. */
export interface Solo {
  pos: Float64Array; vel: Float64Array;
  /** When the skater set off, and when they shot (-1 before that). */
  born: number; shotAt: number;
  aimY: number; anim: number; mood: number; over: boolean;
}

export function createSolo(cfg: SimConfig, pk: Puck, t: number): Solo {
  const B = cfg.skating.bench;
  launchPuck(pk, 0, 0, 0);
  pk.x = 0; pk.y = 0; pk.z = PUCK_REST_Z; pk.onIce = true;
  return { pos: new Float64Array([B.firstX, RINK.halfWidth + B.behindFt, 0, -1]), vel: new Float64Array(2), born: t, shotAt: -1, aimY: 0, anim: 0, mood: 0, over: false };
}

/** One tick of the attempt. True on the tick it is decided. */
export function stepSolo(cfg: SimConfig, s: Solo, pk: Puck, scores: boolean, t: number): boolean {
  const O = cfg.skating.ours, p = s.pos, x = p[0]!, y = p[1]!;
  const has = s.shotAt < 0 && (s.vel[0]! < -1 && x < 1.5 || Math.sqrt((x - pk.x) * (x - pk.x) + (y - pk.y) * (y - pk.y)) < 2);
  let tx = 0, ty = 0, cap: number = O.soloFts;
  if (y > RINK.halfWidth - 3) { tx = x; ty = RINK.halfWidth - 8; cap = cfg.skating.bench.climbFts; } // over the boards
  else if (s.shotAt >= 0) { tx = scores ? -58 : -66; ty = scores ? 34 : -24; cap = s.over ? 14 : 18; }
  else if (has) { tx = -GX + 8; ty = x > -35 ? 11 : x > -62 ? -7 : 2; }
  const dx = tx - x, dy = ty - y, d = Math.sqrt(dx * dx + dy * dy) || 1, go = (s.shotAt >= 0 ? Math.min(cap, d * 1.5) : cap) / d;
  stepSkaterVelocity(s.vel[0]!, s.vel[1]!, dx * go, dy * go, Math.max(cap, 1), false, false, cfg.skating, v2);
  s.vel[0] = v2[0]!; s.vel[1] = v2[1]!;
  p[0] = x + v2[0]! * DT; p[1] = y + v2[1]! * DT;
  if (d > 1) { blendSkaterFacing(p[2]!, p[3]!, v2[0]!, v2[1]!, cfg.skating.faceBlend, v2); p[2] = v2[0]!; p[3] = v2[1]!; }
  s.anim = Math.max(0, s.shotAt < 0 ? 0 : 1 - (t - s.shotAt) * DT / cfg.skating.shotAnimSeconds);
  s.mood = approach(s.mood, !s.over ? 0 : scores ? 1 : -1, cfg.skating.playOn.moodRate * DT);
  if (has) {
    const bx = p[0]! + p[2]! * 1.52 + p[3]! * 0.65 - pk.x, by = p[1]! + p[3]! * 1.52 - p[2]! * 0.65 - pk.y, b = Math.sqrt(bx * bx + by * by), k = Math.min(1, 34 * DT / (b || 1));
    pk.x += bx * k; pk.y += by * k; pk.z = PUCK_REST_Z;
    pk.vx = s.vel[0]!; pk.vy = s.vel[1]!; pk.vz = 0; pk.onIce = true;
    if (x < -GX + O.soloShotFt) {
      s.shotAt = t;
      s.aimY = scores ? farCorner(pk) : 0.3;
      shootFar(cfg, pk, scores ? -GX : -GX + 4.4, s.aimY, scores ? 2.7 : 1.4);
    }
    return false;
  }
  if (s.shotAt < 0 || s.over) { if (s.over && scores) containPuckInsideGoal(pk, -1); return false; }
  if (!steerFar(pk, scores ? -GX - PUCK.radius : -GX + 4.4, s.aimY)) return false;
  s.over = true;
  if (!scores) launchPuck(pk, 22, 14, 3); // off the pads
  return true;
}
