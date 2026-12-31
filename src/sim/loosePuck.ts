// Coordinated team-level tactical loose-puck AI.
// Eliminates the "beehive" swarm effect by assigning distinct team roles (primary/secondary pursuer,
// support, net-front, slot coverage, weak-side, high coverage, backcheck) with ETA + momentum +
// danger-exposure scoring, predicted puck interception points, commitment hysteresis, and separation.
// Pure, deterministic 240 Hz simulation with zero per-tick allocations.
import { DT, MPH_TO_FPS, NET, RINK, TICK_HZ, type SimConfig } from './config';
import { clamp } from './math';
import { clampPointOutsideCrease, clampPointOutsideGoal, clampPointToRink, puckInCrease, SKATER_GOAL_MARGIN, SKATER_WALL_MARGIN } from './rinkBounds';
import { blendSkaterFacing, stepSkaterVelocity } from './skaterMove';
import { createPuckPrediction, findBestIntercept, updatePuckPrediction, type PuckPrediction } from './puckPredict';
import {
  classifyReboundPass,
  computePassReleaseVelocity,
  evaluateReceptionQuality,
  REBOUND_PASS_CFG,
  recordErrorRecovery,
  recordReboundPassOutcome,
  type ReboundPassKind,
  type ReboundPassOutcome,
} from './reboundPass';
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

export type PuckControlState =
  | 'loose'
  | 'contested'
  | 'corral'
  | 'controlled'
  | 'passFlight';

