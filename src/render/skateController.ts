import { DT } from '../sim/config';
import { LOOK } from './look';
import {
  motionFrom, newMotion, newPose, newSkateSmooth, smoothMotion,
  type LegPose, type Motion, type Pose, type SkateSmooth,
} from './skate';

/**
 * Unified skating animation states shared across every skater and game mode.
 * Transitions use hysteresis and minimum hold durations to prevent flickering near thresholds.
 */
export type SkateState =
  | 'idle'
  | 'accelerate'
  | 'stride'
  | 'fast'
  | 'glide'
  | 'turnLeft'
  | 'turnRight'
  | 'crossover'
  | 'brake'
  | 'hockeyStop'
  | 'backward'
  | 'shuffle'
  | 'pivot';

export const SKATE_STATE_LABELS: Record<SkateState, string> = {
  idle: 'Idle Ready',
  accelerate: 'Explosive Accel',
  stride: 'Forward Stride',
  fast: 'High-Speed Stride',
  glide: 'Coasting / Glide',
  turnLeft: 'Carving Left',
  turnRight: 'Carving Right',
  crossover: 'Crossovers',
  brake: 'Braking',
  hockeyStop: 'Hockey Stop',
  backward: 'Backward C-Cut',
  shuffle: 'Defensive Shuffle',
  pivot: 'Pivot Transition',
};

/** Per-skater persistent skating animation state (zero per-frame allocations). */
export interface SkateController {
  slot: number;
  state: SkateState;
  holdSec: number;
  pivotSec: number;
  prevBackward: boolean;
  /** Accumulated stride phase in radians (seeded with deterministic per-slot offset). */
  phase: number;
  phaseOffset: number;
  /** Subtle deterministic posture variation (±5%) so teammates don't move identically. */
  leanBias: number;
  kneeBias: number;
  /** Previous speed, for acceleration. */
  prevSpeed: number;
  accel: number;
  /** Elapsed time for subtle idle breathing / weight balance. */
  idleClock: number;
  /** Output telemetry for SkateSpray and ?debugSkater=1. */
  sprayIntensity: number;
  sprayDirX: number;
  sprayDirY: number;
  strideLenFt: number;
  edgeAngle: number;
  /** Internal scratch buffers (zero GC). */
  raw: Motion;
  smooth: SkateSmooth;
  motion: Motion;
  targetPose: Pose;
  /** Pose after the last sim tick, and the one before it: a drawn frame lies between the two. */
  pose: Pose;
  prevPose: Pose;
}

const GRAVITY_FT_S2 = 32.174;
const TWO_PI = Math.PI * 2;
const ACCEL_EASE = 1 - Math.exp(-DT / 0.10);
const POSE_EASE = 1 - Math.exp(-DT / LOOK.skate.blendTau);

/** Deterministic pseudo-random offset in [-1, 1] from slot index. */
function slotHash(slot: number, salt: number): number {
  const s = Math.sin((slot + 1) * 12.9898 + salt * 78.233) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
}

export function createSkateController(slot: number): SkateController {
  const phaseOffset = ((slot * 2.3999632) % TWO_PI + TWO_PI) % TWO_PI;
  return {
    slot,
    state: 'idle',
    holdSec: 0,
    pivotSec: 0,
    prevBackward: false,
    phase: phaseOffset,
    phaseOffset,
    leanBias: slotHash(slot, 1) * 0.045,
    kneeBias: slotHash(slot, 2) * 0.055,
    prevSpeed: 0,
    accel: 0,
    idleClock: (slot * 0.73) % TWO_PI,
    sprayIntensity: 0,
    sprayDirX: 0,
    sprayDirY: 0,
    strideLenFt: 5.8,
    edgeAngle: 0,
    raw: newMotion(),
    smooth: newSkateSmooth(),
    motion: newMotion(),
    targetPose: newPose(),
    pose: newPose(),
    prevPose: newPose(),
  };
}

