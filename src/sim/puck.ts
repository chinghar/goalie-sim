import { DT, PUCK, type SimConfig } from './config';

export interface Puck {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  onIce: boolean;
}

export const PUCK_REST_Z = PUCK.halfThickness;

/**
 * One fixed step, semi-implicit Euler. Airborne: gravity and quadratic air drag.
 * Sliding: kinetic friction only. Landing on the ice stops vertical motion (no bounce in M1).
 * Returns true on the tick the puck lands.
 */
export function integratePuck(pk: Puck, phys: SimConfig['physics']): boolean {
  const g = phys.gravity;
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
    const ax = -kd * pk.vx, ay = -kd * pk.vy, az = -g - kd * pk.vz;
    pk.vx += ax * DT;
    pk.vy += ay * DT;
    pk.vz += az * DT;
  }
  pk.x += pk.vx * DT;
  pk.y += pk.vy * DT;
  pk.z += pk.vz * DT;
  if (!pk.onIce && pk.z <= PUCK_REST_Z && pk.vz <= 0) {
    pk.z = PUCK_REST_Z;
    pk.vz = 0;
    pk.onIce = true;
    return true;
  }
  if (pk.onIce) pk.z = PUCK_REST_Z;
  return false;
}

export function launchPuck(pk: Puck, vx: number, vy: number, vz: number): void {
  pk.vx = vx;
  pk.vy = vy;
  pk.vz = vz > 0 ? vz : 0;
  pk.onIce = !(vz > 0);
}
