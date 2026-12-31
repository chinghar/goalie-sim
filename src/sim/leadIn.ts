import { DEFAULT_CONFIG, DT, RINK, TICK_HZ } from './config';
import { MAX_SKATERS, S_EYE, S_PUCK, S_PUCK_TILT, S_SHOOTER, S_SIZE, S_SKATERS, SKATER_FIELDS } from './snapshot';
import type { InputState } from './input';
import { openLead } from './playOn';
import { clampPointOutsideCrease, clampPointOutsideGoal, clampPointToRink, SKATER_GOAL_MARGIN, SKATER_WALL_MARGIN } from './rinkBounds';
import { step, type Sim } from './sim';

// Full game: play after a result works its way into the next shot's opening places (src/sim/playOn.ts), and what little is
// left between the two is glided over in the drawing. Neither shot's result knows about it.

export interface LeadIn {
  /** The next shot's seed. */
  seed: number;
  /** Per skater now on the ice: x, y, face cos, face sin where they start the next shot. */
  at: Float64Array;
  /** Per skater now on the ice: who they are in the next shot (-1: they leave). */
  from: Int8Array;
  /** Per skater of the next shot: who that is now (-1: they come on). */
  who: Int8Array;
  /** Who starts the next shot with the puck. */
  holder: number;
  /** Ticks from the next shot's start to its release. */
  releaseTick: number;
  /** Per skater now on the ice: vx, vy a moment into the next shot. */
  vel: Float64Array;
  /** The next shot starts no sooner than this tick, and a fast forward ends at that one (Infinity: none asked for). */
  readyFrom: number;
  resumeAt: number;
  /** After a fast forward: x, y per skater on the way into their places, by ticks left until the next shot starts; and how far off it each was at first. */
  path: Float64Array | null;
  off: Float64Array | null;
}

/** Who goes where: the same place in the team's list. Someone sent off skates to the penalty box. Null for a shot without teams. */
export function createLeadIn(sim: Sim, next: Sim): LeadIn | null {
  const a = sim.shot.play, b = next.shot.play;
  if (!a || !b || a.n < 2 || b.n < 2) return null;
  const at = new Float64Array(a.n * 4), from = new Int8Array(a.n).fill(-1), who = new Int8Array(b.n).fill(-1), vel = new Float64Array(a.n * 2), p = next.playPos!, tr = b.track, k0 = 78 * b.n, k1 = 90 * b.n;
  for (const team of ['att', 'def'] as const) {
    let j = -1;
    for (let i = 0; i < a.n; i++) {
      if (a.teams[i] !== team) continue;
      do j++; while (j < b.n && b.teams[j] !== team);
      if (j < b.n) {
        from[i] = j; who[j] = i; at.set(p.subarray(j * 4, j * 4 + 4), i * 4);
        for (let c = 0; c < 2; c++) vel[i * 2 + c] = (tr[(k1 + j) * 4 + c]! - tr[(k0 + j) * 4 + c]!) * (TICK_HZ / 12);
      }
      else at.set([-6, RINK.halfWidth - 4, 1, 0], i * 4);
    }
  }
  const h = who[b.holder[0]! >= 0 ? b.holder[0]! : b.shooter]!;
  return h < 0 ? null : { seed: next.seed, at, from, who, holder: h, releaseTick: next.shot.releaseTick, vel, readyFrom: 0, resumeAt: Infinity, path: null, off: null };
}

const tmp = new Float64Array(4);
export const IDLE: InputState = { keys: 0, aimLat: 0, aimH: 0 };
/**
 * The way into the next shot's places after a fast forward, so nobody stands and waits: up the ice, and at the end the way the
 * play opens. As long as it takes for the release to come `shotAfterS` after it began. Returns its ticks.
 */
