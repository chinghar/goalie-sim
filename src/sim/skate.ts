import { DT, type SimConfig } from './config';
import { clamp, datan2, dsin, PI } from './math';

/**
 * How every skater moves, in every mode. A skater can only change velocity with the blades:
 * - drive: one leg at a time pushes, and speed comes in pulses, weaker the faster the skater already goes;
 * - edges: turning needs grip across the blades, limited by speed; the body leans first and the force follows;
 * - stops: a snowplow, or a hockey stop with the hips turned across the path; between pushes the blades only glide and lose speed.
 * The hips point where the skates run, the chest where the player looks, so skating backward and pivots are choices made here.
 * The renderer draws the legs from the same numbers (writeGait), so what pushes is what you see push.
 */
export interface Skate {
  /** Velocity (ft/s) without the side-to-side sway of the strides. */
  vx: number; vy: number;
  /** Velocity the body really has this tick: with the sway. Move the skater by this. */
  mx: number; my: number;
  /** Chest direction (unit) and turning rate (rad/s, + left). */
  fc: number; fs: number; fw: number;
  /** Hip direction (unit) and turning rate. */
  hc: number; hs: number; hw: number;
  /** 1 while skating backward: the skates run against the hips. */
  back: number;
  /** Lean, as the acceleration it holds up (ft/s^2, world). It runs ahead of the edge force ex, ey. */
  lx: number; ly: number;
  ex: number; ey: number;
  /** 0..1 left leg pushes, 1..2 right leg. It only moves while striding. */
  phase: number; going: boolean;
  /** How hard this push is (0..1), and how much of the pose is stride rather than glide (0..1). */
  push: number; aim: number; stride: number;
  sway: number;
  /** Hockey stop 0..1, and the side the hips turned to. */
  skid: number; skidSide: number;
  rest: boolean;
  /** This player's own rhythm: seconds per push relative to the average, for each leg. */
  tempoL: number; tempoR: number;
}

export function newSkate(i: number, fc: number, fs: number): Skate {
  const a = (((i + 3) * 37) % 11) / 5 - 1, b = (((i + 1) * 53) % 7) / 3 - 1; // -1..1, fixed per player
  return {
    vx: 0, vy: 0, mx: 0, my: 0, fc, fs, fw: 0, hc: fc, hs: fs, hw: 0, back: 0, lx: 0, ly: 0, ex: 0, ey: 0,
    phase: i % 2, going: false, push: 0, aim: 0, stride: 0, sway: 0, skid: 0, skidSide: 1, rest: false,
    tempoL: 1 + 0.09 * a + 0.05 * b, tempoR: 1 + 0.09 * a - 0.05 * b,
  };
}

/** Already skating at (vx, vy) when the play begins. */
export function setMoving(s: Skate, vx: number, vy: number): void {
  s.vx = s.mx = vx; s.vy = s.my = vy;
  const v = Math.sqrt(vx * vx + vy * vy);
  if (v < 3) return;
  s.back = vx * s.fc + vy * s.fs < 0 ? 1 : 0;
  const d = (s.back ? -1 : 1) / v;
  s.hc = vx * d; s.hs = vy * d;
  s.going = true; s.stride = 1; s.push = s.aim = 0.5;
}

type SkateConfig = SimConfig['skating'];

/** The velocity that brings a skater to a spot (toX, toY away) in time to stop there. Writes it to out[0], out[1]. */
export function arrive(s: Skate, toX: number, toY: number, cap: number, K: SkateConfig, out: Float64Array): void {
  const d = Math.sqrt(toX * toX + toY * toY);
  if (d < K.settleFt) s.rest = true;
  else if (d > K.leaveFt) s.rest = false;
  if (s.rest || d < 1e-6) { out[0] = 0; out[1] = 0; return; }
  const spd = Math.min(cap, Math.sqrt(2 * K.arriveDecel * d), K.arriveGain * d);
  out[0] = (toX / d) * spd; out[1] = (toY / d) * spd;
}

