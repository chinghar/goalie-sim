import { DEFAULT_CONFIG, DT } from '../sim/config';
import { followSkate, GAIT_FIELDS, newSkate, setMoving, writeGait, type Skate } from '../sim/skate';
import { LOOK } from './look';

/**
 * The body over the skating. The simulation says which leg pushes, how hard, how far the body leans and where the hips
 * point (src/sim/skate.ts). Here each skate gets a place on the ice from that, and a blade on the ice only runs along
 * itself: it turns into the direction it moves and never slides sideways, except in a stop. Legs, hips and shoulders follow
 * the skates (applyPose in rig.ts). One step per sim tick, so a pose depends only on the ticks.
 */

/**
 * One drawn body, in its own space: x ahead of the chest, y up, z to the right; ft and radians.
 * hips and head are absolute, not relative to the part below. A foot is where its blade touches the ice, with the blade's yaw
 * (+ to the left) and how far the toe points down.
 */
export interface Pose {
  hipX: number; hipY: number; hipZ: number; hipYaw: number; hipPitch: number; hipRoll: number;
  chestYaw: number; chestPitch: number; chestRoll: number;
  headYaw: number; headPitch: number;
  lx: number; ly: number; lz: number; lyaw: number; ltoe: number;
  rx: number; ry: number; rz: number; ryaw: number; rtoe: number;
  /** 0 both hands on the stick, 1 one hand: the other arm swings. pump: that arm forward (+1) or back (-1). */
  free: number; pump: number;
  /** The whole figure stands this far behind its spot (ft): with the puck on the blade there is room to lean over it. */
  back: number;
}
export const POSE_KEYS = [
  'hipX', 'hipY', 'hipZ', 'hipYaw', 'hipPitch', 'hipRoll', 'chestYaw', 'chestPitch', 'chestRoll', 'headYaw', 'headPitch',
  'lx', 'ly', 'lz', 'lyaw', 'ltoe', 'rx', 'ry', 'rz', 'ryaw', 'rtoe', 'free', 'pump', 'back',
] as const satisfies readonly (keyof Pose)[];

const G = 32.174;
const { stand: ST } = LOOK.skate;
export const newPose = (): Pose => ({
  hipX: ST.sit, hipY: ST.hip, hipZ: 0, hipYaw: 0, hipPitch: 0, hipRoll: 0, chestYaw: 0, chestPitch: ST.pitch, chestRoll: 0, headYaw: 0, headPitch: 0,
  lx: 0, ly: 0, lz: -ST.width, lyaw: ST.toeOut, ltoe: 0, rx: 0, ry: 0, rz: ST.width, ryaw: -ST.toeOut, rtoe: 0, free: 0, pump: 0, back: 0,
});
export function copyPose(d: Pose, s: Pose): void { for (const k of POSE_KEYS) d[k] = s[k]; }
export function mixPose(d: Pose, a: Pose, b: Pose, t: number): void { for (const k of POSE_KEYS) d[k] = a[k] + (b[k] - a[k]) * t; }

/** A skate: where it is in the rink (ft), its blade's direction (rad), height, and the last wanted place relative to the body. */
interface Foot { x: number; y: number; yaw: number; z: number; toe: number; wx: number; wy: number; air: boolean; step: number }

export interface Gait {
  /** Works out the skating for a body the simulation moves along a fixed path. */
  own: Skate;
  g: Float64Array;
  pose: Pose; prevPose: Pose;
  feet: [Foot, Foot];
  placed: boolean;
  /** Speed (ft/s), lean as an angle (rad), and ice spray 0..1 with its direction. */
  speed: number; edge: number; spray: number; sprayX: number; sprayY: number;
  gaze: number; look: number;
  /** Facing at the last tick. */
  fc: number; fs: number;
  sprint: number;
}

const newFoot = (): Foot => ({ x: 0, y: 0, yaw: 0, z: 0, toe: 0, wx: 0, wy: 0, air: false, step: -1 });
export function createGait(i: number): Gait {
  return {
    own: newSkate(i, 1, 0), g: new Float64Array(GAIT_FIELDS), pose: newPose(), prevPose: newPose(), feet: [newFoot(), newFoot()], placed: false,
    speed: 0, edge: 0, spray: 0, sprayX: 1, sprayY: 0, gaze: 0, look: 0, sprint: 0, fc: 1, fs: 0,
  };
}
export function resetGait(c: Gait, i: number): void {
  c.own = newSkate(i, 1, 0);
  copyPose(c.pose, FRESH); copyPose(c.prevPose, FRESH);
  c.placed = false; c.speed = c.edge = c.spray = c.gaze = c.look = c.sprint = 0;
}
const FRESH = newPose();

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const ease = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const wrap = (a: number) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
/** True while a body is being put down somewhere new: everything takes its place at once. */
let snap = false;
const toward = (v: number, to: number, tau: number) => (snap ? to : v + (to - v) * Math.min(1, DT / tau));

