import { DT } from '../sim/config';
import { LOOK } from './look';

/** Skater motion read from two sim snapshots. travel: 0 forward, + to the player's left. turn: + turning left. stop: 0..1 hockey-stop intensity. */
export type Motion = { speed: number; travel: number; turn: number; stop?: number };
/** flex: hip forward(+)/back; abduct: leg out to its own side; twist: toe out; knee: bend; ankle: shin lean over the skate. */
export type LegPose = { flex: number; abduct: number; twist: number; knee: number; ankle: number };
/** shift: pelvis offset ft, + right; lean: torso pitch; roll: side lean, + right side down; twist: torso yaw, + left. */
export type Pose = {
  shift: number; lean: number; roll: number; twist: number;
  legL: LegPose; legR: LegPose;
  /** Optional subtle hip dip during peak push (ft, applied smoothly above ground lock). */
  pelvisDip?: number;
  /** Optional lower-body yaw offset (rad) so skates align with travel while torso faces tactical target. */
  lowerYaw?: number;
};

export const newMotion = (): Motion => ({ speed: 0, travel: 0, turn: 0 });
const newLeg = (): LegPose => ({ flex: 0, abduct: 0, twist: 0, knee: 0, ankle: 0 });
export const newPose = (): Pose => ({ shift: 0, lean: 0, roll: 0, twist: 0, legL: newLeg(), legR: newLeg() });

/** A position change over LOOK.strideJumpFt in one tick is a seek, restart or reused slot, not skating. */
export const jumped = (x0: number, y0: number, x1: number, y1: number): boolean => Math.hypot(x1 - x0, y1 - y0) > LOOK.strideJumpFt;

/** Velocity and turn rate from the previous and current sim tick (snapshot 0 and 1). No allocation. */
export function motionFrom(
  x0: number, y0: number, fc0: number, fs0: number,
  x1: number, y1: number, fc1: number, fs1: number, out: Motion,
): Motion {
  const dx = x1 - x0, dy = y1 - y0;
  const d = Math.hypot(dx, dy);
  const noFacing0 = fc0 === 0 && fs0 === 0, noFacing1 = fc1 === 0 && fs1 === 0;
  out.speed = jumped(x0, y0, x1, y1) ? 0 : d / DT;
  out.travel = out.speed < 1e-6 || noFacing1 ? 0 : Math.atan2(-dx * fs1 + dy * fc1, dx * fc1 + dy * fs1);
  out.turn = noFacing0 || noFacing1 ? 0 : Math.atan2(fc0 * fs1 - fs0 * fc1, fc0 * fc1 + fs0 * fs1) / DT;
  return out;
}

/** Smoothed motion per player. has = false snaps to the next raw motion (first frame, restart, reused slot). */
export type SkateSmooth = { has: boolean; speed: number; travel: number; turn: number };
export const newSkateSmooth = (): SkateSmooth => ({ has: false, speed: 0, travel: 0, turn: 0 });

/** Moves s toward raw by `ticks` elapsed sim ticks (closed form, so 4 ticks at once equals 4 single ticks); writes s to out.
 * Driven by sim ticks only, so a pause or a hold (ticks = 0) freezes it and replays repeat. */
export function smoothMotion(s: SkateSmooth, raw: Motion, ticks: number, out: Motion): Motion {
  const K = LOOK.skate;
  if (!s.has) {
    s.has = true; s.speed = raw.speed; s.travel = raw.travel; s.turn = raw.turn;
  } else if (ticks > 0) {
    const a = 1 - Math.exp((-ticks * DT) / K.smoothTau), b = 1 - Math.exp((-ticks * DT) / K.turnTau);
    s.speed += (raw.speed - s.speed) * a;
    // A stopped player has no travel direction (motionFrom gives 0): keep the last one instead of swinging to forward.
    let d = raw.speed < 1e-6 ? 0 : raw.travel - s.travel; // shortest way round
    d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
    s.travel += d * a;
    s.travel -= 2 * Math.PI * Math.round(s.travel / (2 * Math.PI));
    s.turn += (raw.turn - s.turn) * b;
  }
  out.speed = s.speed; out.travel = s.travel; out.turn = s.turn;
  return out;
}

