import { DEFAULT_CONFIG, DT, RINK } from '../sim/config';
import { MAX_SKATERS, S_GAIT, S_PUCK, S_SHOOTER, S_SKATERS, SKATER_FIELDS } from '../sim/snapshot';
import { LOOK } from './look';
import { GAIT_FIELDS } from '../sim/skate';
import { copyPose, createGait, mixPose, newPose, publishSkateSpray, resetGait, stepGait, type Gait, type Pose } from './gait';

/**
 * Everyone's skating, in one place. Whatever runs a simulation (src/ui/session.ts for shots and replays,
 * src/ui/overtime.ts) calls resetSkating when it starts one, tickSkating after every sim tick and drawSkating for every
 * drawn frame. Poses therefore depend only on the ticks, never on the mode, frame rate, play speed or graphics level.
 */
export interface SkatingPlayer {
  gait: Gait;
  on: boolean;
  /** Upper-body swing of a shot or a pass (body turn, lean, sideways shift), before and after the last tick. */
  swing: Float64Array;
  prevSwing: Float64Array;
  /** Stick blade in the player's own space (ahead, up, right): after the last tick, the one before, and to draw this frame. */
  tip: Float64Array; prevTip: Float64Array; blade: Float64Array;
  /** The pose to draw this frame. */
  drawn: Pose;
}
/** 0 is the shooter; then the other skaters' slots. */
export const skating: SkatingPlayer[] = Array.from({ length: MAX_SKATERS + 1 }, (_, i) => ({
  gait: createGait(i), on: false, swing: new Float64Array(3), prevSwing: new Float64Array(3),
  tip: new Float64Array(3), prevTip: new Float64Array(3), blade: new Float64Array(3), drawn: newPose(),
}));

type GoalieSpot = { x: number; y: number; yaw: number; down: number };
/** The goalie at the far net, drawn this frame. Overtime's sim moves it; elsewhere it watches the puck. */
export const farGoalie: GoalieSpot = { x: 0, y: 0, yaw: 0, down: 0 };
const farNow = { ...farGoalie }, farPrev = { ...farGoalie };

const { carryForward, carryLateral } = DEFAULT_CONFIG.shooter;
/** Shooter body point in one snapshot: puck carry point minus the carry offset. Right of facing (fc, fs) is (fs, -fc). */
export function shooterBody(b: Float64Array, axis: 0 | 1): number {
  const fc = b[S_SHOOTER + 2]!, fs = b[S_SHOOTER + 3]!, hand = b[S_SHOOTER + 6]!;
  const ps = b[S_SHOOTER + 7] === 3 ? -hand : hand;
  return axis === 0
    ? b[S_SHOOTER]! - fc * carryForward - fs * ps * carryLateral
    : b[S_SHOOTER + 1]! - fs * carryForward + fc * ps * carryLateral;
}

const smooth = (t: number) => t * t * (3 - 2 * t);
/** The shot in a snapshot, each 0..1: load the stick, drive through, follow through, and shaft flex before the shot type's limit. */
export const shot = { load: 0, drive: 0, follow: 0, flex: 0 };
export function readShot(b: Float64Array): typeof shot {
  const phase = b[S_SHOOTER + 4]!, prog = b[S_SHOOTER + 5]!;
  shot.load = shot.drive = shot.follow = shot.flex = 0;
  if (phase === 2) {
    if (prog < 0.72) shot.load = smooth(prog / 0.72);
    else {
      shot.drive = shot.flex = smooth((prog - 0.72) / 0.28);
      shot.load = 1 - shot.drive * 0.55;
    }
  } else if (phase === 3) {
    shot.flex = 1 - smooth(Math.min(1, prog / 0.18));
    shot.follow = prog < 0.38 ? smooth(prog / 0.38) : 1 - smooth(Math.min(1, (prog - 0.38) / 0.62));
  }
  return shot;
}

/** Where the far goalie wants to be: across with the puck, turned a little toward it. */
function watchPuck(cur: Float64Array, a: number): void {
  const y = cur[S_PUCK + 1]!;
  farNow.x = -RINK.goalLineX + 3.2;
  farNow.y += (Math.max(-1.6, Math.min(1.6, y * 0.04)) - farNow.y) * a;
  farNow.yaw += (Math.max(-0.18, Math.min(0.18, y * 0.004)) - farNow.yaw) * a;
  farNow.down = 0;
}
const WATCH_EASE = 1 - Math.exp(-DT / LOOK.skate.farGoalieTau);