export interface LoosePuckState {
  n: number;
  context: LooseContext;
  /** Rich post-shot gameplay state driven by physics, board-aware prediction, and possession. */
  postShotState: PostShotState;
  /** Current post-shot possession phase. */
  possession: 'loose' | 'offense' | 'defense';
  /** Granular puck control state distinguishing loose, contested, corralling, controlled, and in-flight passes. */
  controlState: PuckControlState;
  /** Skater currently corralling or controlling the puck (-1 if loose or in pass flight). */
  carrier: number;
  /** Tick when puck corralling/collection finishes and carrier can pass or shoot. */
  corralUntil: number;
  /** Tick until which a controlled carrier may skate/carry into open ice before forcing a pass/reset. */
  carryUntil: number;
  /** Teammate index the carrier is currently orienting to pass to (-1 if none). */
  prepPassTarget: number;
  /** Tick when body/stick orientation completes and the pass releases. */
  prepPassUntil: number;
  /** Skater who released the active pass (-1 if none). */
  passFrom: number;
  /** Tick when the active pass was released. */
  passStartTick: number;
  /** Count of passes intercepted or deflected by defenders during rebound sequences. */
  passesDisrupted: number;
  /** True while an offensive possession recovered outside the crease remains in its post-rebound passing sequence. */
  postReboundActive: boolean;
  /** Tick when post-rebound state settles into ordinary established-zone possession. */
  postReboundEndTick: number;
  /** Deterministic per-play LCG state for pass execution & reception physics (zero Math.random). */
  rngBox: Uint32Array;
  /** True when the active passFlight is a qualifying post-rebound offensive pass. */
  passQualifying: boolean;
  passKind: ReboundPassKind;
  passDist: number;
  passPressure: number;
  /** Closest distance reached between the sliding pass and its intended receiver (detects slipped passes). */
  passClosestDist: number;
  /** True after a missed/bobbled/deflected pass until either team establishes recovery. */
  awaitingErrorRecovery: boolean;
  lastPassOutcome: ReboundPassOutcome | null;
  /** Per-skater NHL human reaction-latency deadline after sudden rebounds/deflections/board bounces. */
  reactUntil: Int32Array;
  /** Per-skater shot/pass follow-through animation deadline (ticks). */
  animUntil: Int32Array;
  /** Previous puck horizontal velocity to detect sudden direction/speed spikes. */
  lastPkVx: number;
  lastPkVy: number;
  hasLastPkVel: boolean;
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
const MIN_X = -RINK.halfLength + SKATER_WALL_MARGIN;
const MAX_X = RINK.halfLength - 2.5;
const MAX_Y = RINK.halfWidth - 2.5;
const wallTmp = new Float64Array(4);
const beforeTmp = new Float64Array(64); // every skater's place before this tick's move
const velStepTmp = new Float64Array(2);
const faceStepTmp = new Float64Array(2);
const COMMIT_TICKS = Math.round(0.22 * TICK_HZ); // 0.22 s commitment window
const HYSTERESIS_BONUS = 1.9; // new pursuer must be meaningfully better to steal role
const velTmp = new Float64Array(3);
const passVelTmp = new Float64Array(2);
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

/** Result of contextual passing evaluation for an offensive puck carrier. */
interface PassEval {
  target: number;
  score: number;
  laneClear: number;
  dist: number;
  crossIce: boolean;
}
const passEvalTmp: PassEval = { target: -1, score: 0, laneClear: 0, dist: 0, crossIce: false };

/**
 * Score all attacking passing options by receiver openness, passing-lane obstruction,
 * scoring potential (slot/backdoor/point reset), receiver momentum, turnover risk, and carrier pressure.
 */
function evaluatePassOptions(
  passer: number,
  px: number,
  py: number,
  nearestDefToCarrier: number,
  cp: CompiledPlay,
  pos: Float64Array,
  st: LoosePuckState,
  out: PassEval,
): void {
  const pdx = GX - px, pdy = -py;
  const pdNet = Math.sqrt(pdx * pdx + pdy * pdy) || 1;
  const passerCos = pdx > 0 ? pdx / pdNet : -0.2;

  out.target = -1;
  out.score = 1.5;
  out.laneClear = 0;
  out.dist = 0;
  out.crossIce = false;

  for (let j = 0; j < cp.n; j++) {
    if (j === passer || cp.teams[j] !== 'att') continue;
    const jo = j * 4;
    const tx = pos[jo]!, ty = pos[jo + 1]!;
    const dPass = dist(px, py, tx, ty);
    if (dPass < 5.5 || dPass > 58) continue;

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
    if (laneClear < 2.2) continue; // lane directly blocked by defender stick/body

    const rdx = GX - tx, rdy = -ty;
    const rdNet = Math.sqrt(rdx * rdx + rdy * rdy) || 1;
    const recvCos = rdx > 0 ? rdx / rdNet : -0.2;
    const absTy = ty < 0 ? -ty : ty;
    const crossIce = ty * py < -12;

    // Receiver momentum toward the net/open ice increases pass value.
    const rvDotNet = (st.vx[j]! * (rdx / rdNet) + st.vy[j]! * (rdy / rdNet));
    const momBonus = clamp(rvDotNet / 25, -0.5, 1.0) * 3.0;

    // Turnover risk penalty when defender is close to the seam or tight on the receiver.
    const riskPenalty = (laneClear < 4.0 ? (4.0 - laneClear) * 2.8 : 0)
      + (nearestDef < 4.5 ? (4.5 - nearestDef) * 2.2 : 0)
      + (crossIce && laneClear < 5.5 ? 3.0 : 0);

    let score = (recvCos - passerCos) * 16 + momBonus - riskPenalty;
    // Strong bonus for open slot / backdoor one-timer teammates.
    if (rdx > 4 && rdx < 28 && absTy < 16) {
      score += 10.5;
      if (crossIce) score += 4.5; // cross-ice / weak-side one-timer
    } else if (rdx >= 26 && rdx < 58 && absTy < 28) {
      // Point / high-slot reset outlet: preferred when carrier is pressured or low slot is clogged.
      score += nearestDefToCarrier < 7.0 ? 8.5 : 5.0;
    }
    score += Math.min(10, nearestDef) * 0.95 + Math.min(8, laneClear) * 0.85;
    if (score > out.score) {
      out.score = score;
      out.target = j;
      out.laneClear = laneClear;
      out.dist = dPass;
      out.crossIce = crossIce;
    }
  }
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
    controlState: 'loose',
    carrier: -1,
    corralUntil: -1,
    carryUntil: -1,
    prepPassTarget: -1,
    prepPassUntil: -1,
    passFrom: -1,
    passStartTick: -1,
    passesDisrupted: 0,
    postReboundActive: false,
    postReboundEndTick: -1,
    rngBox: new Uint32Array([((cp.releaseTick + 1) * 2654435761 ^ (n * 97)) >>> 0]),
    passQualifying: false,
    passKind: 'short',
    passDist: 0,
    passPressure: 0,
    passClosestDist: 99,
    awaitingErrorRecovery: false,
    lastPassOutcome: null,
    reactUntil: new Int32Array(n),
    animUntil: new Int32Array(n),
    lastPkVx: 0,
    lastPkVy: 0,
    hasLastPkVel: false,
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
  t: number,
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

  // Penalize skaters currently on stick/shot cooldown so a ready teammate jumps on the puck immediately.
  const cdPen = t < st.cooldown[i]! && st.eta[i]! < 1.2 ? 0.55 : 0;
  // Hysteresis bonus to keep existing primary pursuer stable unless clearly beaten.
  const hyst = i === currentPrimary ? HYSTERESIS_BONUS * 0.14 : 0;
  return eta - alignBonus + dangerPenalty + cdPen - hyst;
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

  const primaryCooling = (st.primaryAtt >= 0 && t < st.cooldown[st.primaryAtt]!)
    || (st.primaryDef >= 0 && t < st.cooldown[st.primaryDef]!);
  const urgentReeval = ctx !== st.lastContext || st.primaryAtt < 0 || st.primaryDef < 0 || primaryCooling || t >= st.commitUntil;
  if (!urgentReeval) {
    // Keep BOTH primary pursuers' predicted intercepts fresh without flipping roles inside the commitment window.
    if (st.primaryAtt >= 0) {
      const o = st.primaryAtt * 4;
      findBestIntercept(st.pred, pos[o]!, pos[o + 1]!, st.vx[st.primaryAtt]!, st.vy[st.primaryAtt]!, cfg.play.rebounderSpeed, interceptTmp);
      st.skaterInterceptX[st.primaryAtt] = clamp(interceptTmp[0]!, BLUE_X + 1, MAX_X);
      st.skaterInterceptY[st.primaryAtt] = clamp(interceptTmp[1]!, -MAX_Y, MAX_Y);
      st.eta[st.primaryAtt] = interceptTmp[2]!;
      st.interceptX = st.skaterInterceptX[st.primaryAtt]!;
      st.interceptY = st.skaterInterceptY[st.primaryAtt]!;
    }
    if (st.primaryDef >= 0) {
      const o = st.primaryDef * 4;
      findBestIntercept(st.pred, pos[o]!, pos[o + 1]!, st.vx[st.primaryDef]!, st.vy[st.primaryDef]!, cfg.play.rebounderSpeed * 0.94, interceptTmp);
      st.skaterInterceptX[st.primaryDef] = clamp(interceptTmp[0]!, BLUE_X + 1, MAX_X);
      st.skaterInterceptY[st.primaryDef] = clamp(interceptTmp[1]!, -MAX_Y, MAX_Y);
      st.eta[st.primaryDef] = interceptTmp[2]!;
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
    const spd = isDef ? cfg.play.rebounderSpeed * 0.92 : cfg.play.rebounderSpeed;
    const cost = pursuitCost(i, cp, pos, st, t, isDef, isDef ? prevDef : prevAtt, spd);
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

  // Allow a secondary pursuer when context justifies it (crease scramble, tight corner/boards/blocked battle).
  const allowSecondAtt = secondAtt >= 0 && (
    ctx === 'creaseRebound'
    || (ctx === 'blocked' && secondAttCost < 0.90)
    || (ctx === 'boards' && secondAttCost < 0.85)
    || (ctx === 'behindNet' && secondAttCost < 0.75)
  );
  const allowSecondDef = secondDef >= 0 && (
    ctx === 'creaseRebound'
    || (ctx === 'blocked' && secondDefCost < 0.90)
    || (ctx === 'boards' && secondDefCost < 0.75)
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

    if (i === st.carrier && !isDef && (st.controlState === 'controlled' || st.controlState === 'corral')) {
      // Controlled offensive carrier walks off the boards/corner into open shooting ice (circle/slot), avoiding defenders.
      const cx = pos[i * 4]!, cy = pos[i * 4 + 1]!;
      const cSide = cy >= 0 ? 1 : -1;
      tx = cx > GX - 4 ? GX - 10 : clamp(cx + (cx < 66 ? 10 : 3), BLUE_X + 14, GX - 10);
      ty = Math.abs(cy) > 16 ? cSide * 11 : cSide * 8;
      // Steer away from nearby defenders to protect the puck.
      for (let d = 0; d < cp.n; d++) {
        if (cp.teams[d] !== 'def') continue;
        const dx = cx - pos[d * 4]!, dy = cy - pos[d * 4 + 1]!;
        const dd = Math.sqrt(dx * dx + dy * dy);
        if (dd < 9 && dd > 0.1) {
          const w = (9 - dd) / 9;
          tx += (dx / dd) * w * 5.5;
          ty += (dy / dd) * w * 5.5;
        }
      }
    } else if (role === 'primaryPursuer') {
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
 * Keep skaters from overlapping after a tick's move. `before` holds everyone's place before it. A pair that drifted together
 * while the shot was in flight eases apart from the gap it had, so nobody jumps sideways in one tick.
 */
export function separateSkaters(cfg: SimConfig, pos: Float64Array, before: Float64Array, n: number): void {
  const ease = cfg.skating.bodySepRate * DT;
  for (let i = 0; i < n; i++) {
    const io = i * 4;
    for (let j = i + 1; j < n; j++) {
      const jo = j * 4;
      const dx = pos[io]! - pos[jo]!, dy = pos[io + 1]! - pos[jo + 1]!;
      const d = Math.sqrt(dx * dx + dy * dy);
      const minBody = Math.min(cfg.skating.minBodySep, dist(before[io]!, before[io + 1]!, before[jo]!, before[jo + 1]!) + ease);
      if (d < minBody && d > 1e-4) {
        const half = (minBody - d) * 0.5;
        const ux = dx / d, uy = dy / d;
        // Bumping never sends anyone further into the crease.
        const ix = pos[io]!, iy = pos[io + 1]!, jx = pos[jo]!, jy = pos[jo + 1]!;
        pos[io] = clamp(pos[io]! + ux * half, MIN_X, MAX_X);
        pos[io + 1] = clamp(pos[io + 1]! + uy * half, -MAX_Y, MAX_Y);
        if (clampPointToRink(pos[io]!, pos[io + 1]!, SKATER_WALL_MARGIN, wallTmp)) { pos[io] = wallTmp[0]!; pos[io + 1] = wallTmp[1]!; }
        if (clampPointOutsideCrease(pos[io]!, pos[io + 1]!, ix, iy, cfg.skating.creaseRoomFt, 0, wallTmp)) { pos[io] = wallTmp[0]!; pos[io + 1] = wallTmp[1]!; }
        if (clampPointOutsideGoal(pos[io]!, pos[io + 1]!, SKATER_GOAL_MARGIN, wallTmp)) { pos[io] = wallTmp[0]!; pos[io + 1] = wallTmp[1]!; }
        pos[jo] = clamp(pos[jo]! - ux * half, MIN_X, MAX_X);
        pos[jo + 1] = clamp(pos[jo + 1]! - uy * half, -MAX_Y, MAX_Y);
        if (clampPointToRink(pos[jo]!, pos[jo + 1]!, SKATER_WALL_MARGIN, wallTmp)) { pos[jo] = wallTmp[0]!; pos[jo + 1] = wallTmp[1]!; }
        if (clampPointOutsideCrease(pos[jo]!, pos[jo + 1]!, jx, jy, cfg.skating.creaseRoomFt, 0, wallTmp)) { pos[jo] = wallTmp[0]!; pos[jo + 1] = wallTmp[1]!; }
        if (clampPointOutsideGoal(pos[jo]!, pos[jo + 1]!, SKATER_GOAL_MARGIN, wallTmp)) { pos[jo] = wallTmp[0]!; pos[jo + 1] = wallTmp[1]!; }
      }
    }
  }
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
  difficulty: keyof SimConfig['difficulty'] = 'college',
): LoosePuckStepOutcome {
  const P = cfg.play;
  const diffCfg = cfg.difficulty[difficulty];
  // Expire post-rebound state if settled duration elapses or puck leaves offensive zone.
  if (st.postReboundActive && (pk.x < BLUE_X || (st.postReboundEndTick > 0 && t >= st.postReboundEndTick))) {
    st.postReboundActive = false;
  }

  // Detect a qualifying pass that slips past the intended receiver without contact (remains live!).
  if (st.controlState === 'passFlight' && st.passTarget >= 0 && st.passTarget < cp.n) {
    const ro = st.passTarget * 4;
    const dRecv = dist(pk.x, pk.y, pos[ro]!, pos[ro + 1]!);
    if (dRecv < st.passClosestDist) st.passClosestDist = dRecv;
    const passedBy = t >= st.passStartTick + 16 && st.passClosestDist < 8.5 && dRecv > st.passClosestDist + 0.85 && dRecv > REBOUND_PASS_CFG.reachStretchFt;
    const expired = t > st.passUntil;
    if (passedBy || expired) {
      if (st.passQualifying) {
        recordReboundPassOutcome('slipped', st.passKind, st.passDist, st.passPressure);
        st.lastPassOutcome = 'slipped';
        st.passQualifying = false;
        st.awaitingErrorRecovery = true;
      }
      st.passTarget = -1;
      st.passFrom = -1;
      st.controlState = 'loose';
      st.possession = 'loose';
    }
  } else if (st.passTarget >= 0 && t > st.passUntil) {
    st.passTarget = -1;
    st.passFrom = -1;
    if (st.controlState === 'passFlight') st.controlState = 'loose';
    st.possession = 'loose';
  }
  updateRoles(cfg, cp, pos, pk, st, t, blockedByDefender);
  if (st.carrier >= 0 && (st.controlState === 'controlled' || st.controlState === 'corral')) {
    if (cp.teams[st.carrier] === 'att') {
      st.primaryAtt = st.carrier;
      st.roles[st.carrier] = 'primaryPursuer';
    }
  } else if (st.passTarget >= 0 && st.passTarget < cp.n) {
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
  const slowR = 4.2;

  // Detect sudden puck direction/velocity changes (rebounds, pad deflections, board bounces, stick blocks)
  // and assign realistic NHL human reaction latency (0.12..0.22 s, faster when close & facing the play).
  if (st.hasLastPkVel) {
    const dvx = pk.vx - st.lastPkVx, dvy = pk.vy - st.lastPkVy;
    if (dvx * dvx + dvy * dvy > 14 * 14) {
      for (let i = 0; i < cp.n; i++) {
        if (i === st.carrier) continue;
        const o = i * 4;
        const dx = pk.x - pos[o]!, dy = pk.y - pos[o + 1]!;
        const d = Math.sqrt(dx * dx + dy * dy) || 1;
        const faceDot = pos[o + 2]! * (dx / d) + pos[o + 3]! * (dy / d); // -1..1
        // Skaters already right on top of a puck they are facing react immediately rather than gliding past it.
        if (d < 5.5 && faceDot > 0.5) continue;
        const reactS = clamp(0.115 + (0.6 - faceDot) * 0.032 + clamp(d / 75, 0, 1) * 0.022, 0.105, 0.165);
        const until = t + Math.round(reactS * TICK_HZ);
        if (until > st.reactUntil[i]!) st.reactUntil[i] = until;
      }
    }
  }
  st.lastPkVx = pk.vx;
  st.lastPkVy = pk.vy;
  st.hasLastPkVel = true;

  beforeTmp.set(pos);
  // 1. Steer every skater along realistic skating arcs toward their assigned tactical target.
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const x = pos[o]!, y = pos[o + 1]!;
    const role = st.roles[i]!;
    const isDef = cp.teams[i] === 'def';
    const isPursuer = role === 'primaryPursuer' || role === 'secondaryPursuer';
    const speedCap = isPursuer
      ? (isDef ? P.rebounderSpeed * 0.92 : P.rebounderSpeed)
      : (isDef ? 22.0 : 24.2);
    const arriveR = isPursuer || i === st.carrier ? 1.2 : slowR;

    const reacting = t < st.reactUntil[i]!;
    const toX = st.targetX[i]! - x, toY = st.targetY[i]! - y;
    const toD = Math.sqrt(toX * toX + toY * toY);
    let desVx = 0, desVy = 0;
    if (reacting) {
      // During brief human perception latency, glide along current momentum rather than snapping instantly.
      desVx = st.vx[i]! * 0.90;
      desVy = st.vy[i]! * 0.90;
    } else if (toD > 0.2) {
      const spd = toD < arriveR ? speedCap * (toD / arriveR) : speedCap;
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

    // Shared edge-work braking, acceleration clamping, and top-speed cap (identical across 5v5 & 3v3 OT).
    stepSkaterVelocity(
      st.vx[i]!, st.vy[i]!, desVx, desVy, speedCap,
      isPursuer, isDef, cfg.skating, velStepTmp,
    );
    st.vx[i] = velStepTmp[0]!;
    st.vy[i] = velStepTmp[1]!;
    const vMag = Math.sqrt(st.vx[i]! * st.vx[i]! + st.vy[i]! * st.vy[i]!);

    let nx = clamp(x + st.vx[i]! * DT, MIN_X, MAX_X);
    let ny = clamp(y + st.vy[i]! * DT, -MAX_Y, MAX_Y);
    if (clampPointToRink(nx, ny, SKATER_WALL_MARGIN, wallTmp)) {
      nx = wallTmp[0]!;
      ny = wallTmp[1]!;
      const vn = st.vx[i]! * wallTmp[2]! + st.vy[i]! * wallTmp[3]!;
      if (vn < 0) { st.vx[i] = st.vx[i]! - vn * wallTmp[2]!; st.vy[i] = st.vy[i]! - vn * wallTmp[3]!; }
    }
    // Only a player going for a puck in the crease may enter it.
    if (!(isPursuer && puckInCrease(pk.x, pk.y)) && clampPointOutsideCrease(nx, ny, x, y, cfg.skating.creaseRoomFt, cfg.skating.creaseLeaveRate * DT, wallTmp)) {
      nx = wallTmp[0]!;
      ny = wallTmp[1]!;
      const vn = st.vx[i]! * wallTmp[2]! + st.vy[i]! * wallTmp[3]!;
      if (vn < 0) { st.vx[i] = st.vx[i]! - vn * wallTmp[2]!; st.vy[i] = st.vy[i]! - vn * wallTmp[3]!; }
    }
    if (clampPointOutsideGoal(nx, ny, SKATER_GOAL_MARGIN, wallTmp)) {
      nx = wallTmp[0]!;
      ny = wallTmp[1]!;
      const vn = st.vx[i]! * wallTmp[2]! + st.vy[i]! * wallTmp[3]!;
      if (vn < 0) { st.vx[i] = st.vx[i]! - vn * wallTmp[2]!; st.vy[i] = st.vy[i]! - vn * wallTmp[3]!; }
    }
    pos[o] = nx;
    pos[o + 1] = ny;

    // Realistic body orientation: orient toward pass target during prep, travel arc when chasing fast, or puck/net.
    let fx = pk.x - nx, fy = pk.y - ny;
    if (i === st.carrier && st.prepPassTarget >= 0) {
      fx = pos[st.prepPassTarget * 4]! - nx;
      fy = pos[st.prepPassTarget * 4 + 1]! - ny;
    } else if (i === st.carrier && (st.controlState === 'controlled' || st.controlState === 'corral')) {
      fx = GX - nx;
      fy = -ny;
    } else if (isPursuer && vMag > 8 && dist(nx, ny, pk.x, pk.y) > 7.0) {
      // Turn forward into the skating arc instead of skating backward toward a distant loose puck.
      fx = st.vx[i]!;
      fy = st.vy[i]!;
    }
    const faceRate = i === st.carrier && st.prepPassTarget >= 0 ? cfg.skating.prepFaceBlend : cfg.skating.faceBlend;
    blendSkaterFacing(pos[o + 2]!, pos[o + 3]!, fx, fy, faceRate, faceStepTmp);
    pos[o + 2] = faceStepTmp[0]!;
    pos[o + 3] = faceStepTmp[1]!;
  }

  // 2. Hard body separation so skaters never skate through one another.
  separateSkaters(cfg, pos, beforeTmp, n);

  // 3. Track airborne pop-ups & vertical settling so skaters never snipe mid-air/bouncing deflections.
  const absVz = pk.vz < 0 ? -pk.vz : pk.vz;
  const settledOnIce = pk.z <= 0.32 && absVz <= 2.2;
  if (settledOnIce) {
    st.settledTicks++;
  } else {
    st.settledTicks = 0;
    if (pk.z > st.airbornePeakZ) st.airbornePeakZ = pk.z;
  }

  // 4. Live pass interception / deflection check while a pass is sliding across the ice.
  if (st.controlState === 'passFlight' && t >= st.passStartTick + 8) {
    const passTeam = st.passFrom >= 0 ? cp.teams[st.passFrom] : 'att';
    for (let i = 0; i < n; i++) {
      if (cp.teams[i] === passTeam || t < st.cooldown[i]!) continue;
      const o = i * 4;
      const d = dist(pk.x, pk.y, pos[o]!, pos[o + 1]!);
      if (d < REBOUND_PASS_CFG.defInterceptReachFt && pk.z <= 0.55) {
        st.passesDisrupted++;
        if (st.passQualifying) {
          recordReboundPassOutcome('deflected', st.passKind, st.passDist, st.passPressure);
          st.lastPassOutcome = 'deflected';
          st.passQualifying = false;
        }
        st.passTarget = -1;
        st.passFrom = -1;
        st.cooldown[i] = t + Math.round(0.45 * TICK_HZ);
        if (cp.teams[i] === 'def' && d < 1.85) {
          // Clean defensive interception & clear! Ends post-rebound offensive state.
          if (st.awaitingErrorRecovery) { recordErrorRecovery('def'); st.awaitingErrorRecovery = false; }
          const side = pk.y >= 0 ? 1 : -1;
          launchPuck(pk, -36, side * 34, 2.5);
          st.controlState = 'loose';
          st.possession = 'defense';
          st.postReboundActive = false;
          st.postShotState = 'defensiveBreakout';
          return { action: 'defenderClear', actor: i };
        }
        // Stick deflection: knocks pass off-line back into a loose puck battle.
        const deflVx = -pk.vx * 0.35 + (pos[o + 2]! * 14);
        const deflVy = -pk.vy * 0.35 + (pos[o + 3]! * 14);
        launchPuck(pk, deflVx, deflVy, 1.2);
        st.controlState = 'loose';
        st.possession = 'loose';
        st.awaitingErrorRecovery = true;
        st.airbornePeakZ = 0;
        st.settledTicks = 0;
        return { action: 'none', actor: i };
      }
    }
  }

  // 5. Active offensive carrier state (corralling -> controlled carry / pass prep / shoot / cycle).
  const cdTicks = Math.round(P.reboundCooldownSeconds * TICK_HZ);
  if (st.carrier >= 0 && (st.controlState === 'corral' || st.controlState === 'controlled')) {
    const cIdx = st.carrier;
    const co = cIdx * 4;
    const cx = pos[co]!, cy = pos[co + 1]!, cfc = pos[co + 2]!, cfs = pos[co + 3]!;
    // Keep puck nestled on the carrier's forehand stick blade pocket (with subtle lateral stickhandling).
    const handSign = cIdx % 2 === 0 ? 1 : -1;
    const stickLat = handSign * 0.65;
    pk.x = clamp(cx + cfc * 1.52 + cfs * stickLat, BLUE_X + 1, MAX_X);
    pk.y = clamp(cy + cfs * 1.52 - cfc * stickLat, -MAX_Y + 0.5, MAX_Y - 0.5);
    pk.z = PUCK_REST_Z;
    pk.vx = st.vx[cIdx]!;
    pk.vy = st.vy[cIdx]!;
    pk.vz = 0;
    pk.onIce = true;

    // Check if a defender strips the carrier cleanly during corral/carry.
    let nearestDef = 99;
    let nearestDefIdx = -1;
    for (let d = 0; d < n; d++) {
      if (cp.teams[d] !== 'def') continue;
      const dd = dist(pk.x, pk.y, pos[d * 4]!, pos[d * 4 + 1]!);
      if (dd < nearestDef) { nearestDef = dd; nearestDefIdx = d; }
    }
    if (nearestDefIdx >= 0 && nearestDef < 2.25 && t >= st.cooldown[nearestDefIdx]!) {
      // Defensive poke/strip turns possession over and clears!
      const side = pk.y >= 0 ? 1 : -1;
      launchPuck(pk, -36, side * 34, 2.5);
      st.carrier = -1;
      st.prepPassTarget = -1;
      st.controlState = 'loose';
      st.possession = 'defense';
      st.postReboundActive = false;
      st.postShotState = 'defensiveBreakout';
      st.cooldown[cIdx] = t + Math.round(0.6 * TICK_HZ);
      return { action: 'defenderClear', actor: nearestDefIdx };
    }

    if (t < st.corralUntil) return { action: 'none', actor: -1 };
    st.controlState = 'controlled';

    // Release a prepared pass once body/stick orientation finishes.
    if (st.prepPassTarget >= 0) {
      if (t < st.prepPassUntil) return { action: 'none', actor: -1 };
      const target = st.prepPassTarget;
      st.prepPassTarget = -1;
      const to = target * 4;
      const rx = pos[to]!, ry = pos[to + 1]!;
      const dPass = dist(pk.x, pk.y, rx, ry);
      const passFps = clamp(28 + dPass * 0.58, 36, 52) * MPH_TO_FPS;
      const pdx0 = rx - pk.x, pdy0 = ry - pk.y;
      const plen0 = Math.sqrt(pdx0 * pdx0 + pdy0 * pdy0) || 1;
      const faceDot = cfc * (pdx0 / plen0) + cfs * (pdy0 / plen0);
      const crossIce = pk.y * ry < -12;
      if (st.postReboundActive) {
        computePassReleaseVelocity(
          pk.x, pk.y, rx, ry, st.vx[target]!, st.vy[target]!, passFps,
          nearestDef, faceDot, crossIce, st.rngBox, passVelTmp,
        );
        launchPuck(pk, passVelTmp[0]!, passVelTmp[1]!, 0);
        st.animUntil[cIdx] = t + Math.round(cfg.skating.shotAnimSeconds * TICK_HZ);
        st.passQualifying = true;
        st.passKind = classifyReboundPass(pk.x, pk.y, rx, ry);
        st.passDist = dPass;
        st.passPressure = clamp((8.0 - nearestDef) / 6.0, 0, 1);
        st.passClosestDist = dPass;
      } else {
        const leadS = Math.min(0.45, (dPass / passFps) * 0.85);
        let tx = rx + st.vx[target]! * leadS;
        let ty = ry + st.vy[target]! * leadS;
        if (clampPointToRink(tx, ty, SKATER_WALL_MARGIN, wallTmp)) { tx = wallTmp[0]!; ty = wallTmp[1]!; }
        const pdx = tx - pk.x, pdy = ty - pk.y;
        const plen = Math.sqrt(pdx * pdx + pdy * pdy) || 1;
        launchPuck(pk, (pdx / plen) * passFps, (pdy / plen) * passFps, 0);
        st.animUntil[cIdx] = t + Math.round(cfg.skating.shotAnimSeconds * TICK_HZ);
        st.passQualifying = false;
      }
      st.carrier = -1;
      st.controlState = 'passFlight';
      st.passFrom = cIdx;
      st.passStartTick = t;
      st.passTarget = target;
      st.passUntil = t + Math.round(0.95 * TICK_HZ);
      st.cooldown[cIdx] = t + Math.round(0.65 * TICK_HZ);
      st.possession = 'offense';
      st.postShotState = 'offensiveRecovery';
      st.primaryAtt = target;
      st.commitUntil = t + Math.round(0.45 * TICK_HZ);
      st.airbornePeakZ = 0;
      st.settledTicks = 10;
      return { action: 'reboundPass', actor: cIdx };
    }

    // Evaluate contextual carrier options: shoot vs. pass vs. carry vs. cycle/reset.
    const goodSpot = isGoodShootingSpot(pk.x, pk.y, cp, pos);
    if (goodSpot) {
      const hurried = st.airbornePeakZ > 1.5;
      const cornerInset = hurried ? 1.15 : 0.42;
      const ty = goalieY > 0 ? -(NET.halfWidth - cornerInset) : NET.halfWidth - cornerInset;
      const tz = hurried ? (goalieDown ? 1.25 : 0.45) : (goalieDown ? 1.85 : 0.35);
      const shotSpeed = clamp(P.reboundShotMph * diffCfg.speedScale * (hurried ? 0.84 : 1.0), 30, 88) * MPH_TO_FPS;
      redirectVelocity(cfg, pk.x, pk.y, PUCK_REST_Z, shotSpeed, ty, tz, velTmp);
      launchPuck(pk, velTmp[0]!, velTmp[1]!, velTmp[2]!);
      st.animUntil[cIdx] = t + Math.round(cfg.skating.shotAnimSeconds * TICK_HZ);
      st.carrier = -1;
      st.controlState = 'loose';
      st.possession = 'loose';
      st.postReboundActive = false; // new shot starts a fresh rebound evaluation
      st.cooldown[cIdx] = t + cdTicks;
      st.passTarget = -1;
      st.airbornePeakZ = 0;
      st.settledTicks = 0;
      return { action: 'reboundShot', actor: cIdx };
    }

    evaluatePassOptions(cIdx, pk.x, pk.y, nearestDef, cp, pos, st, passEvalTmp);
    const strongPass = passEvalTmp.target >= 0 && (passEvalTmp.score >= 12.0 || (nearestDef < 6.5 && passEvalTmp.score >= 5.5));
    if (strongPass) {
      const to = passEvalTmp.target * 4;
      const pdx = pos[to]! - pk.x, pdy = pos[to + 1]! - pk.y;
      const plen = Math.sqrt(pdx * pdx + pdy * pdy) || 1;
      const faceDot = cfc * (pdx / plen) + cfs * (pdy / plen);
      // Short/aligned passes release quickly; cross-ice or off-angle passes take brief body/stick prep.
      const prepS = (faceDot > 0.65 && passEvalTmp.dist < 22 && !passEvalTmp.crossIce) ? 0.05 : passEvalTmp.crossIce ? 0.18 : 0.11;
      st.prepPassTarget = passEvalTmp.target;
      st.prepPassUntil = t + Math.round(prepS * TICK_HZ);
      return { action: 'none', actor: -1 };
    }

    // If carrier has open ice, skate/carry the puck into a better shooting or passing lane!
    if (nearestDef > 6.0 && t < st.carryUntil) {
      return { action: 'none', actor: -1 };
    }

    // Carry window elapsed or pressured: take best available reset/cycle pass, or chip down low along the wall.
    if (passEvalTmp.target >= 0) {
      st.prepPassTarget = passEvalTmp.target;
      st.prepPassUntil = t + Math.round((passEvalTmp.crossIce ? 0.16 : 0.09) * TICK_HZ);
      return { action: 'none', actor: -1 };
    }

    // No pass available & poor angle (e.g. behind net / pinned on boards): cycle/chip into safer offensive space.
    const outX = pk.x >= GX - 2 ? GX - 10 : clamp(pk.x - 10, BLUE_X + 12, GX - 12);
    const outY = pk.y >= 0 ? 15 : -15;
    const pdx = outX - pk.x, pdy = outY - pk.y;
    const plen = Math.sqrt(pdx * pdx + pdy * pdy) || 1;
    launchPuck(pk, (pdx / plen) * 30 * MPH_TO_FPS, (pdy / plen) * 30 * MPH_TO_FPS, 0);
    st.animUntil[cIdx] = t + Math.round(cfg.skating.shotAnimSeconds * TICK_HZ);
    st.carrier = -1;
    st.controlState = 'loose';
    st.possession = 'offense';
    st.postShotState = 'offensiveRecovery';
    st.cooldown[cIdx] = t + Math.round(0.65 * TICK_HZ);
    st.airbornePeakZ = 0;
    st.settledTicks = 10;
    return { action: 'reboundPass', actor: cIdx };
  }

  // 6. Stick-reach loose-puck acquisition: distinguishes loose, contested, one-touch, and corralled rebounds.
  const speed = Math.sqrt(pk.vx * pk.vx + pk.vy * pk.vy + pk.vz * pk.vz);
  if (pk.z >= 0.6 || speed >= P.reboundMaxPuckMph * MPH_TO_FPS) return { action: 'none', actor: -1 };

  // Attackers must wait for airborne deflections/bounces to land and settle before acquiring clean control.
  const requiredSettle = st.airbornePeakZ > 2.0 ? 64 : st.airbornePeakZ > 0.75 ? 36 : 8;
  const canAcquireSettled = settledOnIce && st.settledTicks >= requiredSettle;

  // Detect contested puck when both an attacker and defender are simultaneously within stick reach.
  let nearAtt = -1, nearAttDist = 99;
  let nearDef = -1, nearDefDist = 99;
  for (let i = 0; i < n; i++) {
    if (t < st.cooldown[i]!) continue;
    const o = i * 4;
    const d = dist(pk.x, pk.y, pos[o]!, pos[o + 1]!);
    if (cp.teams[i] === 'att') { if (d < nearAttDist) { nearAttDist = d; nearAtt = i; } }
    else { if (d < nearDefDist) { nearDefDist = d; nearDef = i; } }
  }
  if (nearAtt >= 0 && nearDef >= 0 && nearAttDist < P.reach + 0.6 && nearDefDist < P.reach + 0.6 && Math.abs(nearAttDist - nearDefDist) < 0.75) {
    st.controlState = 'contested';
    pk.vx *= 0.92;
    pk.vy *= 0.92;
  }

  const hasRebounders = cp.rebound.some(Boolean);
  if (hasRebounders && canAcquireSettled) {
    for (let i = 0; i < n; i++) {
      if (cp.teams[i] !== 'att' || t < st.cooldown[i]!) continue;
      if (st.controlState === 'passFlight' && i === st.passFrom) continue;
      const role = st.roles[i]!;
      const isRecv = st.controlState === 'passFlight' && i === st.passTarget;
      const reach = isRecv && st.passQualifying
        ? REBOUND_PASS_CFG.reachStretchFt
        : (role === 'primaryPursuer' || role === 'secondaryPursuer' ? P.reach : P.reach * 0.92);
      const o = i * 4;
      const dSkater = dist(pk.x, pk.y, pos[o]!, pos[o + 1]!);
      if (dSkater < reach) {
        const goodSpot = isGoodShootingSpot(pk.x, pk.y, cp, pos);
        const fromFlatPass = isRecv;

        // Physically evaluate reception quality on qualifying post-rebound passes!
        let extraBobbleS = 0;
        if (fromFlatPass && st.passQualifying) {
          const rx = pos[o]!, ry = pos[o + 1]!, rfc = pos[o + 2]!, rfs = pos[o + 3]!;
          const toPuckX = pk.x - rx, toPuckY = pk.y - ry;
          const toPuckLen = Math.sqrt(toPuckX * toPuckX + toPuckY * toPuckY) || 1;
          const recvFaceDot = rfc * (toPuckX / toPuckLen) + rfs * (toPuckY / toPuckLen);
          const recvSpd = Math.sqrt(st.vx[i]! * st.vx[i]! + st.vy[i]! * st.vy[i]!);
          const behindSkates = recvSpd > 6 && (toPuckX * st.vx[i]! + toPuckY * st.vy[i]!) < -0.5;
          const qual = evaluateReceptionQuality(dSkater, speed, recvFaceDot, recvSpd, behindSkates, st.rngBox);
          recordReboundPassOutcome(qual, st.passKind, st.passDist, st.passPressure);
          st.lastPassOutcome = qual;
          st.passQualifying = false;

          if (qual === 'failedControl') {
            // Puck contacts stick blade awkwardly and bounces away — stays LIVE for either team to recover!
            const side = pk.y >= 0 ? -1 : 1;
            launchPuck(pk, pk.vx * -0.28 + rfc * 10, pk.vy * -0.28 + side * 12, 1.35);
            st.cooldown[i] = t + Math.round(0.35 * TICK_HZ);
            st.passTarget = -1;
            st.passFrom = -1;
            st.controlState = 'loose';
            st.possession = 'loose';
            st.awaitingErrorRecovery = true;
            st.airbornePeakZ = 0;
            st.settledTicks = 0;
            return { action: 'none', actor: i };
          }
          if (qual === 'imperfect') {
            extraBobbleS = REBOUND_PASS_CFG.bobbleCorralExtraS;
          }
        }

        if (st.awaitingErrorRecovery) {
          recordErrorRecovery('att');
          st.awaitingErrorRecovery = false;
        }

        // Activate post-rebound offensive passing state when recovering a live rebound outside the crease.
        const outsideCrease = !(pk.x > GX - 10 && Math.abs(pk.y) < 10);
        if (outsideCrease && !st.postReboundActive) {
          st.postReboundActive = true;
          st.postReboundEndTick = t + Math.round(REBOUND_PASS_CFG.settledSeconds * TICK_HZ);
        }

        // Immediate one-timer / crease tap-in when arriving cleanly in a prime scoring spot!
        if (goodSpot && extraBobbleS === 0 && (fromFlatPass || (speed < 22 && pk.x > GX - 14 && Math.abs(pk.y) < 10))) {
          const hurried = st.airbornePeakZ > 1.5;
          const cornerInset = hurried ? 1.15 : 0.42;
          const ty = goalieY > 0 ? -(NET.halfWidth - cornerInset) : NET.halfWidth - cornerInset;
          const tz = hurried ? (goalieDown ? 1.25 : 0.45) : (goalieDown ? 1.85 : 0.35);
          const shotSpeed = clamp(P.reboundShotMph * diffCfg.speedScale * (hurried ? 0.84 : 1.0), 30, 88) * MPH_TO_FPS;
          redirectVelocity(cfg, pk.x, pk.y, PUCK_REST_Z, shotSpeed, ty, tz, velTmp);
          pk.z = PUCK_REST_Z;
          launchPuck(pk, velTmp[0]!, velTmp[1]!, velTmp[2]!);
          st.animUntil[i] = t + Math.round(cfg.skating.shotAnimSeconds * TICK_HZ);
          st.cooldown[i] = t + cdTicks;
          st.passTarget = -1;
          st.passFrom = -1;
          st.controlState = 'loose';
          st.possession = 'loose';
          st.postReboundActive = false;
          st.airbornePeakZ = 0;
          st.settledTicks = 0;
          return { action: 'reboundShot', actor: i };
        }

        // Otherwise corral & acquire controlled possession (longer settle if bobbled/imperfect reception).
        const approachDot = speed > 1.0
          ? ((pk.vx * pos[o + 2]! + pk.vy * pos[o + 3]!) / speed)
          : 0;
        const speedFactor = clamp(speed / 36, 0, 1);
        const baseCorralS = fromFlatPass ? 0.08 : clamp(0.10 + speedFactor * 0.14 + (approachDot > 0.3 ? 0.04 : 0), 0.10, 0.28);
        const corralS = baseCorralS + extraBobbleS;
        st.carrier = i;
        st.controlState = 'corral';
        st.corralUntil = t + Math.round(corralS * TICK_HZ);
        st.carryUntil = st.corralUntil + Math.round(0.48 * TICK_HZ);
        st.prepPassTarget = -1;
        st.passTarget = -1;
        st.passFrom = -1;
        st.possession = 'offense';
        st.postShotState = 'offensiveRecovery';
        return { action: 'none', actor: i };
      }
    }
  }

  // Defenders: evaluate crease pressure vs. controlled breakout outlet pass or hard clear.
  const minClearDelay = pendingTick >= 0 ? 30 : 0;
  if (pk.z <= 0.52 && absVz <= 6.0 && (pendingTick < 0 || t - pendingTick > minClearDelay)) {
    for (let i = 0; i < n; i++) {
      if (cp.teams[i] !== 'def' || t < st.cooldown[i]!) continue;
      const role = st.roles[i]!;
      const reach = role === 'primaryPursuer' || role === 'secondaryPursuer' ? P.reach * 0.94 : P.reach * 0.76;
      const o = i * 4;
      if (dist(pk.x, pk.y, pos[o]!, pos[o + 1]!) < reach) {
        if (st.awaitingErrorRecovery) { recordErrorRecovery('def'); st.awaitingErrorRecovery = false; }
        st.postReboundActive = false;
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
            st.animUntil[i] = t + Math.round(cfg.skating.shotAnimSeconds * TICK_HZ);
            st.cooldown[i] = t + Math.round(0.65 * TICK_HZ);
            st.controlState = 'passFlight';
            st.passFrom = i;
            st.passStartTick = t;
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
        st.controlState = 'loose';
        st.passTarget = -1;
        st.passFrom = -1;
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
