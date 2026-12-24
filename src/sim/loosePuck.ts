// Coordinated team-level tactical loose-puck AI.
// Eliminates the "beehive" swarm effect by assigning distinct team roles (primary/secondary pursuer,
// support, net-front, slot coverage, weak-side, high coverage, backcheck) with ETA + momentum +
// danger-exposure scoring, predicted puck interception points, commitment hysteresis, and separation.
// Pure, deterministic 240 Hz simulation with zero per-tick allocations.
import { DT, MPH_TO_FPS, NET, RINK, TICK_HZ, type SimConfig } from './config';
import { clamp } from './math';
import { clampPointToRink, SKATER_WALL_MARGIN } from './rinkBounds';
import { createPuckPrediction, findBestIntercept, updatePuckPrediction, type PuckPrediction } from './puckPredict';
import type { CompiledPlay } from './play';
import { launchPuck, PUCK_REST_Z, type Puck } from './puck';
import { redirectVelocity } from './shot';

export type LooseRole =
  | 'primaryPursuer'
  | 'secondaryPursuer'
  | 'support'
  | 'netFront'
  | 'slotCoverage'
  | 'highCoverage'
  | 'weakSide'
  | 'backcheck';

export type LooseContext =
  | 'creaseRebound'
  | 'behindNet'
  | 'boards'
  | 'blueLine'
  | 'blocked'
  | 'openIce';

export type PostShotState =
  | 'creaseRebound'
  | 'circleRetrieval'
  | 'endBoardsMiss'
  | 'boardRim'
  | 'behindNet'
  | 'highSlotDeflection'
  | 'blueLineKeepIn'
  | 'offensiveRecovery'
  | 'defensiveBreakout';

export interface LoosePuckState {
  n: number;
  context: LooseContext;
  /** Rich post-shot gameplay state driven by physics, board-aware prediction, and possession. */
  postShotState: PostShotState;
  /** Current post-shot possession phase. */
  possession: 'loose' | 'offense' | 'defense';
  /** Board-aware puck trajectory prediction over the next 1.4 s. */
  pred: PuckPrediction;
  /** Predicted interception point for the primary pursuing skater. */
  interceptX: number;
  interceptY: number;
  /** Per-skater board-aware interception point and ETA (s). */
  skaterInterceptX: Float64Array;
  skaterInterceptY: Float64Array;
  eta: Float64Array;
  /** Current assigned role per skater index (0..n-1). */
  roles: LooseRole[];
  /** Movement target coordinates per skater index. */
  targetX: Float64Array;
  targetY: Float64Array;
  /** Current primary pursuer per team (-1 if none). */
  primaryAtt: number;
  primaryDef: number;
  /** Commitment window tick to prevent frame-to-frame role oscillation. */
  commitUntil: number;
  /** Last context seen (major context change triggers immediate re-evaluation). */
  lastContext: LooseContext;
  /** Per-skater stick cooldown tick after shooting a rebound. */
  cooldown: Int32Array;
  /** Per-skater smoothed velocity during loose-puck play. */
  vx: Float64Array;
  vy: Float64Array;
  /** Count of role switches (for stability/anti-oscillation verification). */
  roleSwitches: number;
  /** Highest z reached while airborne before settling (ft); resets after a shot or clear. */
  airbornePeakZ: number;
  /** Consecutive ticks the puck has stayed settled near the ice (z <= 0.32 && |vz| <= 2.2). */
  settledTicks: number;
  /** Intended receiver index while a rebound pass is sliding across the ice (-1 if none). */
  passTarget: number;
  /** Tick until which passTarget is prioritized as primary attacker pursuer. */
  passUntil: number;
}

const GX = RINK.goalLineX; // 89
const BLUE_X = 25;
const MAX_X = RINK.halfLength - 2.5;
const MAX_Y = RINK.halfWidth - 2.5;
const wallTmp = new Float64Array(4);
const COMMIT_TICKS = Math.round(0.32 * TICK_HZ); // 0.32 s commitment window
const HYSTERESIS_BONUS = 2.4; // new pursuer must be meaningfully better to steal role
const velTmp = new Float64Array(3);
const interceptTmp = new Float64Array(3);

function dist(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx, dy = ay - by;
  return Math.sqrt(dx * dx + dy * dy);
}

/** Minimum distance from point (px, py) to segment (ax, ay)-(bx, by). */
function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  if (l2 < 1e-6) return dist(px, py, ax, ay);
  const u = clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1);
  return dist(px, py, ax + dx * u, ay + dy * u);
}

/** True when (px, py) has a realistic shooting angle & unblocked lane to the net. */
function isGoodShootingSpot(px: number, py: number, cp: CompiledPlay, pos: Float64Array): boolean {
  const dx = GX - px;
  const dy = -py;
  if (dx <= 1.2) return false; // behind or right on the goal line
  const dNet = Math.sqrt(dx * dx + dy * dy);
  if (dNet < 1e-4) return false;
  const cosAngle = dx / dNet;
  const absY = py < 0 ? -py : py;

  // Immediate crease / low-slot rebound: shoots unless a defender is directly smothering the lane.
  if (dNet <= 13.5 && cosAngle >= 0.45) {
    for (let j = 0; j < cp.n; j++) {
      if (cp.teams[j] !== 'def') continue;
      const o = j * 4;
      if (pos[o]! > px && pos[o]! < GX && segDist(pos[o]!, pos[o + 1]!, px, py, GX, 0) < 1.35) return false;
    }
    return true;
  }

  // Mid / high slot: requires reasonable angle (<= ~52°), off the boards, and an open shooting lane.
  if (dNet > 34 || cosAngle < 0.62 || absY > 19) return false;
  for (let j = 0; j < cp.n; j++) {
    if (cp.teams[j] !== 'def') continue;
    const o = j * 4;
    if (pos[o]! > px && pos[o]! < GX && segDist(pos[o]!, pos[o + 1]!, px, py, GX, 0) < 1.9) return false;
  }
  return true;
}