/** A new sim, or a jump to another moment of one: everyone stands ready where `cur` puts them. */
export function resetSkating(cur: Float64Array, goalie?: GoalieSpot): void {
  for (let i = 0; i < skating.length; i++) {
    const p = skating[i]!;
    p.swing.fill(0); p.prevSwing.fill(0);
    const o = S_SKATERS + (i - 1) * SKATER_FIELDS;
    p.on = i > 0 && cur[o + 4] !== 0;
    if (i === 0) place(0, cur, shooterBody(cur, 0), shooterBody(cur, 1), cur[S_SHOOTER + 2]!, cur[S_SHOOTER + 3]!);
    else if (p.on) { place(i, cur, cur[o]!, cur[o + 1]!, cur[o + 2]!, cur[o + 3]!); moveStick(i, cur, true); }
    else { resetGait(p.gait, i); copyPose(p.drawn, p.gait.pose); publishSkateSpray(i, 0, 0, 0, 0, 0); }
  }
  if (goalie) Object.assign(farNow, goalie);
  else watchPuck(cur, 1);
  Object.assign(farPrev, farNow);
  Object.assign(farGoalie, farNow);
}

function swing(p: SkatingPlayer, twist: number, lean: number, shift: number): void {
  const most = LOOK.skate.swingRate * DT, s = p.swing;
  p.prevSwing.set(s);
  s[0]! += Math.max(-most, Math.min(most, twist - s[0]!));
  s[1]! += Math.max(-most, Math.min(most, lean - s[1]!));
  s[2]! += Math.max(-most, Math.min(most, shift - s[2]!));
}

/** Step one player's skating to where `cur` has them. `x0`, `y0` is where they were a tick ago. */
function step(slot: number, cur: Float64Array, x0: number, y0: number, x1: number, y1: number, fc: number, fs: number): void {
  const c = skating[slot]!.gait;
  stepGait(c, x0, y0, x1, y1, fc, fs, cur, S_GAIT + slot * GAIT_FIELDS, cur[S_PUCK]!, cur[S_PUCK + 1]!);
  publishSkateSpray(slot, x1, y1, c.spray, c.sprayX, c.sprayY);
}
/** Put a player down in mid-stride: the speed comes from the simulation's record. */
function place(slot: number, cur: Float64Array, x: number, y: number, fc: number, fs: number): void {
  const p = skating[slot]!, g = S_GAIT + slot * GAIT_FIELDS, on = cur[g]!;
  resetGait(p.gait, slot);
  step(slot, cur, x - on * cur[g + 10]! * DT, y - on * cur[g + 11]! * DT, x, y, fc, fs);
  copyPose(p.drawn, p.gait.pose);
}

/**
 * Move a player's stick blade toward where the snapshot wants it: on the puck, or free, out in front and turned toward the play.
 * A blade has a top speed, so it reaches for the puck and never jumps there.
 */
function moveStick(slot: number, cur: Float64Array, now: boolean): void {
  const K = LOOK.skate, p = skating[slot]!, o = S_SKATERS + (slot - 1) * SKATER_FIELDS, t = p.tip, fc = cur[o + 2]!, fs = cur[o + 3]!;
  p.prevTip.set(t);
  const dx = cur[o + 6]! - cur[o]!, dy = cur[o + 7]! - cur[o + 1]!;
  let ahead = dx * fc + dy * fs, right = dx * fs - dy * fc, up = cur[o + 8]!;
  const px = cur[S_PUCK]! - cur[o]!, py = cur[S_PUCK + 1]! - cur[o + 1]!;
  const free = cur[o + 5] === 0 && Math.abs(cur[o + 6]! - cur[S_PUCK]!) + Math.abs(cur[o + 7]! - cur[S_PUCK + 1]!) > 0.01 && up <= 0.05;
  if (free) {
    const side = slot % 2 === 1 ? 1 : -1, to = Math.atan2(px * fs - py * fc, px * fc + py * fs);
    const a = side * K.stickSide + Math.max(-K.stickTurn, Math.min(K.stickTurn, to * 0.6)), r = K.stickFt - p.gait.pose.back;
    ahead = r * Math.cos(a); right = r * Math.sin(a); up = 0.05;
  }
  const x = ahead - t[0]!, y = up - t[1]!, z = right - t[2]!, d = Math.hypot(x, y, z), k = now ? 1 : Math.min(1, (K.tipSpeed * DT) / (d + 1e-9)) * (free ? 0.12 + 0.02 * d : 1);
  t[0]! += x * k; t[1]! += y * k; t[2]! += z * k;
  if (now) { p.prevTip.set(t); p.blade.set(t); }
}

