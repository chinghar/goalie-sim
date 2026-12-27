import { DT, PUCK, RINK, type SimConfig } from './config';
import { dcos, dsin } from './math';

export interface Puck {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  onIce: boolean;
  /** Spin about the vertical, rad/s (+ = counterclockwise seen from above). */
  spin: number;
  /** Wobble/knuckle swerve: amplitude (ft), angular rate (rad/s), phase, and the sideways unit axis fixed at launch. */
  wobA: number; wobW: number; wobP: number; wobUx: number; wobUy: number;
  /** Ticks since launch. */
  age: number;
  /** Consecutive ice bounces since launch (decays vertical restitution so pucks settle cleanly). */
  bounces: number;
}

export interface CollisionTelemetry {
  surface: string;
  inSpeed: number;
  outSpeed: number;
  restitution: number;
  energyRetainedPct: number;
  nx: number; ny: number; nz: number;
  surfaceMoving: boolean;
}

export const PUCK_REST_Z = PUCK.halfThickness;

export function makePuck(x: number, y: number): Puck {
  return { x, y, z: PUCK_REST_Z, vx: 0, vy: 0, vz: 0, onIce: true, spin: 0, wobA: 0, wobW: 0, wobP: 0, wobUx: 0, wobUy: 0, age: 0, bounces: 0 };
}

/**
 * One fixed step, semi-implicit Euler. Airborne: gravity, quadratic air drag, a small spin curve,
 * and the wobble/knuckle swerve. Sliding: kinetic friction only. A fast landing bounces off the ice.
 * Returns true on the tick the puck touches the ice.
 */
export function integratePuck(pk: Puck, phys: SimConfig['physics'], vertFrac = 0.6): boolean {
  const g = phys.gravity;
  pk.age++;
  if (pk.onIce) {
    const sp = Math.sqrt(pk.vx * pk.vx + pk.vy * pk.vy);
    const dec = phys.iceFriction * g * DT;
    if (sp <= dec) {
      pk.vx = 0;
      pk.vy = 0;
    } else {
      const k = (sp - dec) / sp;
      pk.vx *= k;
      pk.vy *= k;
    }
    pk.vz = 0;
  } else {
    const sp = Math.sqrt(pk.vx * pk.vx + pk.vy * pk.vy + pk.vz * pk.vz);
    const kd = phys.dragPerFt * sp;
    const km = phys.magnus * pk.spin;
    let ax = -kd * pk.vx - km * pk.vy;
    let ay = -kd * pk.vy + km * pk.vx;
    let az = -g - kd * pk.vz;
    if (pk.wobA > 0) {
      // Swerve d(t) = A (sin(wt + p) - sin p): acceleration -A w^2 sin(wt + p). The launch kick supplies A w cos p.
      const tt = pk.age * DT;
      const w = pk.wobW, w2 = w * 1.37;
      const lat = -pk.wobA * w * w * dsin(w * tt + pk.wobP);
      const up = -pk.wobA * vertFrac * w2 * w2 * dsin(w2 * tt + 2 * pk.wobP);
      ax += lat * pk.wobUx;
      ay += lat * pk.wobUy;
      az += up;
    }
    pk.vx += ax * DT;
    pk.vy += ay * DT;
    pk.vz += az * DT;
  }
  pk.x += pk.vx * DT;
  pk.y += pk.vy * DT;
  pk.z += pk.vz * DT;
  if (!pk.onIce && pk.z <= PUCK_REST_Z && pk.vz <= 0) {
    pk.z = PUCK_REST_Z;
    pk.wobA = 0;
    if (-pk.vz > phys.iceBounceMinVz) {
      const impact = -pk.vz;
      // Successive bounces lose progressively more vertical energy so pucks settle onto the ice naturally.
      const decay = phys.iceBounceDecay ?? 0.72;
      let effE = phys.iceRestitution;
      for (let b = 0; b < pk.bounces && b < 4; b++) effE *= decay;
      pk.bounces++;
      pk.vz = impact * effE;
      // Spin kicks the bounce sideways and damps on ice contact.
      const vh = Math.sqrt(pk.vx * pk.vx + pk.vy * pk.vy);
      const kick = vh > 0 ? (phys.spinBounceKick * pk.spin * impact) / vh : 0;
      const vx = pk.vx;
      pk.vx = (pk.vx - kick * pk.vy) * phys.iceBounceKeep;
      pk.vy = (pk.vy + kick * vx) * phys.iceBounceKeep;
      pk.spin *= 0.80;
      if (pk.vz < 1.2) { pk.vz = 0; pk.onIce = true; }
    } else {
      pk.vz = 0;
      pk.onIce = true;
    }
    return true;
  }
  if (pk.onIce) pk.z = PUCK_REST_Z;
  return false;
}

/** Launch with optional spin and swerve. The swerve axis is horizontal, perpendicular to the launch direction. */
export function launchPuck(pk: Puck, vx: number, vy: number, vz: number, spin = 0, wobA = 0, wobW = 0, wobP = 0, vertFrac = 0.6): void {
  pk.vx = vx;
  pk.vy = vy;
  pk.vz = vz > 0 ? vz : 0;
  pk.onIce = !(vz > 0);
  pk.spin = spin;
  pk.age = 0;
  pk.bounces = 0;
  const vh = Math.sqrt(vx * vx + vy * vy) || 1;
  pk.wobUx = -vy / vh;
  pk.wobUy = vx / vh;
  pk.wobA = pk.onIce ? 0 : wobA;
  pk.wobW = wobW;
  pk.wobP = wobP;
  if (pk.wobA > 0) {
    const kick = wobA * wobW * dcos(wobP);
    pk.vx += kick * pk.wobUx;
    pk.vy += kick * pk.wobUy;
    const w2 = wobW * 1.37;
    pk.vz += wobA * vertFrac * w2 * dcos(2 * wobP);
  }
}