/** Back to standing: a new shot, a replay start, or a slot that is filled again. */
export function resetSkateController(c: SkateController): void {
  c.smooth.has = true; // a skater starts from a standstill and eases into its motion
  c.smooth.speed = c.smooth.travel = c.smooth.turn = 0;
  c.motion.speed = c.motion.travel = c.motion.turn = 0;
  c.prevSpeed = 0;
  c.accel = 0;
  c.state = 'idle';
  c.holdSec = 0;
  c.pivotSec = 0;
  c.prevBackward = false;
  c.sprayIntensity = 0;
  c.phase = c.phaseOffset;
  c.idleClock = (c.slot * 0.73) % TWO_PI;
  evaluateStatePose('idle', c.phase, c.motion, c.pose, c.leanBias, c.kneeBias, c.idleClock);
  copyPose(c.prevPose, c.pose);
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export function copyPose(dst: Pose, src: Pose): void {
  dst.shift = src.shift;
  dst.lean = src.lean;
  dst.roll = src.roll;
  dst.twist = src.twist;
  dst.pelvisDip = src.pelvisDip ?? 0;
  dst.lowerYaw = src.lowerYaw ?? 0;
  dst.legL.flex = src.legL.flex; dst.legL.abduct = src.legL.abduct; dst.legL.twist = src.legL.twist;
  dst.legL.knee = src.legL.knee; dst.legL.ankle = src.legL.ankle;
  dst.legR.flex = src.legR.flex; dst.legR.abduct = src.legR.abduct; dst.legR.twist = src.legR.twist;
  dst.legR.knee = src.legR.knee; dst.legR.ankle = src.legR.ankle;
}

/** One tick from a toward b: a smooth blend, and no joint turns faster than LOOK.skate.jointRate. */
const ease = (a: number, b: number, t: number): number => {
  const most = LOOK.skate.jointRate * DT;
  return a + clamp((b - a) * t, -most, most);
};

function easeLeg(dst: LegPose, src: LegPose, t: number): void {
  dst.flex = ease(dst.flex, src.flex, t);
  dst.abduct = ease(dst.abduct, src.abduct, t);
  dst.twist = ease(dst.twist, src.twist, t);
  dst.knee = ease(dst.knee, src.knee, t);
  dst.ankle = ease(dst.ankle, src.ankle, t);
}

function easePose(dst: Pose, src: Pose, t: number): void {
  dst.shift = ease(dst.shift, src.shift, t);
  dst.lean = ease(dst.lean, src.lean, t);
  dst.roll = ease(dst.roll, src.roll, t);
  dst.twist = ease(dst.twist, src.twist, t);
  dst.pelvisDip = ease(dst.pelvisDip ?? 0, src.pelvisDip ?? 0, t);
  dst.lowerYaw = ease(dst.lowerYaw ?? 0, src.lowerYaw ?? 0, t);
  easeLeg(dst.legL, src.legL, t);
  easeLeg(dst.legR, src.legR, t);
}

function mixLeg(out: LegPose, a: LegPose, b: LegPose, t: number): void {
  out.flex = lerp(a.flex, b.flex, t);
  out.abduct = lerp(a.abduct, b.abduct, t);
  out.twist = lerp(a.twist, b.twist, t);
  out.knee = lerp(a.knee, b.knee, t);
  out.ankle = lerp(a.ankle, b.ankle, t);
}

/** The pose at a point (0..1) between two ticks. */
export function mixPose(out: Pose, a: Pose, b: Pose, t: number): void {
  out.shift = lerp(a.shift, b.shift, t);
  out.lean = lerp(a.lean, b.lean, t);
  out.roll = lerp(a.roll, b.roll, t);
  out.twist = lerp(a.twist, b.twist, t);
  out.pelvisDip = lerp(a.pelvisDip ?? 0, b.pelvisDip ?? 0, t);
  out.lowerYaw = lerp(a.lowerYaw ?? 0, b.lowerYaw ?? 0, t);
  mixLeg(out.legL, a.legL, b.legL, t);
  mixLeg(out.legR, a.legR, b.legR, t);
}

/**
 * Asymmetric hockey stride waveform for one leg given cycle fraction u in [0, 1).
 * 0.00..0.45: diagonal outward-and-back power push
 * 0.45..0.58: toe-snap release (ankle extends last)
 * 0.58..0.88: low recovery sweep back under hip (knee flexes cleanly)
 * 0.88..1.00: weight-transfer glide on supporting skate
 */
function hockeyLegPhase(u: number): { push: number; release: number; recover: number; glide: number } {
  const f = ((u % 1) + 1) % 1;
  if (f < 0.42) {
    const t = f / 0.42;
    const push = t * t * (3 - 2 * t);
    return { push, release: 0, recover: 0, glide: 0 };
  }
  if (f < 0.54) {
    const t = (f - 0.42) / 0.12;
    const push = 1 - t * 0.16;
    return { push, release: Math.sin(t * Math.PI), recover: 0, glide: 0 };
  }
  if (f < 0.84) {
    const t = (f - 0.54) / 0.30;
    const smooth = t * t * (3 - 2 * t);
    return { push: (1 - smooth) * 0.84, release: 0, recover: Math.sin(t * Math.PI), glide: 0 };
  }
  const g = (f - 0.84) / 0.16;
  return { push: 0, release: 0, recover: 0, glide: Math.sin(g * Math.PI) };
}

/** Evaluate desired tactical skating state with hysteresis so players don't flicker at thresholds. */
function selectNextState(c: SkateController, speed: number, accel: number, travel: number, turn: number): SkateState {
  const absTravel = Math.abs(travel);
  const absTurn = Math.abs(turn);
  const cur = c.state;

  // 1. Pivot transition holds briefly when flipping between forward & backward skating at speed.
  if (c.pivotSec > 0) return 'pivot';

  // 2. Urgent braking / hockey stop (can preempt immediately).
  if (speed > (cur === 'hockeyStop' ? 2.4 : 3.4) && accel < (cur === 'hockeyStop' ? -8.5 : -11.5)) {
    return 'hockeyStop';
  }
  if (speed > (cur === 'brake' ? 1.8 : 2.5) && accel < (cur === 'brake' ? -4.0 : -5.5)) {
    return 'brake';
  }

  // 3. Stationary ready stance.
  if (speed < (cur === 'idle' ? 1.05 : 0.75)) {
    return 'idle';
  }

  // 4. Backward skating & lateral defensive shuffle.
  if (absTravel > (cur === 'backward' ? 1.65 : 1.85)) {
    return 'backward';
  }
  if (absTravel > (cur === 'shuffle' ? 0.75 : 0.95) && speed < 10.5) {
    return 'shuffle';
  }

  // 5. Crossovers & carving turns (only when moving forward with meaningful curve).
  if (speed > (cur === 'crossover' ? 5.5 : 6.8) && absTurn > (cur === 'crossover' ? 1.05 : 1.32)) {
    return 'crossover';
  }
  if (speed > (cur === 'turnLeft' || cur === 'turnRight' ? 3.2 : 4.2) && absTurn > (cur === 'turnLeft' || cur === 'turnRight' ? 0.52 : 0.70)) {
    return turn > 0 ? 'turnLeft' : 'turnRight';
  }

  // 6. Explosive acceleration from rest / low-to-mid speed.
  if (accel > (cur === 'accelerate' ? 4.2 : 6.0) && speed < 19.5) {
    return 'accelerate';
  }

  // 7. High-speed sustained skating (active drive at top NHL speed).
  if (speed >= (cur === 'fast' ? 16.5 : 18.5) && accel >= -1.0) {
    return 'fast';
  }

  // 8. Coasting / gliding: gentle deceleration at any speed, or low-speed balanced glide.
  // Holding a speed takes strides, so a glide ends once the skater stops slowing down.
  if (speed < (cur === 'glide' ? 5.2 : 4.2) || (accel < (cur === 'glide' ? -0.5 : -1.0) && accel > -5.5)) {
    return 'glide';
  }

  return 'stride';
}

/** Speed-adaptive stride cycle length (ft) so foot speed matches ground travel without moonwalking. */
function strideLengthForState(state: SkateState, speed: number): number {
  switch (state) {
    case 'accelerate': return 3.9 + clamp(speed / 19, 0, 1) * 1.3; // short, powerful explosive initial strides
    case 'fast': return 8.4 + clamp((speed - 18) / 12, 0, 1) * 1.4; // long powerful NHL sprint strides
    case 'crossover': return 5.5;
    case 'backward': return 5.2;
    case 'shuffle': return 4.4;
    case 'turnLeft':
    case 'turnRight': return 7.0;
    case 'stride': return 6.4 + clamp((speed - 6) / 14, 0, 1) * 1.7; // smooth cruising with clear glide phase
    default: return 0; // idle, glide, brake, hockeyStop, pivot do not advance stride cycle
  }
}

/** Populate target leg pose for one leg from state & stride waveform. */
function evalHockeyLeg(
  o: LegPose,
  u: number,
  state: SkateState,
  amp: number,
  side: -1 | 1,
  turn: number,
  travel: number,
  kneeBias: number,
  idleSway: number,
): void {
  const K = LOOK.skate;
  if (state === 'idle') {
    o.flex = K.standFlex + idleSway * 0.025 * side;
    o.abduct = K.standAbduct + 0.03;
    o.twist = 0.06;
    o.knee = K.standKnee + kneeBias + idleSway * 0.03;
    o.ankle = K.standAnkle;
    return;
  }

  if (state === 'glide') {
    // Balanced athletic glide: knees deeply bent, skates parallel & staggered slightly along travel.
    const stagger = side * 0.09;
    o.flex = K.glideFlex + stagger;
    o.abduct = K.glideAbduct + 0.04;
    o.twist = 0.04;
    o.knee = K.glideKnee + kneeBias;
    o.ankle = K.glideAnkle;
    return;
  }

  if (state === 'brake' || state === 'hockeyStop') {
    const hard = state === 'hockeyStop' ? 1 : 0.55;
    const stopSide = travel >= 0 ? 1 : -1;
    o.flex = K.glideFlex - 0.16 * hard + side * stopSide * 0.12 * hard;
    o.abduct = K.glideAbduct + 0.22 * hard;
    // Rotate both skates sideways across direction of travel (carving edge bite).
    o.twist = side * stopSide * 1.02 * hard;
    o.knee = clamp(K.glideKnee + 0.34 * hard + kneeBias, 0.85, 1.54);
    o.ankle = K.glideAnkle + 0.16 * hard;
    return;
  }

  if (state === 'pivot') {
    // Open hips and drop center of gravity cleanly during forward<->backward transition.
    o.flex = K.glideFlex - 0.05;
    o.abduct = K.glideAbduct + 0.22;
    o.twist = 0.42; // mohawk/open-hip pivot
    o.knee = K.glideKnee + 0.18 + kneeBias;
    o.ankle = K.glideAnkle + 0.06;
    return;
  }

  // Active striding states: asymmetric lateral push / toe-snap release / low recovery sweep / glide.
  const { push, release, recover, glide } = hockeyLegPhase(u);
  const e = push * push;

  if (state === 'backward') {
    // Backward C-cut: heel pushes outward (twist < 0), skate arcs out & forward, knees stay deep.
    o.flex = K.strideFlex + K.backPushFwd * 1.08 * amp * e - 0.06 * recover;
    o.abduct = K.glideAbduct + K.pushAbduct * 0.94 * amp * push;
    o.twist = -K.backTwist * 1.12 * amp * push;
    o.knee = K.strideKnee + K.backKnee + 0.08 - 0.38 * e + 0.10 * recover + kneeBias;
    o.ankle = K.strideAnkle - 0.20 * e;
    return;
  }

  if (state === 'shuffle') {
    // Defensive lateral shuffle: wide base, controlled side-push without crossing legs or turning away.
    o.flex = K.glideFlex - 0.05 * push;
    o.abduct = K.glideAbduct + 0.52 * amp * push;
    o.twist = 0.20 * push;
    o.knee = K.glideKnee + 0.18 - 0.32 * e + kneeBias;
    o.ankle = K.glideAnkle - 0.16 * e;
    return;
  }

  // Forward skating family: accelerate, stride, fast, turnLeft/Right, crossover.
  const isAccel = state === 'accelerate';
  const isFast = state === 'fast';
  const isCross = state === 'crossover';
  const isTurn = state === 'turnLeft' || state === 'turnRight';

  // In a crossover, the outside leg crosses cleanly over the midline while the inside leg executes an underpush.
  const isOutside = (turn < 0 && side === -1) || (turn > 0 && side === 1);
  const crossFactor = isCross && isOutside ? 1 : 0;
  const underPushFactor = isCross && !isOutside ? 1 : 0;

  // Emphasize diagonal lateral extension over straight-back running kick.
  const pushBackScale = isAccel ? 0.76 : isFast ? 1.08 : isTurn ? 0.80 : 0.90;
  const pushAbdScale = isAccel ? 1.24 : isFast ? 1.26 : isTurn ? 0.96 : 1.14;
  const strideKneeBase = (isAccel ? 1.42 : isFast ? 1.38 : isTurn ? 1.36 : K.strideKnee + 0.06) + kneeBias;

  o.flex = K.strideFlex - K.pushBack * pushBackScale * amp * e + 0.06 * recover;
  // Lateral extension leads early (sqrt-like ramp via push) while backward extension trails (e = push^2).
  o.abduct = K.glideAbduct * 0.55 + K.pushAbduct * pushAbdScale * amp * push * (1 - crossFactor * 0.42);
  if (crossFactor > 0) {
    // Outside leg crosses cleanly across the midline without clipping the inside skate.
    o.abduct -= K.crossAbduct * 1.18 * amp * (0.42 + 0.58 * recover);
    o.flex += 0.18 * recover;
  } else if (underPushFactor > 0) {
    // Inside leg pushes underneath toward the outside of the turn.
    o.abduct -= 0.22 * amp * push;
  }
  // V-track outward blade angle during diagonal inside-edge push; toe extends last at release.
  o.twist = 0.40 * amp * push + (isTurn || isCross ? side * Math.sign(turn) * 0.18 : 0);
  // Deep knee bend on supporting glide leg & low recovery; clean extension at push release.
  o.knee = strideKneeBase * (1 - e) + K.pushKnee * e + 0.10 * recover + 0.06 * glide;
  o.ankle = K.strideAnkle * (1 - e) + K.pushAnkle * e - 0.14 * release;
}

/**
 * How far to turn the hips so the blades run along the ice instead of sliding across it. Forward and backward skating
 * line up with the way the skater travels; past LOOK.skate.hipMax the turn eases off, to none for a step straight sideways.
 */
function skatesToward(travel: number): number {
  const max = LOOK.skate.hipMax, a = Math.abs(travel), side = Math.sign(travel);
  if (a <= max) return travel;
  if (a >= Math.PI - max) return travel - side * Math.PI;
  return (side * max * (Math.PI / 2 - a)) / (Math.PI / 2 - max);
}

/**
 * Evaluate the target pose directly from state, phase, and smoothed motion (exported for tests & debug showcase).
 */
export function evaluateStatePose(
  state: SkateState,
  phase: number,
  m: Motion,
  out: Pose,
  leanBias = 0,
  kneeBias = 0,
  idleClock = 0,
): Pose {
  const K = LOOK.skate;
  const amp = clamp(m.speed / K.topSpeed, 0.18, 1);
  const uL = ((phase / TWO_PI) % 1 + 1) % 1;
  const uR = (uL + 0.5) % 1;
  const idleSway = Math.sin(idleClock * 1.7);

  evalHockeyLeg(out.legL, uL, state, amp, -1, m.turn, m.travel, kneeBias, idleSway);
  evalHockeyLeg(out.legR, uR, state, amp, 1, m.turn, m.travel, kneeBias, idleSway);

  const pL = hockeyLegPhase(uL).push;
  const pR = hockeyLegPhase(uR).push;
  const pushDelta = pL - pR; // + when left pushes (weight shifts right), - when right pushes
  const activeStride = state === 'accelerate' || state === 'stride' || state === 'fast'
    || state === 'crossover' || state === 'backward' || state === 'shuffle'
    || state === 'turnLeft' || state === 'turnRight';

  // Lateral weight transfer over supporting glide skate + subtle hip dip peaking once per push.
  const shiftScale = state === 'fast' ? 1.22 : state === 'accelerate' ? 1.12 : state === 'glide' || state === 'idle' ? 0 : 0.96;
  out.shift = activeStride ? K.shiftFt * shiftScale * amp * pushDelta : idleSway * 0.02;
  out.pelvisDip = activeStride ? 0.07 * amp * Math.max(pL, pR) : 0;

  // Restrained upper-body shoulder/hip counter-rotation (quiet cruising torso, stronger drive in sprint/accel).
  const twistScale = state === 'stride' ? 0.72 : state === 'fast' || state === 'accelerate' ? 0.95 : 0.82;
  out.twist = activeStride ? -K.twistRad * twistScale * amp * pushDelta : 0;

  // Forward torso lean depends on skating state (deepest in explosive acceleration & high-speed skating).
  let lean = K.leanStand + (K.leanTop - K.leanStand) * amp;
  if (state === 'idle') lean = K.leanStand - 0.03;
  else if (state === 'accelerate') lean = Math.min(0.86, lean + 0.16);
  else if (state === 'fast') lean = Math.min(0.84, lean + 0.10);
  else if (state === 'glide') lean = lerp(K.leanStand, K.leanTop, amp * 0.72);
  else if (state === 'backward') lean = K.backLean;
  else if (state === 'shuffle') lean = K.leanStand * 0.75;
  else if (state === 'brake') lean = Math.max(0.22, lean - 0.24);
  else if (state === 'hockeyStop') lean = Math.max(0.12, lean - 0.44);
  else if (state === 'pivot') lean = K.leanStand * 0.65;
  out.lean = clamp(lean + leanBias, 0.10, 0.88);

  // Centripetal turn bank: atan((v * turnRate) / g), plus braking lean against deceleration.
  const bank = Math.atan((m.speed * m.turn) / GRAVITY_FT_S2);
  const canBank = state !== 'idle' && state !== 'backward';
  let roll = canBank ? -clamp(bank, -K.rollMax, K.rollMax) : 0;
  if (state === 'hockeyStop') roll += (m.travel >= 0 ? 0.28 : -0.28);
  else if (state === 'brake') roll += (m.travel >= 0 ? 0.14 : -0.14);
  else if (state === 'crossover') roll *= 1.15;
  out.roll = clamp(roll, -0.44, 0.44);

  // Lower-body yaw aligns skates smoothly with travel/carve while upper torso stays locked on tactical target.
  let lowerYaw = 0;
  if (state === 'hockeyStop') lowerYaw = m.travel >= 0 ? 0.42 : -0.42;
  else if (state === 'brake') lowerYaw = m.travel >= 0 ? 0.22 : -0.22;
  else if (state === 'pivot') lowerYaw = m.turn >= 0 ? 0.32 : -0.32;
  else if (state !== 'idle') lowerYaw = skatesToward(m.travel);
  out.lowerYaw = lowerYaw;

  return out;
}

/**
 * Step one skater's animation by exactly one sim tick, from the snapshots before and after it (position and facing).
 * Never called per drawn frame: that is what keeps the motion the same in every mode, at every frame rate and speed.
 * Zero allocations.
 */
export function stepSkateController(
  c: SkateController,
  x0: number, y0: number, fc0: number, fs0: number,
  x1: number, y1: number, fc1: number, fs1: number,
): Pose {
  const K = LOOK.skate;
  copyPose(c.prevPose, c.pose);
  motionFrom(x0, y0, fc0, fs0, x1, y1, fc1, fs1, c.raw);
  // Two players pushed apart move a long way in one tick. That is a nudge, not skating.
  c.raw.speed = Math.min(c.raw.speed, K.maxSpeed);
  if (c.smooth.speed < LOOK.skate.standBelow) c.smooth.travel = c.raw.travel; // setting off: the first stride already points the right way
  smoothMotion(c.smooth, c.raw, 1, c.motion);

  const rawAccel = (c.motion.speed - c.prevSpeed) / DT;
  c.accel += (clamp(rawAccel, -45, 45) - c.accel) * ACCEL_EASE;
  c.prevSpeed = c.motion.speed;
  c.idleClock = (c.idleClock + DT) % (TWO_PI * 10);
  c.holdSec += DT;
  if (c.pivotSec > 0) c.pivotSec = Math.max(0, c.pivotSec - DT);

  // Detect forward <-> backward pivot transition while moving.
  const isBack = Math.abs(c.motion.travel) > (c.prevBackward ? 1.45 : 1.95); // the gap keeps sideways skating from flickering
  if (c.motion.speed > 2.4 && isBack !== c.prevBackward) c.pivotSec = K.pivotS;
  c.prevBackward = isBack;

  // State machine transition with hysteresis & minimum hold window.
  const nextState = selectNextState(c, c.motion.speed, c.accel, c.motion.travel, c.motion.turn);
  const urgent = nextState === 'hockeyStop' || nextState === 'pivot' || c.state === 'idle'; // setting off never waits
  if (nextState !== c.state && (urgent || c.holdSec >= K.holdS)) {
    c.state = nextState;
    c.holdSec = 0;
  }

  // Advance stride phase proportionally to actual ground distance traveled with speed-adaptive stride length.
  const strideLen = strideLengthForState(c.state, c.motion.speed);
  c.strideLenFt = strideLen;
  if (strideLen > 0.5) c.phase = (c.phase + (TWO_PI * c.raw.speed * DT) / strideLen) % TWO_PI;

  // Evaluate target pose & smoothly cross-fade into output pose.
  evaluateStatePose(c.state, c.phase, c.motion, c.targetPose, c.leanBias, c.kneeBias, c.idleClock);
  easePose(c.pose, c.targetPose, POSE_EASE);

  // Compute localized ice spray intensity (only during hockey stops, hard braking, sharp carving, or explosive starts).
  const bankAbs = Math.abs(c.pose.roll);
  c.edgeAngle = bankAbs;
  let spray = 0;
  if (c.state === 'hockeyStop') {
    spray = clamp((c.motion.speed / 12) * (-c.accel / 18), 0.35, 1.0);
  } else if (c.state === 'brake' && c.motion.speed > 4.5 && c.accel < -7.5) {
    spray = clamp((-c.accel - 7.5) / 14, 0, 0.55);
  } else if ((c.state === 'crossover' || c.state === 'turnLeft' || c.state === 'turnRight') && c.motion.speed > 7.5 && bankAbs > 0.24) {
    spray = clamp((bankAbs - 0.24) * 2.4 * (c.motion.speed / 15), 0, 0.55);
  } else if (c.state === 'accelerate' && c.accel > 12 && c.motion.speed > 1.5 && c.motion.speed < 8.5) {
    spray = clamp((c.accel - 12) / 18, 0, 0.35);
  }
  c.sprayIntensity = spray;
  // Skid / spray direction points forward along travel for stops, or outward from turn curve.
  const vx = (x1 - x0) / DT, vy = (y1 - y0) / DT;
  const vLen = Math.hypot(vx, vy);
  if (vLen > 0.5) {
    c.sprayDirX = vx / vLen;
    c.sprayDirY = vy / vLen;
  } else {
    c.sprayDirX = fc1;
    c.sprayDirY = fs1;
  }

  return c.pose;
}

/**
 * Shared zero-allocation ice-spray telemetry published per skater slot (0 = shooter, 1..9 = skaters).
 * Stride = 5 floats per slot: [simX, simY, intensity (0..1), dirX, dirY].
 */
export const SPRAY_SLOTS = 12;
export const SPRAY_FIELDS = 5;
export const skateSprayBuffer = new Float32Array(SPRAY_SLOTS * SPRAY_FIELDS);

export function publishSkateSpray(slot: number, simX: number, simY: number, intensity: number, dirX: number, dirY: number): void {
  if (slot < 0 || slot >= SPRAY_SLOTS) return;
  const o = slot * SPRAY_FIELDS;
  skateSprayBuffer[o] = simX;
  skateSprayBuffer[o + 1] = simY;
  skateSprayBuffer[o + 2] = intensity;
  skateSprayBuffer[o + 3] = dirX;
  skateSprayBuffer[o + 4] = dirY;
}