/** One sim tick has passed, from snapshot `prev` to `cur`. No allocation. */
export function tickSkating(prev: Float64Array, cur: Float64Array, goalie?: GoalieSpot): void {
  const p0 = skating[0]!;
  step(0, cur, shooterBody(prev, 0), shooterBody(prev, 1), shooterBody(cur, 0), shooterBody(cur, 1), cur[S_SHOOTER + 2]!, cur[S_SHOOTER + 3]!);
  const { load, drive, follow } = readShot(cur);
  const ps = (cur[S_SHOOTER + 6]! >= 0 ? 1 : -1) * (cur[S_SHOOTER + 7] === 3 ? -1 : 1); // side the puck is carried on
  swing(p0, ps * (-0.42 * load + 0.28 * drive + 0.36 * follow), 0.1 * drive, ps * (-0.22 * load + 0.26 * (drive + follow * 0.6)));

  for (let i = 0; i < MAX_SKATERS; i++) {
    const o = S_SKATERS + i * SKATER_FIELDS, p = skating[i + 1]!;
    if (cur[o + 4] === 0) {
      if (p.on) { resetGait(p.gait, i + 1); p.swing.fill(0); p.prevSwing.fill(0); publishSkateSpray(i + 1, 0, 0, 0, 0, 0); }
      p.on = false;
      continue;
    }
    if (p.on) step(i + 1, cur, prev[o]!, prev[o + 1]!, cur[o]!, cur[o + 1]!, cur[o + 2]!, cur[o + 3]!);
    else place(i + 1, cur, cur[o]!, cur[o + 1]!, cur[o + 2]!, cur[o + 3]!);
    moveStick(i + 1, cur, !p.on);
    p.on = true;
    const anim = cur[o + 5]!, hand = i % 2 === 0 ? 1 : -1;
    swing(p, hand * 0.42 * anim, 0.12 * anim, hand * 0.16 * anim);
  }

  Object.assign(farPrev, farNow);
  if (goalie) { farNow.x = goalie.x; farNow.y = goalie.y; farNow.yaw = goalie.yaw; farNow.down = goalie.down; }
  else watchPuck(cur, WATCH_EASE);
}

/** The sim has stopped but its loop still runs (the net swinging after a goal): hold every pose. */
export function holdSkating(): void {
  for (const p of skating) { copyPose(p.gait.prevPose, p.gait.pose); p.prevSwing.set(p.swing); p.prevTip.set(p.tip); }
  Object.assign(farPrev, farNow);
}

/** Fill the poses for a drawn frame, `t` (0..1) of the way from the previous tick to the last one. No allocation. */
export function drawSkating(t: number): void {
  for (let i = 0; i < skating.length; i++) {
    const p = skating[i]!, d = p.drawn, a = p.prevSwing, b = p.swing;
    mixPose(d, p.gait.prevPose, p.gait.pose, t);
    d.chestYaw += a[0]! + (b[0]! - a[0]!) * t;
    d.chestPitch += a[1]! + (b[1]! - a[1]!) * t;
    d.hipZ += a[2]! + (b[2]! - a[2]!) * t;
    for (let k = 0; k < 3; k++) p.blade[k] = p.prevTip[k]! + (p.tip[k]! - p.prevTip[k]!) * t;
  }
  farGoalie.x = farPrev.x + (farNow.x - farPrev.x) * t;
  farGoalie.y = farPrev.y + (farNow.y - farPrev.y) * t;
  farGoalie.yaw = farPrev.yaw + (farNow.yaw - farPrev.yaw) * t;
  farGoalie.down = farPrev.down + (farNow.down - farPrev.down) * t;
}