function planPath(sim: Sim): number {
  const lead = sim.lead!, C = sim.cfg.skating.playOn, n = lead.from.length, turn = C.leadInTurnS * TICK_HZ;
  const ticks = Math.max(0, Math.round(C.shotAfterS * TICK_HZ) - lead.releaseTick), path = lead.path = new Float64Array((ticks + 1) * n * 2);
  for (let i = 0; i < n; i++) {
    let x = lead.at[i * 4]!, y = lead.at[i * 4 + 1]!;
    for (let k = 0; k <= ticks; k++) {
      const o = (k * n + i) * 2, u = Math.min(1, k / turn), w = u * u * (3 - 2 * u);
      path[o] = x; path[o + 1] = y;
      if (lead.from[i]! < 0) continue; // in the penalty box
      const px = x, py = y;
      x -= (lead.vel[i * 2]! * (1 - w) + C.leadInFts * w) * DT;
      y -= lead.vel[i * 2 + 1]! * (1 - w) * DT;
      if (clampPointToRink(x, y, SKATER_WALL_MARGIN, tmp)) { x = tmp[0]!; y = tmp[1]!; }
      if (clampPointOutsideCrease(x, y, px, py, sim.cfg.skating.creaseRoomFt, sim.cfg.skating.creaseLeaveRate * DT, tmp)) { x = tmp[0]!; y = tmp[1]!; }
      if (clampPointOutsideGoal(x, y, SKATER_GOAL_MARGIN, tmp)) { x = tmp[0]!; y = tmp[1]!; }
    }
  }
  return ticks;
}

/** Set where a fast forward ends. `ahead`, a copy of `sim`, is played on to find out when everyone can be on that way. */
export function planForward(sim: Sim, ahead: Sim): void {
  const lead = sim.lead!, most = sim.tick + 60 * TICK_HZ, ticks = planPath(sim);
  ahead.lead!.path = lead.path;
  while (!ahead.playOn?.ready && ahead.tick < most) step(ahead, IDLE, true);
  lead.resumeAt = ahead.tick;
  lead.readyFrom = ahead.tick + ticks;
}

/** The same without the time between: a cut, with everyone on that way already. */
export function cutForward(sim: Sim): void {
  while (sim.phase !== 'done' || !sim.playOn) step(sim, IDLE, true);
  const lead = sim.lead!, t = sim.tick, ticks = planPath(sim), st = sim.playOn, n = lead.from.length, h = lead.holder;
  lead.resumeAt = t;
  lead.readyFrom = t + ticks;
  lead.off = null;
  for (let i = 0; i < n; i++) {
    sim.playPos!.set(lead.path!.subarray((ticks * n + i) * 2, (ticks * n + i) * 2 + 2), i * 4);
    sim.playPos!.set(lead.at.subarray(i * 4 + 2, i * 4 + 4), i * 4 + 2);
  }
  openLead(st, sim.puck, sim.playPos!, h, t);
}

/** Where skater `i` is in a snapshot: 0 the shooter's place, else a slot + 1. */
export const drawnAs = (shooter: number, i: number): number => (i === shooter ? 0 : i < shooter ? i + 1 : i);

const { carryForward: CF, carryLateral: CL } = DEFAULT_CONFIG.shooter;
/** Side the shooter carries the puck on in a snapshot. */
const side = (b: Float64Array): number => (b[S_SHOOTER + 7] === 3 ? -b[S_SHOOTER + 6]! : b[S_SHOOTER + 6]!);
const EASE_TICKS = 0.8 * TICK_HZ, COMES_ON_FT = 24;

