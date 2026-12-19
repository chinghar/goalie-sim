// Where a sound sits for the goalie: stereo pan, distance loudness, and whether it is behind.
// Pure math, no browser APIs, so it can be unit-tested.

export interface Placement {
  /** -1 (left) .. 1 (right). */
  pan: number;
  /** 0..1 loudness from distance. */
  gain: number;
  /** True when the sound is behind the goalie (muffled). */
  behind: boolean;
}

const NEAR_FT = 6; // closer than this plays at full loudness
const HALF_FT = 40; // loudness halves this far past NEAR_FT
const MIN_GAIN = 0.25; // far sounds never vanish
const PAN_MAX = 0.85; // never hard-pan: a little bleed keeps it natural on headphones

/**
 * Place a sound at offset (dx, dy) from the goalie, who faces (fx, fy) with right-hand direction (rx, ry).
 * Writes into `out` (no allocation).
 */
export function place(dx: number, dy: number, fx: number, fy: number, rx: number, ry: number, out: Placement): Placement {
  const right = dx * rx + dy * ry;
  const fwd = dx * fx + dy * fy;
  const dist = Math.sqrt(dx * dx + dy * dy);
  out.pan = dist < 1e-6 ? 0 : Math.max(-PAN_MAX, Math.min(PAN_MAX, (right / dist) * PAN_MAX));
  out.gain = Math.max(MIN_GAIN, 1 / (1 + Math.max(0, dist - NEAR_FT) / HALF_FT));
  out.behind = fwd < -1;
  return out;
}