/** Seconds a skater at top speed needs to meet a puck (toX, toY away) that keeps sliding at (pvx, pvy); `most` if longer or never. */
export function catchTime(toX: number, toY: number, pvx: number, pvy: number, cap: number, most: number): number {
  const d = Math.sqrt(toX * toX + toY * toY) + 1e-6, a = (pvx * toX + pvy * toY) / d, disc = a * a + cap * cap - pvx * pvx - pvy * pvy;
  const c = disc < 0 ? 0 : Math.sqrt(disc) - a;
  return c * most <= d ? most : d / c;
}

/**
 * The velocity that catches a sliding puck (toX, toY away, moving at pvx, pvy): lead it, then match its speed while closing
 * the last few feet, so a skater never races past it. Returns false, and writes nothing, when that is not possible soon.
 */
export function chase(toX: number, toY: number, pvx: number, pvy: number, cap: number, K: SkateConfig, out: Float64Array): boolean {
  const d = Math.sqrt(toX * toX + toY * toY);
  if (d < 1e-6) return false;
  const ux = toX / d, uy = toY / d, a = pvx * ux + pvy * uy, disc = a * a + cap * cap - pvx * pvx - pvy * pvy;
  if (disc < 0) return false;
  const most = Math.sqrt(disc) - a; // the closing speed that uses the full top speed
  if (most * K.chaseSeconds < d) return false;
  const c = Math.min(most, K.chaseClose + Math.sqrt(2 * K.arriveDecel * d));
  out[0] = pvx + ux * c; out[1] = pvy + uy * c;
  return true;
}

/** Turn the unit vector (c, s) toward (tc, ts): a rate that itself takes time to build up. Returns the new rate. */
function turnRate(c: number, s: number, tc: number, ts: number, w: number, gain: number, most: number, lag: number): number {
  const err = datan2(c * ts - s * tc, c * tc + s * ts);
  return w + (clamp(err * gain, -most, most) - w) * Math.min(1, DT / lag);
}

/**
 * The part both the engine and `followSkate` share: where chest and hips point, when to skate backward, when to turn the
 * hips across for a stop, which leg pushes and how hard. (dx, dy) wanted velocity; (cx, cy) wanted acceleration.
 * Returns the acceleration (ft/s^2) of the push along the way the skater travels.
 */
