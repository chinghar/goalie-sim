import { CREASE, NET, PUCK, RINK } from './config';
import type { Puck } from './puck';

/**
 * Hard NHL rounded-corner rink wall boundary for skaters (halfLength = 100, halfWidth = 42.5, cornerRadius = 28).
 * Keeps shoulders, skates, and sticks strictly inside the boards — especially around the 4 rounded corners.
 * Deterministic (Math.sqrt only), zero per-call allocations.
 */
const CORNER_X = RINK.halfLength - RINK.cornerRadius; // 72
const CORNER_Y = RINK.halfWidth - RINK.cornerRadius;  // 14.5

export const SKATER_WALL_MARGIN = 2.2;
export const SKATER_GOAL_MARGIN = 1.65;

// Playable goal cage footprint (sim ft): x in [goalLineX, goalLineX + NET.depth], |y| <= NET.halfWidth.
const GOAL_MIN_X = RINK.goalLineX;
const GOAL_MAX_X = RINK.goalLineX + NET.depth;
const GOAL_HALF_Y = NET.halfWidth;
const GOAL_CX = (GOAL_MIN_X + GOAL_MAX_X) * 0.5;
const GOAL_HX = NET.depth * 0.5;

/**
 * Hard physical goal-cage boundary for skaters.
 * Pushes (x, y) strictly outside the goal frame + netting expanded by `margin` ft (with rounded corners).
 * Writes [clampedX, clampedY, normalX, normalY] into `out` (normal points outward from the cage when clamped).
 * Returns true if the point penetrated the goal cage boundary.
 */
export function clampPointOutsideGoal(
  x: number,
  y: number,
  margin: number,
  out: Float64Array,
): boolean {
  const rx = x - GOAL_CX;
  const ax = rx < 0 ? -rx : rx;
  const ay = y < 0 ? -y : y;
  const ex = GOAL_HX + margin;
  const ey = GOAL_HALF_Y + margin;

  if (ax >= ex || ay >= ey) {
    out[0] = x; out[1] = y; out[2] = 0; out[3] = 0;
    return false;
  }

  // Rounded-corner test when outside the inner core box [GOAL_HX, GOAL_HALF_Y].
  if (ax > GOAL_HX && ay > GOAL_HALF_Y) {
    const dx = ax - GOAL_HX;
    const dy = ay - GOAL_HALF_Y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d >= margin) {
      out[0] = x; out[1] = y; out[2] = 0; out[3] = 0;
      return false;
    }
    const sx = rx < 0 ? -1 : 1;
    const sy = y < 0 ? -1 : 1;
    const inv = d > 1e-6 ? 1 / d : 0;
    const nx = d > 1e-6 ? sx * dx * inv : sx;
    const ny = d > 1e-6 ? sy * dy * inv : 0;
    out[0] = GOAL_CX + sx * GOAL_HX + nx * margin;
    out[1] = sy * GOAL_HALF_Y + ny * margin;
    out[2] = nx;
    out[3] = ny;
    return true;
  }

  // Inside the core box: push out along the shallowest penetration axis (front/back or left/right side).
  const penX = ex - ax;
  const penY = ey - ay;
  if (penX < penY) {
    const sx = rx <= 0 ? -1 : 1;
    out[0] = GOAL_CX + sx * ex;
    out[1] = y;
    out[2] = sx;
    out[3] = 0;
  } else {
    const sy = y < 0 ? -1 : 1;
    out[0] = x;
    out[1] = sy * ey;
    out[2] = 0;
    out[3] = sy;
  }
  return true;
}

/** Feet outside the painted crease's edge in front of the goal at x = +89 (negative inside). Behind the goal line: sideways only. */
export function creaseGap(x: number, y: number): number {
  const dx = x - RINK.goalLineX, ay = y < 0 ? -y : y;
  const side = ay - CREASE.halfWidth;
  const arc = Math.sqrt(dx * dx + y * y) - CREASE.radius;
  return arc > side ? arc : side;
}

