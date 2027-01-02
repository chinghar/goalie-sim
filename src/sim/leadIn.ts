import { DEFAULT_CONFIG, DT, RINK, TICK_HZ } from './config';
import { MAX_SKATERS, S_EYE, S_PUCK, S_PUCK_TILT, S_SHOOTER, S_SIZE, S_SKATERS, SKATER_FIELDS } from './snapshot';
import type { InputState } from './input';
import { datan2, dcos, dsin } from './math';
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
  /** Per skater now on the ice: vx, vy a moment into the next shot, and as it opens. */
  vel: Float64Array;
  open: Float64Array;
  /** The next shot starts no sooner than this tick, and a fast forward ends at that one (Infinity: none asked for). */
  readyFrom: number;
  resumeAt: number;
  /** After a fast forward: x, y per skater on the way into their places, by ticks left until the next shot starts; and how far off it each was at first. */
  path: Float64Array | null;
  /** x, y, then vx, vy per skater. */
  off: Float64Array | null;
  /** On that way: who passes the puck to the holder (-1 nobody), and how many ticks before the shot starts the pass leaves and gets there. */
  passer: number;
  passAt: number;
  passEnd: number;
}

/** Who goes where: the same place in the team's list. Someone sent off skates to the penalty box. Null for a shot without teams. */
export function createLeadIn(sim: Sim, next: Sim): LeadIn | null {
  const a = sim.shot.play, b = next.shot.play;
  if (!a || !b || a.n < 2 || b.n < 2) return null;
  const at = new Float64Array(a.n * 4), from = new Int8Array(a.n).fill(-1), who = new Int8Array(b.n).fill(-1), vel = new Float64Array(a.n * 2), open = new Float64Array(a.n * 2), p = next.playPos!, tr = b.track, k = Math.round(next.cfg.skating.playOn.leadCarryS * TICK_HZ), k0 = (k - 6) * b.n, k1 = (k + 6) * b.n;
  for (const team of ['att', 'def'] as const) {
    let j = -1;
    for (let i = 0; i < a.n; i++) {
      if (a.teams[i] !== team) continue;
      do j++; while (j < b.n && b.teams[j] !== team);
      if (j < b.n) {
        from[i] = j; who[j] = i; at.set(p.subarray(j * 4, j * 4 + 4), i * 4);
        for (let c = 0; c < 2; c++) {
          vel[i * 2 + c] = (tr[(k1 + j) * 4 + c]! - tr[(k0 + j) * 4 + c]!) * (TICK_HZ / 12);
          open[i * 2 + c] = (tr[(6 * b.n + j) * 4 + c]! - tr[j * 4 + c]!) * (TICK_HZ / 6);
        }
      }
      else at.set([-6, RINK.halfWidth - 4, 1, 0], i * 4);
    }
  }
  const h = who[b.holder[0]! >= 0 ? b.holder[0]! : b.shooter]!;
  return h < 0 ? null : { seed: next.seed, at, from, who, holder: h, releaseTick: next.shot.releaseTick, vel, open, readyFrom: 0, resumeAt: Infinity, path: null, off: null, passer: -1, passAt: 0, passEnd: 0 };
}

const tmp = new Float64Array(4);
export const IDLE: InputState = { keys: 0, aimLat: 0, aimH: 0 };
/**
 * The way into the next shot's places, so nobody stands and waits: up the ice, and at the end the way the play opens. It ends
 * short of them by what the speed carried into the play covers. As long as it takes for the release to come `shotAfterS` after
 * it began, or `seconds`. Returns its ticks.
 */