/** Turn toward an angle, no faster than `rate`. */
const turnTo = (v: number, to: number, rate: number) => (snap ? to : v + clamp(to - v, -rate * DT, rate * DT));

/**
 * One tick: the body went from (x0, y0) to (x1, y1), facing (fc, fs). `gait` + `o` is the engine's record (writeGait), or its first
 * field is 0 and the skating is worked out from the path. The player watches (px, py).
 */
export function stepGait(c: Gait, x0: number, y0: number, x1: number, y1: number, fc: number, fs: number, gait: Float64Array, o: number, px: number, py: number): Pose {
  const K = LOOK.skate, S = K.stand, g = c.g, p = c.pose;
  copyPose(c.prevPose, p);
  snap = !c.placed;
  const nx = px - x1, ny = py - y1, was = p.back;
  p.back = toward(was, nx * nx + ny * ny < K.nearPuckFt * K.nearPuckFt && nx * fc + ny * fs > 0 ? K.overPuck : 0, 0.12);
  if (snap) { c.fc = fc; c.fs = fs; }
  x0 -= c.fc * (snap ? p.back : was); y0 -= c.fs * (snap ? p.back : was); x1 -= fc * p.back; y1 -= fs * p.back;
  c.fc = fc; c.fs = fs;
  let vx = (x1 - x0) / DT, vy = (y1 - y0) / DT;
  let v = Math.hypot(vx, vy);
  // Two bodies pushed apart, or a jump to another moment: not skating.
  const jump = v * DT > LOOK.strideJumpFt;
  if (jump) { vx = vy = v = 0; c.placed = false; snap = true; }
  else if (v > K.maxSpeed) { vx *= K.maxSpeed / v; vy *= K.maxSpeed / v; v = K.maxSpeed; }

  if (gait[o] === 1) for (let k = 0; k < GAIT_FIELDS; k++) g[k] = gait[o + k]!;
  else {
    if (!c.placed) { c.own.fc = c.own.hc = fc; c.own.fs = c.own.hs = fs; setMoving(c.own, vx, vy); }
    followSkate(c.own, vx, vy, fc, fs, DEFAULT_CONFIG.skating);
    writeGait(c.own, g, 0);
  }
  const hc = g[1]!, hs = g[2]!, lx = g[3]!, ly = g[4]!, phase = g[5]!, stride = g[6]!, push = g[7]!, skid = g[8]!, back = g[9]!;
  const speed = c.speed = Math.hypot(g[10]!, g[11]!);
  const chest = Math.atan2(fs, fc), hipA = Math.atan2(hs, hc);

  // Lean: along the hips (+ forward) and across (+ right). The feet stand on the far side of the body from where it leans.
  const lean = Math.hypot(lx, ly), th = Math.atan(lean / G), out = lean > 1e-6 ? (-K.bodyLen * Math.sin(th)) / lean : 0;
  const lf = lx * hc + ly * hs, lr = lx * hs - ly * hc;
  const base = (1 - 0.55 * stride * (1 - skid) * (lf * (back ? -1 : 1) > 0 ? 1 : 0)); // a stride reaches back by itself
  const cf = lf * out * base, cr = lr * out;
  const dir = back ? -1 : 1;
  const turn = Math.abs(lr), X = speed > 5 && skid < 0.1 ? ease(K.crossFrom, K.crossFull, turn) * stride : 0;
  const inn = lr > 0 ? 1 : -1; // the side the body turns to
  const start = 1 - ease(4, 13, speed);
  const reach = K.reach * (0.6 + 0.4 * push);

  for (let k = 0; k < 2; k++) {
    const f = c.feet[k]!, side = k ? 1 : -1;
    const q = (phase - k + 2) % 2, landQ = 2 - K.early;
    const sup = q < 1 || q >= landQ;
    // Where this skate belongs, along the hips (af) and to the right (ar).
    const inside = side === inn;
    let af: number, ar: number, z = 0, toe = 0;
    const Af = K.landAhead * dir * (1 + K.startLand * start) + X * (inside ? 0.1 : 0.4), Ar = side * K.landSide * (1 - X) + X * inn * (inside ? 0.75 : 0.45);
    const Ef = -dir * (K.backReach + (K.startReach - K.backReach) * start) * reach * (1 - 0.35 * X) - X * (inside ? 0.45 : 0), Er = side * reach * (1 - X) - X * inn * reach * (inside ? 0.45 : 1);
    if (sup) {
      const s = (q < 1 ? q + K.early : q - landQ) / (1 + K.early), w = Math.pow(ease(0.12 * (1 - start), 1.02, s), 1.25);
      af = Af + (Ef - Af) * w; ar = Ar + (Er - Ar) * w;
      toe = K.pushToe * ease(0.8, 1, s);
    } else {
      const s = (q - 1) / (landQ - 1), w = ease(0, 1, s);
      // The free leg comes home behind and inward first, then forward.
      af = Ef + (Af - Ef) * w * w; ar = Er + (Ar - Er) * Math.min(1, w * 1.15);
      z = (back ? K.liftBack : K.lift * (0.7 + 0.3 * push)) * Math.sin(Math.PI * Math.min(1, s * 1.05)) + X * 0.16 * Math.sin(Math.PI * s);
      toe = K.pushToe + (K.swingToe - K.pushToe) * ease(0, 0.35, s); toe *= 1 - ease(0.45, 0.95, s);
    }
    // Two-footed glide: under the hips, the inside skate ahead in a turn. In a stop the skates stand across the path.
    const gf = side * (S.stagger + 0.35 * inn * ease(4, 16, turn)) * (1 - skid), gr = side * (S.width + 0.1 * ease(8, 20, speed) + 0.12 * skid);
    af = gf + (af - gf) * stride + cf; ar = gr + (ar - gr) * stride + cr;
    z *= stride;
    const wx = hc * af + hs * ar, wy = hs * af - hc * ar;
    if (!c.placed) { f.x = x1 + wx; f.y = y1 + wy; f.yaw = hipA - side * S.toeOut; f.z = z; f.toe = toe; f.air = false; f.step = -1; f.wx = wx; f.wy = wy; }

    const air = !sup && stride > 0.4;
    const gx = x1 + wx - f.x, gy = y1 + wy - f.y, gap = Math.hypot(gx, gy);
    // How the skate has to move against the body (ft/s): with its place in the stride, and to close what it is off by.
    // A leg only moves so fast, however far its place just moved (the end of a stop, a bump).
    const tau = air ? K.airTau : 2 * K.trackTau;
    let ux = (wx - f.wx) / DT, uy = (wy - f.wy) / DT;
    if (Math.hypot(ux, uy) > K.footSpeed) ux = uy = 0;
    ux += (gx - vx * DT - ux * DT) / tau; uy += (gy - vy * DT - uy * DT) / tau;
    const u = Math.hypot(ux, uy);
    if (u > K.footSpeed) { ux *= K.footSpeed / u; uy *= K.footSpeed / u; }
    // Nearly standing: a skate stays where it is until the body has moved off it, then takes a step.
    if (f.step < 0 && !air && speed < 5 && stride < 0.4 && gap > K.stepFt && c.feet[1 - k]!.step < 0) f.step = 0;
    let rest = hipA - side * S.toeOut * (1 + 1.4 * start * stride * (back ? -0.6 : 1));
    if (f.step >= 0) {
      f.step = Math.min(1, f.step + DT / K.stepS);
      const w = ease(0, 1, f.step);
      const left = Math.max(DT, (1 - f.step) * K.stepS);
      let sx = (x1 + wx - f.x) / left * 1.6, sy = (y1 + wy - f.y) / left * 1.6;
      const sm = Math.hypot(sx, sy);
      if (sm > K.footSpeed) { sx *= K.footSpeed / sm; sy *= K.footSpeed / sm; }
      f.x += sx * w ** 0.25 * DT; f.y += sy * w ** 0.25 * DT;
      z = Math.max(z, K.stepLift * Math.sin(Math.PI * f.step));
      f.yaw += clamp(wrap(rest - f.yaw), -K.footRate * DT, K.footRate * DT);
      if (f.step >= 1) f.step = -1;
    } else if (air) {
      // In the air: with the body, closing whatever gap it left the ice with.
      f.x += (vx + ux) * DT; f.y += (vy + uy) * DT;
      if (speed > 4) rest += wrap(Math.atan2(g[11]!, g[10]!) + (back ? Math.PI : 0) - rest) * 0.6;
      f.yaw += clamp(wrap(rest - f.yaw), -K.footRate * DT, K.footRate * DT);
    } else {
      // On the ice: turn the blade along the way it has to go, and let it run only that way.
      const mx = vx + ux, my = vy + uy;
      const m = Math.hypot(mx, my);
      let yaw = rest;
      if (m > 1) {
        let run = Math.atan2(my, mx);
        if (Math.cos(run - hipA) * dir < -0.2 || (dir < 0 && Math.cos(run - hipA) < 0)) run += Math.PI; // running backward on the blade
        yaw = rest + wrap(run - rest) * ease(1.5, 5, m) * (1 - skid);
      }
      const off = clamp(wrap(yaw - hipA) * -side, -K.toeIn, K.toeOutMax); // + outward
      yaw = hipA - side * off;
      f.yaw += clamp(wrap(yaw - f.yaw), -K.footRate * DT, K.footRate * DT);
      const bx = Math.cos(f.yaw), by = Math.sin(f.yaw);
      let along = mx * bx + my * by;
      if (sup && stride > 0.5 && speed < 9 && along * dir < 0) along = 0; // a push from slow speed bites: the skate does not run back
      const across = (-mx * by + my * bx) * Math.max(skid, gap > K.leash ? 1 : 0);
      f.x += (bx * along - by * across) * DT; f.y += (by * along + bx * across) * DT;
    }
    f.wx = wx; f.wy = wy; f.air = air;
    if (snap) f.z = 0; // both skates down
    else f.z = z > f.z ? toward(f.z, z, 0.02) : toward(f.z, z, 0.035); if (f.z < 0.002) f.z = 0;
    f.toe = toward(f.toe, toe * (stride > 0.3 ? 1 : 0), 0.03);
  }
  c.placed = true;

  // Hips: over the working leg, lower the harder the work.
  const work = Math.max(stride * (0.45 + 0.55 * push), skid, ease(8, 26, lean));
  const one = stride * (phase < 1 ? ease(0, 0.35, phase) * (1 - ease(0.65, 1, phase)) : -ease(1, 1.35, phase) * (1 - ease(1.65, 2, phase))); // + left leg pushes: weight goes to the right
  const swayR = one * K.shift * (1 - X);
  const hx = S.sit - K.sitBack * work * dir * (1 - skid), offF = hx + cf * K.hipShare, offR = swayR + cr * K.hipShare;
  // From the hip frame to the chest frame the figure is drawn in.
  const yawH = wrap(hipA - chest), ch = Math.cos(yawH), sh = Math.sin(yawH);
  const setX = offF * ch + offR * sh, setZ = -offF * sh + offR * ch;
  p.hipX = toward(p.hipX, setX, 0.05); p.hipZ = toward(p.hipZ, setZ, 0.05);
  p.hipYaw = turnTo(p.hipYaw, yawH + one * K.hipSwing * dir, K.twistRate);
  const ahead = lx * fc + ly * fs, right = lx * fs - ly * fc, bank = Math.atan(right / G), tip = Math.atan(ahead / G);
  const blades = Math.atan2(lr, G);
  p.hipRoll = toward(p.hipRoll, blades * K.hipLean - one * K.hipDrop, 0.05);
  p.hipPitch = toward(p.hipPitch, 0.12 + 0.18 * work * (1 - skid) + clamp(Math.atan(lf / G), -0.5, 0.4) * 0.3, 0.07);
  // The skates on the ice set the limits: a leg is only so long, and a knee over a skate far behind may not sink to the ice.
  let low = 0, most = 99;
  for (let k = 0; k < 2; k++) {
    const f = c.feet[k]!, side = k ? 1 : -1;
    if (f.air) continue;
    const dx = f.x - x1, dy = f.y - y1, hz = side * 0.35 * Math.cos(p.hipRoll), a = p.hipYaw;
    const df = dx * fc + dy * fs - p.hipX - hz * Math.sin(a), dr = dx * fs - dy * fc - p.hipZ - hz * Math.cos(a), d2 = df * df + dr * dr;
    const up = 0.4 + 0.4 * Math.sin(f.toe) + side * 0.35 * Math.sin(p.hipRoll), leg = K.legLow + K.legBehind * clamp(-df * Math.cos(a) + dr * Math.sin(a), 0, 1.2);
    most = Math.min(most, Math.sqrt(Math.max(1.2, K.legLen * K.legLen - d2)) + up);
    low = Math.max(low, Math.sqrt(Math.max(0, leg * leg - d2)) + up);
  }
  p.hipY = Math.min(most, toward(p.hipY, Math.max(low, S.hip - K.crouch * work - K.backCrouch * back * ease(2, 8, speed)), 0.08));
  // Chest: pitched forward to push, upright to stop or skate backward, against the legs in rotation, less tilted than the legs in a turn.
  const fast = ease(6, 22, speed);
  const drive = stride * push * (1 - 0.75 * back);
  p.chestPitch = toward(p.chestPitch, S.pitch + K.pitchGlide * fast * (1 - back) + K.pitchDrive * drive - K.pitchBack * back * fast + clamp(tip, -0.6, 0.35) * 0.55, 0.09);
  p.chestRoll = toward(p.chestRoll, bank * K.chestLean + one * K.chestSway, 0.06);
  p.chestYaw = turnTo(p.chestYaw, -one * K.counter * (0.4 + 0.6 * push) * dir, K.twistRate * 0.5);
  // Eyes on the play.
  const ex = px - x1, ey = py - y1, ed = Math.hypot(ex, ey);
  const away = ed > 4; // with the puck on the stick, eyes go up the ice
  const want = away ? clamp(wrap(Math.atan2(ey, ex) - chest), -K.headTurn, K.headTurn) : 0;
  c.gaze = snap ? want : c.gaze + clamp((want - c.gaze) * 9, -K.headRate, K.headRate) * DT;
  c.look = toward(c.look, away ? clamp(Math.atan2(4.6, ed) * 0.55, 0, 0.5) : 0.12, 0.15);
  p.headYaw = c.gaze; p.headPitch = c.look;
  // One hand on the stick at full stride away from the puck.
  const run = stride > 0.7 && push > 0.45 && speed > K.freeSpeed && ed > K.freePuckFt && !back && X < 0.3 ? 1 : 0;
  c.sprint = toward(c.sprint, run, run ? 0.16 : 0.1);
  p.free = c.sprint; p.pump = turnTo(p.pump, Math.sin(Math.PI * (phase + 0.05)) * stride, K.twistRate);

  // Skates in the chest frame.
  for (let k = 0; k < 2; k++) {
    const f = c.feet[k]!, dx = f.x - x1, dy = f.y - y1;
    let spin = wrap(wrap(f.yaw - chest) - (k ? p.ryaw : p.lyaw));
    if (!snap && Math.abs(spin) > K.footSpin * DT) { const most = Math.sign(spin) * K.footSpin * DT; f.yaw += most - spin; spin = most; }
    let X1 = dx * fc + dy * fs, Z1 = dx * fs - dy * fc;
    // A leg swings only so fast, even when the chest spins over a planted skate: the skate then slips a little.
    const mx = X1 - (k ? p.rx : p.lx), mz = Z1 - (k ? p.rz : p.lz), m = Math.hypot(mx, mz) / (K.legSpeed * DT);
    if (m > 1 && !snap) { X1 -= mx * (1 - 1 / m); Z1 -= mz * (1 - 1 / m); f.x = x1 + X1 * fc + Z1 * fs; f.y = y1 + X1 * fs - Z1 * fc; }
    if (k) { p.rx = X1; p.rz = Z1; p.ry = f.z; p.ryaw += spin; p.rtoe = f.toe; }
    else { p.lx = X1; p.lz = Z1; p.ly = f.z; p.lyaw += spin; p.ltoe = f.toe; }
  }

  if (snap) copyPose(c.prevPose, p);
  c.edge = th;
  c.spray = skid > 0.5 ? clamp(speed / 14, 0, 1) * skid : speed > 8 && turn > 15 ? clamp((turn - 15) / 26, 0, 0.5) : speed < 9 && stride > 0.5 ? 0.25 * push * start : 0;
  const n = Math.hypot(vx, vy);
  if (skid > 0.5 && n > 0.5) { c.sprayX = vx / n; c.sprayY = vy / n; }
  else if (turn > 15) { c.sprayX = -hs * inn; c.sprayY = hc * inn; } // off the outside of the turn
  else { c.sprayX = -hc; c.sprayY = -hs; }
  return p;
}

/** Ice spray per player for the snow and the scrapes on the ice: x, y, intensity 0..1, direction x, y (sim space). Slot 0 is the shooter. */
export const SPRAY_SLOTS = 12;
export const SPRAY_FIELDS = 5;
export const skateSprayBuffer = new Float32Array(SPRAY_SLOTS * SPRAY_FIELDS);
export function publishSkateSpray(slot: number, x: number, y: number, power: number, dx: number, dy: number): void {
  const o = slot * SPRAY_FIELDS;
  skateSprayBuffer[o] = x; skateSprayBuffer[o + 1] = y; skateSprayBuffer[o + 2] = power; skateSprayBuffer[o + 3] = dx; skateSprayBuffer[o + 4] = dy;
}