/** Pick the best open attacking teammate to pass to when outside a good shooting angle/lane. */
function pickPassTarget(passer: number, px: number, py: number, cp: CompiledPlay, pos: Float64Array): number {
  const pdx = GX - px, pdy = -py;
  const pdNet = Math.sqrt(pdx * pdx + pdy * pdy) || 1;
  const passerCos = pdx > 0 ? pdx / pdNet : -0.2;

  let best = -1;
  let bestScore = 2.0;
  for (let j = 0; j < cp.n; j++) {
    if (j === passer || cp.teams[j] !== 'att') continue;
    const jo = j * 4;
    const tx = pos[jo]!, ty = pos[jo + 1]!;
    const dPass = dist(px, py, tx, ty);
    if (dPass < 5.0 || dPass > 58) continue;

    // Check passing-lane clearance and receiver openness against all defenders.
    let laneClear = 99;
    let nearestDef = 99;
    for (let d = 0; d < cp.n; d++) {
      if (cp.teams[d] !== 'def') continue;
      const doff = d * 4;
      const lx = pos[doff]!, ly = pos[doff + 1]!;
      const sd = segDist(lx, ly, px, py, tx, ty);
      if (sd < laneClear) laneClear = sd;
      const dd = dist(tx, ty, lx, ly);
      if (dd < nearestDef) nearestDef = dd;
    }
    if (laneClear < 2.0) continue; // lane directly blocked

    const rdx = GX - tx, rdy = -ty;
    const rdNet = Math.sqrt(rdx * rdx + rdy * rdy) || 1;
    const recvCos = rdx > 0 ? rdx / rdNet : -0.2;
    const absTy = ty < 0 ? -ty : ty;

    let score = (recvCos - passerCos) * 18;
    // Strong bonus for open slot / backdoor one-timer teammates.
    if (rdx > 4 && rdx < 28 && absTy < 16) {
      score += 10;
      if (ty * py < 0) score += 4; // cross-ice / weak-side one-timer
    } else if (rdx >= 26 && rdx < 58 && absTy < 28) {
      // Point / high-slot outlet release valve when forwards are covered.
      score += 4.5;
    }
    score += Math.min(10, nearestDef) * 0.9 + Math.min(8, laneClear) * 0.7;
    if (score > bestScore) {
      bestScore = score;
      best = j;
    }
  }
  return best;
}

/** Pick an open defending teammate in a breakout lane toward the boards / blue line. */
function pickBreakoutOutlet(defender: number, px: number, py: number, cp: CompiledPlay, pos: Float64Array): number {
  let best = -1;
  let bestScore = 1.5;
  for (let j = 0; j < cp.n; j++) {
    if (j === defender || cp.teams[j] !== 'def') continue;
    const jo = j * 4;
    const tx = pos[jo]!, ty = pos[jo + 1]!;
    // Outlet must be closer to the blue line (exiting danger) and at a reasonable pass distance.
    if (tx >= px - 4) continue;
    const dPass = dist(px, py, tx, ty);
    if (dPass < 8 || dPass > 56) continue;
    let laneClear = 99;
    let nearestAtt = 99;
    for (let a = 0; a < cp.n; a++) {
      if (cp.teams[a] !== 'att') continue;
      const ao = a * 4;
      const sd = segDist(pos[ao]!, pos[ao + 1]!, px, py, tx, ty);
      if (sd < laneClear) laneClear = sd;
      const da = dist(tx, ty, pos[ao]!, pos[ao + 1]!);
      if (da < nearestAtt) nearestAtt = da;
    }
    if (laneClear < 2.2) continue;
    // Prefer outlets near the boards / blue line with room to skate out.
    const progressBonus = (px - tx) * 0.4;
    const score = progressBonus + Math.min(10, nearestAtt) * 0.8 + Math.min(8, laneClear) * 0.6;
    if (score > bestScore) {
      bestScore = score;
      best = j;
    }
  }
  return best;
}

export function createLoosePuckState(cp: CompiledPlay, initVel: Float64Array | null): LoosePuckState {
  const n = cp.n;
  const vx = new Float64Array(n);
  const vy = new Float64Array(n);
  if (initVel) {
    for (let i = 0; i < n; i++) {
      vx[i] = initVel[i * 2]!;
      vy[i] = initVel[i * 2 + 1]!;
    }
  }
  const cooldown = new Int32Array(n);
  // Shooter finishes their shot follow-through before they can immediately fire a second shot on their own rebound.
  if (cp.shooter >= 0 && cp.shooter < n) cooldown[cp.shooter] = cp.releaseTick + Math.round(0.85 * TICK_HZ);
  return {
    n,
    context: 'openIce',
    postShotState: 'creaseRebound',
    possession: 'loose',
    pred: createPuckPrediction(),
    interceptX: GX - 10,
    interceptY: 0,
    skaterInterceptX: new Float64Array(n),
    skaterInterceptY: new Float64Array(n),
    eta: new Float64Array(n),
    roles: Array.from({ length: n }, () => 'support' as LooseRole),
    targetX: new Float64Array(n),
    targetY: new Float64Array(n),
    primaryAtt: -1,
    primaryDef: -1,
    commitUntil: -1,
    lastContext: 'openIce',
    cooldown,
    vx,
    vy,
    roleSwitches: 0,
    airbornePeakZ: 0,
    settledTicks: 0,
    passTarget: -1,
    passUntil: -1,
  };
}

