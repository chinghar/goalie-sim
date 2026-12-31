import type { GoalieSpot } from '../sim/bench';
import { DEFAULT_CONFIG, DT, RINK } from '../sim/config';
import { MAX_SKATERS, S_PUCK, S_SHOOTER, S_SKATERS, SKATER_FIELDS } from '../sim/snapshot';
import { prefersReducedMotion } from './feedbackConfig';
import { LOOK } from './look';
import { newPose, type Pose } from './skate';
import {
  copyPose, createSkateController, mixPose, publishSkateSpray, resetSkateController, stepSkateController, type SkateController,
} from './skateController';

/**
 * Everyone's skating, in one place. Whatever runs a simulation (src/ui/session.ts for shots and replays,
 * src/ui/overtime.ts) calls resetSkating when it starts one, tickSkating after every sim tick and drawSkating for every
 * drawn frame. Poses therefore depend only on the ticks, never on the mode, frame rate, play speed or graphics level.
 */
export interface SkatingPlayer {
  ctrl: SkateController;
  on: boolean;
  /** Upper-body swing of a shot or a pass (body turn, lean, sideways shift), before and after the last tick. */
  swing: Float64Array;
  prevSwing: Float64Array;
  /** The pose to draw this frame. */
  drawn: Pose;
}
/** 0 is the shooter; then the other skaters' slots. */
export const skating: SkatingPlayer[] = Array.from({ length: MAX_SKATERS + 1 }, (_, i) => ({
  ctrl: createSkateController(i), on: false, swing: new Float64Array(3), prevSwing: new Float64Array(3), drawn: newPose(),
}));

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
    resetSkateController(p.ctrl);
    p.on = false;
    p.swing.fill(0); p.prevSwing.fill(0);
    copyPose(p.drawn, p.ctrl.pose);
    publishSkateSpray(i, 0, 0, 0, 0, 0);
  }
  if (goalie) Object.assign(farNow, goalie);
  else watchPuck(cur, 1);
  Object.assign(farPrev, farNow);
  Object.assign(farGoalie, farNow);
}

/** Instead of resetSkating, when a new sim carries on from the last one: `from[i]` is who the player drawn in place i was before (-1: nobody). */
export function keepSkating(from: Int8Array): void {
  const old = skating.slice(), kept = new Set(from);
  const spare = old.filter((_, i) => !kept.has(i));
  for (let i = 0; i < skating.length; i++) {
    const was = i < from.length ? from[i]! : -1;
    skating[i] = was >= 0 ? old[was]! : spare.pop()!;
    if (was >= 0) continue;
    resetSkateController(skating[i]!.ctrl);
    skating[i]!.on = false;
  }
}

function swing(p: SkatingPlayer, twist: number, lean: number, shift: number): void {
  const most = LOOK.skate.swingRate * DT, s = p.swing;
  p.prevSwing.set(s);
  s[0]! += Math.max(-most, Math.min(most, twist - s[0]!));
  s[1]! += Math.max(-most, Math.min(most, lean - s[1]!));
  s[2]! += Math.max(-most, Math.min(most, shift - s[2]!));
}

function spray(slot: number, x: number, y: number, c: SkateController): void {
  publishSkateSpray(slot, x, y, c.sprayIntensity, c.sprayDirX, c.sprayDirY);
}

/** Seconds of play drawn so far: it stops with a pause and slows with a slow replay. */
export const playClock = { s: 0 };

/** Height of a little jump for someone in a goal celebration, each in their own time. */
export function hop(slot: number, mood: number): number {
  if (mood < 0.95 || prefersReducedMotion()) return 0;
  const h = Math.sin((playClock.s * LOOK.party.hopHz + slot * 0.37) * Math.PI);
  return LOOK.party.hopFt * h * h * (mood - 0.95) * 20;
}

/** How high someone is while they climb over the boards to the bench at `y`, and on the bench's floor. */
export function overBoards(y: number): number {
  const u = Math.min(1, (y - RINK.halfWidth + 2) / LOOK.bench.climbFt);
  return u <= 0 ? 0 : LOOK.bench.floorFt * u + LOOK.bench.liftFt * 4 * u * (1 - u);
}

