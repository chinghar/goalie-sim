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
}

export const PUCK_REST_Z = PUCK.halfThickness;

export function makePuck(x: number, y: number): Puck {
  return { x, y, z: PUCK_REST_Z, vx: 0, vy: 0, vz: 0, onIce: true, spin: 0, wobA: 0, wobW: 0, wobP: 0, wobUx: 0, wobUy: 0, age: 0 };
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
      pk.vz = impact * phys.iceRestitution;
      // Spin kicks the bounce sideways.
      const vh = Math.sqrt(pk.vx * pk.vx + pk.vy * pk.vy);
      const kick = vh > 0 ? (phys.spinBounceKick * pk.spin * impact) / vh : 0;
      const vx = pk.vx;
      pk.vx = (pk.vx - kick * pk.vy) * phys.iceBounceKeep;
      pk.vy = (pk.vy + kick * vx) * phys.iceBounceKeep;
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
  pk.vx = tx * phys.boardFriction - vn * phys.boardRestitution * nx;
  pk.vy = ty * phys.boardFriction - vn * phys.boardRestitution * ny;
  pk.wobA = 0;
  return -vn;
}
