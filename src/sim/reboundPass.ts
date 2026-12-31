// Physics-based post-rebound offensive passing & reception model.
// Models release execution variance, velocity-led trajectories, independent puck flight,
// defender interceptions/deflections, slipped passes, bobbles, and failed blade control.
// Pure, deterministic (seeded LCG, zero Math.random), zero per-tick allocations.
import { MPH_TO_FPS } from './config';
import { clamp, dcos, dsin } from './math';

export type ReboundPassOutcome = 'clean' | 'imperfect' | 'deflected' | 'slipped' | 'failedControl';
export type ReboundPassKind = 'short' | 'boards' | 'point' | 'slot' | 'crossIce';

/** Configurable target distribution and physical tuning parameters for post-rebound passes. */
export const REBOUND_PASS_CFG = {
  /** Aggregate calibration targets across qualifying post-rebound passes (sum = 1.0). */
  targets: {
    clean: 0.72,
    imperfect: 0.12,
    deflected: 0.08,
    slipped: 0.05,
    failedControl: 0.03,
  },
  /** Seconds after rebound recovery before post-rebound state settles into ordinary possession. */
  settledSeconds: 5.5,
  /** Base release angular spread (rad) on routine passes. */
  baseAimSpreadRad: 0.026,
  /** Extra release angular spread (rad) under heavy defensive pressure (< 7 ft). */
  pressureSpreadRad: 0.085,
  /** Extra release angular spread (rad) on long cross-ice seams. */
  crossIceSpreadRad: 0.058,
  /** Lead-time variance scale (occasional under-lead behind skates or over-lead ahead). */
  leadErrorScale: 0.24,
  /** Realistic stick-blade clean reception radius (ft); no magnetic vacuum. */
  cleanReachFt: 2.35,
  /** Stretched reach zone (ft) where reception may bobble or bounce off the blade. */
  reachStretchFt: 3.15,
  /** Pass speed (ft/s) above which blade-bounce / bobble risk rises. */
  maxCleanSpeedFps: 56,
  /** Defender stick-reach disruption radius (ft) during pass flight. */
  defInterceptReachFt: 2.55,
  /** Extra corral settling time (s) when an imperfect reception is retained. */
  bobbleCorralExtraS: 0.24,
} as const;

/** How hard (ft/s) a pass over this distance is sent. */
export const passSpeed = (distFt: number, isDrop: boolean): number => (isDrop ? 26 : clamp(28 + distFt * 0.48, 35, 52)) * MPH_TO_FPS;

/** Deterministic LCG step returning a float in [0, 1). Mutates `box[0]` in-place. */
export function nextDet01(box: Uint32Array): number {
  box[0] = (Math.imul(box[0]!, 1664525) + 1013904223) >>> 0;
  return box[0]! / 4294967296;
}

/** Deterministic symmetric noise in [-1, 1] (triangular distribution, centered near 0). */
export function nextDetTri(box: Uint32Array): number {
  return nextDet01(box) - nextDet01(box);
}

/** Classify a post-rebound pass by court geometry for telemetry and difficulty scaling. */
export function classifyReboundPass(_px: number, py: number, tx: number, ty: number): ReboundPassKind {
  if (py * ty < -12) return 'crossIce';
  if (tx < 58) return 'point';
  if (tx > 68 && tx < 85 && Math.abs(ty) < 12) return 'slot';
  if (Math.abs(py) > 20 || Math.abs(ty) > 20) return 'boards';
  return 'short';
}

/**
 * Compute physical release velocity (out[0]=vx, out[1]=vy) with realistic lead,
 * pressure/angle execution spread, and occasional under-/over-leading.
 */
