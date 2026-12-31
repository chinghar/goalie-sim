// Coordinated 5-on-5 offensive-zone AI positioning, steering, passing, and rotation engine.
// Pure, deterministic simulation at 240 Hz that compiles a live 5v5 possession into a CompiledPlay.
import { DT, RINK, TICK_HZ, type Difficulty, type PresetId, type ShotType, type SimConfig } from './config';
import { clamp } from './math';
import { clampPointOutsideCrease, clampPointOutsideGoal, clampPointToRink, SKATER_GOAL_MARGIN, SKATER_WALL_MARGIN } from './rinkBounds';
import type { CompiledPlay, Team } from './play';
import { classifyShotStyle, type PossessionScenario } from './possession';
import { nextFloat, pick, range, type Rng } from './rng';

export type AttRole = 'C' | 'LW' | 'RW' | 'LD' | 'RD';
export type DefRole = 'D_LD' | 'D_RD' | 'D_C' | 'D_LW' | 'D_RW';
export type OffensivePattern = 'cycle' | 'pointShot' | 'crossIce' | 'netDrive' | 'slotAttack';

interface Agent {
  id: string;
  team: Team;
  attRole: AttRole | null;
  defRole: DefRole | null;
  hand: 'L' | 'R';
  x: number;
  y: number;
  vx: number;
  vy: number;
  fc: number;
  fs: number;
  maxSpeed: number;
  /** Temporary off-puck reposition offset after passing (decays smoothly). */
  repostX: number;
  repostY: number;
  repostTimer: number;
}

export interface Ai5v5Result {
  play: CompiledPlay;
  pattern: OffensivePattern;
  passCount: number;
  rotations: number;
  /** True if defenders crowded the puck carrier during the possession. */
  sawCrowd: boolean;
}

const GX = RINK.goalLineX; // 89
const BLUE_X = 25;
const MAX_X = RINK.halfLength - 3.5; // 96.5
const MAX_Y = RINK.halfWidth - 3.0; // 39.5
const wallTmp = new Float64Array(4);

/** Minimum distance from point (px, py) to segment (ax, ay)-(bx, by). */
function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  if (l2 < 1e-6) return Math.sqrt((px - ax) * (px - ax) + (py - ay) * (py - ay));
  const u = clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1);
  const cx = ax + dx * u, cy = ay + dy * u;
  return Math.sqrt((px - cx) * (px - cx) + (py - cy) * (py - cy));
}

function dist(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx, dy = ay - by;
  return Math.sqrt(dx * dx + dy * dy);
}

function choosePattern(preset: PresetId, rng: Rng): OffensivePattern {
  const u = nextFloat(rng);
  if (preset === 'point') return u < 0.72 ? 'pointShot' : 'cycle';
  if (preset === 'oneTimer') return u < 0.68 ? 'crossIce' : 'pointShot';
  if (u < 0.36) return 'slotAttack';
  if (u < 0.70) return 'netDrive';
  return 'cycle';
}