function planPath(sim: Sim, seconds?: number): number {
  const lead = sim.lead!, C = sim.cfg.skating.playOn, n = lead.from.length, turn = C.leadInTurnS * TICK_HZ;
  const ticks = seconds !== undefined ? Math.round(seconds * TICK_HZ) : Math.max(Math.round(C.leadInMinS * TICK_HZ), Math.round(C.shotAfterS * TICK_HZ) - lead.releaseTick), path = lead.path = new Float64Array((ticks + 1) * n * 2);
  for (let i = 0; i < n; i++) for (let c = 0; c < 2; c++) path[i * 2 + c] = lead.at[i * 4 + c]! - (lead.vel[i * 2 + c]! - lead.open[i * 2 + c]!) * C.leadCarryS / 2;
  for (let i = 0; i < n; i++) if (lead.from[i]! >= 0 && clampPointToRink(path[i * 2]!, path[i * 2 + 1]!, SKATER_WALL_MARGIN, tmp)) path.set(tmp.subarray(0, 2), i * 2);
  for (let i = 0; i < n; i++) if (clampPointOutsideGoal(path[i * 2]!, path[i * 2 + 1]!, SKATER_GOAL_MARGIN, tmp)) path.set(tmp.subarray(0, 2), i * 2);
  for (let k = 1; k <= ticks; k++) {
    const u = Math.min(1, k / turn), w = u * u * (3 - 2 * u), o = k * n * 2, q = o - n * 2;
    for (let i = 0; i < n; i++) {
      const px = path[q + i * 2]!, py = path[q + i * 2 + 1]!;
      let x = px, y = py;
      if (lead.from[i]! >= 0) { // the others are in the penalty box
        x -= (lead.vel[i * 2]! * (1 - w) + C.leadInFts * (0.92 + 0.16 * ((i * 0.618) % 1)) * w) * DT;
        y -= lead.vel[i * 2 + 1]! * (1 - w) * DT;
        for (let j = 0; j < n; j++) { // not through each other
          const dx = px - path[q + j * 2]!, dy = py - path[q + j * 2 + 1]!, d = Math.sqrt(dx * dx + dy * dy), push = j !== i && d < C.leadRoomFt && d > 0.05 ? (1 - d / C.leadRoomFt) * C.leadRoomFts * DT / d : 0;
          x += dx * push; y += dy * push;
        }
        const gx = px - RINK.goalLineX, net = Math.sqrt(gx * gx + py * py); // round the net in good time
        if (net < C.leadNetFt) y += (1 - net / C.leadNetFt) * C.leadRoomFts * 1.5 * DT * (py < 0 ? -1 : 1);
        if (clampPointToRink(x, y, SKATER_WALL_MARGIN, tmp)) { x = tmp[0]!; y = tmp[1]!; }
        if (clampPointOutsideCrease(x, y, px, py, sim.cfg.skating.creaseRoomFt, sim.cfg.skating.creaseLeaveRate * DT, tmp)) { x = tmp[0]!; y = tmp[1]!; }
        if (clampPointOutsideGoal(x, y, SKATER_GOAL_MARGIN, tmp)) { x = tmp[0]!; y = tmp[1]!; }
      }
      path[o + i * 2] = x; path[o + i * 2 + 1] = y;
    }
  }
  return ticks;
}

/** Set when that way begins. `ahead`, a copy of `sim`, is played on to find out when everyone can be on it. */
export function planForward(sim: Sim, ahead: Sim): void {
  const lead = sim.lead!, most = sim.tick + 60 * TICK_HZ, ticks = planPath(sim);
  ahead.lead!.path = lead.path;
  while (!ahead.playOn?.ready && ahead.tick < most) step(ahead, IDLE, true);
  lead.resumeAt = ahead.tick;
  lead.readyFrom = ahead.tick + ticks;
}

