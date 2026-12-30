import { DT, type SimConfig } from './config';

/**
 * Shared zero-allocation skater velocity integration (edge-work braking, reversing,
 * acceleration clamping, and top-speed capping) used across 5v5 rebound play and 3-on-3 OT.
 * Writes updated `(vx, vy)` into `out[0]` and `out[1]`.
 */
export function stepSkaterVelocity(
  vx: number,
  vy: number,
  desVx: number,
  desVy: number,
  speedCap: number,
  isUrgent: boolean,
  isDef: boolean,
  sk: SimConfig['skating'],
  out: Float64Array,
): void {
  const desSpd = Math.sqrt(desVx * desVx + desVy * desVy);
  let dvx = desVx, dvy = desVy;
  if (desSpd > speedCap && desSpd > 1e-6) {
    const s = speedCap / desSpd;
    dvx *= s;
    dvy *= s;
  }

  const curSpd = Math.sqrt(vx * vx + vy * vy);
  const reversing = curSpd > 8 && desSpd > 2 && (vx * dvx + vy * dvy) < 0;
  const steerGain = reversing
    ? (isDef ? sk.defReverseSteerGain : sk.reverseSteerGain)
    : (isUrgent && !isDef ? sk.urgentSteerGain : sk.steerGain);

  let ax = (dvx - vx) * steerGain;
  let ay = (dvy - vy) * steerGain;
  const aCap = reversing
    ? sk.maxAccel * (isDef ? sk.defReverseAccelMult : sk.reverseAccelMult)
    : (isUrgent && !isDef ? sk.maxAccel * sk.urgentAccelMult : sk.maxAccel);
  const aMag = Math.sqrt(ax * ax + ay * ay);
  if (aMag > aCap && aMag > 1e-6) {
    ax *= aCap / aMag;
    ay *= aCap / aMag;
  }

  let nvx = vx + ax * DT;
  let nvy = vy + ay * DT;
  const vMag = Math.sqrt(nvx * nvx + nvy * nvy);
  if (vMag > speedCap && vMag > 1e-6) {
    nvx *= speedCap / vMag;
    nvy *= speedCap / vMag;
  }
  out[0] = nvx;
  out[1] = nvy;
}

/**
 * Smoothly rotate unit facing vector `(fc, fs)` toward target direction `(fx, fy)` at `blendRate`.
 * Writes normalized `(fc, fs)` into `out[0]` and `out[1]`.
 */
export function blendSkaterFacing(
  fc: number,
  fs: number,
  fx: number,
  fy: number,
  blendRate: number,
  out: Float64Array,
): void {
  const fl = Math.sqrt(fx * fx + fy * fy);
  if (fl <= 0.4) {
    out[0] = fc;
    out[1] = fs;
    return;
  }
  const blend = blendRate * DT;
  const nc = fc + (fx / fl - fc) * blend;
  const ns = fs + (fy / fl - fs) * blend;
  const nl = Math.sqrt(nc * nc + ns * ns) || 1;
  out[0] = nc / nl;
  out[1] = ns / nl;
}
