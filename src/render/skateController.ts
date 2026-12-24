import { DT } from '../sim/config';
import { LOOK } from './look';
import {
  jumped, motionFrom, newMotion, newPose, newSkateSmooth, smoothMotion,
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
  /** Previous position & speed for acceleration / stride distance calculation. */
  lastX: number;
  lastY: number;
  hasPos: boolean;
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
  simRef: unknown;
  lastTick: number;
  raw: Motion;
  smooth: SkateSmooth;
  motion: Motion;
  targetPose: Pose;
  pose: Pose;
}

const GRAVITY_FT_S2 = 32.174;
const TWO_PI = Math.PI * 2;
const MIN_HOLD_SEC = 0.14;
const PIVOT_DUR_SEC = 0.26;
const BLEND_TAU_SEC = 0.085;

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
    lastX: 0,
    lastY: 0,
    hasPos: false,
    prevSpeed: 0,
    accel: 0,
    idleClock: (slot * 0.73) % TWO_PI,
    sprayIntensity: 0,
    sprayDirX: 0,
    sprayDirY: 0,
    strideLenFt: 5.8,
    edgeAngle: 0,
    simRef: null,
    lastTick: 0,
    raw: newMotion(),
    smooth: newSkateSmooth(),
    motion: newMotion(),
    targetPose: newPose(),
    pose: newPose(),
  };
}

