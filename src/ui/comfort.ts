import { LOOK } from '../render/look';

/** Move `cam[0..2]` toward `target[offset..offset+2]` with an exponential filter (time constant `tau` s). */
export function smoothEye(cam: Float64Array, target: ArrayLike<number>, offset: number, dt: number, tau: number): void {
  if (dt <= 0) return;
  const k = tau <= 0 ? 1 : 1 - Math.exp(-dt / tau);
  for (let i = 0; i < 3; i++) cam[i] += (target[offset + i] - cam[i]) * k;
}

/** Vignette strength 0..1 for a goalie eye speed in ft/s. */
export function vignetteLevel(speedFtPerS: number): number {
  const { vignetteStartSpeed: a, vignetteFullSpeed: b } = LOOK.comfort;
  return Math.min(1, Math.max(0, (speedFtPerS - a) / (b - a)));
}