/** The same without the time between: a cut, with everyone on that way already. `seconds`: how long it is. */
export function cutForward(sim: Sim, seconds?: number): void {
  while (sim.phase !== 'done' || !sim.playOn) step(sim, IDLE, true);
  const lead = sim.lead!, C = sim.cfg.skating.playOn, t = sim.tick, ticks = planPath(sim, seconds), n = lead.from.length, h = lead.holder, p = sim.playPos!, path = lead.path!;
  lead.resumeAt = t;
  lead.readyFrom = t + ticks;
  lead.off = null;
  for (let i = 0; i < n; i++) {
    p.set(path.subarray((ticks * n + i) * 2, (ticks * n + i) * 2 + 2), i * 4);
    p.set(lead.at.subarray(i * 4 + 2, i * 4 + 4), i * 4 + 2);
    if (lead.from[i]! >= 0 && sim.shot.play!.teams[i] === 'att') { p[i * 4 + 2] = 1; p[i * 4 + 3] = 0; } // up the ice
    for (let c = 0; c < 2; c++) sim.lastVel![i * 2 + c] = (path[((ticks - 1) * n + i) * 2 + c]! - path[(ticks * n + i) * 2 + c]!) * TICK_HZ;
  }
  // Someone else brings the puck, and passes it to whoever opens the play.
  lead.passer = -1;
  lead.passEnd = Math.round(C.leadPassEndS * TICK_HZ);
  let best = 1e9;
  for (let i = 0; i < n; i++) {
    if (i === h || lead.from[i]! < 0 || sim.shot.play!.teams[i] !== 'att') continue;
    const o = (lead.passEnd * n + i) * 2, q = (lead.passEnd * n + h) * 2, dx = path[o]! - path[q]!, dy = path[o + 1]! - path[q + 1]!, d = Math.sqrt(dx * dx + dy * dy);
    const at = lead.passEnd + Math.round(d / C.leadPassFts * TICK_HZ), off = d > 22 ? d - 22 : 22 - d;
    if (d < C.leadPassFt[0] || d > C.leadPassFt[1] || at > ticks - 0.12 * TICK_HZ || off >= best) continue;
    best = off; lead.passer = i; lead.passAt = at;
  }
  sim.leaving = false;
  openLead(sim.playOn, sim.puck, p, lead.passer >= 0 ? lead.passer : h, t);
}

/** Where skater `i` is in a snapshot: 0 the shooter's place, else a slot + 1. */
export const drawnAs = (shooter: number, i: number): number => (i === shooter ? 0 : i < shooter ? i + 1 : i);

const { carryForward: CF, carryLateral: CL } = DEFAULT_CONFIG.shooter;
/** Side the shooter carries the puck on in a snapshot. */
const side = (b: Float64Array): number => (b[S_SHOOTER + 7] === 3 ? -b[S_SHOOTER + 6]! : b[S_SHOOTER + 6]!);
const EASE_TICKS = 0.8 * TICK_HZ, CARRY_TICKS = DEFAULT_CONFIG.skating.playOn.leadCarryS * TICK_HZ, COMES_ON_FT = 24, COMES_ON_TICKS = 1.8 * TICK_HZ;