/** Classify the tactical loose-puck situation from puck position, velocity, and block state. */
export function classifyLooseContext(pk: Puck, blockedByDefender: boolean): LooseContext {
  if (pk.x > GX - 0.5) return 'behindNet';
  if (pk.x > GX - 12 && Math.abs(pk.y) < 11.5) return 'creaseRebound';
  if (Math.abs(pk.y) > RINK.halfWidth - 11.5) return 'boards';
  if (pk.x < BLUE_X + 26 || (pk.x < BLUE_X + 34 && pk.vx < -8)) return 'blueLine';
  if (blockedByDefender && pk.x > BLUE_X + 24 && pk.x < GX - 10) return 'blocked';
  return 'openIce';
}

/** Classify the rich post-shot state from physics, board-bounce prediction, and possession. */
export function classifyPostShotState(
  pk: Puck,
  pred: PuckPrediction,
  blockedByDefender: boolean,
  possession: 'loose' | 'offense' | 'defense',
): PostShotState {
  if (possession === 'defense') return 'defensiveBreakout';
  if (possession === 'offense') return 'offensiveRecovery';
  if (pred.rimming) return 'boardRim';
  if (pk.x > GX - 0.5) return 'behindNet';
  if (pred.boardHit && pred.boardHitX > GX - 3 && pk.vx > 6) return 'endBoardsMiss';
  if (pred.exitsZone || pk.x < BLUE_X + 22 || (pk.x < BLUE_X + 34 && pk.vx < -8)) return 'blueLineKeepIn';
  if (pk.x > GX - 12 && Math.abs(pk.y) < 10.5) return 'creaseRebound';
  if (blockedByDefender && pk.x >= GX - 30 && pk.x <= GX - 10 && Math.abs(pk.y) < 14) return 'highSlotDeflection';
  if (pk.x >= GX - 28 && Math.abs(pk.y) >= 10.5) return 'circleRetrieval';
  return 'highSlotDeflection';
}

/**
 * Score how well skater `i` can realistically recover the loose puck (lower = better).
 * Uses each skater's board-aware predicted interception point + ETA, momentum/facing alignment,
 * danger-exposure penalty (crease defender won't abandon net-front threat for boards/circle puck), and hysteresis.
 */
function pursuitCost(
  i: number,
  cp: CompiledPlay,
  pos: Float64Array,
  st: LoosePuckState,
  isDef: boolean,
  currentPrimary: number,
  maxSpeed: number,
): number {
  const o = i * 4;
  const x = pos[o]!, y = pos[o + 1]!, fc = pos[o + 2]!, fs = pos[o + 3]!;
  findBestIntercept(st.pred, x, y, st.vx[i]!, st.vy[i]!, maxSpeed, interceptTmp);
  const ix = clamp(interceptTmp[0]!, BLUE_X + 1, MAX_X);
  const iy = clamp(interceptTmp[1]!, -MAX_Y, MAX_Y);
  const eta = interceptTmp[2]!;
  st.skaterInterceptX[i] = ix;
  st.skaterInterceptY[i] = iy;
  st.eta[i] = eta;

  const dx = ix - x, dy = iy - y;
  const d = Math.sqrt(dx * dx + dy * dy);

  // Turning / momentum alignment: skating & facing toward intercept reduces cost.
  let alignBonus = 0;
  if (d > 0.5) {
    const ux = dx / d, uy = dy / d;
    const faceDot = fc * ux + fs * uy; // -1..1
    const vDot = st.vx[i]! * ux + st.vy[i]! * uy;
    alignBonus = faceDot * 0.25 + clamp(vDot / maxSpeed, -1, 1) * 0.30;
  }

  // Danger-exposure penalty: net-front defender guarding an active attacker shouldn't chase a boards/circle/behind-net puck.
  let dangerPenalty = 0;
  const ps = st.postShotState;
  if (isDef && (ps === 'boardRim' || ps === 'endBoardsMiss' || ps === 'behindNet' || ps === 'circleRetrieval' || ps === 'blueLineKeepIn')) {
    if (x > GX - 13 && Math.abs(y) < 11) {
      for (let a = 0; a < cp.n; a++) {
        if (cp.teams[a] !== 'att') continue;
        const ao = a * 4;
        if (pos[ao]! > GX - 16 && Math.abs(pos[ao + 1]!) < 12 && dist(x, y, pos[ao]!, pos[ao + 1]!) < 9) {
          dangerPenalty = 2.8;
          break;
        }
      }
    }
  }
  // Attacking net-front presence should not chase a puck out into the faceoff circle or blue line if a winger/D is closer.
  if (!isDef && (ps === 'circleRetrieval' || ps === 'blueLineKeepIn' || ps === 'boardRim') && x > GX - 12 && Math.abs(y) < 8) {
    dangerPenalty = 0.75;
  }

  // Hysteresis bonus to keep existing primary pursuer stable unless clearly beaten.
  const hyst = i === currentPrimary ? HYSTERESIS_BONUS * 0.16 : 0;
  return eta - alignBonus + dangerPenalty - hyst;
}