const CORNER_X = RINK.halfLength - RINK.cornerRadius;
const CORNER_Y = RINK.halfWidth - RINK.cornerRadius;

/** Share of the speed along the boards kept on a hit: friction grows with the impact `vn`, down to `boardFriction`. */
export function boardSlideKeep(vn: number, slide: number, phys: SimConfig['physics']): number {
  const loss = slide > 0 ? (phys.boardGrip * (1 + phys.boardRestitution) * vn) / slide : 0;
  const most = 1 - phys.boardFriction;
  return 1 - (loss < most ? loss : most);
}

/** Bounce off the boards and glass (rounded rectangle). Returns the impact speed into the boards, or 0. */
export function boardBounce(pk: Puck, phys: SimConfig['physics']): number {
  if (pk.z > RINK.glassHeight) return 0;
  const R = PUCK.radius;
  let nx = 0, ny = 0, pen = 0;
  const ax = pk.x < 0 ? -pk.x : pk.x, ay = pk.y < 0 ? -pk.y : pk.y;
  const sx = pk.x < 0 ? -1 : 1, sy = pk.y < 0 ? -1 : 1;
  if (ax > CORNER_X && ay > CORNER_Y) {
    const dx = ax - CORNER_X, dy = ay - CORNER_Y;
    const d = Math.sqrt(dx * dx + dy * dy);
    pen = d - (RINK.cornerRadius - R);
    if (pen > 0) { nx = -(dx / d) * sx; ny = -(dy / d) * sy; }
  } else if (ax > RINK.halfLength - R) {
    pen = ax - (RINK.halfLength - R); nx = -sx;
  } else if (ay > RINK.halfWidth - R) {
    pen = ay - (RINK.halfWidth - R); ny = -sy;
  }
  if (pen <= 0) return 0;
  // n points back into the rink.
  pk.x += nx * pen; pk.y += ny * pen;
  const vn = pk.vx * nx + pk.vy * ny;
  if (vn >= 0) return 0;
  const tx = pk.vx - vn * nx, ty = pk.vy - vn * ny;
  const keep = boardSlideKeep(-vn, Math.sqrt(tx * tx + ty * ty), phys);
  pk.vx = tx * keep - vn * phys.boardRestitution * nx;
  pk.vy = ty * keep - vn * phys.boardRestitution * ny;
  pk.vz *= phys.boardVerticalKeep;
  // Glancing board contact induces realistic spin from tangential scrub.
  pk.spin = pk.spin * 0.72 + (tx * ny - ty * nx) * 0.6;
  pk.wobA = 0;
  return -vn;
}

/**
 * Physically grounded surface collision impulse in the surface's reference frame.
 * Guarantees stationary surfaces can NEVER inject kinetic energy (|v_rel_out| <= |v_rel_in|),
 * while moving surfaces (blocker, stick, pads) transfer momentum accurately.
 * Zero per-call allocations; optionally writes diagnostic telemetry to `outTelemetry`.
 */
export function resolveSurfaceCollision(
  pk: Puck,
  nx: number, ny: number, nz: number,
  pvx: number, pvy: number, pvz: number,
  e: number,
  mu: number,
  steerX = 0, steerY = 0,
  minSep = 0,
  surface = 'surface',
  outTelemetry?: CollisionTelemetry | null,
): number {
  const inSpeed = Math.sqrt(pk.vx * pk.vx + pk.vy * pk.vy + pk.vz * pk.vz);
  let rx = pk.vx - pvx, ry = pk.vy - pvy, rz = pk.vz - pvz;
  const vn = rx * nx + ry * ny + rz * nz;
  // Ignore separating contacts so a surface never applies a second impulse.
  if (vn >= 0) return 0;

  const relInSq = rx * rx + ry * ry + rz * rz;
  const tx = rx - vn * nx, ty = ry - vn * ny, tz = rz - nz * vn;
  let outN = -vn * e;
  // Micro-clearance floor only when incoming speed supports it (never adds net kinetic energy).
  if (minSep > 0 && outN < minSep && -vn > minSep) outN = minSep;
  rx = tx * (1 - mu) + outN * nx + steerX;
  ry = ty * (1 - mu) + outN * ny + steerY;
  rz = tz * (1 - mu) + outN * nz;

  // Strict energy conservation in the surface's reference frame: |v_rel_out| <= |v_rel_in|.
  const relOutSq = rx * rx + ry * ry + rz * rz;
  if (relOutSq > relInSq && relOutSq > 1e-9) {
    const scale = Math.sqrt(relInSq / relOutSq);
    rx *= scale; ry *= scale; rz *= scale;
  }

  pk.vx = rx + pvx;
  pk.vy = ry + pvy;
  pk.vz = rz + pvz;
  pk.spin *= 0.78;
  pk.wobA = 0;

  if (outTelemetry) {
    const outSpeed = Math.sqrt(pk.vx * pk.vx + pk.vy * pk.vy + pk.vz * pk.vz);
    outTelemetry.surface = surface;
    outTelemetry.inSpeed = inSpeed;
    outTelemetry.outSpeed = outSpeed;
    outTelemetry.restitution = e;
    outTelemetry.energyRetainedPct = inSpeed > 1e-4 ? ((outSpeed * outSpeed) / (inSpeed * inSpeed)) * 100 : 0;
    outTelemetry.nx = nx;
    outTelemetry.ny = ny;
    outTelemetry.nz = nz;
    outTelemetry.surfaceMoving = pvx * pvx + pvy * pvy + pvz * pvz > 0.04;
  }
  return -vn;
}