/** Pick initial offensive-zone formation for 5v5 established possession. */
function makeAgents(pattern: OffensivePattern, side: 1 | -1, rng: Rng): { agents: Agent[]; carrier: number } {
  // Base coordinates: +y is attacker's left (LW / LD), -y is attacker's right (RW / RD).
  const jx = () => range(rng, -2.5, 2.5);
  const jy = () => range(rng, -2.5, 2.5);
  const attInit: [AttRole, number, number][] = [
    ['C', 69 + jx(), side * 3 + jy()],
    ['LW', 74 + jx(), 19 + jy()],
    ['RW', 74 + jx(), -19 + jy()],
    ['LD', 47 + jx(), 17 + jy()],
    ['RD', 47 + jx(), -17 + jy()],
  ];
  const defInit: [DefRole, number, number][] = [
    ['D_LD', 80 + jx() * 0.6, 8 + jy() * 0.6],
    ['D_RD', 80 + jx() * 0.6, -8 + jy() * 0.6],
    ['D_C', 73 + jx() * 0.6, side * 2 + jy() * 0.6],
    ['D_LW', 59 + jx() * 0.6, 15 + jy() * 0.6],
    ['D_RW', 59 + jx() * 0.6, -15 + jy() * 0.6],
  ];

  // Starting carrier based on pattern and side (+1 = left side / LW/LD, -1 = right side / RW/RD).
  let carrier: number;
  if (pattern === 'pointShot') carrier = side > 0 ? 1 : 2; // wing starts with puck, works it up to point
  else if (pattern === 'crossIce') carrier = side > 0 ? 1 : 2;
  else if (pattern === 'cycle') carrier = side > 0 ? 1 : 2;
  else if (pattern === 'netDrive') carrier = side > 0 ? 1 : 2;
  else carrier = nextFloat(rng) < 0.5 ? (side > 0 ? 1 : 2) : (side > 0 ? 3 : 4);

  const agents: Agent[] = [];
  for (let i = 0; i < 5; i++) {
    const [role, x, y] = attInit[i]!;
    const dx = GX - x, dy = -y;
    const d = Math.sqrt(dx * dx + dy * dy) || 1;
    agents.push({
      id: role, team: 'att', attRole: role, defRole: null,
      hand: nextFloat(rng) < 0.5 ? 'L' : 'R',
      x: clamp(x, BLUE_X + 4, MAX_X - 4), y: clamp(y, -MAX_Y + 2, MAX_Y - 2),
      vx: 0, vy: 0, fc: dx / d, fs: dy / d,
      maxSpeed: role === 'LD' || role === 'RD' ? 26.8 : 29.5,
      repostX: 0, repostY: 0, repostTimer: 0,
    });
  }
  for (let i = 0; i < 5; i++) {
    const [role, x, y] = defInit[i]!;
    const cx = agents[carrier]!.x, cy = agents[carrier]!.y;
    const dx = cx - x, dy = cy - y;
    const d = Math.sqrt(dx * dx + dy * dy) || 1;
    agents.push({
      id: role, team: 'def', attRole: null, defRole: role,
      hand: nextFloat(rng) < 0.5 ? 'L' : 'R',
      x: clamp(x, BLUE_X + 6, GX - 4), y: clamp(y, -MAX_Y + 3, MAX_Y - 3),
      vx: 0, vy: 0, fc: dx / d, fs: dy / d,
      maxSpeed: role === 'D_LD' || role === 'D_RD' ? 26.0 : 27.5,
      repostX: 0, repostY: 0, repostTimer: 0,
    });
  }
  return { agents, carrier };
}