export function resetSkateController(c: SkateController): void {
  c.smooth.has = false;
  c.hasPos = false;
  c.prevSpeed = 0;
  c.accel = 0;
  c.state = 'idle';
  c.holdSec = 0;
  c.pivotSec = 0;
  c.prevBackward = false;
  c.sprayIntensity = 0;
  c.phase = c.phaseOffset;
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

function lerpLeg(dst: LegPose, src: LegPose, t: number): void {
  dst.flex += (src.flex - dst.flex) * t;
  dst.abduct += (src.abduct - dst.abduct) * t;
  dst.twist += (src.twist - dst.twist) * t;
  dst.knee += (src.knee - dst.knee) * t;
  dst.ankle += (src.ankle - dst.ankle) * t;
}

function copyPose(dst: Pose, src: Pose): void {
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

function blendPose(dst: Pose, src: Pose, t: number): void {
  dst.shift += (src.shift - dst.shift) * t;
  dst.lean += (src.lean - dst.lean) * t;
  dst.roll += (src.roll - dst.roll) * t;
  dst.twist += (src.twist - dst.twist) * t;
  dst.pelvisDip = (dst.pelvisDip ?? 0) + ((src.pelvisDip ?? 0) - (dst.pelvisDip ?? 0)) * t;
  dst.lowerYaw = (dst.lowerYaw ?? 0) + ((src.lowerYaw ?? 0) - (dst.lowerYaw ?? 0)) * t;
  lerpLeg(dst.legL, src.legL, t);
  lerpLeg(dst.legR, src.legR, t);
}

/**
 * Asymmetric hockey stride waveform for one leg given cycle fraction u in [0, 1).
 * 0.00..0.45: diagonal outward-and-back power push
 * 0.45..0.58: toe-snap release (ankle extends last)
 * 0.58..0.88: low recovery sweep back under hip (knee flexes cleanly)
 * 0.88..1.00: weight-transfer glide on supporting skate
 */
function hockeyLegPhase(u: number): { push: number; release: number; recover: number } {
  const f = ((u % 1) + 1) % 1;
  if (f < 0.45) {
    const t = f / 0.45;
    const push = t * t * (3 - 2 * t);
    return { push, release: 0, recover: 0 };
  }
  if (f < 0.58) {
    const t = (f - 0.45) / 0.13;
    const push = 1 - t * 0.18;
    return { push, release: Math.sin(t * Math.PI), recover: 0 };
  }
  if (f < 0.88) {
    const t = (f - 0.58) / 0.30;
    const smooth = t * t * (3 - 2 * t);
    return { push: (1 - smooth) * 0.82, release: 0, recover: Math.sin(t * Math.PI) };
  }
  return { push: 0, release: 0, recover: 0 };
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
  if (speed < (cur === 'glide' ? 5.2 : 4.2) || (accel < -1.0 && accel > -5.5)) {
    return 'glide';
  }
  if (cur === 'glide' && accel < 0.8 && accel > -5.5) {
    return 'glide';
  }

  return 'stride';
}

/** Speed-adaptive stride cycle length (ft) so foot speed matches ground travel without moonwalking. */
function strideLengthForState(state: SkateState, speed: number): number {
  switch (state) {
    case 'accelerate': return 4.2 + clamp(speed / 19, 0, 1) * 1.4; // short choppy explosive pushes
    case 'fast': return 8.2 + clamp((speed - 18) / 10, 0, 1) * 1.4; // long powerful NHL strides
    case 'crossover': return 5.8;
    case 'backward': return 5.4;
    case 'shuffle': return 4.6;
    case 'turnLeft':
    case 'turnRight': return 7.2;
    case 'stride': return 6.0 + clamp((speed - 6) / 14, 0, 1) * 1.6;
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
    o.flex = K.glideFlex - 0.14 * hard + side * stopSide * 0.10 * hard;
    o.abduct = K.glideAbduct + 0.18 * hard;
    // Rotate both skates sideways across direction of travel (carving edge bite).
    o.twist = side * stopSide * 0.88 * hard;
    o.knee = clamp(K.glideKnee + 0.28 * hard + kneeBias, 0.8, 1.52);
    o.ankle = K.glideAnkle + 0.14 * hard;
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

  // Active striding states: asymmetric push / toe-snap release / low recovery sweep.
  const { push, release, recover } = hockeyLegPhase(u);
  const e = push * push;

  if (state === 'backward') {
    // Backward C-cut: heel pushes outward (twist < 0), skate arcs forward & out, knees stay deep.
    o.flex = K.strideFlex + K.backPushFwd * amp * e - 0.08 * recover;
    o.abduct = K.glideAbduct + K.pushAbduct * 0.82 * amp * push;
    o.twist = -K.backTwist * amp * push;
    o.knee = K.strideKnee + K.backKnee - 0.42 * e + 0.12 * recover + kneeBias;
    o.ankle = K.strideAnkle - 0.22 * e;
    return;
  }

  if (state === 'shuffle') {
    // Defensive lateral shuffle: wide base, side-push without crossing legs or turning away.
    o.flex = K.glideFlex - 0.06 * push;
    o.abduct = K.glideAbduct + 0.48 * amp * push;
    o.twist = 0.18 * push;
    o.knee = K.glideKnee + 0.14 - 0.34 * e + kneeBias;
    o.ankle = K.glideAnkle - 0.18 * e;
    return;
  }

  // Forward skating family: accelerate, stride, fast, turnLeft/Right, crossover.
  const isAccel = state === 'accelerate';
  const isFast = state === 'fast';
  const isCross = state === 'crossover';
  const isTurn = state === 'turnLeft' || state === 'turnRight';

  // Outside leg in a crossover crosses cleanly across the midline during recovery.
  const isOutside = (turn < 0 && side === -1) || (turn > 0 && side === 1);
  const crossFactor = isCross && isOutside ? 1 : 0;

  const pushBackScale = isAccel ? 0.82 : isFast ? 1.18 : isTurn ? 0.85 : 1.0;
  const pushAbdScale = isAccel ? 1.12 : isFast ? 1.14 : isTurn ? 0.88 : 1.0;
  const strideKneeBase = (isAccel ? 1.38 : isFast ? 1.34 : K.strideKnee) + kneeBias;

  o.flex = K.strideFlex - K.pushBack * pushBackScale * amp * e + 0.10 * recover;
  o.abduct = K.glideAbduct * 0.6 + K.pushAbduct * pushAbdScale * amp * push * (1 - crossFactor * 0.38);
  // Crossover pulls the recovering outside skate across the midline without clipping the inside leg.
  if (crossFactor > 0) {
    o.abduct -= K.crossAbduct * amp * (0.45 + 0.55 * recover);
    o.flex += 0.16 * recover;
  }
  // V-track outward blade angle during diagonal push; toe extends last at release.
  o.twist = 0.34 * amp * push + (isTurn ? side * Math.sign(turn) * 0.14 : 0);
  // Deep knee bend on weight leg & recovery; full extension at push release.
  o.knee = strideKneeBase * (1 - e) + K.pushKnee * e + 0.14 * recover;
  o.ankle = K.strideAnkle * (1 - e) + K.pushAnkle * e - 0.12 * release;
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
  const shiftScale = state === 'fast' ? 1.15 : state === 'accelerate' ? 1.05 : state === 'glide' || state === 'idle' ? 0 : 0.92;
  out.shift = activeStride ? K.shiftFt * shiftScale * amp * pushDelta : idleSway * 0.025;
  out.pelvisDip = activeStride ? 0.08 * amp * Math.max(pL, pR) : 0;

  // Coordinated shoulder/torso counter-rotation (stable head stays aimed at net in applyPose).
  out.twist = activeStride ? -K.twistRad * amp * pushDelta : 0;

  // Forward torso lean depends on skating state (deepest in explosive acceleration & high-speed skating).
  let lean = K.leanStand + (K.leanTop - K.leanStand) * amp;
  if (state === 'idle') lean = K.leanStand - 0.04;
  else if (state === 'accelerate') lean = Math.min(0.84, lean + 0.14);
  else if (state === 'fast') lean = Math.min(0.82, lean + 0.08);
  else if (state === 'glide') lean = lerp(K.leanStand, K.leanTop, amp * 0.72);
  else if (state === 'backward') lean = K.backLean;
  else if (state === 'shuffle') lean = K.leanStand * 0.75;
  else if (state === 'brake') lean = Math.max(0.24, lean - 0.22);
  else if (state === 'hockeyStop') lean = Math.max(0.14, lean - 0.40);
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
  else if (state === 'shuffle') lowerYaw = clamp(m.travel * 0.35, -0.35, 0.35);
  else if (state !== 'idle' && state !== 'backward') {
    lowerYaw = clamp(m.travel * 0.45, -0.36, 0.36);
  }
  out.lowerYaw = lowerYaw;

  return out;
}

/**
 * Step the unified skating animation controller for one player from two sim snapshots (prev, cur).
 * Zero per-frame allocations; driven deterministically by sim ticks.
 */
export function stepSkateController(
  c: SkateController,
  sim: unknown,
  tick: number,
  x0: number, y0: number, fc0: number, fs0: number,
  x1: number, y1: number, fc1: number, fs1: number,
  curX: number, curY: number,
): Pose {
  const didJump = jumped(x0, y0, x1, y1);
  const reset = sim !== c.simRef || tick < c.lastTick || didJump;
  const dTicks = reset ? 0 : Math.max(0, tick - c.lastTick);
  c.simRef = sim;
  c.lastTick = tick;

  motionFrom(x0, y0, fc0, fs0, x1, y1, fc1, fs1, c.raw);
  if (reset) {
    c.smooth.has = false;
    c.hasPos = false;
    c.prevSpeed = c.raw.speed;
    c.accel = 0;
    c.holdSec = 0;
    c.pivotSec = 0;
    c.sprayIntensity = 0;
  }

  smoothMotion(c.smooth, c.raw, dTicks, c.motion);

  const dtSec = dTicks * DT;
  if (dtSec > 0) {
    const rawAccel = (c.motion.speed - c.prevSpeed) / dtSec;
    const aAlpha = 1 - Math.exp(-dtSec / 0.10);
    c.accel += (clamp(rawAccel, -45, 45) - c.accel) * aAlpha;
    c.prevSpeed = c.motion.speed;
    c.idleClock = (c.idleClock + dtSec) % (TWO_PI * 10);
    c.holdSec += dtSec;
    if (c.pivotSec > 0) c.pivotSec = Math.max(0, c.pivotSec - dtSec);

    // Detect forward <-> backward pivot transition while moving.
    const isBack = Math.abs(c.motion.travel) > Math.PI * 0.55;
    if (c.motion.speed > 2.4 && isBack !== c.prevBackward) {
      c.pivotSec = PIVOT_DUR_SEC;
    }
    c.prevBackward = isBack;

    // State machine transition with hysteresis & minimum hold window.
    const nextState = selectNextState(c, c.motion.speed, c.accel, c.motion.travel, c.motion.turn);
    const urgent = nextState === 'hockeyStop' || nextState === 'pivot';
    if (nextState !== c.state && (urgent || c.holdSec >= MIN_HOLD_SEC)) {
      c.state = nextState;
      c.holdSec = 0;
    }
  }

  // Advance stride phase proportionally to actual ground distance traveled with speed-adaptive stride length.
  const strideLen = strideLengthForState(c.state, c.motion.speed);
  c.strideLenFt = strideLen;
  if (c.hasPos && !reset) {
    const dist = Math.hypot(curX - c.lastX, curY - c.lastY);
    if (dist <= LOOK.strideJumpFt && strideLen > 0.5) {
      c.phase = (c.phase + (TWO_PI * dist) / strideLen) % TWO_PI;
    }
  }
  c.lastX = curX;
  c.lastY = curY;
  c.hasPos = true;

  // Evaluate target pose & smoothly cross-fade into output pose.
  evaluateStatePose(c.state, c.phase, c.motion, c.targetPose, c.leanBias, c.kneeBias, c.idleClock);
  if (reset) {
    copyPose(c.pose, c.targetPose);
  } else if (dtSec > 0) {
    const blend = 1 - Math.exp(-dtSec / BLEND_TAU_SEC);
    blendPose(c.pose, c.targetPose, blend);
  }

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

