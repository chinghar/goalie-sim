import { RINK } from './config';

/**
 * Hard NHL rounded-corner rink wall boundary for skaters (halfLength = 100, halfWidth = 42.5, cornerRadius = 28).
 * Keeps shoulders, skates, and sticks strictly inside the boards — especially around the 4 rounded corners.
 * Deterministic (Math.sqrt only), zero per-call allocations.
 */
const CORNER_X = RINK.halfLength - RINK.cornerRadius; // 72
const CORNER_Y = RINK.halfWidth - RINK.cornerRadius;  // 14.5

export const SKATER_WALL_MARGIN = 2.2;

/**
 * Clamp (x, y) strictly inside the rounded rink with `margin` ft of clearance from the boards.
 * Writes [clampedX, clampedY, normalX, normalY] into `out` (normal points inward when clamped, else 0,0).
 * Returns true if the point hit or exceeded the wall.
 */
export function clampPointToRink(
  x: number,
  y: number,
  margin: number,
  out: Float64Array,
): boolean {
  const maxX = RINK.halfLength - margin;
  const maxY = RINK.halfWidth - margin;
  const maxR = RINK.cornerRadius - margin;
  let cx = x;
  let cy = y;
  let nx = 0;
  let ny = 0;
  let hit = false;

  if (cx > maxX) { cx = maxX; nx = -1; hit = true; }
  else if (cx < -maxX) { cx = -maxX; nx = 1; hit = true; }

  if (cy > maxY) { cy = maxY; ny = -1; hit = true; }
  else if (cy < -maxY) { cy = -maxY; ny = 1; hit = true; }

  const ax = cx < 0 ? -cx : cx;
  const ay = cy < 0 ? -cy : cy;
  if (ax > CORNER_X && ay > CORNER_Y) {
    const dx = ax - CORNER_X;
    const dy = ay - CORNER_Y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d > maxR && d > 1e-6) {
      const sx = cx < 0 ? -1 : 1;
      const sy = cy < 0 ? -1 : 1;
      const inv = 1 / d;
      cx = sx * (CORNER_X + dx * inv * maxR);
      cy = sy * (CORNER_Y + dy * inv * maxR);
      nx = -sx * dx * inv;
      ny = -sy * dy * inv;
      hit = true;
    }
  }

  out[0] = cx;
  out[1] = cy;
  out[2] = nx;
  out[3] = ny;
  return hit;
}

/** True iff (x, y) is strictly inside the rounded rink boards with at least `margin` ft clearance. */
export function isInsideRink(x: number, y: number, margin = SKATER_WALL_MARGIN): boolean {
  const ax = x < 0 ? -x : x;
  const ay = y < 0 ? -y : y;
  if (ax > RINK.halfLength - margin + 1e-4) return false;
  if (ay > RINK.halfWidth - margin + 1e-4) return false;
  if (ax > CORNER_X && ay > CORNER_Y) {
    const dx = ax - CORNER_X;
    const dy = ay - CORNER_Y;
    const maxR = RINK.cornerRadius - margin + 1e-4;
    if (dx * dx + dy * dy > maxR * maxR) return false;
  }
  return true;
}