/** Dynamic offensive target (tx, ty) for an attacker based on role, puck, pattern, and defensive awareness. */
function offensiveTarget(
  a: Agent,
  idx: number,
  agents: Agent[],
  pkX: number,
  pkY: number,
  carrier: number,
  pattern: OffensivePattern,
  slotCongestion: number,
  lowCollapse: number,
  carrierCrowd: number,
  out: Float64Array,
): void {
  const role = a.attRole!;
  const pkSide = pkY >= 0 ? 1 : -1;
  const wideBoost = slotCongestion >= 2 ? 5.0 : 0;

  if (idx === carrier) {
    // Puck carrier behavior: move to open ice, lateral shooting angles, cycle boards, or net drive.
    let tx = a.x, ty = a.y;
    if (pattern === 'cycle') {
      // Carry along strong-side boards / corner / behind the net.
      const deep = a.x > 82;
      tx = deep ? 91.5 : 83.5;
      ty = deep ? pkSide * 10 : pkSide * 25;
    } else if (pattern === 'pointShot') {
      if (role === 'LD' || role === 'RD') {
        // Walk the blue line toward the middle for a shooting lane.
        tx = 50 + (lowCollapse >= 2 ? 5 : 0);
        ty = pkSide * 8;
      } else {
        // Pull defender slightly toward boards to open the point pass.
        tx = 72;
        ty = pkSide * 23;
      }
    } else if (pattern === 'crossIce') {
      // Hold wide on the half-wall / circle to stretch the box before firing across.
      tx = role === 'LD' || role === 'RD' ? 52 : 73;
      ty = pkSide * (20 + wideBoost * 0.5);
    } else if (pattern === 'netDrive') {
      // Drive toward the low slot / net front from the strong-side wing.
      tx = 78;
      ty = pkSide * 5.5;
    } else {
      // slotAttack: attack central scoring area or walk laterally to open a shooting angle.
      tx = role === 'LD' || role === 'RD' ? 54 : 74;
      ty = role === 'C' ? -pkSide * 3 : pkSide * (11 + wideBoost * 0.4);
    }

    // Avoid skating directly into multiple defenders: steer laterally away from defender centroid if crowded.
    if (carrierCrowd >= 1) {
      let repX = 0, repY = 0;
      for (let d = 5; d < 10; d++) {
        const def = agents[d]!;
        const dd = dist(a.x, a.y, def.x, def.y);
        if (dd < 11 && dd > 0.1) {
          const w = (11 - dd) / 11;
          repX += ((a.x - def.x) / dd) * w * 7;
          repY += ((a.y - def.y) / dd) * w * 7;
        }
      }
      tx += repX;
      ty += repY;
    }
    out[0] = clamp(tx, BLUE_X + 6, MAX_X - 2);
    out[1] = clamp(ty, -MAX_Y + 2, MAX_Y - 2);
    return;
  }

  // Off-puck offensive positioning by role (C, LW, RW, LD, RD).
  let tx = 68, ty = 0;
  const puckDeep = pkX > 76;
  const puckAtPoint = pkX < 58;

  if (role === 'C') {
    if (pattern === 'pointShot' || puckAtPoint) {
      // Drive to the net front / low slot for screen, tip, or rebound.
      tx = 80;
      ty = -pkSide * 2.5;
    } else if (pattern === 'cycle' && puckDeep) {
      // Support low/mid slot as the high-slot cycle outlet.
      tx = 74;
      ty = pkSide * 6;
    } else if (pattern === 'netDrive') {
      // Trail high slot for a drop pass or rebound.
      tx = 71;
      ty = -pkSide * 4;
    } else {
      // High slot / central lane, shifting away from slot congestion.
      tx = 72;
      ty = -pkSide * (3 + wideBoost * 0.5);
    }
  } else if (role === 'LW' || role === 'RW') {
    const mySide = role === 'LW' ? 1 : -1;
    const isStrongSide = mySide === pkSide;
    if (isStrongSide) {
      if (pattern === 'cycle') {
        tx = puckDeep ? 68 : 84;
        ty = mySide * (puckDeep ? 19 : 25);
      } else if (puckAtPoint) {
        tx = 77;
        ty = mySide * (14 + wideBoost * 0.4);
      } else {
        // Support behind or beside carrier along boards/circle.
        tx = clamp(pkX - 7, 56, 82);
        ty = mySide * (22 + wideBoost * 0.5);
      }
    } else {
      // Weak-side wing: maintain width for cross-ice one-timer or cut back-door toward net.
      if (pattern === 'crossIce') {
        tx = 74;
        ty = mySide * (15 + wideBoost * 0.5);
      } else if (pattern === 'netDrive' || pattern === 'pointShot') {
        tx = 80;
        ty = mySide * 7.5;
      } else {
        tx = puckDeep ? 77 : 72;
        ty = mySide * (13 + wideBoost * 0.6);
      }
    }
  } else {
    // LD (+y) / RD (-y): blue line & point distribution.
    const mySide = role === 'LD' ? 1 : -1;
    const isStrongSide = mySide === pkSide;
    const creep = lowCollapse >= 2 ? 7.5 : lowCollapse >= 1 ? 3.5 : 0;
    if (pattern === 'pointShot') {
      tx = (isStrongSide ? 49 : 46) + creep;
      ty = mySide * (isStrongSide ? 11 : 18);
    } else {
      tx = (isStrongSide ? 47 : 44) + creep;
      ty = mySide * (isStrongSide ? 16 : 19);
    }
  }

  // If defenders are crowding the carrier, push off-puck teammates into clearer pockets.
  if (carrierCrowd >= 2) {
    let shiftX = 0, shiftY = 0;
    for (let d = 5; d < 10; d++) {
      const def = agents[d]!;
      const dd = dist(tx, ty, def.x, def.y);
      if (dd < 8 && dd > 0.1) {
        shiftX += ((tx - def.x) / dd) * 3.5;
        shiftY += ((ty - def.y) / dd) * 3.5;
      }
    }
    tx += shiftX;
    ty += shiftY;
  }

  // Apply post-pass repositioning impulse (decays smoothly).
  if (a.repostTimer > 0) {
    tx += a.repostX * a.repostTimer;
    ty += a.repostY * a.repostTimer;
  }

  out[0] = clamp(tx, BLUE_X + 4, MAX_X - 3);
  out[1] = clamp(ty, -MAX_Y + 2, MAX_Y - 2);
}

