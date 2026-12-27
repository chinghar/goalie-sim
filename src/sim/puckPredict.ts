// Board-aware, zero-allocation deterministic puck trajectory predictor for post-shot AI.
// Simulates ice friction, gravity, and rounded-corner NHL board rebounds over a short horizon
// so skaters anticipate where missed shots, rims, and rebounds will emerge instead of chasing from behind.
import { PUCK, RINK, type SimConfig } from './config';
import { boardSlideKeep, PUCK_REST_Z, type Puck } from './puck';

export const PREDICT_STEPS = 28;
const STEP_DT = 0.05; // 28 * 0.05 = 1.40 s lookahead
const CORNER_X = RINK.halfLength - RINK.cornerRadius; // 72
const CORNER_Y = RINK.halfWidth - RINK.cornerRadius;  // 14.5
const GX = RINK.goalLineX; // 89

export interface PuckPrediction {
  /** Sampled future puck coordinates (ft) and timestamps (s). */
  ptsX: Float64Array;
  ptsY: Float64Array;
  ptsT: Float64Array;
  count: number;
  /** Predicted position at the end of the lookahead horizon. */
  endX: number;
  endY: number;
  /** Whether the trajectory impacts the boards/glass within the horizon. */
  boardHit: boolean;
  boardHitX: number;
  boardHitY: number;
  boardHitTime: number;
  /** True when the puck rims strongly along the end/corner boards. */
  rimming: boolean;
  /** True when the puck is predicted to exit the offensive zone (x < 25). */
  exitsZone: boolean;
  /** True when the puck passes through or settles in the crease/low slot. */
  inCreaseDanger: boolean;
  /** Last sim tick & puck velocity when this prediction was computed (for hysteresis throttling). */
  lastTick: number;
  lastVx: number;
  lastVy: number;
}

export function createPuckPrediction(): PuckPrediction {
  return {
    ptsX: new Float64Array(PREDICT_STEPS),
    ptsY: new Float64Array(PREDICT_STEPS),
    ptsT: new Float64Array(PREDICT_STEPS),
    count: 0,
    endX: GX - 10,
    endY: 0,
    boardHit: false,
    boardHitX: 0,
    boardHitY: 0,
    boardHitTime: -1,
    rimming: false,
    exitsZone: false,
    inCreaseDanger: false,
    lastTick: -999,
    lastVx: 0,
    lastVy: 0,
  };
}

/**
 * Predict puck path over 1.4 s with rounded-corner board bounces, ice friction, and gravity.
 * Recomputes only when velocity changes noticeably (bounce/deflection/pass) or every 18 ticks (0.075 s)
 * to prevent target jitter while staying responsive to deflections.
 */