/** A puck a skater may go into the crease for. */
export const puckInCrease = (x: number, y: number): boolean => x < RINK.goalLineX && creaseGap(x, y) < 0;

/**
 * Keep a skater who moved from (fromX, fromY) to (x, y) out of the crease with `room` ft to spare. One who was already closer is
 * never moved out by more than `ease` ft, so nobody jumps. Writes [x, y, normalX, normalY] into `out` like the clamps here.
 */
export function clampPointOutsideCrease(x: number, y: number, fromX: number, fromY: number, room: number, ease: number, out: Float64Array): boolean {
  if (x >= RINK.goalLineX) return false;
  const was = creaseGap(fromX, fromY) + ease;
  const need = was < room ? was : room;
  if (creaseGap(x, y) >= need) return false;
  const dx = x - RINK.goalLineX, sy = y < 0 ? -1 : 1;
  const d = Math.sqrt(dx * dx + y * y);
  if (d - CREASE.radius > sy * y - CREASE.halfWidth) {
    out[2] = dx / d; out[3] = y / d;
    out[0] = RINK.goalLineX + out[2] * (CREASE.radius + need);
    out[1] = out[3] * (CREASE.radius + need);
  } else {
    out[0] = x; out[1] = sy * (CREASE.halfWidth + need);
    out[2] = 0; out[3] = sy;
  }
  return true;
}

/** True iff (x, y) is strictly outside the playable goal cage with at least `margin` ft clearance. */
export function isOutsideGoal(x: number, y: number, margin = SKATER_GOAL_MARGIN): boolean {
  const rx = x - GOAL_CX;
  const ax = rx < 0 ? -rx : rx;
  const ay = y < 0 ? -y : y;
  if (ax >= GOAL_HX + margin - 1e-4 || ay >= GOAL_HALF_Y + margin - 1e-4) return true;
  if (ax > GOAL_HX && ay > GOAL_HALF_Y) {
    const dx = ax - GOAL_HX;
    const dy = ay - GOAL_HALF_Y;
    const r = margin - 1e-4;
    return dx * dx + dy * dy >= r * r;
  }
  return false;
}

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

/**
 * Hard 3D interior netting boundary for a puck after a goal is scored into the net at `goalSign * goalLineX`.
 * Guarantees the puck can NEVER escape through the back mesh, left/right side mesh, or top roof mesh,
 * and that it comes to rest in the net instead of sliding back out of the mouth.
 */
export function containPuckInsideGoal(pk: Puck, goalSign: 1 | -1 = 1): void {
  const R = PUCK.radius;
  const maxY = NET.halfWidth - R;
  const maxZ = NET.height - R;
  const backX = RINK.goalLineX + NET.depth - R;
  const sx = pk.x * goalSign;
  const svx = pk.vx * goalSign;

  // Back netting: deaden velocity like soft hockey twine so the puck drops cleanly in the net.
  if (sx > backX) {
    pk.x = backX * goalSign;
    pk.vx = svx > 0 ? -svx * NET.backBounce * goalSign : pk.vx * 0.25;
    pk.vy *= 0.25;
    pk.vz *= 0.2;
  }
  // Left / right side netting
  if (pk.y > maxY) {
    pk.y = maxY;
    if (pk.vy > 0) pk.vy = -pk.vy * 0.12;
    pk.vx *= 0.45;
  } else if (pk.y < -maxY) {
    pk.y = -maxY;
    if (pk.vy < 0) pk.vy = -pk.vy * 0.12;
    pk.vx *= 0.45;
  }
  // Top roof netting
  if (pk.z > maxZ) {
    pk.z = maxZ;
    if (pk.vz > 0) pk.vz = -pk.vz * 0.12;
    pk.vx *= 0.5;
    pk.vy *= 0.5;
  }
  if (pk.vx * goalSign <= 0) {
    if (pk.onIce) {
      pk.vx *= 1 - NET.dragPerTick;
      pk.vy *= 1 - NET.dragPerTick;
    }
    if (pk.x * goalSign < RINK.goalLineX + R) pk.vx = 0;
  }
}

