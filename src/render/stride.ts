import { LOOK } from './look';

/** Per-player skating stride state: last position and accumulated cycle phase. */
export type Stride = { x: number; y: number; phase: number; has: boolean };
export const newStride = (): Stride => ({ x: 0, y: 0, phase: 0, has: false });

/** Advance the phase (radians) by distance moved since the last call. Jumps count as zero. No allocation. */
export function stepStride(s: Stride, x: number, y: number): number {
  if (s.has) {
    const d = Math.hypot(x - s.x, y - s.y);
    if (d <= LOOK.strideJumpFt) s.phase += (2 * Math.PI * d) / LOOK.strideLengthFt;
  }
  s.x = x; s.y = y; s.has = true;
  return s.phase;
}

/** Leg angle at the hip for a stride phase. Depends on phase only, so it holds still when the phase holds still. */
export const legSwing = (phase: number): number => Math.sin(phase) * LOOK.strideSwingRad;