function driveLegs(s: Skate, dx: number, dy: number, cx: number, cy: number, cap: number, fx: number, fy: number, hurry: boolean, K: SkateConfig): number {
  const v = Math.sqrt(s.vx * s.vx + s.vy * s.vy), want = Math.sqrt(dx * dx + dy * dy);

  const fl = Math.sqrt(fx * fx + fy * fy);
  const tfc = fl > 0.5 ? fx / fl : s.fc, tfs = fl > 0.5 ? fy / fl : s.fs;
  s.fw = turnRate(s.fc, s.fs, tfc, tfs, s.fw, K.chestGain, K.chestRate, K.turnLag);

  // Travel: where the skater is going, and where they want to go next.
  let mx = s.vx + dx * K.lookAhead, my = s.vy + dy * K.lookAhead;
  const ml = Math.sqrt(mx * mx + my * my);
  // Speeding up along the travel direction; when nearly stopped, any direction will do.
  const ux = v > 3 ? s.vx / v : want > 0.5 ? dx / want : s.hc, uy = v > 3 ? s.vy / v : want > 0.5 ? dy / want : s.hs;
  const along = cx * ux + cy * uy, across = cx * uy - cy * ux; // across: + to the right

  // Hockey stop: a lot of speed to lose at once, to stand still or go back. A turn at speed is carved instead.
  const carve = want > 10 && dx * ux + dy * uy > -0.35 * want;
  if (v > K.skidSpeed && -along > K.skidNeed && s.skid === 0 && !carve) {
    const qx = dx + tfc * 6, qy = dy + tfs * 6;
    s.skidSide = qx * -uy + qy * ux >= 0 ? 1 : -1;
    s.skid = 0.01;
  }
  const stopping = s.skid > 0 && v > 2.5 && -along > K.skidNeed * 0.35 && !carve;
  if (s.skid > 0) s.skid = clamp(s.skid + (stopping ? DT / K.skidIn : -DT / K.skidOut), 0, 1);

  // Hips: along the skates. Forward if the chest lets them, else backward; square to the play for small steps.
  let tc = tfc, ts = tfs;
  if (stopping) { tc = -uy * s.skidSide; ts = ux * s.skidSide; }
  else if (ml > 4 && (v > K.stepSpeed || want > K.stepWant)) {
    mx /= ml; my /= ml;
    const look = mx * tfc + my * tfs;
    if (s.back) { if (look > K.forwardFrom) s.back = 0; }
    else if (look < K.backwardFrom) s.back = 1;
    tc = s.back ? -mx : mx; ts = s.back ? -my : my;
  } else if (v < 2) s.back = 0;
  s.hw = turnRate(s.hc, s.hs, tc, ts, s.hw, K.hipGain, stopping ? K.hipRate * 1.6 : K.hipRate, K.turnLag);
  // The waist only turns so far: past that the chest goes with the hips.
  const twist = datan2(s.fc * s.hs - s.fs * s.hc, s.fc * s.hc + s.fs * s.hs);
  let fw = s.fw;
  if (twist > K.waist) fw += (twist - K.waist) * 12; else if (twist < -K.waist) fw += (twist + K.waist) * 12;
  let a = fw * DT, c = s.fc - s.fs * a, n = s.fs + s.fc * a, l = Math.sqrt(c * c + n * n);
  s.fc = c / l; s.fs = n / l;
  a = s.hw * DT; c = s.hc - s.hs * a; n = s.hs + s.hc * a; l = Math.sqrt(c * c + n * n);
  s.hc = c / l; s.hs = n / l;

  // Legs. What one push can give falls with speed; hips turned off the line give less.
  const top = cap * (s.back ? K.backTop : K.topOverCap), onLine = (s.hc * ux + s.hs * uy) * (s.back ? -1 : 1);
  const peak = v < 3 ? K.drive * 0.8 : K.drive * (s.back ? K.backDrive : 1) * Math.max(0, 1 - v / top) * clamp(0.55 + 0.45 * onLine, 0.25, 1);
  const need = along + K.drag + K.air * v * v;
  const side = across < 0 ? -across : across;
  const cross = v > K.crossSpeed && s.skid === 0 ? clamp((side - K.crossFrom) / (K.crossFull - K.crossFrom), 0, 1) : 0;
  const demand = s.skid > 0 || need < -4 ? 0 : clamp(Math.max(need / Math.max(3, peak), cross * 0.75), 0, 1);
  if (s.going) {
    const leg = s.phase < 1 ? 0 : 1;
    const t = (K.pushStart + (K.pushCruise - K.pushStart) * Math.min(1, v / K.cruiseSpeed)) * (leg ? s.tempoR : s.tempoL) * (hurry ? K.hurryTempo : 1);
    s.phase += DT / t;
    if (s.phase >= leg + 1) {
      s.phase = leg ? s.phase - 2 : s.phase;
      if (demand > K.keepOn) s.aim = Math.max(K.leastPush, demand);
      else { s.going = false; s.phase = leg ? 0 : 1; }
    } else if (demand > s.aim) s.aim = demand; // a harder push can be found halfway, a softer one waits for the next leg
  } else if (demand > K.setOff) {
    s.going = true;
    s.aim = Math.max(K.leastPush, demand);
    if (side > 3) s.phase = across > 0 ? 0 : 1; // the leg that pushes the body the way it wants to go
  }
  const on = s.going && demand > 0;
  s.push += ((on ? s.aim : 0) - s.push) * Math.min(1, DT / K.pushLag);
  s.stride += ((s.going && s.skid === 0 ? 1 : 0) - s.stride) * Math.min(1, DT / (s.going ? K.strideIn : K.strideOut));
  const u = s.phase < 1 ? s.phase : s.phase - 1, up = dsin(PI * u);
  s.sway += (s.push * (1 - cross) * Math.min(1, v / 8) - s.sway) * Math.min(1, DT / 0.2);
  const drive = peak * s.push * (0.3 + 1.4 * up * up);
  return Math.min(drive, Math.max(0, need) * 1.5 + 1);
}