const smooth = (a: number, b: number, v: number): number => {
  const t = v <= a ? 0 : v >= b ? 1 : (v - a) / (b - a);
  return t * t * (3 - 2 * t);
};

/** u: how far this leg is into its push (0..1). Weights blend stand, glide and stride; all continuous in speed. */
function leg(o: LegPose, u: number, wSt: number, wGl: number, wSr: number, amp: number, wB: number, cross: number): void {
  const K = LOOK.skate;
  // The leg straightens and swings back later than it spreads out (e grows as the square of the push), so a pushing
  // leg never reaches lower than the weight leg and the weight skate stays on the ice at every speed.
  const e = amp * u * amp * u;
  // Backward the body travels the other way, so the push swings the skate out and forward instead of back.
  o.flex = wSt * K.standFlex + wGl * K.glideFlex + wSr * (K.strideFlex - (K.pushBack * (1 - wB) - K.backPushFwd * wB) * e);
  o.abduct = wSt * K.standAbduct + wGl * K.glideAbduct + wSr * K.pushAbduct * amp * u * (1 - cross * (1 - K.crossPushKeep));
  // Backward the push is a C: heel out (twist < 0) with the knees bent. cross pulls the recovering outside leg inside the midline.
  o.abduct -= wSr * cross * K.crossAbduct * amp * (1 - u);
  // Forward push angles the pushing skate outward (V-track); backward push is a C with heel out (twist < 0).
  o.twist = wSr * (1 - wB) * 0.32 * amp * u - wB * wSr * K.backTwist * amp * u;
  o.knee = wSt * K.standKnee + wGl * K.glideKnee + wSr * (K.strideKnee * (1 - e) + K.pushKnee * e + wB * K.backKnee);
  o.ankle = wSt * K.standAnkle + wGl * K.glideAnkle + wSr * (K.strideAnkle * (1 - e) + K.pushAnkle * e);
}

const GRAVITY_FT_S2 = 32.174; // 9.81 m/s^2 in ft/s^2

/** Pose from stride phase and motion alone: no state, no clock. One cycle is a left push then a right push. */
export function skatePose(phase: number, m: Motion, out: Pose): Pose {
  const K = LOOK.skate;
  const wSt = 1 - smooth(K.standBelow, K.glideFrom, m.speed);
  const wSr = smooth(K.strideFrom, K.strideFull, m.speed);
  const wGl = Math.max(0, 1 - wSt - wSr);
  const amp = Math.min(1, m.speed / K.topSpeed);
  const s = Math.sin(phase);
  const wB = smooth(K.backFrom, K.backFull, Math.abs(m.travel));
  // Lean and crossovers only while striding forward: a slow pivot or a stopped player stays upright.
  const wTurn = wSr * (1 - wB);
  const wX = wTurn * smooth(K.crossoverTurn, K.crossoverFull, Math.abs(m.turn));
  leg(out.legL, Math.max(0, s), wSt, wGl, wSr, amp, wB, m.turn < 0 ? wX : 0);
  leg(out.legR, Math.max(0, -s), wSt, wGl, wSr, amp, wB, m.turn > 0 ? wX : 0);
  out.shift = wSr * K.shiftFt * amp * s;
  out.twist = -wSr * K.twistRad * amp * s;
  out.lean = (K.leanStand + (K.leanTop - K.leanStand) * amp) * (1 - wB) + K.backLean * wB;
  // Centripetal turn lean: atan(v^2 / (r * g)) = atan((v * turnRate) / g), clamped to rollMax.
  const bank = Math.atan((m.speed * m.turn) / GRAVITY_FT_S2);
  out.roll = -wTurn * Math.max(-K.rollMax, Math.min(K.rollMax, bank));
  // Hockey stop: both skates carve sideways to travel and body leans back against the stop.
  const stp = m.stop ?? 0;
  if (stp > 0.01) {
    out.legL.twist += 0.92 * stp;
    out.legR.twist -= 0.92 * stp;
    out.legL.knee = Math.min(1.5, out.legL.knee + 0.2 * stp);
    out.legR.knee = Math.min(1.5, out.legR.knee + 0.2 * stp);
    out.lean = Math.max(0.12, out.lean - 0.42 * stp);
    out.roll += 0.28 * stp;
  }
  return out;
}
