// Shot analysis from a finished sim: net coverage at release, suggested position, the first read,
// reaction timing, and a feedback reason. Pure and deterministic, like the rest of src/sim.

import { AIM_UNITS_PER_FT, DT, NET, PUCK, RINK } from './config';
import { KEY } from './input';
import { PUCK_REST_Z } from './puck';
import { sweep, type Box } from './shapes';
import { getResult, type ShotResult, type Sim } from './sim';

export type Read = 'correct' | 'wrong' | 'none';
/**
 * Why a goal went in: off a rebound, tipped on the way, off the goalie and in, positioning, a drop under a shot that went
 * over the pads, a first move the wrong way, a late first move, or a shot good enough to beat a good play.
 */
export type Reason = 'rebound' | 'tipped' | 'through' | 'position' | 'dropped' | 'read' | 'late' | 'shot';

export interface Positioning {
  /** Suggested goalie position at release (world x, y). */
  x: number;
  y: number;
  /** Signed ft off the line from the puck to the net center (+ = toward the goalie's right). */
  angleErr: number;
  /** Signed ft along that line versus the suggested depth (+ = farther out than suggested, - = deeper in the net). */
  depthErr: number;
}

export interface Analysis {
  /** Fraction of the net opening hidden from the puck by the goalie at release, 0..1. */
  coverage: number;
  /** Whether the spot the puck went for was covered at release. Null if it never reached the net. */
  spotCovered: boolean | null;
  positioning: Positioning;
  read: Read;
  /** First move came too late for the flight time (or never came). */
  late: boolean;
  /** For goals: the main reason. Null for other outcomes. */
  reason: Reason | null;
  /** 0..100: how well placed the goalie was at release (on the angle, at a sensible depth). */
  anticipation: number;
}

function lineBlocked(boxes: readonly Box[], px: number, py: number, y: number, z: number): boolean {
  for (let k = 0; k < boxes.length; k++) if (sweep(boxes[k], px, py, PUCK_REST_Z, RINK.goalLineX, y, z, PUCK.radius) >= 0) return true;
  return false;
}

/** Fraction of an even grid over the opening that a puck from (px, py) on the ice can't reach in a straight line. */
export function netCoverage(boxes: readonly Box[], px: number, py: number, gridY: number, gridZ: number): number {
  const R = PUCK.radius;
  const y0 = -NET.halfWidth + R, y1 = NET.halfWidth - R, z0 = R, z1 = NET.height - R;
  let blocked = 0;
  for (let i = 0; i < gridY; i++) {
    const y = y0 + ((y1 - y0) * (i + 0.5)) / gridY;
    for (let j = 0; j < gridZ; j++) {
      const z = z0 + ((z1 - z0) * (j + 0.5)) / gridZ;
      if (lineBlocked(boxes, px, py, y, z)) blocked++;
    }
  }
  return blocked / (gridY * gridZ);
}

/** Suggested position: on the line from the net center to the puck, at a depth that grows with shot distance. */
export function suggestPosition(sim: Sim, gx: number, gy: number): Positioning {
  const A = sim.cfg.analysis;
  const s = sim.shot;
  const dx = s.release.x - RINK.goalLineX, dy = s.release.y;
  const d = Math.sqrt(dx * dx + dy * dy) || 1;
  const ux = dx / d, uy = dy / d; // from the net center toward the puck
  let depth = A.depthBase + A.depthPerFt * s.distanceFt;
  depth = depth < A.depthMin ? A.depthMin : depth > A.depthMax ? A.depthMax : depth;
  if (depth > d - 1) depth = d - 1 > 0 ? d - 1 : 0;
  const rx = gx - RINK.goalLineX, ry = gy;
  const along = rx * ux + ry * uy;
  // Component of the offset along (-uy, ux) rotated to the goalie's right (+y when square, facing -x).
  const perp = rx * uy - ry * ux;
  return { x: RINK.goalLineX + ux * depth, y: uy * depth, angleErr: perp, depthErr: along - depth };
}

/** Was the first move after release toward where the puck went? Letting go of a key or stepping out or in is no read. */
function firstRead(sim: Sim, r: ShotResult): Read {
  if (sim.reactionTick < 0 || r.netY === null || r.netZ === null || !sim.atRelease) return 'none';
  const A = sim.cfg.analysis;
  const a = sim.releaseInput, b = sim.reactionInput;
  const lat = r.netY - sim.atRelease.y; // + = goalie's right
  const dLat = (b.aimLat - a.aimLat) / AIM_UNITS_PER_FT;
  const added = b.keys & ~a.keys;
  const toward = (side: number): boolean =>
    (side < 0 && ((added & KEY.LEFT) !== 0 || dLat < -0.15)) || (side > 0 && ((added & KEY.RIGHT) !== 0 || dLat > 0.15));
  const side = lat < -A.centerBand ? -1 : lat > A.centerBand ? 1 : 0;
  if (r.netZ < A.lowZ && (added & KEY.BUTTERFLY) !== 0) return side === 0 || !toward(-side) ? 'correct' : 'wrong';
  if ((added & KEY.COVER) !== 0) return 'correct'; // the glove and blocker reach for the puck by themselves
  if (side === 0) return Math.abs(dLat) < A.centerBand ? 'correct' : 'wrong';
  if (toward(side)) return 'correct';
  return toward(-side) || (added & KEY.BUTTERFLY) !== 0 ? 'wrong' : 'none';
}

export function analyzeShot(sim: Sim): Analysis | null {
  const r = getResult(sim);
  if (!r || !sim.atRelease) return null;
  const A = sim.cfg.analysis;
  const rel = sim.atRelease;
  const s = sim.shot;
  const coverage = netCoverage(rel.boxes, s.release.x, s.release.y, A.gridY, A.gridZ);
  const onNet = r.netY !== null && r.netZ !== null && Math.abs(r.netY) < NET.halfWidth && r.netZ < NET.height;
  const spotCovered = onNet ? lineBlocked(rel.boxes, s.release.x, s.release.y, r.netY!, r.netZ!) : null;
  const positioning = suggestPosition(sim, rel.x, rel.y);
  const read = firstRead(sim, r);
  const reactSec = r.reactionTicks === null ? null : r.reactionTicks * DT;
  const late = reactSec === null || (r.flightSeconds !== null && reactSec > A.lateFraction * r.flightSeconds);
  const offAngle = Math.abs(positioning.angleErr) > A.angleTolerance;
  const offDepth = Math.abs(positioning.depthErr) > A.depthTolerance;
  let reason: Reason | null = null;
  if (r.outcome === 'goal') {
    if (r.reboundShots > 0) reason = 'rebound';
    else if (r.redirected || r.blockedByDefender) reason = 'tipped';
    else if (r.contactPart !== null) reason = 'through';
    else if (spotCovered === false && (offAngle || offDepth)) reason = 'position';
    else if (read === 'wrong') reason = (sim.reactionInput.keys & ~sim.releaseInput.keys & (KEY.BUTTERFLY | KEY.LEFT | KEY.RIGHT)) === KEY.BUTTERFLY ? 'dropped' : 'read';
    else if (late) reason = 'late';
    else reason = 'shot';
  }
  const pa = Math.abs(positioning.angleErr) / A.angleTolerance, pd = Math.abs(positioning.depthErr) / A.depthTolerance;
  let anticipation = 100 - 35 * pa - 15 * pd;
  anticipation = anticipation < 0 ? 0 : anticipation > 100 ? 100 : anticipation;
  return { coverage, spotCovered, positioning, read, late, reason, anticipation };
}