export function updatePuckPrediction(
  pred: PuckPrediction,
  pk: Puck,
  phys: SimConfig['physics'],
  t: number,
  force = false,
): void {
  const dvx = pk.vx - pred.lastVx;
  const dvy = pk.vy - pred.lastVy;
  const velChanged = dvx * dvx + dvy * dvy > 16;
  if (!force && !velChanged && pred.count > 0 && t - pred.lastTick < 18) return;

  pred.lastTick = t;
  pred.lastVx = pk.vx;
  pred.lastVy = pk.vy;

  let x = pk.x;
  let y = pk.y;
  let z = pk.z;
  let vx = pk.vx;
  let vy = pk.vy;
  let vz = pk.vz;
  let onIce = pk.onIce;

  pred.boardHit = false;
  pred.boardHitX = 0;
  pred.boardHitY = 0;
  pred.boardHitTime = -1;
  pred.rimming = false;
  pred.exitsZone = x < 25;
  pred.inCreaseDanger = false;

  const R = PUCK.radius;
  const g = phys.gravity;
  const drag = phys.dragPerFt;
  const iceFric = phys.iceFriction;

  for (let k = 0; k < PREDICT_STEPS; k++) {
    const dt = STEP_DT;
    const sp = Math.sqrt(vx * vx + vy * vy + vz * vz);
    if (sp > 1e-4) {
      const decel = drag * sp * sp;
      const keep = Math.max(0, 1 - (decel * dt) / sp);
      vx *= keep;
      vy *= keep;
      vz *= keep;
    }
    if (!onIce) {
      vz -= g * dt;
    } else {
      const hsp = Math.sqrt(vx * vx + vy * vy);
      if (hsp > 1e-4) {
        const drop = iceFric * dt;
        const keep = hsp <= drop ? 0 : (hsp - drop) / hsp;
        vx *= keep;
        vy *= keep;
      }
    }

    x += vx * dt;
    y += vy * dt;
    z += vz * dt;

    if (z <= PUCK_REST_Z) {
      z = PUCK_REST_Z;
      if (!onIce && -vz > phys.iceBounceMinVz) {
        vz = -vz * phys.iceRestitution;
        vx *= phys.iceBounceKeep;
        vy *= phys.iceBounceKeep;
      } else {
        vz = 0;
        onIce = true;
      }
    }

    // Rounded-corner NHL board bounce (matches puck.ts boardBounce exactly).
    if (z <= RINK.glassHeight) {
      let nx = 0, ny = 0, pen = 0;
      const ax = x < 0 ? -x : x;
      const ay = y < 0 ? -y : y;
      const sx = x < 0 ? -1 : 1;
      const sy = y < 0 ? -1 : 1;
      if (ax > CORNER_X && ay > CORNER_Y) {
        const dx = ax - CORNER_X, dy = ay - CORNER_Y;
        const d = Math.sqrt(dx * dx + dy * dy);
        pen = d - (RINK.cornerRadius - R);
        if (pen > 0 && d > 1e-6) { nx = -(dx / d) * sx; ny = -(dy / d) * sy; }
      } else if (ax > RINK.halfLength - R) {
        pen = ax - (RINK.halfLength - R); nx = -sx;
      } else if (ay > RINK.halfWidth - R) {
        pen = ay - (RINK.halfWidth - R); ny = -sy;
      }
      if (pen > 0) {
        x += nx * pen;
        y += ny * pen;
        const vn = vx * nx + vy * ny;
        if (vn < 0) {
          const tx = vx - vn * nx, ty = vy - vn * ny;
          const tanSp = Math.sqrt(tx * tx + ty * ty);
          const keep = boardSlideKeep(-vn, tanSp, phys);
          vx = tx * keep - vn * phys.boardRestitution * nx;
          vy = ty * keep - vn * phys.boardRestitution * ny;
          vz *= phys.boardVerticalKeep;
          if (!pred.boardHit) {
            pred.boardHit = true;
            pred.boardHitX = x;
            pred.boardHitY = y;
            pred.boardHitTime = (k + 1) * dt;
          }
          // Strong tangential speed along end/corner boards indicates a rim-around.
          if (x > GX - 14 && tanSp > 8) pred.rimming = true;
        }
      }
    }

    pred.ptsX[k] = x;
    pred.ptsY[k] = y;
    pred.ptsT[k] = (k + 1) * dt;

    if (x < 25) pred.exitsZone = true;
    const absY = y < 0 ? -y : y;
    if (x >= GX - 12 && x <= GX + 0.5 && absY < 9.5) pred.inCreaseDanger = true;
  }

  pred.count = PREDICT_STEPS;
  pred.endX = x;
  pred.endY = y;
}

/**
 * Find the earliest realistic interception point (x, y, eta) along `pred` for a skater with
 * current position (sx, sy), velocity (svx, svy), and top skating speed `maxSpeed`.
 * Writes [ix, iy, etaSeconds] into `out` (zero allocation).
 */
export function findBestIntercept(
  pred: PuckPrediction,
  sx: number,
  sy: number,
  svx: number,
  svy: number,
  maxSpeed: number,
  out: Float64Array,
): void {
  const n = pred.count;
  if (n === 0) {
    out[0] = pred.endX;
    out[1] = pred.endY;
    out[2] = 0;
    return;
  }
  const sp = Math.sqrt(svx * svx + svy * svy);
  const effSpeed = Math.max(8, maxSpeed * 0.88);
  let bestX = pred.endX;
  let bestY = pred.endY;
  let bestEta = 99;

  for (let k = 0; k < n; k++) {
    const px = pred.ptsX[k]!;
    const py = pred.ptsY[k]!;
    const pt = pred.ptsT[k]!;
    const dx = px - sx;
    const dy = py - sy;
    const d = Math.sqrt(dx * dx + dy * dy);
    // Momentum / turn-around penalty if skater is currently skating away from the intercept point.
    let turnPenalty = 0;
    if (sp > 2.5 && d > 1.0) {
      const align = (svx * dx + svy * dy) / (sp * d);
      turnPenalty = (1 - align) * 0.24;
    }
    const eta = d / effSpeed + turnPenalty;
    if (eta <= pt + 0.14) {
      out[0] = px;
      out[1] = py;
      out[2] = pt;
      return;
    }
    if (eta < bestEta) {
      bestEta = eta;
      bestX = px;
      bestY = py;
    }
  }
  out[0] = bestX;
  out[1] = bestY;
  out[2] = bestEta;
}