/** Lean toward (tx, ty): the body goes first, the edges bite after it. */
function lean(s: Skate, tx: number, ty: number, K: SkateConfig): void {
  const k = Math.min(1, DT / K.leanLag);
  s.lx += (tx - s.lx) * k; s.ly += (ty - s.ly) * k;
}

/** Move the skater by the strides' side-to-side sway as well: over the gliding skate, then pushed across to the other. */
function addSway(s: Skate, K: SkateConfig): void {
  const w = K.swaySpeed * s.sway * dsin(PI * (s.phase - 0.7)); // + to the right
  s.mx = s.vx + s.hs * w; s.my = s.vy - s.hc * w;
}

/**
 * One tick for a skater who wants the velocity (desVx, desVy), at most `cap` ft/s, looking toward (fx, fy).
 * Updates s; the caller moves the body by (s.mx, s.my) * DT.
 */
export function stepSkate(s: Skate, desVx: number, desVy: number, cap: number, fx: number, fy: number, hurry: boolean, K: SkateConfig): void {
  const want = Math.sqrt(desVx * desVx + desVy * desVy), f = want > cap ? cap / want : 1;
  const dx = desVx * f, dy = desVy * f, gain = hurry ? K.hurryGain : K.gain;
  const cx = (dx - s.vx) * gain, cy = (dy - s.vy) * gain;
  const drive = driveLegs(s, dx, dy, cx, cy, cap, fx, fy, hurry, K);

  const v = Math.sqrt(s.vx * s.vx + s.vy * s.vy), w = want * f;
  const ux = v > 3 ? s.vx / v : w > 0.5 ? dx / w : s.hc, uy = v > 3 ? s.vy / v : w > 0.5 ? dy / w : s.hs;
  const along = cx * ux + cy * uy, across = cx * uy - cy * ux;
  const grip = K.gripSlow + (K.gripFast - K.gripSlow) * Math.min(1, v / K.gripSpeed);
  const stop = K.plow + (K.stop - K.plow) * s.skid;
  // In a turn the edges go to turning first: braking gets what is left.
  let b = along < 0 ? Math.max(along, -stop) : 0, e = clamp(across, -grip, grip);
  if (s.skid === 0 && w > 10) b *= 1 - 0.8 * Math.min(1, (e < 0 ? -e : e) / grip);
  const over = Math.sqrt((b / stop) * (b / stop) + (e / grip) * (e / grip));
  if (over > 1) { b /= over; e /= over; }
  const tx = ux * b + uy * e, ty = uy * b - ux * e;
  lean(s, tx + ux * drive * 0.8, ty + uy * drive * 0.8, K);
  const k = Math.min(1, DT / K.edgeLag);
  s.ex += (tx - s.ex) * k; s.ey += (ty - s.ey) * k;
  const drag = v > 0.05 ? Math.min(v / DT, K.drag + K.air * v * v) : 0;
  s.vx += (s.ex + ux * drive - (v > 0.05 ? s.vx / v : 0) * drag) * DT;
  s.vy += (s.ey + uy * drive - (v > 0.05 ? s.vy / v : 0) * drag) * DT;
  addSway(s, K);
}