/** Dynamic defensive target (tx, ty) for a defender protecting net, slot, carrier, and points. */
function defensiveTarget(
  a: Agent,
  agents: Agent[],
  pkX: number,
  pkY: number,
  carrier: number,
  out: Float64Array,
): void {
  const role = a.defRole!;
  const pkSide = pkY >= 0 ? 1 : -1;
  const cx = carrier >= 0 ? agents[carrier]!.x : pkX;
  const cy = carrier >= 0 ? agents[carrier]!.y : pkY;

  let tx = 76, ty = 0;
  if (role === 'D_LD' || role === 'D_RD') {
    const mySide = role === 'D_LD' ? 1 : -1;
    if (mySide === pkSide && cx > 65) {
      // Strong-side D pressures the puck carrier while staying goal-side.
      tx = cx + (GX - cx) * 0.28;
      ty = cy * 0.85;
    } else {
      // Weak-side D protects the net front / boxes out the closest net-front attacker.
      let markX = 81, markY = mySide * 6;
      let best = 999;
      for (let i = 0; i < 5; i++) {
        if (i === carrier) continue;
        const att = agents[i]!;
        if (att.x > 70 && att.y * mySide >= -4) {
          const dd = dist(att.x, att.y, GX - 6, mySide * 5);
          if (dd < best) { best = dd; markX = att.x + 2.2; markY = att.y * 0.78; }
        }
      }
      tx = clamp(markX, 75, 83);
      ty = clamp(markY, -14, 14);
    }
  } else if (role === 'D_C') {
    // Low/high slot defender: shadows C or collapses between puck and net.
    const cAtt = agents[0]!;
    tx = clamp((cAtt.x + GX - 6) * 0.5, 68, 81);
    ty = clamp((cAtt.y + pkY * 0.35) * 0.65, -13, 13);
  } else {
    // D_LW (+y) / D_RW (-y): cover the points, pinching down when puck goes deep.
    const mySide = role === 'D_LW' ? 1 : -1;
    const pt = agents[mySide > 0 ? 3 : 4]!;
    const pinch = pkX > 74 ? 0.55 : 0.3;
    tx = clamp(pt.x + (GX - pt.x) * pinch, 54, 72);
    ty = clamp(pt.y * (1 - pinch * 0.35) + pkSide * 2, -24, 24);
  }

  out[0] = clamp(tx, BLUE_X + 6, GX - 4.2);
  out[1] = clamp(ty, -MAX_Y + 3, MAX_Y - 3);
}

