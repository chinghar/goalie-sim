import { DEFAULT_CONFIG, DT, RINK, TICK_HZ } from './config';
import { MAX_SKATERS, S_EYE, S_PUCK_TILT, S_SHOOTER, S_SIZE, S_SKATERS, SKATER_FIELDS } from './snapshot';
import type { InputState } from './input';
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
  /** The next shot starts no sooner than this tick, and a fast forward ends at that one (Infinity: none asked for). */
  readyFrom: number;
  resumeAt: number;
}

/** Who goes where: the same place in the team's list. Someone sent off skates to the penalty box. Null for a shot without teams. */
export function createLeadIn(sim: Sim, next: Sim): LeadIn | null {
  const a = sim.shot.play, b = next.shot.play;
  if (!a || !b || a.n < 2 || b.n < 2) return null;
  const at = new Float64Array(a.n * 4), from = new Int8Array(a.n).fill(-1), who = new Int8Array(b.n).fill(-1), p = next.playPos!;
  for (const team of ['att', 'def'] as const) {
    let j = -1;
    for (let i = 0; i < a.n; i++) {
      if (a.teams[i] !== team) continue;
      do j++; while (j < b.n && b.teams[j] !== team);
      if (j < b.n) { from[i] = j; who[j] = i; at.set(p.subarray(j * 4, j * 4 + 4), i * 4); }
      else at.set([-6, RINK.halfWidth - 4, 1, 0], i * 4);
    }
  }
  const h = who[b.holder[0]! >= 0 ? b.holder[0]! : b.shooter]!;
  return h < 0 ? null : { seed: next.seed, at, from, who, holder: h, releaseTick: next.shot.releaseTick, readyFrom: 0, resumeAt: Infinity };
}

export const IDLE: InputState = { keys: 0, aimLat: 0, aimH: 0 };
/**
 * Set where a fast forward ends: `shotAfterS` before the next shot's release. `ahead`, a copy of `sim`, is played on to find out
 * when that is; asked for later than that, everyone waits in the next shot's places until the time is up.
 */
export function planForward(sim: Sim, ahead: Sim): void {
  const lead = sim.lead!, most = sim.tick + 60 * TICK_HZ;
  while (!ahead.playOn?.ready && ahead.tick < most) step(ahead, IDLE, true);
  const hold = Math.max(0, Math.round(sim.cfg.skating.playOn.shotAfterS * TICK_HZ) - lead.releaseTick);
  lead.readyFrom = Math.max(ahead.tick, sim.tick + hold);
  lead.resumeAt = lead.readyFrom - hold;
  if (sim.playOn) sim.playOn.ready = false; // pressed as the shot was about to start: it waits too
}

/** Where skater `i` is in a snapshot: 0 the shooter's place, else a slot + 1. */
export const drawnAs = (shooter: number, i: number): number => (i === shooter ? 0 : i < shooter ? i + 1 : i);

const { carryForward: CF, carryLateral: CL } = DEFAULT_CONFIG.shooter;
/** Side the shooter carries the puck on in a snapshot. */
const side = (b: Float64Array): number => (b[S_SHOOTER + 7] === 3 ? -b[S_SHOOTER + 6]! : b[S_SHOOTER + 6]!);
const EASE_TICKS = 0.8 * TICK_HZ, COMES_ON_FT = 24;

/** How far the last picture of `old` is from the first of `next` (snapshot `b`), field by field; skaters matched by `lead.who`. */
export function pictureGap(old: Sim, was: Float64Array, next: Sim, b: Float64Array, lead: LeadIn): Float64Array {
  const gap = new Float64Array(S_SIZE), a = old.shot.play!, n = next.shot.play!;
  for (let k = 0; k < S_SHOOTER; k++) gap[k] = was[k]! - b[k]!;
  for (let k = S_EYE; k < S_PUCK_TILT; k++) gap[k] = was[k]! - b[k]!;
  for (let j = 0; j < n.n; j++) {
    const i = lead.who[j]!, to = drawnAs(n.shooter, j), o = to === 0 ? S_SHOOTER : S_SKATERS + (to - 1) * SKATER_FIELDS;
    const p = next.playPos!, q = j * 4;
    let x = p[q]! - COMES_ON_FT, y = p[q + 1]!, fc = 1, fs = 0;
    if (i >= 0) { x = old.playPos![i * 4]!; y = old.playPos![i * 4 + 1]!; fc = old.playPos![i * 4 + 2]!; fs = old.playPos![i * 4 + 3]!; }
    gap[o] = x - p[q]!; gap[o + 1] = y - p[q + 1]!; gap[o + 2] = fc - p[q + 2]!; gap[o + 3] = fs - p[q + 3]!;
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
  for (let k = 0; k < S_SIZE; k++) b[k] = b[k]! + gap[k]! * w;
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
  return Math.min(1, ((sim.tick - st.liveFrom) * DT) / ((st.liveFrom === st.born ? C.leadAfterS : C.leadAfterDrawS) + 2));
}

/** The same up to the player's team's next goal, which stops the clock when it goes in. */
export function rushProgress(sim: Sim): number {
  const st = sim.playOn;
  return !st || st.liveFrom < 0 ? 0 : Math.min(0.98, ((sim.tick - st.liveFrom) * DT) / 11);
}