/** Assign coordinated tactical roles for both teams with board-aware prediction, commitment window & hysteresis. */
function updateRoles(
  cfg: SimConfig,
  cp: CompiledPlay,
  pos: Float64Array,
  pk: Puck,
  st: LoosePuckState,
  t: number,
  blockedByDefender: boolean,
): void {
  updatePuckPrediction(st.pred, pk, cfg.physics, t);
  const ctx = classifyLooseContext(pk, blockedByDefender);
  st.context = ctx;
  st.postShotState = classifyPostShotState(pk, st.pred, blockedByDefender, st.possession);

  const urgentReeval = ctx !== st.lastContext || st.primaryAtt < 0 || st.primaryDef < 0 || t >= st.commitUntil;
  if (!urgentReeval) {
    // Keep primary pursuer's predicted intercept fresh without flipping roles inside the commitment window.
    if (st.primaryAtt >= 0) {
      const o = st.primaryAtt * 4;
      findBestIntercept(st.pred, pos[o]!, pos[o + 1]!, st.vx[st.primaryAtt]!, st.vy[st.primaryAtt]!, 16.4, interceptTmp);
      st.skaterInterceptX[st.primaryAtt] = clamp(interceptTmp[0]!, BLUE_X + 1, MAX_X);
      st.skaterInterceptY[st.primaryAtt] = clamp(interceptTmp[1]!, -MAX_Y, MAX_Y);
      st.eta[st.primaryAtt] = interceptTmp[2]!;
      st.interceptX = st.skaterInterceptX[st.primaryAtt]!;
      st.interceptY = st.skaterInterceptY[st.primaryAtt]!;
    }
    return;
  }

  const prevAtt = st.primaryAtt;
  const prevDef = st.primaryDef;

  // Score attackers and defenders separately.
  let bestAtt = -1, bestAttCost = 1e9, secondAtt = -1, secondAttCost = 1e9;
  let bestDef = -1, bestDefCost = 1e9, secondDef = -1, secondDefCost = 1e9;
  let attCount = 0, defCount = 0;

  for (let i = 0; i < cp.n; i++) {
    const isDef = cp.teams[i] === 'def';
    if (isDef) defCount++; else attCount++;
    const spd = isDef ? 15.2 : 16.4;
    const cost = pursuitCost(i, cp, pos, st, isDef, isDef ? prevDef : prevAtt, spd);
    if (!isDef) {
      if (cost < bestAttCost) { secondAtt = bestAtt; secondAttCost = bestAttCost; bestAtt = i; bestAttCost = cost; }
      else if (cost < secondAttCost) { secondAtt = i; secondAttCost = cost; }
    } else {
      if (cost < bestDefCost) { secondDef = bestDef; secondDefCost = bestDefCost; bestDef = i; bestDefCost = cost; }
      else if (cost < secondDefCost) { secondDef = i; secondDefCost = cost; }
    }
  }

  if (prevAtt >= 0 && bestAtt !== prevAtt) st.roleSwitches++;
  if (prevDef >= 0 && bestDef !== prevDef) st.roleSwitches++;
  st.primaryAtt = bestAtt;
  st.primaryDef = bestDef;
  if (bestAtt >= 0) {
    st.interceptX = st.skaterInterceptX[bestAtt]!;
    st.interceptY = st.skaterInterceptY[bestAtt]!;
  } else {
    st.interceptX = clamp(st.pred.endX, BLUE_X + 1, MAX_X);
    st.interceptY = clamp(st.pred.endY, -MAX_Y, MAX_Y);
  }
  st.lastContext = ctx;
  st.commitUntil = t + COMMIT_TICKS;

  // Allow a secondary pursuer ONLY when context justifies it (crease scramble or tight contest).
  const allowSecondAtt = secondAtt >= 0 && (
    ctx === 'creaseRebound'
    || (ctx === 'blocked' && secondAttCost < 0.75)
    || (ctx === 'boards' && secondAttCost < 0.55)
  );
  const allowSecondDef = secondDef >= 0 && (
    ctx === 'creaseRebound'
    || (ctx === 'blocked' && secondDefCost < 0.75)
  );

  // Whether the opponent is clearly winning the race (triggers backcheck/high-coverage conservatism).
  const defWinning = bestDefCost + 0.25 < bestAttCost;

  // Assign distinct non-pursuer tactical roles to preserve authentic hockey shape.
  let attNetFrontAssigned = false;
  let attHighAssigned = false;
  let attWeakAssigned = false;
  let defNetFrontAssigned = false;
  let defSlotAssigned = false;
  let defWeakAssigned = false;

  for (let i = 0; i < cp.n; i++) {
    const isDef = cp.teams[i] === 'def';
    const o = i * 4;
    const x = pos[o]!, y = pos[o + 1]!;
    if (!isDef) {
      if (i === bestAtt) { st.roles[i] = 'primaryPursuer'; continue; }
      if (allowSecondAtt && i === secondAtt) { st.roles[i] = 'secondaryPursuer'; continue; }
      if (defWinning && x < 64 && !attHighAssigned) { st.roles[i] = 'backcheck'; attHighAssigned = true; continue; }
      if (!attHighAssigned && (cp.ids[i] === 'LD' || cp.ids[i] === 'RD' || x < 58)) {
        st.roles[i] = 'highCoverage'; attHighAssigned = true; continue;
      }
      if (!attNetFrontAssigned && attCount >= 3 && ctx !== 'blueLine') {
        st.roles[i] = 'netFront'; attNetFrontAssigned = true; continue;
      }
      if (!attWeakAssigned && y * st.interceptY <= 0) {
        st.roles[i] = 'weakSide'; attWeakAssigned = true; continue;
      }
      st.roles[i] = 'support';
    } else {
      if (i === bestDef) { st.roles[i] = 'primaryPursuer'; continue; }
      if (allowSecondDef && i === secondDef) { st.roles[i] = 'secondaryPursuer'; continue; }
      if (!defNetFrontAssigned) { st.roles[i] = 'netFront'; defNetFrontAssigned = true; continue; }
      if (!defSlotAssigned && defCount >= 3) { st.roles[i] = 'slotCoverage'; defSlotAssigned = true; continue; }
      if (!defWeakAssigned) { st.roles[i] = 'weakSide'; defWeakAssigned = true; continue; }
      st.roles[i] = 'highCoverage';
    }
  }
}