/**
 * Hard 3D exterior netting boundary during live play: prevents pucks behind, beside, or above the net
 * from passing through the exterior back, side, or roof mesh (while leaving the open front goal mouth untouched).
 */
export function collidePuckOutsideGoal(
  pk: Puck,
  x0: number,
  y0: number,
  z0: number,
  goalSign: 1 | -1 = 1,
): boolean {
  const R = PUCK.radius;
  const minX = RINK.goalLineX + NET.postRadius * 2 + R;
  const maxX = RINK.goalLineX + NET.depth + R;
  const maxY = NET.halfWidth + R;
  const maxZ = NET.height + R;

  const sx1 = pk.x * goalSign;
  if (sx1 <= minX || sx1 >= maxX || pk.y <= -maxY || pk.y >= maxY || pk.z >= maxZ) return false;

  const sx0 = x0 * goalSign;
  // If the puck entered through the open front mouth of the net, do NOT block it (it's a legal goal).
  if (sx0 <= minX && y0 > -NET.halfWidth && y0 < NET.halfWidth && z0 < NET.height) return false;

  // Resolve against the exterior face the puck crossed from (back, left/right side, or top roof).
  if (sx0 >= maxX) {
    pk.x = maxX * goalSign;
    if (pk.vx * goalSign < 0) pk.vx = -pk.vx * 0.22;
    pk.vy *= 0.72;
    return true;
  }
  if (y0 >= maxY) {
    pk.y = maxY;
    if (pk.vy < 0) pk.vy = -pk.vy * 0.22;
    pk.vx *= 0.72;
    return true;
  }
  if (y0 <= -maxY) {
    pk.y = -maxY;
    if (pk.vy > 0) pk.vy = -pk.vy * 0.22;
    pk.vx *= 0.72;
    return true;
  }
  if (z0 >= maxZ) {
    pk.z = maxZ;
    if (pk.vz < 0) pk.vz = -pk.vz * 0.22;
    pk.vx *= 0.78;
    pk.vy *= 0.78;
    return true;
  }

  // Fallback for already-embedded exterior puck: push out along shallowest exterior face (never forward into mouth).
  const dBack = maxX - sx1;
  const dPosY = maxY - pk.y;
  const dNegY = pk.y + maxY;
  const dTop = maxZ - pk.z;
  if (dBack <= dPosY && dBack <= dNegY && dBack <= dTop) {
    pk.x = maxX * goalSign;
    if (pk.vx * goalSign < 0) pk.vx = -pk.vx * 0.22;
  } else if (dPosY <= dNegY && dPosY <= dTop) {
    pk.y = maxY;
    if (pk.vy < 0) pk.vy = -pk.vy * 0.22;
  } else if (dNegY <= dTop) {
    pk.y = -maxY;
    if (pk.vy > 0) pk.vy = -pk.vy * 0.22;
  } else {
    pk.z = maxZ;
    if (pk.vz < 0) pk.vz = -pk.vz * 0.22;
  }
  return true;
}

/** Clamp (x, y) outside both goal cages, as clampPointOutsideGoal does for the one at +89. */
export function clampPointOutsideBothGoals(x: number, y: number, out: Float64Array, margin = SKATER_GOAL_MARGIN): boolean {
  const m = x > 0 ? 1 : -1;
  if (!clampPointOutsideGoal(x * m, y, margin, out)) return false;
  out[0] = out[0]! * m;
  out[2] = out[2]! * m;
  return true;
}

/** Keep a skater who moved from (fromX, fromY) out of both creases, as clampPointOutsideCrease does for one. */
export function clampPointOutsideBothCreases(x: number, y: number, fromX: number, fromY: number, room: number, ease: number, out: Float64Array): boolean {
  const m = x > 0 ? 1 : -1;
  if (!clampPointOutsideCrease(x * m, y, fromX * m, fromY, room, ease, out)) return false;
  out[0] = out[0]! * m;
  out[2] = out[2]! * m;
  return true;
}