/** 0 to 1: how far the free glove has come down to tap a teammate. */
export function tap(slot: number, mood: number): number {
  if (mood < 0.95 || prefersReducedMotion()) return 0;
  const u = (playClock.s / LOOK.party.tap.everyS + slot * 0.43) % 1;
  return u < 0.4 ? Math.sin(u / 0.4 * Math.PI) : 0;
}

/** One sim tick has passed, from snapshot `prev` to `cur`. No allocation. */
export function tickSkating(prev: Float64Array, cur: Float64Array, goalie?: GoalieSpot): void {
  playClock.s += DT;
  const p0 = skating[0]!;
  const x1 = shooterBody(cur, 0), y1 = shooterBody(cur, 1);
  stepSkateController(p0.ctrl,
    shooterBody(prev, 0), shooterBody(prev, 1), prev[S_SHOOTER + 2]!, prev[S_SHOOTER + 3]!,
    x1, y1, cur[S_SHOOTER + 2]!, cur[S_SHOOTER + 3]!);
  const { load, drive, follow } = readShot(cur);
  const ps = (cur[S_SHOOTER + 6]! >= 0 ? 1 : -1) * (cur[S_SHOOTER + 7] === 3 ? -1 : 1); // side the puck is carried on
  swing(p0, ps * (-0.42 * load + 0.28 * drive + 0.36 * follow), 0.1 * drive, ps * (-0.22 * load + 0.26 * (drive + follow * 0.6)));
  spray(0, x1, y1, p0.ctrl);

  for (let i = 0; i < MAX_SKATERS; i++) {
    const o = S_SKATERS + i * SKATER_FIELDS, p = skating[i + 1]!;
    if (cur[o + 4] === 0) {
      if (p.on) { resetSkateController(p.ctrl); p.swing.fill(0); p.prevSwing.fill(0); publishSkateSpray(i + 1, 0, 0, 0, 0, 0); }
      p.on = false;
      continue;
    }
    // A slot filled this tick has no earlier position: it stands for one tick.
    const from = prev[o + 4] === 0 ? cur : prev;
    p.on = true;
    stepSkateController(p.ctrl, from[o]!, from[o + 1]!, from[o + 2]!, from[o + 3]!, cur[o]!, cur[o + 1]!, cur[o + 2]!, cur[o + 3]!);
    const anim = cur[o + 5]!, hand = i % 2 === 0 ? 1 : -1;
    swing(p, hand * 0.42 * anim, 0.12 * anim, hand * 0.16 * anim);
    spray(i + 1, cur[o]!, cur[o + 1]!, p.ctrl);
  }

  Object.assign(farPrev, farNow);
  if (goalie) { farNow.x = goalie.x; farNow.y = goalie.y; farNow.yaw = goalie.yaw; farNow.down = goalie.down; }
  else watchPuck(cur, WATCH_EASE);
}

/** The sim has stopped but its loop still runs (the net swinging after a goal): hold every pose. */
export function holdSkating(): void {
  for (const p of skating) { copyPose(p.ctrl.prevPose, p.ctrl.pose); p.prevSwing.set(p.swing); }
  Object.assign(farPrev, farNow);
}

/** Fill the poses for a drawn frame, `t` (0..1) of the way from the previous tick to the last one. No allocation. */
export function drawSkating(t: number): void {
  for (let i = 0; i < skating.length; i++) {
    const p = skating[i]!, d = p.drawn, a = p.prevSwing, b = p.swing;
    mixPose(d, p.ctrl.prevPose, p.ctrl.pose, t);
    d.twist += a[0]! + (b[0]! - a[0]!) * t;
    d.lean += a[1]! + (b[1]! - a[1]!) * t;
    d.shift += a[2]! + (b[2]! - a[2]!) * t;
  }
  farGoalie.x = farPrev.x + (farNow.x - farPrev.x) * t;
  farGoalie.y = farPrev.y + (farNow.y - farPrev.y) * t;
  farGoalie.yaw = farPrev.yaw + (farNow.yaw - farPrev.yaw) * t;
  farGoalie.down = farPrev.down + (farNow.down - farPrev.down) * t;
}