/** Pick best open pass target for the puck carrier, or -1 if none is better than carrying/shooting. */
function choosePassTarget(
  agents: Agent[],
  carrier: number,
  lastPasser: number,
  pattern: OffensivePattern,
  carrierCrowd: number,
  slotCongestion: number,
  lowCollapse: number,
  rng: Rng,
): number {
  const ca = agents[carrier]!;
  let bestIdx = -1;
  let bestScore = 0.25; // minimum threshold to pass
  for (let i = 0; i < 5; i++) {
    if (i === carrier) continue;
    const t = agents[i]!;
    const d = dist(ca.x, ca.y, t.x, t.y);
    if (d < 8 || d > 52) continue;

    // Pass lane openness: minimum defender distance to the pass segment.
    let laneMin = 99;
    for (let j = 5; j < 10; j++) {
      const def = agents[j]!;
      const sd = segDist(def.x, def.y, ca.x, ca.y, t.x, t.y);
      if (sd < laneMin) laneMin = sd;
    }
    if (laneMin < 2.6) continue; // lane blocked

    // Receiver open space: distance to nearest defender.
    let spaceMin = 99;
    for (let j = 5; j < 10; j++) {
      const def = agents[j]!;
      const dd = dist(t.x, t.y, def.x, def.y);
      if (dd < spaceMin) spaceMin = dd;
    }

    let score = Math.min(laneMin, 10) * 0.08 + Math.min(spaceMin, 12) * 0.06;

    // Pattern-specific tactical weights.
    const role = t.attRole!;
    const crossIce = ca.y * t.y < -12;
    if (pattern === 'pointShot' && (role === 'LD' || role === 'RD')) score += 0.9;
    if (pattern === 'crossIce' && crossIce) score += 0.85;
    if (pattern === 'cycle' && (role === 'C' || role === 'LW' || role === 'RW') && d < 32) score += role === 'C' ? 0.95 : 0.7;
    if (pattern === 'slotAttack' && (role === 'C' || (t.x > 64 && t.x < 82 && Math.abs(t.y) < 14))) score += 0.95;
    if (pattern === 'netDrive' && (role === 'C' || crossIce) && t.x > 68) score += 0.7;

    // Defensive awareness bonuses.
    if (lowCollapse >= 2 && (role === 'LD' || role === 'RD')) score += 0.45;
    if (slotCongestion >= 2 && Math.abs(t.y) > 12) score += 0.35;
    if (carrierCrowd >= 2) score += 0.4;

    // Avoid immediate ping-pong unless cycling or crowded.
    if (i === lastPasser && pattern !== 'cycle' && carrierCrowd < 2) score -= 0.55;

    // Slight seeded randomness so repeated possessions vary naturally.
    score += range(rng, -0.18, 0.18);
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestIdx;
}

/** Check if the carrier has a clear enough shooting opportunity to release now. */
function canShoot(
  agents: Agent[],
  carrier: number,
  pattern: OffensivePattern,
  preset: PresetId,
  passCount: number,
  elapsedS: number,
): boolean {
  const ca = agents[carrier]!;
  if (ca.x > GX - 3.5 || ca.x < BLUE_X + 12) return false;
  if (Math.abs(ca.y) > 27) return false;

  const role = ca.attRole!;
  const minPasses = preset === 'oneTimer' || pattern === 'pointShot' || pattern === 'crossIce' ? 1 : 1;
  if (passCount < minPasses && elapsedS < 2.2) return false;
  if (elapsedS < 1.15) return false;

  // Pattern alignment: prefer letting pointShot shoot from a D (or slot after point pass).
  if (pattern === 'pointShot' && role !== 'LD' && role !== 'RD' && elapsedS < 2.5) return false;

  // Check shooting lane to net center.
  let laneMin = 99;
  for (let j = 5; j < 10; j++) {
    const def = agents[j]!;
    const sd = segDist(def.x, def.y, ca.x, ca.y, GX, 0);
    if (sd < laneMin) laneMin = sd;
  }
  const laneClear = laneMin >= (pattern === 'pointShot' ? 1.5 : 2.1);
  if (laneClear) return true;
  return elapsedS >= 2.7;
}

/** Compile a coordinated 5v5 offensive-zone possession into a deterministic CompiledPlay. */
export function compileAi5v5(
  cfg: SimConfig,
  preset: PresetId,
  difficulty: Difficulty,
  rng: Rng,
  shotTypeOverride: ShotType | null = null,
): Ai5v5Result {
  const pattern = choosePattern(preset, rng);
  const side: 1 | -1 = nextFloat(rng) < 0.5 ? 1 : -1;
  const { agents, carrier: initCarrier } = makeAgents(pattern, side, rng);
  const n = agents.length; // 10

  const maxPossessionS = difficulty === 'pro' ? 2.8 : difficulty === 'college' ? 3.05 : difficulty === 'junior' ? 3.25 : 3.5;
  const maxTicks = Math.round((maxPossessionS + 0.5) * TICK_HZ);
  const trackBuf = new Float64Array((maxTicks + 1) * n * 4);
  const puckBuf = new Float64Array((maxTicks + 1) * 2);
  const holderBuf = new Int8Array(maxTicks + 1);
  const passes: { tick: number; who: number }[] = [];

  const tgt = new Float64Array(2);
  const maxAccel = 30.0; // ft/s^2
  const slowR = 5.5;
  const passSpeed = cfg.play.passSpeed; // ft/s

  let carrier = initCarrier;
  let lastPasser = -1;
  let holdTicks = 0;
  let passCount = 0;
  let rotations = 0;
  let sawCrowd = false;
  let oneTimer = false;

  // Active pass state (when carrier === -1).
  let passTo = -1;
  let passStartTick = 0;
  let passEndTick = 0;
  let passFromX = 0, passFromY = 0;
  let passToX = 0, passToY = 0;

  // Windup state before release.
  let windupStart = -1;
  let windupDur = 0;
  let releaseTick = maxTicks;

  let pkX = agents[carrier]!.x + agents[carrier]!.fc * 1.4;
  let pkY = agents[carrier]!.y + agents[carrier]!.fs * 1.4;

  const writeTick = (t: number) => {
    const o = t * n * 4;
    for (let i = 0; i < n; i++) {
      const a = agents[i]!;
      trackBuf[o + i * 4] = a.x;
      trackBuf[o + i * 4 + 1] = a.y;
      trackBuf[o + i * 4 + 2] = a.fc;
      trackBuf[o + i * 4 + 3] = a.fs;
    }
    puckBuf[t * 2] = pkX;
    puckBuf[t * 2 + 1] = pkY;
    holderBuf[t] = carrier;
  };

  writeTick(0);

  for (let t = 1; t <= maxTicks; t++) {
    const elapsedS = t * DT;

    // 1. Defensive awareness metrics.
    let carrierCrowd = 0;
    let slotCongestion = 0;
    let lowCollapse = 0;
    const refX = carrier >= 0 ? agents[carrier]!.x : pkX;
    const refY = carrier >= 0 ? agents[carrier]!.y : pkY;
    for (let d = 5; d < 10; d++) {
      const def = agents[d]!;
      if (dist(def.x, def.y, refX, refY) < 9.5) carrierCrowd++;
      if (def.x >= 66 && def.x <= 83 && Math.abs(def.y) < 11) slotCongestion++;
      if (def.x > 75) lowCollapse++;
    }
    if (carrierCrowd >= 2) sawCrowd = true;

    // 2. State-based puck decisions (carry / pass / receive / windup / shoot).
    if (carrier < 0) {
      // Pass in flight.
      const u = clamp((t - passStartTick) / Math.max(1, passEndTick - passStartTick), 0, 1);
      pkX = passFromX + (passToX - passFromX) * u;
      pkY = passFromY + (passToY - passFromY) * u;
      if (t >= passEndTick) {
        carrier = passTo;
        passTo = -1;
        holdTicks = 0;
        // One-timer check immediately upon arrival!
        const wantsOneTimer = (preset === 'oneTimer' || pattern === 'crossIce' || pattern === 'pointShot')
          && canShoot(agents, carrier, pattern, preset, passCount, elapsedS);
        if (wantsOneTimer) {
          oneTimer = true;
          releaseTick = t;
          writeTick(t);
          break;
        }
      }
    } else {
      holdTicks++;
      const ca = agents[carrier]!;
      pkX = ca.x + ca.fc * 1.4;
      pkY = ca.y + ca.fs * 1.4;

      if (windupStart >= 0) {
        if (t >= windupStart + windupDur) {
          releaseTick = t;
          writeTick(t);
          break;
        }
      } else {
        // Decision check every 24 ticks (0.10 s).
        const decisionTick = holdTicks % 24 === 0;
        const urgentPass = carrierCrowd >= 2 && holdTicks >= 48;
        if (decisionTick || urgentPass) {
          // Check shooting first if we've completed enough setup.
          if (canShoot(agents, carrier, pattern, preset, passCount, elapsedS)) {
            windupStart = t;
            windupDur = Math.round((pattern === 'pointShot' ? 0.30 : 0.22) * TICK_HZ);
          } else if ((holdTicks >= 96 || urgentPass) && passCount < 3 && elapsedS < maxPossessionS - 0.55) {
            const targetIdx = choosePassTarget(agents, carrier, lastPasser, pattern, carrierCrowd, slotCongestion, lowCollapse, rng);
            if (targetIdx >= 0) {
              const recv = agents[targetIdx]!;
              const d = dist(pkX, pkY, recv.x, recv.y);
              const travelS = clamp(d / passSpeed, 0.18, 0.85);
              // Anticipate receiver position along their velocity.
              passToX = clamp(recv.x + recv.vx * travelS * 0.55, BLUE_X + 4, MAX_X - 3);
              passToY = clamp(recv.y + recv.vy * travelS * 0.55, -MAX_Y + 2, MAX_Y - 2);
              passFromX = pkX;
              passFromY = pkY;
              passStartTick = t;
              passEndTick = t + Math.round(travelS * TICK_HZ);
              passTo = targetIdx;
              passes.push({ tick: t, who: carrier });
              passCount++;

              // Post-pass repositioning & role rotation!
              const passer = agents[carrier]!;
              passer.repostX = passer.attRole === 'LD' || passer.attRole === 'RD' ? 2.5 : 5.5;
              passer.repostY = passer.y > 0 ? -5.0 : 5.0;
              passer.repostTimer = 1.0;

              // Rotate roles between C and wing on cycle, wing-to-slot, or wing-to-point cuts.
              if (
                (passer.attRole === 'C' && (recv.attRole === 'LW' || recv.attRole === 'RW')) ||
                ((passer.attRole === 'LW' || passer.attRole === 'RW') && recv.attRole === 'C')
              ) {
                const tmpRole = passer.attRole;
                passer.attRole = recv.attRole;
                recv.attRole = tmpRole;
                rotations++;
              } else if (
                (passer.attRole === 'LW' || passer.attRole === 'RW') &&
                (recv.attRole === 'LD' || recv.attRole === 'RD') &&
                pattern !== 'crossIce'
              ) {
                // Wing passes up to the point and rotates into the C slot role; C shifts out to that wing.
                const cAgent = agents.find((ag) => ag.attRole === 'C');
                if (cAgent) {
                  cAgent.attRole = passer.attRole;
                  passer.attRole = 'C';
                  rotations++;
                }
              }

              lastPasser = carrier;
              carrier = -1;
            }
          }
        }
        // Fallback release if approaching maxTicks.
        if (t >= maxTicks - 12 && carrier >= 0) {
          releaseTick = t;
          writeTick(t);
          break;
        }
      }
    }

    // 3. Steering & physics update for all 10 agents.
    for (let i = 0; i < n; i++) {
      const a = agents[i]!;
      if (a.repostTimer > 0) a.repostTimer = Math.max(0, a.repostTimer - DT * 0.8);

      // Determine dynamic target.
      if (a.team === 'att') {
        if (i === passTo) {
          // Pass receiver anticipates the puck's landing spot.
          tgt[0] = passToX;
          tgt[1] = passToY;
        } else {
          offensiveTarget(a, i, agents, pkX, pkY, carrier, pattern, slotCongestion, lowCollapse, carrierCrowd, tgt);
        }
      } else {
        defensiveTarget(a, agents, pkX, pkY, carrier, tgt);
      }

      // Seek with smooth arrival damping.
      const toX = tgt[0]! - a.x, toY = tgt[1]! - a.y;
      const toD = Math.sqrt(toX * toX + toY * toY);
      const speedCap = (i === carrier && windupStart >= 0) ? a.maxSpeed * 0.45 : a.maxSpeed;
      let desVx = 0, desVy = 0;
      if (toD > 0.2) {
        const spd = toD < slowR ? speedCap * (toD / slowR) : speedCap;
        desVx = (toX / toD) * spd;
        desVy = (toY / toD) * spd;
      }

      // Separation force (prevent teammate clustering and opponent overlap).
      let sepX = 0, sepY = 0;
      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const b = agents[j]!;
        const minSep = a.team === b.team ? 5.6 : 4.2;
        const dx = a.x - b.x, dy = a.y - b.y;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d < minSep && d > 0.05) {
          const push = ((minSep - d) / minSep) * (a.team === b.team ? 17.5 : 12.5);
          sepX += (dx / d) * push;
          sepY += (dy / d) * push;
        }
      }

      // Crease avoidance (keep skaters out of the goalie crease).
      const cdx = a.x - (GX - 2.0), cdy = a.y;
      const cd = Math.sqrt(cdx * cdx + cdy * cdy);
      if (cd < 6.2 && cd > 0.05 && a.x < GX + 1.5) {
        const push = ((6.2 - cd) / 6.2) * 14.0;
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

      // Clamped smooth acceleration.
      let ax = (desVx - a.vx) * 4.6;
      let ay = (desVy - a.vy) * 4.6;
      const aMag = Math.sqrt(ax * ax + ay * ay);
      if (aMag > maxAccel) {
        ax *= maxAccel / aMag;
        ay *= maxAccel / aMag;
      }
      a.vx += ax * DT;
      a.vy += ay * DT;
      const vMag = Math.sqrt(a.vx * a.vx + a.vy * a.vy);
      if (vMag > speedCap) {
        a.vx *= speedCap / vMag;
        a.vy *= speedCap / vMag;
      }
      const fromX = a.x, fromY = a.y;
      a.x = clamp(a.x + a.vx * DT, BLUE_X + 2, MAX_X);
      a.y = clamp(a.y + a.vy * DT, -MAX_Y, MAX_Y);
      if (clampPointToRink(a.x, a.y, SKATER_WALL_MARGIN, wallTmp)) {
        a.x = wallTmp[0]!;
        a.y = wallTmp[1]!;
        const vn = a.vx * wallTmp[2]! + a.vy * wallTmp[3]!;
        if (vn < 0) { a.vx -= vn * wallTmp[2]!; a.vy -= vn * wallTmp[3]!; }
      }
      if (clampPointOutsideCrease(a.x, a.y, fromX, fromY, cfg.skating.creaseRoomFt, cfg.skating.creaseLeaveRate * DT, wallTmp)) {
        a.x = wallTmp[0]!;
        a.y = wallTmp[1]!;
        const vn = a.vx * wallTmp[2]! + a.vy * wallTmp[3]!;
        if (vn < 0) { a.vx -= vn * wallTmp[2]!; a.vy -= vn * wallTmp[3]!; }
      }
      if (clampPointOutsideGoal(a.x, a.y, SKATER_GOAL_MARGIN, wallTmp)) {
        a.x = wallTmp[0]!;
        a.y = wallTmp[1]!;
        const vn = a.vx * wallTmp[2]! + a.vy * wallTmp[3]!;
        if (vn < 0) { a.vx -= vn * wallTmp[2]!; a.vy -= vn * wallTmp[3]!; }
      }

      // Smooth facing: carrier faces net/travel, off-puck players face puck/net.
      let fx: number, fy: number;
      if (i === carrier) {
        fx = GX - a.x;
        fy = -a.y;
      } else {
        fx = pkX - a.x;
        fy = pkY - a.y;
      }
      const fl = Math.sqrt(fx * fx + fy * fy);
      if (fl > 0.5) {
        const tc = fx / fl, ts = fy / fl;
        const blend = 5.0 * DT;
        const nc = a.fc + (tc - a.fc) * blend;
        const ns = a.fs + (ts - a.fs) * blend;
        const nl = Math.sqrt(nc * nc + ns * ns) || 1;
        a.fc = nc / nl;
        a.fs = ns / nl;
      }
    }

    // Hard body-separation pass so high-speed skaters never overlap or skate through each other.
    const minBodyDist = 2.65;
    for (let i = 0; i < n; i++) {
      const a = agents[i]!;
      for (let j = i + 1; j < n; j++) {
        const b = agents[j]!;
        const dx = a.x - b.x, dy = a.y - b.y;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d < minBodyDist && d > 1e-4) {
          const half = (minBodyDist - d) * 0.5;
          const nx = dx / d, ny = dy / d;
          const ax = a.x, ay = a.y, bx = b.x, by = b.y; // bumping never sends anyone further into the crease
          a.x = clamp(a.x + nx * half, BLUE_X + 2, MAX_X);
          a.y = clamp(a.y + ny * half, -MAX_Y, MAX_Y);
          if (clampPointToRink(a.x, a.y, SKATER_WALL_MARGIN, wallTmp)) { a.x = wallTmp[0]!; a.y = wallTmp[1]!; }
          if (clampPointOutsideCrease(a.x, a.y, ax, ay, cfg.skating.creaseRoomFt, 0, wallTmp)) { a.x = wallTmp[0]!; a.y = wallTmp[1]!; }
          if (clampPointOutsideGoal(a.x, a.y, SKATER_GOAL_MARGIN, wallTmp)) { a.x = wallTmp[0]!; a.y = wallTmp[1]!; }
          b.x = clamp(b.x - nx * half, BLUE_X + 2, MAX_X);
          b.y = clamp(b.y - ny * half, -MAX_Y, MAX_Y);
          if (clampPointToRink(b.x, b.y, SKATER_WALL_MARGIN, wallTmp)) { b.x = wallTmp[0]!; b.y = wallTmp[1]!; }
          if (clampPointOutsideCrease(b.x, b.y, bx, by, cfg.skating.creaseRoomFt, 0, wallTmp)) { b.x = wallTmp[0]!; b.y = wallTmp[1]!; }
          if (clampPointOutsideGoal(b.x, b.y, SKATER_GOAL_MARGIN, wallTmp)) { b.x = wallTmp[0]!; b.y = wallTmp[1]!; }
        }
      }
    }

    writeTick(t);
  }

  // Ensure a valid shooter even if a pass was mid-flight at maxTicks.
  const shooter = carrier >= 0 ? carrier : (passTo >= 0 ? passTo : 0);
  const shA = agents[shooter]!;
  // Ensure shooter release point is cleanly in front of the goal line.
  const relX = clamp(shA.x + shA.fc * 1.4, BLUE_X + 8, GX - 3.5);
  const relY = clamp(shA.y + shA.fs * 1.4, -MAX_Y + 2, MAX_Y - 2);

  // Pick shot type based on shooter role & distance if not overridden.
  const dNet = dist(relX, relY, GX, 0);
  const type: ShotType = shotTypeOverride ?? (
    oneTimer ? (dNet > 32 ? 'slap' : 'snap')
      : dNet > 34 ? pick(rng, ['slap', 'snap'] as const)
        : dNet < 16 ? pick(rng, ['wrist', 'snap', 'backhand'] as const)
          : pick(rng, ['wrist', 'snap'] as const)
  );

  // Mark the 2 non-shooting attackers closest to the net as rebounders so they crash pad rebounds.
  const rebound = Array.from({ length: n }, () => false);
  const attByNet = [0, 1, 2, 3, 4]
    .filter((i) => i !== shooter)
    .sort((a, b) => dist(agents[a]!.x, agents[a]!.y, GX - 4, 0) - dist(agents[b]!.x, agents[b]!.y, GX - 4, 0));
  if (attByNet[0] !== undefined) rebound[attByNet[0]!] = true;
  if (attByNet[1] !== undefined) rebound[attByNet[1]!] = true;

  const scenarioMap: Record<OffensivePattern, PossessionScenario> = {
    cycle: 'sustainedPressure',
    pointShot: 'pointShot',
    crossIce: 'crossCrease',
    netDrive: 'reboundScramble',
    slotAttack: 'standardZone',
  };
  const scenario = scenarioMap[pattern];
  const shotStyle = classifyShotStyle(scenario, type, oneTimer, false, relX, relY);

  // Trim buffers to exact releaseTick + 1.
  const used = releaseTick + 1;
  const play: CompiledPlay = {
    n,
    ids: agents.map((a) => a.id),
    teams: agents.map((a) => a.team),
    hands: agents.map((a) => a.hand),
    rebound,
    shooter,
    releaseTick,
    track: trackBuf.slice(0, used * n * 4),
    puck: puckBuf.slice(0, used * 2),
    holder: holderBuf.slice(0, used),
    passes,
    fakes: [],
    oneTimer,
    passed: passCount > 0,
    covered: false,
    type,
    release: { x: relX, y: relY },
    scenario,
    shotStyle,
  };

  return { play, pattern, passCount, rotations, sawCrowd };
}