/** How far the last picture of `old` is from the first of `next` (snapshot `b`), field by field; skaters matched by `lead.who`. */
export function pictureGap(old: Sim, was: Float64Array, next: Sim, b: Float64Array, lead: LeadIn): Float64Array {
  const gap = new Float64Array(2 * S_SIZE), a = old.shot.play!, n = next.shot.play!; // the second half: their speed, per second
  for (let k = 0; k < S_SHOOTER; k++) gap[k] = was[k]! - b[k]!;
  for (let k = S_EYE; k < S_PUCK_TILT; k++) gap[k] = was[k]! - b[k]!;
  for (let j = 0; j < n.n; j++) {
    const i = lead.who[j]!, to = drawnAs(n.shooter, j), o = to === 0 ? S_SHOOTER : S_SKATERS + (to - 1) * SKATER_FIELDS;
    const p = next.playPos!, q = j * 4;
    let x = p[q]! - COMES_ON_FT, y = p[q + 1]!, fc = 1, fs = 0;
    if (i >= 0) { x = old.playPos![i * 4]!; y = old.playPos![i * 4 + 1]!; fc = old.playPos![i * 4 + 2]!; fs = old.playPos![i * 4 + 3]!; }
    gap[o] = x - p[q]!; gap[o + 1] = y - p[q + 1]!; gap[o + 2] = fc - p[q + 2]!; gap[o + 3] = fs - p[q + 3]!;
    if (i >= 0) for (let c = 0; c < 2; c++) {
      const v = old.lastVel![i * 2 + c]!;
      gap[S_SIZE + o + c] = v;
      if (to > 0) gap[S_SIZE + o + 6 + c] = v;
      if (j === n.holder[0]) gap[S_SIZE + S_PUCK + c] = v;
    }
    if (to === 0) continue;
    const from = i < 0 ? 0 : drawnAs(a.shooter, i), f = S_SKATERS + (from - 1) * SKATER_FIELDS;
    for (let k = 6; k < 9; k++) gap[o + k] = from > 0 ? was[f + k]! - b[o + k]! : k === 8 ? 0 : gap[o + k - 6]!;
  }
  return gap;
}

/** Move snapshot `b`, taken at `tick` of the next shot, back toward the last picture. False once nothing is left. */
export function easeGap(b: Float64Array, gap: Float64Array, tick: number): boolean {
  const u = tick / EASE_TICKS;
  if (u >= 1) return false;
  const w = 1 - u * u * (3 - 2 * u), ps = side(b);
  // The shooter is stored as the point where the puck is carried: turn it back into a body, and again into that point.
  const fc0 = b[S_SHOOTER + 2]!, fs0 = b[S_SHOOTER + 3]!;
  b[S_SHOOTER] = b[S_SHOOTER]! - fc0 * CF - fs0 * ps * CL;
  b[S_SHOOTER + 1] = b[S_SHOOTER + 1]! - fs0 * CF + fc0 * ps * CL;
  // They keep the speed they came with while the play, which opens from a standstill, gets going.
  const run = tick * DT * (1 - u) * (1 - u);
  for (let k = 0; k < S_SIZE; k++) b[k] = b[k]! + gap[k]! * w + (gap[S_SIZE + k] ?? 0) * run;
  for (let s = 0; s <= MAX_SKATERS; s++) {
    const o = s === 0 ? S_SHOOTER : S_SKATERS + (s - 1) * SKATER_FIELDS, c = b[o + 2]!, n = b[o + 3]!, l = Math.sqrt(c * c + n * n);
    if (l > 1e-6) { b[o + 2] = c / l; b[o + 3] = n / l; }
  }
  const fc = b[S_SHOOTER + 2]!, fs = b[S_SHOOTER + 3]!;
  b[S_SHOOTER] = b[S_SHOOTER]! + fc * CF + fs * ps * CL;
  b[S_SHOOTER + 1] = b[S_SHOOTER + 1]! + fs * CF - fc * ps * CL;
  return true;
}

/** Share of the game time to the next shot that has passed: it stands still from a whistle or a goal to the next faceoff. */
export function leadProgress(sim: Sim): number {
  const st = sim.playOn, C = sim.cfg.skating.playOn;
  if (!st || st.liveFrom < 0) return 0;
  if (sim.lead && sim.tick >= sim.lead.resumeAt) return 1;
  return Math.min(1, ((sim.tick - st.liveFrom) * DT) / ((st.liveFrom === st.born ? C.leadAfterS : C.leadAfterDrawS) + 2));
}

/** The same up to the player's team's next goal, which stops the clock when it goes in. */
export function rushProgress(sim: Sim): number {
  const st = sim.playOn;
  return !st || st.liveFrom < 0 ? 0 : Math.min(0.98, ((sim.tick - st.liveFrom) * DT) / 11);
}