/** Compute distinct tactical destination for each skater based on role, context, and puck trajectory. */
function computeTargets(cp: CompiledPlay, pos: Float64Array, st: LoosePuckState): void {
  const ix = st.interceptX, iy = st.interceptY;
  const pkSide = iy >= 0 ? 1 : -1;
  const ctx = st.context;

  for (let i = 0; i < cp.n; i++) {
    const role = st.roles[i]!;
    const isDef = cp.teams[i] === 'def';
    let tx = ix, ty = iy;

    if (role === 'primaryPursuer') {
      // Skate to this skater's own board-aware interception point (e.g. where a rimming puck emerges!).
      tx = st.skaterInterceptX[i]! || ix;
      ty = st.skaterInterceptY[i]! || iy;
    } else if (role === 'secondaryPursuer') {
      // Support contest slightly offset toward goal-side (def) or rebound lane (att) so they don't stack on identical coordinates.
      tx = clamp(ix + (isDef ? 2.2 : -1.8), BLUE_X + 4, MAX_X - 1);
      ty = clamp(iy - pkSide * 2.8, -MAX_Y + 2, MAX_Y - 2);
    } else if (isDef && st.postShotState === 'defensiveBreakout') {
      // Defensive breakout: wingers & partner accelerate into breakout lanes toward the blue line!
      if (role === 'weakSide') {
        tx = BLUE_X + 8;
        ty = -pkSide * 24;
      } else if (role === 'highCoverage') {
        tx = BLUE_X + 5;
        ty = pkSide * 20;
      } else if (role === 'slotCoverage') {
        tx = BLUE_X + 18;
        ty = 0;
      } else {
        tx = GX - 10;
        ty = -pkSide * 6;
      }
    } else if (!isDef) {
      // Attacking non-pursuers: preserve offensive spacing and passing lanes.
      if (role === 'netFront') {
        tx = ctx === 'behindNet' ? GX - 6.5 : GX - 8.5;
        ty = -pkSide * 3.8;
      } else if (role === 'support') {
        // Open short passing outlet angled into the slot/circle away from boards.
        tx = clamp(ctx === 'behindNet' ? GX - 12 : ix - 8.5, BLUE_X + 10, GX - 8);
        ty = clamp(iy - pkSide * 11.5, -24, 24);
      } else if (role === 'weakSide') {
        tx = clamp(ctx === 'blueLine' ? 62 : 75, BLUE_X + 12, GX - 9);
        ty = -pkSide * 14.5;
      } else if (role === 'highCoverage') {
        // Point man holds the blue line to keep pucks in or guard counterattack.
        tx = ctx === 'blueLine' ? BLUE_X + 12 : BLUE_X + 21;
        ty = pkSide * 11;
      } else {
        // Backcheck toward middle-high defensive lane.
        tx = BLUE_X + 14;
        ty = -pkSide * 6;
      }
    } else {
      // Defending non-pursuers: protect crease, slot, weak-side backdoor, and point lanes.
      if (role === 'netFront') {
        // Stay goal-side protecting the crease (never abandon front of net on behind-net or boards pucks!).
        let markX = GX - 7.5, markY = -pkSide * 3.5;
        for (let a = 0; a < cp.n; a++) {
          if (cp.teams[a] !== 'att' || a === st.primaryAtt) continue;
          const ao = a * 4;
          if (pos[ao]! > GX - 15 && Math.abs(pos[ao + 1]!) < 11) {
            markX = clamp(pos[ao]! + 2.2, GX - 11, GX - 5.5);
            markY = clamp(pos[ao + 1]! * 0.75, -9, 9);
            break;
          }
        }
        tx = markX;
        ty = markY;
      } else if (role === 'slotCoverage') {
        tx = clamp(ctx === 'behindNet' ? GX - 13 : GX - 15.5, BLUE_X + 14, GX - 10);
        ty = clamp(iy * 0.25, -9, 9);
      } else if (role === 'weakSide') {
        tx = clamp(GX - 14, BLUE_X + 16, GX - 9);
        ty = -pkSide * 11.5;
      } else {
        // High coverage: guard opposing point / blue line.
        tx = clamp(BLUE_X + 28, BLUE_X + 14, GX - 22);
        ty = pkSide * 13;
      }
    }

    st.targetX[i] = clamp(tx, BLUE_X + 3, MAX_X - 1);
    st.targetY[i] = clamp(ty, -MAX_Y + 2, MAX_Y - 2);
  }
}