/** How far the last picture of `old` is from the first of `next` (snapshot `b`), field by field; skaters matched by `lead.who`. */
export function pictureGap(old: Sim, was: Float64Array, next: Sim, b: Float64Array, lead: LeadIn): Float64Array {
  const gap = new Float64Array(2 * S_SIZE), a = old.shot.play!, n = next.shot.play!; // the second half: 1 where the speed they came with carries on
  for (let k = 0; k < S_SHOOTER; k++) gap[k] = was[k]! - b[k]!;
  for (let k = S_EYE; k < S_PUCK_TILT; k++) gap[k] = was[k]! - b[k]!;
  for (let j = 0; j < n.n; j++) {
    const i = lead.who[j]!, to = drawnAs(n.shooter, j), o = to === 0 ? S_SHOOTER : S_SKATERS + (to - 1) * SKATER_FIELDS;
    const p = next.playPos!, q = j * 4;
    let x = p[q]! - COMES_ON_FT, y = p[q + 1]!, fc = 1, fs = 0;
    if (i >= 0) { x = old.playPos![i * 4]!; y = old.playPos![i * 4 + 1]!; fc = old.playPos![i * 4 + 2]!; fs = old.playPos![i * 4 + 3]!; }
    gap[o] = x - p[q]!; gap[o + 1] = y - p[q + 1]!; gap[o + 2] = datan2(fs * p[q + 2]! - fc * p[q + 3]!, fc * p[q + 2]! + fs * p[q + 3]!); // the turn between the two
    if (i < 0) for (let c = 0; c < 9; c++) if (to > 0 && c !== 4 && c !== 5) gap[S_SIZE + o + c] = 2; // comes on: takes longer
    if (i >= 0 && lead.path) for (let c = 0; c < 2; c++) {
      gap[S_SIZE + o + c] = 1;
      if (to > 0) gap[S_SIZE + o + 6 + c] = 1;
      if (j === n.holder[0]) gap[S_SIZE + S_PUCK + c] = 1;
    }
    if (to === 0) continue;
    const from = i < 0 ? 0 : drawnAs(a.shooter, i), f = S_SKATERS + (from - 1) * SKATER_FIELDS;
    for (let k = 6; k < 9; k++) gap[o + k] = from > 0 ? was[f + k]! - b[o + k]! : k === 8 ? 0 : gap[o + k - 6]!;
  }
  return gap;
}

/** Whether snapshot field `k` is a skater's facing. */
const isFace = (k: number): boolean => {
  const f = k >= S_SKATERS && k < S_SKATERS + MAX_SKATERS * SKATER_FIELDS ? (k - S_SKATERS) % SKATER_FIELDS : k - S_SHOOTER;
  return f === 2 || f === 3;
};

/** Move snapshot `b`, taken at `tick` of the next shot, back toward the last picture. False once nothing is left. */
export function easeGap(b: Float64Array, gap: Float64Array, tick: number): boolean {
  const slow = 1 - Math.min(1, tick / COMES_ON_TICKS), u = Math.min(1, tick / EASE_TICKS);
  if (slow <= 0) return false;
  const w = 1 - u * u * (3 - 2 * u), ps = side(b);
  // The shooter is stored as the point where the puck is carried: turn it back into a body, and again into that point.
  const fc0 = b[S_SHOOTER + 2]!, fs0 = b[S_SHOOTER + 3]!;
  b[S_SHOOTER] = b[S_SHOOTER]! - fc0 * CF - fs0 * ps * CL;
  b[S_SHOOTER + 1] = b[S_SHOOTER + 1]! - fs0 * CF + fc0 * ps * CL;
  // The way in ended short of the place (planPath): they keep the speed they came with while the play, which opens from a standstill, gets going.
  const c = Math.max(0, 1 - tick / CARRY_TICKS), carried = c * c;
  for (let s = 0; s <= MAX_SKATERS; s++) { // bodies turn, the short way round
    const o = s === 0 ? S_SHOOTER : S_SKATERS + (s - 1) * SKATER_FIELDS, a = gap[o + 2]! * (gap[S_SIZE + o + 2] === 2 ? slow * slow : w), c = b[o + 2]!, n = b[o + 3]!, ca = dcos(a), sa = dsin(a);
    b[o + 2] = c * ca - n * sa; b[o + 3] = c * sa + n * ca;
  }
  for (let k = 0; k < S_SIZE; k++) if (!isFace(k)) b[k] = b[k]! + gap[k]! * (gap[S_SIZE + k] === 1 ? carried : gap[S_SIZE + k] === 2 ? slow * slow : w);
  const fc = b[S_SHOOTER + 2]!, fs = b[S_SHOOTER + 3]!;
  b[S_SHOOTER] = b[S_SHOOTER]! + fc * CF + fs * ps * CL;
  b[S_SHOOTER + 1] = b[S_SHOOTER + 1]! + fs * CF - fc * ps * CL;
  return true;
}