export function computePassReleaseVelocity(
  px: number,
  py: number,
  rx: number,
  ry: number,
  rvx: number,
  rvy: number,
  baseSpeedFps: number,
  nearestDefToPasser: number,
  faceDot: number,
  crossIce: boolean,
  rngBox: Uint32Array,
  out: Float64Array,
): void {
  const dx0 = rx - px, dy0 = ry - py;
  const d0 = Math.sqrt(dx0 * dx0 + dy0 * dy0) || 1;
  const travelS = Math.min(0.55, d0 / Math.max(20, baseSpeedFps));

  // Modest pressure & alignment execution difficulty.
  const pressure = clamp((8.0 - nearestDefToPasser) / 6.0, 0, 1);
  const offAngle = clamp((0.65 - faceDot) / 1.2, 0, 1);
  const distFactor = clamp((d0 - 12) / 36, 0, 1);
  const C = REBOUND_PASS_CFG;

  // Occasional under-lead (behind skates) or over-lead (ahead into space) on moving receivers.
  const leadJitter = nextDetTri(rngBox) * C.leadErrorScale * (0.45 + 0.55 * pressure + (crossIce ? 0.35 : 0));
  const leadMul = clamp(0.88 + leadJitter, 0.35, 1.38);
  const tx = rx + rvx * travelS * leadMul;
  const ty = ry + rvy * travelS * leadMul;

  const pdx = tx - px, pdy = ty - py;
  const plen = Math.sqrt(pdx * pdx + pdy * pdy) || 1;
  const ux = pdx / plen, uy = pdy / plen;

  // Physical release angular error (small on routine short passes, larger under pressure/cross-ice).
  const maxSpread = C.baseAimSpreadRad
    + pressure * C.pressureSpreadRad
    + (crossIce ? C.crossIceSpreadRad : 0)
    + offAngle * 0.045
    + distFactor * 0.025;
  const angErr = nextDetTri(rngBox) * maxSpread;
  const ca = dcos(angErr), sa = dsin(angErr);

  // Modest pass speed jitter (can occasionally come in slightly too hot or soft).
  const spdMul = 1 + nextDetTri(rngBox) * (0.06 + 0.08 * pressure);
  const spd = baseSpeedFps * spdMul;
  out[0] = (ux * ca - uy * sa) * spd;
  out[1] = (ux * sa + uy * ca) * spd;
}

/**
 * Evaluate physical reception quality when a sliding pass reaches the receiver's stick zone.
 * Returns 'clean', 'imperfect' (bobbled but retained), or 'failedControl' (bounces off blade).
 */
export function evaluateReceptionQuality(
  reachDist: number,
  puckSpeedFps: number,
  recvFaceDot: number,
  recvSpeed: number,
  behindSkates: boolean,
  rngBox: Uint32Array,
): 'clean' | 'imperfect' | 'failedControl' {
  const C = REBOUND_PASS_CFG;
  const stretch = clamp((reachDist - C.cleanReachFt) / Math.max(0.2, C.reachStretchFt - C.cleanReachFt), 0, 1);
  const hotPuck = clamp((puckSpeedFps - C.maxCleanSpeedFps) / 22, 0, 1);
  const badAngle = clamp((0.35 - recvFaceDot) / 1.1, 0, 1);
  const fastSkater = clamp((recvSpeed - 18) / 14, 0, 1);

  // Physical difficulty score in [0..1]: routine passes stay near ~0.06; stretched/hot/awkward reaches climb sharply.
  const diff = clamp(
    0.04
    + stretch * 0.42
    + hotPuck * 0.24
    + badAngle * 0.22
    + fastSkater * 0.08
    + (behindSkates ? 0.16 : 0),
    0,
    0.95,
  );
  const roll = nextDet01(rngBox);
  // Failed control (puck bounces off blade) requires noticeable stretch/speed/awkward angle.
  const failProb = diff > 0.28 ? (diff - 0.22) * 0.24 : diff * 0.04;
  const bobbleProb = failProb + diff * 0.42;
  if (roll < failProb) return 'failedControl';
  if (roll < bobbleProb) return 'imperfect';
  return 'clean';
}

/** Development-only calibration statistics for qualifying post-rebound passes. */
export interface ReboundPassStats {
  attempts: number;
  clean: number;
  imperfect: number;
  deflected: number;
  slipped: number;
  failedControl: number;
  offenseRecovered: number;
  defenseRecovered: number;
  lastOutcome: ReboundPassOutcome | null;
  lastKind: ReboundPassKind | null;
  lastDist: number;
  lastPressure: number;
}

const stats: ReboundPassStats = {
  attempts: 0,
  clean: 0,
  imperfect: 0,
  deflected: 0,
  slipped: 0,
  failedControl: 0,
  offenseRecovered: 0,
  defenseRecovered: 0,
  lastOutcome: null,
  lastKind: null,
  lastDist: 0,
  lastPressure: 0,
};

export function recordReboundPassOutcome(
  outcome: ReboundPassOutcome,
  kind: ReboundPassKind,
  passDist: number,
  pressure: number,
): void {
  stats.attempts++;
  stats[outcome]++;
  stats.lastOutcome = outcome;
  stats.lastKind = kind;
  stats.lastDist = passDist;
  stats.lastPressure = pressure;
}

export function recordErrorRecovery(team: 'att' | 'def'): void {
  if (team === 'att') stats.offenseRecovered++;
  else stats.defenseRecovered++;
}

export function getReboundPassStats(): Readonly<ReboundPassStats> {
  return stats;
}

export function resetReboundPassStats(): void {
  Object.assign(stats, {
    attempts: 0, clean: 0, imperfect: 0, deflected: 0, slipped: 0, failedControl: 0,
    offenseRecovered: 0, defenseRecovered: 0, lastOutcome: null, lastKind: null, lastDist: 0, lastPressure: 0,
  });
}