export interface LoosePuckStepOutcome {
  action: 'none' | 'reboundShot' | 'reboundPass' | 'breakoutPass' | 'defenderClear';
  actor: number;
}

/**
 * Advance coordinated loose-puck movement, separation, and stick-reach recovery/clearance by 1 tick.
 * Returns whether an attacker fired a follow-up shot or a defender gained possession & cleared.
 */
export function stepLoosePuck(
  cfg: SimConfig,
  cp: CompiledPlay,
  pos: Float64Array,
  pk: Puck,
  goalieY: number,
  goalieDown: boolean,
  st: LoosePuckState,
  t: number,
  pendingTick: number,
  blockedByDefender: boolean,
): LoosePuckStepOutcome {
  const P = cfg.play;
  if (st.passTarget >= 0 && t > st.passUntil) {
    st.passTarget = -1;
    st.possession = 'loose';
  }
  updateRoles(cfg, cp, pos, pk, st, t, blockedByDefender);
  if (st.passTarget >= 0 && st.passTarget < cp.n) {
    // Keep the intended pass receiver actively skating into the incoming pass.
    if (cp.teams[st.passTarget] === 'att') {
      st.primaryAtt = st.passTarget;
      st.roles[st.passTarget] = 'primaryPursuer';
    } else {
      st.primaryDef = st.passTarget;
      st.roles[st.passTarget] = 'primaryPursuer';
    }
  }
  computeTargets(cp, pos, st);

  const n = cp.n;
  const maxAccel = 26.0;
  const slowR = 4.2;

  // 1. Steer every skater smoothly toward their assigned tactical target with teammate/opponent separation.
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const x = pos[o]!, y = pos[o + 1]!;
    const role = st.roles[i]!;
    const isDef = cp.teams[i] === 'def';
    const isPursuer = role === 'primaryPursuer' || role === 'secondaryPursuer';
    const speedCap = isPursuer
      ? (isDef ? P.rebounderSpeed * 0.88 : P.rebounderSpeed)
      : (isDef ? 12.8 : 13.6);

    const toX = st.targetX[i]! - x, toY = st.targetY[i]! - y;
    const toD = Math.sqrt(toX * toX + toY * toY);
    let desVx = 0, desVy = 0;
    if (toD > 0.25) {
      const spd = toD < slowR ? speedCap * (toD / slowR) : speedCap;
      desVx = (toX / toD) * spd;
      desVy = (toY / toD) * spd;
    }

    // Spatial separation force (prevent teammates & opponents from clustering onto the same point).
    let sepX = 0, sepY = 0;
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const jo = j * 4;
      const dx = x - pos[jo]!, dy = y - pos[jo + 1]!;
      const d = Math.sqrt(dx * dx + dy * dy);
      const minSep = cp.teams[i] === cp.teams[j] ? 4.8 : 3.4;
      if (d < minSep && d > 0.05) {
        const push = ((minSep - d) / minSep) * (cp.teams[i] === cp.teams[j] ? 10.5 : 7.5);
        sepX += (dx / d) * push;
        sepY += (dy / d) * push;
      }
    }

    // Keep skaters out of the goal cage and crease.
    const ndx = x - (GX + 1.8), ndy = y;
    const nd = Math.sqrt(ndx * ndx + ndy * ndy);
    if (nd < 4.8 && nd > 0.05) {
      const push = ((4.8 - nd) / 4.8) * 18.0;
      sepX += (ndx / nd) * push;
      sepY += (ndy / nd) * push;
    }
    const cdx = x - (GX - 2.0), cdy = y;
    const cd = Math.sqrt(cdx * cdx + cdy * cdy);
    if (cd < 5.4 && cd > 0.05 && x < GX + 0.8) {
      const push = ((5.4 - cd) / 5.4) * 14.0;
      sepX += (cdx / cd) * push;
      sepY += (cdy / cd) * push;
    }

    desVx += sepX;
    desVy += sepY;
    const desSpd = Math.sqrt(desVx * desVx + desVy * desVy);
    if (desSpd > speedCap) {
      desVx *= speedCap / desSpd;
      desVy *= speedCap / desSpd;
    }

    let ax = (desVx - st.vx[i]!) * 4.2;
    let ay = (desVy - st.vy[i]!) * 4.2;
    const aMag = Math.sqrt(ax * ax + ay * ay);
    if (aMag > maxAccel) { ax *= maxAccel / aMag; ay *= maxAccel / aMag; }
    st.vx[i] = st.vx[i]! + ax * DT;
    st.vy[i] = st.vy[i]! + ay * DT;
    const vMag = Math.sqrt(st.vx[i]! * st.vx[i]! + st.vy[i]! * st.vy[i]!);
    if (vMag > speedCap) { st.vx[i] = (st.vx[i]! * speedCap) / vMag; st.vy[i] = (st.vy[i]! * speedCap) / vMag; }

    let nx = clamp(x + st.vx[i]! * DT, BLUE_X + 2, MAX_X);
    let ny = clamp(y + st.vy[i]! * DT, -MAX_Y, MAX_Y);
    if (clampPointToRink(nx, ny, SKATER_WALL_MARGIN, wallTmp)) {
      nx = wallTmp[0]!;
      ny = wallTmp[1]!;
      const vn = st.vx[i]! * wallTmp[2]! + st.vy[i]! * wallTmp[3]!;
      if (vn < 0) { st.vx[i] = st.vx[i]! - vn * wallTmp[2]!; st.vy[i] = st.vy[i]! - vn * wallTmp[3]!; }
    }
    pos[o] = nx;
    pos[o + 1] = ny;

    // Smooth facing toward puck.
    const fx = pk.x - nx, fy = pk.y - ny;
    const fl = Math.sqrt(fx * fx + fy * fy);
    if (fl > 0.4) {
      const tc = fx / fl, ts = fy / fl;
      const blend = 6.0 * DT;
      const nc = pos[o + 2]! + (tc - pos[o + 2]!) * blend;
      const ns = pos[o + 3]! + (ts - pos[o + 3]!) * blend;
      const nl = Math.sqrt(nc * nc + ns * ns) || 1;
      pos[o + 2] = nc / nl;
      pos[o + 3] = ns / nl;
    }
  }

  // 2. Hard body separation so skaters never skate through one another.
  const minBody = 2.2;
  for (let i = 0; i < n; i++) {
    const io = i * 4;
    for (let j = i + 1; j < n; j++) {
      const jo = j * 4;
      const dx = pos[io]! - pos[jo]!, dy = pos[io + 1]! - pos[jo + 1]!;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < minBody && d > 1e-4) {
        const half = (minBody - d) * 0.5;
        const ux = dx / d, uy = dy / d;
        pos[io] = clamp(pos[io]! + ux * half, BLUE_X + 2, MAX_X);
        pos[io + 1] = clamp(pos[io + 1]! + uy * half, -MAX_Y, MAX_Y);
        if (clampPointToRink(pos[io]!, pos[io + 1]!, SKATER_WALL_MARGIN, wallTmp)) { pos[io] = wallTmp[0]!; pos[io + 1] = wallTmp[1]!; }
        pos[jo] = clamp(pos[jo]! - ux * half, BLUE_X + 2, MAX_X);
        pos[jo + 1] = clamp(pos[jo + 1]! - uy * half, -MAX_Y, MAX_Y);
        if (clampPointToRink(pos[jo]!, pos[jo + 1]!, SKATER_WALL_MARGIN, wallTmp)) { pos[jo] = wallTmp[0]!; pos[jo + 1] = wallTmp[1]!; }
      }
    }
  }

  // 3. Track airborne pop-ups & vertical settling so skaters never snipe mid-air/bouncing deflections.
  const absVz = pk.vz < 0 ? -pk.vz : pk.vz;
  const settledOnIce = pk.z <= 0.32 && absVz <= 2.2;
  if (settledOnIce) {
    st.settledTicks++;
  } else {
    st.settledTicks = 0;
    if (pk.z > st.airbornePeakZ) st.airbornePeakZ = pk.z;
  }

  // 4. Stick-reach puck recovery: attacking pursuers fire follow-up shots once settled; defending pursuers clear.
  const speed = Math.sqrt(pk.vx * pk.vx + pk.vy * pk.vy + pk.vz * pk.vz);
  if (pk.z >= 0.6 || speed >= P.reboundMaxPuckMph * MPH_TO_FPS) return { action: 'none', actor: -1 };
  const cdTicks = Math.round(P.reboundCooldownSeconds * TICK_HZ);

  // Attackers must wait for airborne deflections/bounces to land and settle before firing a clean shot.
  const requiredSettle = st.airbornePeakZ > 2.0 ? 64 : st.airbornePeakZ > 0.75 ? 36 : 8;
  const canShootSettled = settledOnIce && st.settledTicks >= requiredSettle;

  // Attackers (primary / secondary pursuers first) evaluate shoot vs. pass on settled loose pucks.
  const hasRebounders = cp.rebound.some(Boolean);
  if (hasRebounders && canShootSettled) {
    for (let i = 0; i < n; i++) {
      if (cp.teams[i] !== 'att' || t < st.cooldown[i]!) continue;
      const role = st.roles[i]!;
      const reach = role === 'primaryPursuer' || role === 'secondaryPursuer' ? P.reach : P.reach * 0.72;
      const o = i * 4;
      if (dist(pk.x, pk.y, pos[o]!, pos[o + 1]!) < reach) {
        const goodSpot = isGoodShootingSpot(pk.x, pk.y, cp, pos);
        if (!goodSpot) {
          const target = pickPassTarget(i, pk.x, pk.y, cp, pos);
          if (target >= 0) {
            const to = target * 4;
            const dPass = dist(pk.x, pk.y, pos[to]!, pos[to + 1]!);
            const passFps = clamp(24 + dPass * 0.55, 32, 46) * MPH_TO_FPS;
            const leadS = Math.min(0.4, dPass / passFps);
            let tx = pos[to]! + st.vx[target]! * leadS;
            let ty = pos[to + 1]! + st.vy[target]! * leadS;
            if (clampPointToRink(tx, ty, SKATER_WALL_MARGIN, wallTmp)) { tx = wallTmp[0]!; ty = wallTmp[1]!; }
            const pdx = tx - pk.x, pdy = ty - pk.y;
            const plen = Math.sqrt(pdx * pdx + pdy * pdy) || 1;
            pk.z = PUCK_REST_Z;
            pk.onIce = true;
            launchPuck(pk, (pdx / plen) * passFps, (pdy / plen) * passFps, 0);
            st.cooldown[i] = t + Math.round(0.65 * TICK_HZ);
            st.passTarget = target;
            st.passUntil = t + Math.round(0.95 * TICK_HZ);
            st.possession = 'offense';
            st.postShotState = 'offensiveRecovery';
            st.primaryAtt = target;
            st.commitUntil = t + Math.round(0.45 * TICK_HZ);
            st.airbornePeakZ = 0;
            st.settledTicks = 10; // flat ice pass is immediately playable for a one-timer on arrival
            return { action: 'reboundPass', actor: i };
          }
          // Behind the goal line with no open teammate: cycle out toward the half-wall/slot rather than shooting into the back of the net.
          if (pk.x >= GX - 1.2) {
            const outX = GX - 10, outY = pk.y >= 0 ? 14 : -14;
            const pdx = outX - pk.x, pdy = outY - pk.y;
            const plen = Math.sqrt(pdx * pdx + pdy * pdy) || 1;
            const cycFps = 28 * MPH_TO_FPS;
            pk.z = PUCK_REST_Z;
            pk.onIce = true;
            launchPuck(pk, (pdx / plen) * cycFps, (pdy / plen) * cycFps, 0);
            st.cooldown[i] = t + Math.round(0.65 * TICK_HZ);
            st.possession = 'offense';
            st.postShotState = 'offensiveRecovery';
            st.airbornePeakZ = 0;
            st.settledTicks = 10;
            return { action: 'reboundPass', actor: i };
          }
        }

        // Good crease/slot rebound (or fallback hurried low-percentage shot when no pass option exists).
        const hurried = st.airbornePeakZ > 1.5 || !goodSpot;
        const cornerInset = !goodSpot ? 1.35 : hurried ? 1.15 : 0.42;
        const ty = goalieY > 0 ? -(NET.halfWidth - cornerInset) : NET.halfWidth - cornerInset;
        const tz = !goodSpot ? 0.42 : hurried ? (goalieDown ? 1.25 : 0.45) : (goalieDown ? 1.85 : 0.35);
        const speedMul = !goodSpot ? 0.78 : hurried ? 0.82 : 1.0;
        const shotSpeed = P.reboundShotMph * speedMul * MPH_TO_FPS;
        redirectVelocity(cfg, pk.x, pk.y, PUCK_REST_Z, shotSpeed, ty, tz, velTmp);
        pk.z = PUCK_REST_Z;
        launchPuck(pk, velTmp[0]!, velTmp[1]!, velTmp[2]!);
        st.cooldown[i] = t + cdTicks;
        st.passTarget = -1;
        st.possession = 'loose';
        st.airbornePeakZ = 0;
        st.settledTicks = 0;
        return { action: 'reboundShot', actor: i };
      }
    }
  }

  // Defenders: evaluate crease pressure vs. controlled breakout outlet pass or hard clear.
  const minClearDelay = pendingTick >= 0 ? 30 : 0;
  if (pk.z <= 0.52 && absVz <= 6.0 && (pendingTick < 0 || t - pendingTick > minClearDelay)) {
    for (let i = 0; i < n; i++) {
      if (cp.teams[i] !== 'def' || t < st.cooldown[i]!) continue;
      const role = st.roles[i]!;
      const reach = role === 'primaryPursuer' || role === 'secondaryPursuer' ? P.reach * 0.94 : P.reach * 0.68;
      const o = i * 4;
      if (dist(pk.x, pk.y, pos[o]!, pos[o + 1]!) < reach) {
        // Check nearest forechecking attacker distance to decide controlled breakout pass vs. immediate crease clear.
        let nearestAtt = 99;
        for (let a = 0; a < n; a++) {
          if (cp.teams[a] !== 'att') continue;
          const da = dist(pk.x, pk.y, pos[a * 4]!, pos[a * 4 + 1]!);
          if (da < nearestAtt) nearestAtt = da;
        }
        const outsideCrease = pk.x <= GX - 10 || Math.abs(pk.y) >= 11;
        if (outsideCrease && nearestAtt >= 5.5) {
          const outlet = pickBreakoutOutlet(i, pk.x, pk.y, cp, pos);
          if (outlet >= 0) {
            const to = outlet * 4;
            const dPass = dist(pk.x, pk.y, pos[to]!, pos[to + 1]!);
            const passFps = clamp(28 + dPass * 0.5, 36, 52) * MPH_TO_FPS;
            const pdx = pos[to]! - 4 - pk.x, pdy = pos[to + 1]! - pk.y;
            const plen = Math.sqrt(pdx * pdx + pdy * pdy) || 1;
            pk.z = PUCK_REST_Z;
            pk.onIce = true;
            launchPuck(pk, (pdx / plen) * passFps, (pdy / plen) * passFps, 0);
            st.cooldown[i] = t + Math.round(0.65 * TICK_HZ);
            st.passTarget = outlet;
            st.passUntil = t + Math.round(0.95 * TICK_HZ);
            st.possession = 'defense';
            st.postShotState = 'defensiveBreakout';
            st.airbornePeakZ = 0;
            st.settledTicks = 0;
            return { action: 'breakoutPass', actor: i };
          }
        }
        const side = pk.y >= 0 ? 1 : -1;
        launchPuck(pk, -38, side * 36, 3.5);
        st.possession = 'defense';
        st.postShotState = 'defensiveBreakout';
        st.airbornePeakZ = 0;
        st.settledTicks = 0;
        return { action: 'defenderClear', actor: i };
      }
    }
  }

  return { action: 'none', actor: -1 };
}