/**
 * The same legs under a body that something else moves (a scripted path): from its velocity and facing before and after a tick.
 * It works out what the blades must have done.
 */
export function followSkate(s: Skate, vx: number, vy: number, fc: number, fs: number, K: SkateConfig): void {
  const k = Math.min(1, DT / K.followLag), ax = (vx - s.vx) / K.followLag, ay = (vy - s.vy) / K.followLag;
  s.ex += (ax - s.ex) * k; s.ey += (ay - s.ey) * k;
  const l = Math.sqrt(s.ex * s.ex + s.ey * s.ey), f = l > K.stop ? K.stop / l : 1;
  const cx = s.ex * f, cy = s.ey * f;
  s.vx += (vx - s.vx) * k; s.vy += (vy - s.vy) * k;
  driveLegs(s, vx, vy, cx, cy, Math.max(K.cruiseSpeed, Math.sqrt(vx * vx + vy * vy) * 1.15), fc, fs, false, K);
  s.fc = fc; s.fs = fs; // the chest is given
  lean(s, cx, cy, K);
  s.mx = vx; s.my = vy;
}

/** Something else changed the skater's velocity (a body, the boards): the balance goes with it and has to be won back. */
export function knock(s: Skate, dvx: number, dvy: number, K: SkateConfig): void {
  s.vx += dvx; s.vy += dvy;
  s.lx -= dvx * K.knockLean; s.ly -= dvy * K.knockLean;
  const l = Math.sqrt(s.lx * s.lx + s.ly * s.ly);
  if (l > K.stop) { s.lx *= K.stop / l; s.ly *= K.stop / l; }
}

/** Two bodies touch along the unit vector (nx, ny) from b to a: neither goes on through the other. */
export function bodyContact(a: Skate, b: Skate, nx: number, ny: number, K: SkateConfig): void {
  const rn = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
  if (rn >= 0) return;
  knock(a, -rn * 0.5 * nx, -rn * 0.5 * ny, K);
  knock(b, rn * 0.5 * nx, rn * 0.5 * ny, K);
}

/** What the renderer needs to draw one skater's legs. The first field is 1 when the numbers come from the engine. */
export const GAIT_FIELDS = 12;
export function writeGait(s: Skate, out: Float64Array | Float32Array, o: number): void {
  out[o] = 1; out[o + 1] = s.hc; out[o + 2] = s.hs; out[o + 3] = s.lx; out[o + 4] = s.ly; out[o + 5] = s.phase;
  out[o + 6] = s.stride; out[o + 7] = s.push; out[o + 8] = s.skid; out[o + 9] = s.back; out[o + 10] = s.vx; out[o + 11] = s.vy;
}
/** Carry on from a recorded tick: what followed the build-up starts with the skater in the middle of the same stride. */
export function readGait(s: Skate, g: Float64Array | Float32Array, o: number, fc: number, fs: number): void {
  s.fc = fc; s.fs = fs; s.hc = g[o + 1]!; s.hs = g[o + 2]!; s.lx = s.ex = g[o + 3]!; s.ly = s.ey = g[o + 4]!; s.phase = g[o + 5]!;
  s.stride = g[o + 6]!; s.push = s.aim = g[o + 7]!; s.skid = g[o + 8]!; s.back = g[o + 9]!; s.going = s.stride > 0.5;
  s.vx = s.mx = g[o + 10]!; s.vy = s.my = g[o + 11]!;
}

/** Chest direction for someone looking along (gx, gy) while skating: turned partly into the way they go, more the faster. Writes out[0], out[1]. */
export function lookWhile(s: Skate, gx: number, gy: number, share: number, K: SkateConfig, out: Float64Array): void {
  const l = Math.sqrt(gx * gx + gy * gy) || 1, k = share / K.cruiseSpeed;
  out[0] = gx / l + s.vx * k; out[1] = gy / l + s.vy * k;
}
