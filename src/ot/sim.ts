// Continuous, full-rink NHL 3-on-3 sudden-death overtime simulation engine.
// Pure, deterministic 240 Hz fixed-timestep simulation (zero browser APIs, zero per-tick allocations).
// Both teams have 3 skaters + 1 active goalie on the full 200x85 ft rink; first goal wins immediately.
import {
  BLOCKER, DEFAULT_CONFIG, DT, GLOVE, MPH_TO_FPS, NET, PART_COUNT, PART_NAMES, PUCK, RINK, TICK_HZ,
  type Catches, type Difficulty, type SimConfig,
} from '../sim/config';
import { bladeY, createBench, placeGoalies, stepBench, type Bench } from '../sim/bench';
import { blendSkaterFacing, stepSkaterVelocity } from '../sim/skaterMove';
import { approach, clamp } from '../sim/math';
import { cheerFor, huddleSpot } from '../sim/playOn';
import { createGoalie, goalieEye, predictShot, updateGoalie, type GoalieShotContext, type GoalieState } from '../sim/goalie';
import { KEY, type InputState } from '../sim/input';
import { boardBounce, integratePuck, launchPuck, makePuck, PUCK_REST_Z, resolveSurfaceCollision, type Puck } from '../sim/puck';
import {
  computePassReleaseVelocity, evaluateReceptionQuality, nextDet01, passSpeed, REBOUND_PASS_CFG,
} from '../sim/reboundPass';
import {
  clampPointOutsideBothCreases, clampPointOutsideBothGoals, clampPointToRink, collidePuckOutsideGoal, containPuckInsideGoal, puckInCrease,
  SKATER_WALL_MARGIN,
} from '../sim/rinkBounds';
import { redirectVelocity } from '../sim/shot';
import {
  MAX_SKATERS, S_CATCHES_RIGHT, S_EYE, S_GOALIE, S_LOOK, S_LIGHT, S_MOOD, S_PARTS, S_PUCK, S_PUCK_TILT, S_SKATERS, SKATER_FIELDS,
} from '../sim/snapshot';
import { boxNormal, sweep } from '../sim/shapes';

export type OtTeam = 'home' | 'away'; // home defends +89 & attacks -89; away defends -89 & attacks +89
export type OtTendency = 'playmaker' | 'scorer' | 'speedster' | 'defender' | 'patient' | 'forechecker';
export type OtPuckState = 'faceoff' | 'controlled' | 'corral' | 'passFlight' | 'shotFlight' | 'loose' | 'covered' | 'goal';
export type OtPhase = 'faceoff' | 'live' | 'stoppage' | 'goal';
export type OtRole = 'carrier' | 'support1' | 'support2' | 'pressure' | 'laneCover' | 'slotSafety' | 'pursuer';

export interface OtSkater {
  idx: number;
  id: string;
  team: OtTeam;
  tendency: OtTendency;
  x: number;
  y: number;
  vx: number;
  vy: number;
  fc: number;
  fs: number;
  maxSpeed: number;
  role: OtRole;
  targetX: number;
  targetY: number;
  decision: string;
  decisionUntil: number;
  cooldown: number;
  reactUntil: number;
  anim: number;
  /** After the winning goal, for drawing: 1 celebrating, -1 beaten. */
  mood: number;
  animUntil: number;
}

export interface OtFarGoalie {
  x: number;
  y: number;
  vx: number;
  vy: number;
  yaw: number;
  down: number; // 0 standing .. 1 butterfly
  coverCooldown: number;
  holdUntil: number;
}

export interface OtEvent {
  tick: number;
  kind: 'stick' | 'puck' | 'post' | 'skate' | 'net' | 'board' | 'whistle' | 'goal';
  strength: number;
  x: number;
  y: number;
}

export interface OtStats {
  passes: number;
  passesCompleted: number;
  passesIntercepted: number;
  passesBobbled: number;
  passesSlipped: number;
  passesFailedControl: number;
  shotsOnGoal: number;
  missedShots: number;
  blockedShots: number;
  saves: number;
  /** Away shots stopped by the home goalie (the player); `saves` counts both goalies. */
  homeSaves: number;
  rebounds: number;
  looseRecoveries: number;
  breakaways: number;
  twoOnOnes: number;
  threeOnTwos: number;
  possessionChanges: number;
  goals: number;
  elapsedS: number;
}

export interface OvertimeSim {
  cfg: SimConfig;
  difficulty: Difficulty;
  seed: number;
  rngBox: Uint32Array;
  tick: number;
  phase: OtPhase;
  puckState: OtPuckState;
  puck: Puck;
  skaters: OtSkater[];
  homeGoalie: GoalieState; // real 8-box goalie defending +89 (player-controlled or AI)
  awayGoalie: OtFarGoalie; // autonomous goalie defending -89
  carrier: number;
  lastTouchTeam: OtTeam | null;
  lastTouchIdx: number;
  corralUntil: number;
  passFrom: number;
  passTarget: number;
  passStartTick: number;
  passUntil: number;
  passClosestDist: number;
  passIsDrop: boolean;
  shotTeam: OtTeam | null;
  shotPendingUntil: number;
  shotTick: number;
  faceoffX: number;
  faceoffY: number;
  faceoffDropTick: number;
  stoppageUntil: number;
  stoppageReason: string;
  scoreHome: number;
  scoreAway: number;
  winner: OtTeam | null;
  /** The winning goal's tick, and everyone's way to the bench once the celebration is over. */
  goalTick: number;
  bench: Bench | null;
  winningScorer: string | null;
  lastPkVx: number;
  lastPkVy: number;
  hasLastPkVel: boolean;
  rushCooldownTick: number;
  tacticalPhase: string;
  events: OtEvent[];
  stats: OtStats;
}

const GX = RINK.goalLineX; // 89
const MAX_X = RINK.halfLength - SKATER_WALL_MARGIN; // 97.8
const MAX_Y = RINK.halfWidth - SKATER_WALL_MARGIN;  // 40.3
const wallTmp = new Float64Array(4);
const passVelTmp = new Float64Array(2);
const shotVelTmp = new Float64Array(3);
const nrmTmp = new Float64Array(3);
const velStepTmp = new Float64Array(2);
const faceStepTmp = new Float64Array(2);
const aiGoalieInp: InputState = { keys: 0, aimLat: 0, aimH: 0 };
const shotCtx: GoalieShotContext = { inFlightShot: false, canRead: false, predLat: 0, predZ: 2 };

function dist(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx, dy = ay - by;
  return Math.sqrt(dx * dx + dy * dy);
}

function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  if (l2 < 1e-6) return dist(px, py, ax, ay);
  const u = clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1);
  return dist(px, py, ax + dx * u, ay + dy * u);
}

/** Attacking direction along X: home attacks -89 (-1), away attacks +89 (+1). */
const attDir = (team: OtTeam): number => (team === 'away' ? 1 : -1);
const targetGoalX = (team: OtTeam): number => (team === 'away' ? GX : -GX);
const ownGoalX = (team: OtTeam): number => (team === 'away' ? -GX : GX);

function makeSkater(idx: number, id: string, team: OtTeam, tendency: OtTendency, x: number, y: number, maxSpeed: number, speedScale: number): OtSkater {
  const dir = attDir(team);
  return {
    idx, id, team, tendency, x, y, vx: 0, vy: 0, fc: dir, fs: 0, maxSpeed: maxSpeed * speedScale,
    role: 'support1', targetX: x, targetY: y, decision: 'faceoff', decisionUntil: 0,
    cooldown: 0, reactUntil: 0, anim: 0, mood: 0, animUntil: 0,
  };
}

function positionForFaceoff(sim: OvertimeSim, fx: number, fy: number): void {
  const s = sim.skaters;
  const set = (i: number, x: number, y: number, fc: number) => {
    const k = s[i]!;
    k.x = clamp(x, -MAX_X + 2, MAX_X - 2);
    k.y = clamp(y, -MAX_Y + 2, MAX_Y - 2);
    k.vx = 0; k.vy = 0; k.fc = fc; k.fs = 0;
    k.targetX = k.x; k.targetY = k.y;
    k.cooldown = sim.tick + 12;
    k.reactUntil = sim.tick;
    k.decision = 'faceoff';
  };
  // Home (white, defends +89, attacks -89) lines up on +X side of dot
  set(0, fx + 3.2, fy, -1);
  set(1, fx + 9.5, clamp(fy + 14, -30, 30), -1);
  set(2, fx + 15.5, clamp(fy - 12, -30, 30), -1);
  // Away (red, defends -89, attacks +89) lines up on -X side of dot
  set(3, fx - 3.2, fy, 1);
  set(4, fx - 9.5, clamp(fy - 14, -30, 30), 1);
  set(5, fx - 15.5, clamp(fy + 12, -30, 30), 1);

  sim.puck.x = fx; sim.puck.y = fy; sim.puck.z = PUCK_REST_Z;
  sim.puck.vx = 0; sim.puck.vy = 0; sim.puck.vz = 0; sim.puck.onIce = true;
  sim.carrier = -1;
  sim.passFrom = -1;
  sim.passTarget = -1;
  sim.shotTeam = null;
  sim.puckState = 'faceoff';
  sim.phase = 'faceoff';
  sim.faceoffX = fx;
  sim.faceoffY = fy;
  sim.faceoffDropTick = sim.tick + Math.round(0.65 * TICK_HZ);
  sim.hasLastPkVel = false;
  sim.tacticalPhase = 'Faceoff';
}

export function createOvertimeSim(seed: number, difficulty: Difficulty = 'college', cfg: SimConfig = DEFAULT_CONFIG, catches: Catches = 'L'): OvertimeSim {
  const rngBox = new Uint32Array([(seed ^ 0x9e3779b9) >>> 0 || 1]);
  const sc = cfg.skating.otSpeedScale * cfg.difficulty[difficulty].tempoScale;
  const skaters: OtSkater[] = [
    makeSkater(0, 'H_C', 'home', 'playmaker', 3.2, 0, 32.0, sc),
    makeSkater(1, 'H_W', 'home', 'scorer', 9.5, 14, 33.2, sc),
    makeSkater(2, 'H_D', 'home', 'defender', 15.5, -12, 29.8, sc),
    makeSkater(3, 'A_C', 'away', 'speedster', -3.2, 0, 32.6, sc),
    makeSkater(4, 'A_W', 'away', 'scorer', -9.5, -14, 33.0, sc),
    makeSkater(5, 'A_D', 'away', 'patient', -15.5, 12, 29.6, sc),
  ];
  const sim: OvertimeSim = {
    cfg, difficulty, seed, rngBox,
    tick: 0,
    phase: 'faceoff',
    puckState: 'faceoff',
    puck: makePuck(0, 0),
    skaters,
    homeGoalie: createGoalie(cfg, cfg.goalie.heightFt, catches),
    awayGoalie: { x: -GX + 3.0, y: 0, vx: 0, vy: 0, yaw: 0, down: 0, coverCooldown: 0, holdUntil: -1 },
    carrier: -1,
    lastTouchTeam: null,
    lastTouchIdx: -1,
    corralUntil: -1,
    passFrom: -1,
    passTarget: -1,
    passStartTick: -1,
    passUntil: -1,
    passClosestDist: 99,
    passIsDrop: false,
    shotTeam: null,
    shotPendingUntil: -1,
    shotTick: -1,
    faceoffX: 0,
    faceoffY: 0,
    faceoffDropTick: Math.round(0.65 * TICK_HZ),
    stoppageUntil: -1,
    stoppageReason: '',
    scoreHome: 0,
    scoreAway: 0,
    winner: null,
    goalTick: -1,
    bench: null,
    winningScorer: null,
    lastPkVx: 0,
    lastPkVy: 0,
    hasLastPkVel: false,
    rushCooldownTick: 0,
    tacticalPhase: 'Opening faceoff',
    events: [],
    stats: {
      passes: 0, passesCompleted: 0, passesIntercepted: 0, passesBobbled: 0,
      passesSlipped: 0, passesFailedControl: 0, shotsOnGoal: 0, missedShots: 0,
      blockedShots: 0, saves: 0, homeSaves: 0, rebounds: 0, looseRecoveries: 0,
      breakaways: 0, twoOnOnes: 0, threeOnTwos: 0, possessionChanges: 0,
      goals: 0, elapsedS: 0,
    },
  };
  positionForFaceoff(sim, 0, 0);
  return sim;
}

/** Generate autonomous AI input for the Home goalie (+89) when in Broadcast/Watch mode or Node tests. */
function computeAiHomeGoalieInput(sim: OvertimeSim, out: InputState): void {
  const g = sim.homeGoalie, pk = sim.puck;
  out.keys = 0; out.aimLat = 0; out.aimH = 0;
  // Square up on the puck-to-net line with realistic NHL crease depth.
  const dNet = dist(pk.x, pk.y, GX, 0);
  const depth = pk.x > 0 ? clamp(1.8 + Math.min(35, dNet) * 0.08, 1.8, 4.6) : 1.6;
  const gx = GX - depth;
  const gy = clamp(pk.y * (depth / Math.max(4, GX - pk.x)), -2.6, 2.6);
  const dx = gx - g.x, dy = gy - g.y;
  // Goalie local: +fwd = -X, +right = +Y
  if (dx < -0.25) out.keys |= KEY.OUT;
  else if (dx > 0.25) out.keys |= KEY.IN;
  if (dy > 0.22) out.keys |= KEY.RIGHT;
  else if (dy < -0.22) out.keys |= KEY.LEFT;

  // Drop into butterfly or react with glove when a shot comes into the Home end.
  const incoming = sim.puckState === 'shotFlight' && pk.vx > 14 && pk.x > 25;
  if (incoming && dNet < 28) {
    if (pk.z < 1.55) out.keys |= KEY.BUTTERFLY;
    else out.keys |= KEY.COVER;
  } else if (sim.puckState === 'loose' && dist(pk.x, pk.y, g.x, g.y) < 3.4 && Math.abs(pk.vx) + Math.abs(pk.vy) < 18) {
    out.keys |= KEY.COVER;
  }
}

/** Autonomous Away goalie (-89) movement, save/rebound/cover, and puck-playing outlet pass. */
function stepAwayGoalie(sim: OvertimeSim): void {
  const g = sim.awayGoalie, pk = sim.puck, t = sim.tick;
  const dNet = dist(pk.x, pk.y, -GX, 0);
  const depth = pk.x < 0 ? clamp(1.8 + Math.min(35, dNet) * 0.08, 1.8, 4.5) : 1.6;
  const reading = sim.puckState === 'shotFlight' && t < sim.shotTick + (sim.cfg.overtime.farGoalieReactSeconds / sim.cfg.difficulty[sim.difficulty].speedScale) * TICK_HZ;
  const tx = reading ? g.x : -GX + depth;
  const ty = reading ? g.y : clamp(pk.y * (depth / Math.max(4, pk.x + GX)), -2.6, 2.6);
  const maxSpd = 12.5;
  const dvx = clamp((tx - g.x) * 6.0, -maxSpd, maxSpd);
  const dvy = clamp((ty - g.y) * 6.0, -maxSpd, maxSpd);
  g.vx += (dvx - g.vx) * 10 * DT;
  g.vy += (dvy - g.vy) * 10 * DT;
  g.x = clamp(g.x + g.vx * DT, -GX + 1.0, -GX + 5.5);
  g.y = clamp(g.y + g.vy * DT, -3.2, 3.2);
  g.yaw = clamp(Math.atan2(pk.y - g.y, Math.max(1.5, pk.x - g.x)), -0.95, 0.95);

  const incoming = sim.puckState === 'shotFlight' && pk.vx < -12 && pk.x < -15;
  const wantDown = incoming && !reading && dNet < 24 && pk.z < 1.8 ? 1 : 0;
  g.down += (wantDown - g.down) * 10 * DT;

  // Stop anything heading in: a shot, or a loose puck or missed pass sliding toward the net
  const shot = sim.puckState === 'shotFlight';
  if ((shot || sim.puckState === 'loose' || sim.puckState === 'passFlight') && pk.vx < -5 && pk.x < -GX + 6.5 && pk.x > -GX - 0.5) {
    const dy = Math.abs(pk.y - g.y);
    const reachY = sim.cfg.overtime.farGoalieReachFt + g.down * 0.85;
    const reachZ = g.down > 0.5 ? 2.55 : 3.55;
    const dCenter = dist(pk.x, pk.y, g.x, g.y);
    if (dCenter < 2.2 && dy < reachY && pk.z < reachZ) {
      if (shot) sim.stats.saves++;
      sim.events.push({ tick: t, kind: 'puck', strength: 0.7, x: pk.x, y: pk.y });
      // Cover vs realistic rebound into corner/slot
      const speed = Math.sqrt(pk.vx * pk.vx + pk.vy * pk.vy);
      if (speed < 55 && dy < 0.9 && nextDet01(sim.rngBox) < 0.28) {
        triggerCover(sim, -GX + 16, pk.y >= 0 ? 22 : -22, 'Away goalie cover');
        return;
      }
      if (shot) sim.stats.rebounds++;
      const side = pk.y >= g.y ? 1 : -1;
      const rebSpd = clamp(speed * 0.34, 16, 36);
      launchPuck(pk, rebSpd * 0.72, side * rebSpd * 0.78, pk.z > 1.2 ? 3.5 : 1.0);
      sim.puckState = 'loose';
      sim.shotTeam = null;
      triggerReactionLatency(sim);
      return;
    }
  }

  // Loose crease puck cover or quick outlet pass to an open Away teammate
  if (sim.puckState === 'loose' && t >= g.coverCooldown && dist(pk.x, pk.y, g.x, g.y) < 3.0 && pk.z < 0.8) {
    const sp = Math.sqrt(pk.vx * pk.vx + pk.vy * pk.vy);
    if (sp < 24) {
      // Check if an Away skater is open for a quick puck-playing outlet
      let nearestHome = 99;
      for (let i = 0; i < 3; i++) nearestHome = Math.min(nearestHome, dist(pk.x, pk.y, sim.skaters[i]!.x, sim.skaters[i]!.y));
      if (nearestHome > 9.5) {
        let mate = 5;
        let bestD = 999;
        for (let i = 3; i < 6; i++) {
          const dd = dist(g.x, g.y, sim.skaters[i]!.x, sim.skaters[i]!.y);
          if (dd < bestD) { bestD = dd; mate = i; }
        }
        const m = sim.skaters[mate]!;
        const dx = m.x - pk.x, dy = m.y - pk.y;
        const l = Math.sqrt(dx * dx + dy * dy) || 1;
        launchPuck(pk, (dx / l) * 44, (dy / l) * 44, 0);
        g.coverCooldown = t + Math.round(1.2 * TICK_HZ);
        sim.puckState = 'passFlight';
        sim.passFrom = -1;
        sim.passTarget = mate;
        sim.passStartTick = t;
        sim.passUntil = t + Math.round(1.0 * TICK_HZ);
        sim.passClosestDist = bestD;
        sim.events.push({ tick: t, kind: 'stick', strength: 0.45, x: pk.x, y: pk.y });
      } else {
        triggerCover(sim, -GX + 16, pk.y >= 0 ? 22 : -22, 'Away goalie cover');
      }
    }
  }
}

function triggerCover(sim: OvertimeSim, fx: number, fy: number, reason: string): void {
  sim.puckState = 'covered';
  sim.phase = 'stoppage';
  sim.carrier = -1;
  sim.passTarget = -1;
  sim.shotTeam = null;
  sim.puck.vx = 0; sim.puck.vy = 0; sim.puck.vz = 0;
  sim.faceoffX = fx;
  sim.faceoffY = fy;
  sim.stoppageReason = reason;
  sim.stoppageUntil = sim.tick + Math.round(1.15 * TICK_HZ);
  sim.tacticalPhase = `Whistle (${reason})`;
  sim.events.push({ tick: sim.tick, kind: 'whistle', strength: 0.8, x: sim.puck.x, y: sim.puck.y });
}

function triggerReactionLatency(sim: OvertimeSim): void {
  const pk = sim.puck, t = sim.tick;
  for (let i = 0; i < 6; i++) {
    if (i === sim.carrier) continue;
    const k = sim.skaters[i]!;
    const dx = pk.x - k.x, dy = pk.y - k.y;
    const d = Math.sqrt(dx * dx + dy * dy) || 1;
    const faceDot = k.fc * (dx / d) + k.fs * (dy / d);
    // Skaters already looking right at a nearby puck react almost immediately instead of drifting past it.
    if (d < 9.0 && faceDot > 0.35) continue;
    const reactS = clamp(0.065 + (0.6 - faceDot) * 0.032 + clamp(d / 90, 0, 1) * 0.025, 0.05, 0.13);
    const until = t + Math.round(reactS * TICK_HZ);
    if (until > k.reactUntil) k.reactUntil = until;
  }
}

/** Whoever on the winning team touched the puck last, or their center if it went in off the other team. */
const scorerIdx = (sim: OvertimeSim): number => (
  sim.lastTouchIdx >= 0 && sim.skaters[sim.lastTouchIdx]!.team === sim.winner ? sim.lastTouchIdx : sim.winner === 'home' ? 0 : 3
);

function registerGoal(sim: OvertimeSim, scoringTeam: OtTeam): void {
  if (sim.phase === 'goal' || sim.winner) return;
  sim.phase = 'goal';
  sim.puckState = 'goal';
  sim.winner = scoringTeam;
  sim.goalTick = sim.tick;
  if (scoringTeam === 'home') sim.scoreHome++;
  else sim.scoreAway++;
  sim.stats.goals++;
  const scorer = sim.skaters[scorerIdx(sim)]!.id;
  sim.winningScorer = scorer;
  sim.tacticalPhase = `OT WINNER — ${scoringTeam.toUpperCase()} (${scorer})`;
  sim.events.push({ tick: sim.tick, kind: 'net', strength: 0.9, x: sim.puck.x, y: sim.puck.y });
  sim.events.push({ tick: sim.tick, kind: 'goal', strength: 1.0, x: sim.puck.x, y: sim.puck.y });
}

/** The first seconds after the opening faceoff: the winners regroup and the other team drops back. */
const settling = (sim: OvertimeSim): boolean => sim.stats.elapsedS < sim.cfg.overtime.settleSeconds;

/** Assign dynamic 3-on-3 triangle offensive roles and staggered defensive roles. */
function assignRolesAndTargets(sim: OvertimeSim): void {
  const pk = sim.puck, sk = sim.skaters;

  if (sim.phase === 'goal') {
    // Celebration: the scorer goes to the side boards and the winners gather around them; the losing team coasts.
    const C = sim.cfg.skating.playOn;
    const scIdx = scorerIdx(sim);
    const sx = sk[scIdx]!.x, sy = sk[scIdx]!.y;
    for (let i = 0; i < 6; i++) {
      const k = sk[i]!;
      if (k.team === sim.winner) {
        if (i !== scIdx) {
          k.mood = approach(k.mood, cheerFor(huddleSpot(k.x, k.y, sx, sy, C.huddleFt, velStepTmp)), C.moodRate * DT);
          k.targetX = velStepTmp[0]!;
          k.targetY = velStepTmp[1]!;
        } else {
          k.mood = approach(k.mood, 1, C.moodRate * DT);
          if (k.decision !== 'celebrate') {
            const m = sx < 0 ? -1 : 1;
            k.targetX = m * clamp(sx * m - C.celebrateGlideFt, C.celebrateX[0], C.celebrateX[1]);
            k.targetY = sy < 0 ? -C.celebrateY : C.celebrateY;
          }
        }
        k.decision = 'celebrate';
      } else {
        k.targetX = k.x;
        k.targetY = k.y;
        k.decision = 'dejected';
        k.mood = approach(k.mood, -1, C.moodRate * DT);
      }
    }
    return;
  }

  const posTeam: OtTeam | null = sim.carrier >= 0
    ? sk[sim.carrier]!.team
    : (sim.puckState === 'passFlight' && sim.passTarget >= 0 ? sk[sim.passTarget]!.team : null);

  if (!posTeam) {
    // Loose puck / shot flight: 1 committed primary pursuer per team (lowest ETA + cooldown-aware),
    // 2nd jumps in to support tight battles or opens a lane, 3rd holds defensive depth.
    const t = sim.tick;
    for (const team of ['home', 'away'] as const) {
      const base = team === 'home' ? 0 : 3;
      const ownGx = ownGoalX(team);
      let p1 = base, bestScore = 1e9, bestD = 1e9;
      for (let i = base; i < base + 3; i++) {
        const k = sk[i]!;
        const dNow = dist(k.x, k.y, pk.x, pk.y);
        const leadS = clamp(dNow / 42, 0.04, 0.22);
        const lx = clamp(pk.x + pk.vx * leadS, -MAX_X + 2, MAX_X - 2);
        const ly = clamp(pk.y + pk.vy * leadS, -MAX_Y + 2, MAX_Y - 2);
        const d = dist(k.x, k.y, lx, ly);
        const vAlign = d > 0.5 ? (k.vx * ((lx - k.x) / d) + k.vy * ((ly - k.y) / d)) / k.maxSpeed : 0;
        const cdPen = t < k.cooldown ? 14.0 : 0;
        const score = d - vAlign * 4.5 + cdPen;
        if (score < bestScore) { bestScore = score; p1 = i; bestD = dNow; }
      }
      const others = [base, base + 1, base + 2].filter((i) => i !== p1);
      // Closer of the other two to own goal holds defensive safety
      const d0 = Math.abs(sk[others[0]!]!.x - ownGx);
      const d1 = Math.abs(sk[others[1]!]!.x - ownGx);
      const safe = d0 < d1 ? others[0]! : others[1]!;
      const sup = safe === others[0]! ? others[1]! : others[0]!;

      const p1Lead = clamp(bestD / 44, 0.03, 0.20);
      sk[p1]!.role = 'pursuer';
      sk[p1]!.targetX = clamp(pk.x + pk.vx * p1Lead, -MAX_X + 1.5, MAX_X - 1.5);
      sk[p1]!.targetY = clamp(pk.y + pk.vy * p1Lead, -MAX_Y + 1.5, MAX_Y - 1.5);

      // If the loose puck is a tight battle near the boards/crease, support closes in aggressively.
      const supD = dist(sk[sup]!.x, sk[sup]!.y, pk.x, pk.y);
      sk[sup]!.role = 'support1';
      if (supD < 16 && bestD > 5.5) {
        sk[sup]!.targetX = clamp(pk.x + attDir(team) * 4.5, -MAX_X + 4, MAX_X - 4);
        sk[sup]!.targetY = clamp(pk.y + (pk.y >= 0 ? -5.5 : 5.5), -MAX_Y + 4, MAX_Y - 4);
      } else {
        sk[sup]!.targetX = clamp(pk.x + attDir(team) * 12, -MAX_X + 6, MAX_X - 6);
        sk[sup]!.targetY = clamp(-pk.y * 0.6, -22, 22);
      }

      sk[safe]!.role = 'slotSafety';
      sk[safe]!.targetX = clamp((pk.x + ownGx) * 0.50, -MAX_X + 10, MAX_X - 10);
      sk[safe]!.targetY = clamp(pk.y * 0.35, -14, 14);
    }
    return;
  }

  // Detect numerical advantages (breakaway, 2-on-1, 3-on-2) for telemetry & tactical phase.
  const dir = attDir(posTeam);
  const attBase = posTeam === 'home' ? 0 : 3;
  const defBase = posTeam === 'home' ? 3 : 0;
  const goalX = targetGoalX(posTeam);
  const cIdx = sim.carrier >= 0 ? sim.carrier : sim.passTarget;
  const carrier = sk[cIdx]!;
  let attAhead = 0, defAhead = 0;
  for (let i = attBase; i < attBase + 3; i++) if ((sk[i]!.x - carrier.x) * dir >= -14) attAhead++;
  for (let i = defBase; i < defBase + 3; i++) if ((sk[i]!.x - carrier.x) * dir > -4) defAhead++;

  if (sim.tick > sim.rushCooldownTick && (carrier.x * dir) > 10 && (carrier.x * dir) < 72) {
    if (attAhead === 1 && defAhead === 0) { sim.stats.breakaways++; sim.rushCooldownTick = sim.tick + 480; sim.tacticalPhase = `Breakaway (${posTeam})`; }
    else if (attAhead === 2 && defAhead === 1) { sim.stats.twoOnOnes++; sim.rushCooldownTick = sim.tick + 480; sim.tacticalPhase = `2-on-1 rush (${posTeam})`; }
    else if (attAhead === 3 && defAhead === 2) { sim.stats.threeOnTwos++; sim.rushCooldownTick = sim.tick + 480; sim.tacticalPhase = `3-on-2 rush (${posTeam})`; }
    else sim.tacticalPhase = (carrier.x * dir) > 35 ? `OZ attack (${posTeam})` : `Transition (${posTeam})`;
  }

  // Offensive triangle: carrier + support1 (wide/far-post lane) + support2 (trailer/high safety).
  const attMates = [attBase, attBase + 1, attBase + 2].filter((i) => i !== cIdx);
  const leadMate = (sk[attMates[0]!]!.x - sk[attMates[1]!]!.x) * dir >= 0 ? attMates[0]! : attMates[1]!;
  const trailMate = leadMate === attMates[0]! ? attMates[1]! : attMates[0]!;
  const cSide = carrier.y >= 0 ? 1 : -1;

  carrier.role = 'carrier';
  if (sim.puckState === 'passFlight') {
    carrier.targetX = clamp(pk.x + pk.vx * 0.25, -MAX_X + 2, MAX_X - 2);
    carrier.targetY = clamp(pk.y + pk.vy * 0.25, -MAX_Y + 2, MAX_Y - 2);
  } else if (carrier.decision === 'regroup' && settling(sim)) {
    carrier.targetX = -dir * 32;
    carrier.targetY = cIdx % 3 === 1 ? 12 : -12;
  } else if (carrier.decision === 'regroup') {
    carrier.targetX = clamp(carrier.x - dir * 24, -65, 65);
    carrier.targetY = clamp(-cSide * 18, -28, 28);
  } else if (carrier.decision === 'cycle') {
    carrier.targetX = clamp(goalX - dir * 10, -MAX_X + 4, MAX_X - 4);
    carrier.targetY = clamp(cSide * 26, -32, 32);
  } else {
    // Attack open ice toward the high slot / circle, steering away from defenders.
    let tx = clamp(carrier.x + dir * 24, -GX + 12, GX - 12);
    let ty = Math.abs(carrier.y) > 16 ? cSide * 12 : cSide * 8;
    for (let d = defBase; d < defBase + 3; d++) {
      const dd = dist(carrier.x, carrier.y, sk[d]!.x, sk[d]!.y);
      if (dd < 11 && dd > 0.1) {
        const w = (11 - dd) / 11;
        tx += ((carrier.x - sk[d]!.x) / dd) * w * 7;
        ty += ((carrier.y - sk[d]!.y) / dd) * w * 9;
      }
    }
    carrier.targetX = clamp(tx, -MAX_X + 4, MAX_X - 4);
    carrier.targetY = clamp(ty, -MAX_Y + 4, MAX_Y - 4);
  }

  // Support 1: opposite-side diagonal/far-post passing lane (timed cleanly without running into carrier).
  const s1 = sk[leadMate]!;
  s1.role = 'support1';
  s1.targetX = clamp(carrier.x + dir * 14, -GX + 10, GX - 10);
  s1.targetY = clamp(-cSide * 15, -28, 28);

  // Support 2: trailing drop-pass / high-zone safety valve ready to defend on turnover.
  const s2 = sk[trailMate]!;
  s2.role = 'support2';
  s2.targetX = clamp(carrier.x - dir * 18, -GX + 18, GX - 18);
  s2.targetY = clamp(cSide * 11, -24, 24);

  // Defensive staggered structure: 1 pressure on carrier, 1 lane cover on leadMate, 1 central/slot safety.
  let pressIdx = defBase, bestP = 1e9;
  for (let d = defBase; d < defBase + 3; d++) {
    const dd = dist(sk[d]!.x, sk[d]!.y, carrier.x, carrier.y);
    if (dd < bestP) { bestP = dd; pressIdx = d; }
  }
  const defOthers = [defBase, defBase + 1, defBase + 2].filter((d) => d !== pressIdx);
  const dA = dist(sk[defOthers[0]!]!.x, sk[defOthers[0]!]!.y, s1.x, s1.y);
  const dB = dist(sk[defOthers[1]!]!.x, sk[defOthers[1]!]!.y, s1.x, s1.y);
  const laneIdx = dA < dB ? defOthers[0]! : defOthers[1]!;
  const safeIdx = laneIdx === defOthers[0]! ? defOthers[1]! : defOthers[0]!;

  // Pressure defender actively closes the gap on the carrier and angles them toward the boards.
  sk[pressIdx]!.role = 'pressure';
  sk[pressIdx]!.targetX = clamp(carrier.x + dir * (settling(sim) ? 26 : 2.1), -GX + 6, GX - 6);
  sk[pressIdx]!.targetY = clamp(carrier.y * 0.92, -32, 32);

  // Lane-cover defender protects the cross-ice passing lane to support1.
  sk[laneIdx]!.role = 'laneCover';
  sk[laneIdx]!.targetX = clamp((s1.x + goalX - dir * 10) * 0.55, -GX + 8, GX - 8);
  sk[laneIdx]!.targetY = clamp((s1.y + carrier.y * 0.3) * 0.72, -22, 22);

  // Slot safety protects the middle of the ice and trails support2.
  sk[safeIdx]!.role = 'slotSafety';
  sk[safeIdx]!.targetX = clamp(goalX - dir * 18, -GX + 10, GX - 10);
  sk[safeIdx]!.targetY = clamp(carrier.y * 0.25, -10, 10);
}

/** Carrier contextual decision-making (carry, short/cross-ice/drop/regroup pass, shoot). */
function evaluateCarrierAction(sim: OvertimeSim): void {
  const cIdx = sim.carrier;
  if (cIdx < 0 || sim.tick < sim.corralUntil) return;
  const c = sim.skaters[cIdx]!;
  if (sim.tick < c.decisionUntil) return;

  const dir = attDir(c.team);
  // The opening faceoff winners take the puck back and set up, as real 3-on-3 teams do, rather than race straight in.
  if (settling(sim) && c.x * dir < 20) {
    c.decision = 'regroup';
    c.decisionUntil = sim.tick + Math.round(0.2 * TICK_HZ);
    return;
  }
  const goalX = targetGoalX(c.team);
  const defBase = c.team === 'home' ? 3 : 0;
  const attBase = c.team === 'home' ? 0 : 3;
  const dGoal = dist(c.x, c.y, goalX, 0);
  const goalDx = (goalX - c.x) * dir;
  const cosAngle = goalDx > 0.5 ? goalDx / Math.max(1, dGoal) : -1;

  // Check defensive pressure & shooting-lane openness
  let nearestDef = 99;
  let shotLaneClear = 99;
  for (let d = defBase; d < defBase + 3; d++) {
    const def = sim.skaters[d]!;
    const dd = dist(c.x, c.y, def.x, def.y);
    if (dd < nearestDef) nearestDef = dd;
    if ((def.x - c.x) * dir > 0 && (goalX - def.x) * dir > 0) {
      const sd = segDist(def.x, def.y, c.x, c.y, goalX, 0);
      if (sd < shotLaneClear) shotLaneClear = sd;
    }
  }

  const dangerousShot = goalDx > 4 && dGoal < 38 && cosAngle > 0.48 && shotLaneClear > 1.85;
  const underPressure = nearestDef < 7.5;

  // Score both teammates for passing (short, lateral, cross-ice, drop, regroup)
  let bestMate = -1, bestScore = 1.5, bestIsDrop = false;
  for (let m = attBase; m < attBase + 3; m++) {
    if (m === cIdx) continue;
    const t = sim.skaters[m]!;
    const dp = dist(c.x, c.y, t.x, t.y);
    if (dp < 7 || dp > 72) continue;
    let lane = 99, open = 99;
    for (let d = defBase; d < defBase + 3; d++) {
      const def = sim.skaters[d]!;
      lane = Math.min(lane, segDist(def.x, def.y, c.x, c.y, t.x, t.y));
      open = Math.min(open, dist(t.x, t.y, def.x, def.y));
    }
    if (lane < 2.3) continue;
    // Never back along a line into their own net: a missed pass would score on their own goalie.
    const back = (c.x - t.x) * dir;
    if (back > 1 && Math.abs(c.y + ((t.y - c.y) * (c.x + dir * GX) * dir) / back) < sim.cfg.overtime.ownNetClearFt) continue;
    const isDrop = (t.x - c.x) * dir < -4 && dp < 26 && (c.x * dir) > 15;
    const crossIce = c.y * t.y < -12;
    const mateGoalD = dist(t.x, t.y, goalX, 0);
    let score = Math.min(12, lane) * 0.9 + Math.min(12, open) * 0.85;
    if (mateGoalD < dGoal - 4 && mateGoalD < 34) score += 9.5;
    if (crossIce && lane > 4.5 && mateGoalD < 38) score += 6.5;
    if (isDrop && underPressure) score += 5.5;
    if (c.tendency === 'playmaker') score += 2.5;
    if (c.tendency === 'scorer' && dangerousShot) score -= 3.5;
    if (score > bestScore) { bestScore = score; bestMate = m; bestIsDrop = isDrop; }
  }

  const roll = nextDet01(sim.rngBox);

  // 1. Dangerous scoring opportunity: ~55% shoot, ~25% pass to better mate, ~20% improve angle / carry
  if (dangerousShot) {
    const shootThreshold = c.tendency === 'scorer' ? 0.68 : c.tendency === 'playmaker' ? 0.44 : 0.55;
    if (roll < shootThreshold || bestMate < 0) {
      fireShot(sim, cIdx, goalX, nearestDef);
      return;
    }
    if (roll < shootThreshold + 0.25 && bestMate >= 0) {
      firePass(sim, cIdx, bestMate, nearestDef, bestIsDrop);
      return;
    }
    c.decision = 'improveAngle';
    c.decisionUntil = sim.tick + Math.round(0.28 * TICK_HZ);
    return;
  }

  // 2. Under significant pressure: short support / drop / regroup pass, carry-escape, or board cycle
  if (underPressure) {
    if (bestMate >= 0 && roll < 0.52) {
      firePass(sim, cIdx, bestMate, nearestDef, bestIsDrop);
      return;
    }
    if (roll < 0.72) {
      c.decision = (c.x * dir) > 35 ? 'cycle' : 'regroup';
      c.decisionUntil = sim.tick + Math.round(0.45 * TICK_HZ);
      return;
    }
    c.decision = 'carry';
    c.decisionUntil = sim.tick + Math.round(0.32 * TICK_HZ);
    return;
  }

  // 3. Open ice: carry (35%), pass (40%), regroup/delay (10%), long shot if lane open (15%)
  if (bestMate >= 0 && bestScore > 11 && roll < 0.42) {
    firePass(sim, cIdx, bestMate, nearestDef, bestIsDrop);
    return;
  }
  if (goalDx > 10 && dGoal < 46 && shotLaneClear > 3.5 && roll > 0.88) {
    fireShot(sim, cIdx, goalX, nearestDef);
    return;
  }
  c.decision = roll > 0.82 && (c.x * dir) > 20 ? 'regroup' : 'carry';
  c.decisionUntil = sim.tick + Math.round(0.38 * TICK_HZ);
}

function firePass(sim: OvertimeSim, fromIdx: number, toIdx: number, nearestDef: number, isDrop: boolean): void {
  const c = sim.skaters[fromIdx]!, r = sim.skaters[toIdx]!, pk = sim.puck;
  const dPass = dist(pk.x, pk.y, r.x, r.y);
  const baseFps = passSpeed(dPass, isDrop);
  const dx = r.x - pk.x, dy = r.y - pk.y;
  const l = Math.sqrt(dx * dx + dy * dy) || 1;
  const faceDot = c.fc * (dx / l) + c.fs * (dy / l);
  const crossIce = pk.y * r.y < -12;

  computePassReleaseVelocity(
    pk.x, pk.y, r.x, r.y, r.vx, r.vy, baseFps,
    nearestDef, faceDot, crossIce, sim.rngBox, passVelTmp,
  );
  pk.z = PUCK_REST_Z;
  pk.onIce = true;
  launchPuck(pk, passVelTmp[0]!, passVelTmp[1]!, 0);
  sim.carrier = -1;
  sim.puckState = 'passFlight';
  sim.passFrom = fromIdx;
  sim.passTarget = toIdx;
  sim.passStartTick = sim.tick;
  sim.passUntil = sim.tick + Math.round(1.15 * TICK_HZ);
  sim.passClosestDist = dPass;
  sim.passIsDrop = isDrop;
  sim.lastTouchTeam = c.team;
  sim.lastTouchIdx = fromIdx;
  c.cooldown = sim.tick + Math.round(0.55 * TICK_HZ);
  c.animUntil = sim.tick + Math.round(sim.cfg.skating.shotAnimSeconds * TICK_HZ);
  c.anim = 1;
  c.decision = isDrop ? `drop -> ${r.id}` : `pass -> ${r.id}`;
  c.decisionUntil = sim.tick + Math.round(0.35 * TICK_HZ);
  sim.stats.passes++;
  sim.events.push({ tick: sim.tick, kind: 'stick', strength: 0.45, x: pk.x, y: pk.y });
}

function fireShot(sim: OvertimeSim, fromIdx: number, goalX: number, nearestDef: number): void {
  const c = sim.skaters[fromIdx]!, pk = sim.puck;
  const diff = sim.cfg.difficulty[sim.difficulty];
  const baseMph = sim.cfg.play.reboundShotMph;
  const mph = clamp((baseMph - 8 + nextDet01(sim.rngBox) * 22) * diff.speedScale, 30, 92);
  const pressErr = (nearestDef < 6 ? 1.15 : 0.42) + diff.aimNoise * 1.1 + dist(pk.x, pk.y, goalX, 0) * sim.cfg.overtime.aimErrPerFt;
  const aimSide = nextDet01(sim.rngBox) < 0.5 ? 1 : -1;
  const ty = aimSide * (NET.halfWidth - 0.38) + (nextDet01(sim.rngBox) - 0.5) * pressErr * 1.4;
  const tz = clamp(0.45 + nextDet01(sim.rngBox) * (NET.height - 0.8), 0.2, NET.height + 0.4);
  if (goalX > 0) {
    redirectVelocity(sim.cfg, pk.x, pk.y, PUCK_REST_Z, mph * MPH_TO_FPS, ty, tz, shotVelTmp);
    launchPuck(pk, shotVelTmp[0]!, shotVelTmp[1]!, shotVelTmp[2]!);
  } else {
    // Mirror for Away goal at -89
    redirectVelocity(sim.cfg, -pk.x, pk.y, PUCK_REST_Z, mph * MPH_TO_FPS, ty, tz, shotVelTmp);
    launchPuck(pk, -shotVelTmp[0]!, shotVelTmp[1]!, shotVelTmp[2]!);
  }
  sim.carrier = -1;
  sim.puckState = 'shotFlight';
  sim.shotTeam = c.team;
  sim.shotTick = sim.tick;
  sim.shotPendingUntil = sim.tick + Math.round(1.6 * TICK_HZ);
  sim.lastTouchTeam = c.team;
  sim.lastTouchIdx = fromIdx;
  c.cooldown = sim.tick + Math.round(0.65 * TICK_HZ);
  c.animUntil = sim.tick + Math.round(sim.cfg.skating.shotAnimSeconds * TICK_HZ);
  c.anim = 1;
  c.decision = `shoot (${Math.round(mph)} mph)`;
  c.decisionUntil = sim.tick + Math.round(0.4 * TICK_HZ);
  sim.stats.shotsOnGoal++;
  sim.events.push({ tick: sim.tick, kind: 'stick', strength: 0.8, x: pk.x, y: pk.y });
}

const idleInp: InputState = { keys: 0, aimLat: 0, aimH: 0 };

/** After the celebration of the goal the winners go to their goalie, and then everyone to the bench. */
function walkOff(sim: OvertimeSim, input: InputState | null): void {
  const sk = sim.skaters, won = sim.winner === 'home' ? -1 : 1;
  sim.bench ??= createBench(sim.cfg, sk.length, new Float64Array(sk.flatMap((k) => [k.x, k.y, k.fc, k.fs])), new Float64Array(sk.flatMap((k) => [k.vx, k.vy])),
    sk.map((k) => k.mood), (i) => (sk[i]!.team === 'home' ? -1 : 1), sim.homeGoalie, sim.awayGoalie, won);
  updateGoalie(sim.homeGoalie, (sim.bench.party > 0 && input) || idleInp, true, won > 0 ? sim.cfg.skating.bench.meetX : 0, 0, sim.cfg, [], sim.tick, shotCtx); // back on their feet
  stepBench(sim.cfg, sim.bench);
  placeGoalies(sim.bench, sim.homeGoalie, sim.awayGoalie);
  const { pos, vel } = sim.bench;
  for (let i = 0; i < sk.length; i++) {
    const k = sk[i]!;
    k.x = pos[i * 4]!; k.y = pos[i * 4 + 1]!; k.fc = pos[i * 4 + 2]!; k.fs = pos[i * 4 + 3]!;
    k.vx = vel[i * 2]!; k.vy = vel[i * 2 + 1]!;
    k.mood = sim.bench.mood[i]!; k.anim = 0;
  }
  integratePuck(sim.puck, sim.cfg.physics, sim.cfg.puckMotion.vertFrac);
  containPuckInsideGoal(sim.puck, sim.winner === 'away' ? 1 : -1);
}

/** Advance the continuous 3-on-3 sudden-death overtime match by exactly 1 tick (1/240 s). */
export function stepOvertime(sim: OvertimeSim, homeGoalieInput: InputState | null = null): void {
  const t = sim.tick;
  const pk = sim.puck;

  if (sim.winner && t - sim.goalTick >= sim.cfg.skating.playOn.celebrateS * TICK_HZ) {
    walkOff(sim, homeGoalieInput);
    sim.tick++;
    return;
  }

  // 1. Update Home goalie (+89) via player controls or autonomous AI.
  let gInp: InputState;
  if (homeGoalieInput) {
    gInp = homeGoalieInput;
  } else {
    computeAiHomeGoalieInput(sim, aiGoalieInp);
    gInp = aiGoalieInp;
  }
  // As in every other mode, the glove button needs to know that a shot is on its way.
  shotCtx.inFlightShot = shotCtx.canRead = sim.puckState === 'shotFlight' && pk.vx > sim.cfg.goalie.gloveReact.minInFlightVx;
  if (shotCtx.inFlightShot) predictShot(shotCtx, sim.homeGoalie, pk, sim.cfg.physics.gravity);
  updateGoalie(sim.homeGoalie, gInp, true, pk.x, pk.y, sim.cfg, [], t, shotCtx);

  // 2. Stoppage & faceoff state transitions.
  if (sim.phase === 'stoppage') {
    if (t >= sim.stoppageUntil) positionForFaceoff(sim, sim.faceoffX, sim.faceoffY);
    sim.tick++;
    return;
  }
  if (sim.phase === 'faceoff') {
    if (t >= sim.faceoffDropTick) {
      sim.phase = 'live';
      sim.puckState = 'loose';
      const winHome = nextDet01(sim.rngBox) < 0.5;
      const dx = winHome ? 18 : -18;
      const tiedUntil = t + Math.round(sim.cfg.overtime.drawTieUpSeconds * TICK_HZ);
      for (let i = 0; i < 6; i++) if (i % 3 === 0 || (i < 3) !== winHome) sim.skaters[i]!.cooldown = tiedUntil;
      const dy = (nextDet01(sim.rngBox) - 0.5) * 14;
      launchPuck(pk, dx, dy, 0);
      sim.tacticalPhase = 'Live play';
      sim.events.push({ tick: t, kind: 'stick', strength: 0.5, x: pk.x, y: pk.y });
    }
    sim.tick++;
    return;
  }

  if (sim.phase === 'live') sim.stats.elapsedS += DT;

  // 3. Assign dynamic roles & steer all 6 skaters along shared skating kinematics.
  assignRolesAndTargets(sim);
  const skCfg = sim.cfg.skating;
  const animSpan = Math.max(1, skCfg.shotAnimSeconds * TICK_HZ);
  for (let i = 0; i < 6; i++) {
    const k = sim.skaters[i]!;
    k.anim = t < k.animUntil ? clamp((k.animUntil - t) / animSpan, 0, 1) : 0;
    const partying = k.decision === 'celebrate';
    const reacting = (t < k.reactUntil && sim.phase === 'live') || k.decision === 'dejected';
    const toX = k.targetX - k.x, toY = k.targetY - k.y;
    const toD = Math.sqrt(toX * toX + toY * toY);
    const isUrgent = k.role === 'pursuer' || k.role === 'pressure' || i === sim.carrier || i === sim.passTarget;
    const isDef = k.role === 'pressure' || k.role === 'laneCover' || k.role === 'slotSafety';
    const spdCap = i === sim.carrier ? k.maxSpeed * skCfg.carrierSpeedFactor : k.maxSpeed;
    const arriveR = partying ? 6 : isUrgent ? 1.2 : 3.2;
    let desVx = 0, desVy = 0;
    if (reacting) {
      desVx = k.vx * 0.90;
      desVy = k.vy * 0.90;
    } else if (toD > 0.2) {
      const sp = toD < arriveR ? spdCap * (toD / arriveR) : spdCap;
      desVx = (toX / toD) * sp;
      desVy = (toY / toD) * sp;
    }

    // Teammate/opponent spatial separation (reduced for pursuers contesting a loose puck)
    let sepX = 0, sepY = 0;
    for (let j = 0; j < 6; j++) {
      if (i === j) continue;
      const b = sim.skaters[j]!;
      const dx = k.x - b.x, dy = k.y - b.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      const minSep = partying && b.decision === 'celebrate' ? 2.4 : k.team === b.team ? 5.2 : (isUrgent ? 2.6 : 3.4);
      if (d < minSep && d > 0.05) {
        const push = ((minSep - d) / minSep) * (k.team === b.team ? 10.0 : 6.5);
        sepX += (dx / d) * push;
        sepY += (dy / d) * push;
      }
    }
    desVx += sepX; desVy += sepY;

    stepSkaterVelocity(k.vx, k.vy, desVx, desVy, spdCap, isUrgent, isDef, skCfg, velStepTmp);
    k.vx = velStepTmp[0]!;
    k.vy = velStepTmp[1]!;
    const vMag = Math.sqrt(k.vx * k.vx + k.vy * k.vy);

    const fromX = k.x, fromY = k.y;
    k.x = clamp(k.x + k.vx * DT, -MAX_X, MAX_X);
    k.y = clamp(k.y + k.vy * DT, -MAX_Y, MAX_Y);
    if (clampPointToRink(k.x, k.y, SKATER_WALL_MARGIN, wallTmp)) {
      k.x = wallTmp[0]!; k.y = wallTmp[1]!;
      const vn = k.vx * wallTmp[2]! + k.vy * wallTmp[3]!;
      if (vn < 0) { k.vx -= vn * wallTmp[2]!; k.vy -= vn * wallTmp[3]!; }
    }
    // Only a player going for a puck in the crease, or carrying it there, may enter it.
    if (!((i === sim.carrier || k.role === 'pursuer') && puckInCrease(Math.abs(pk.x), pk.y))
      && clampPointOutsideBothCreases(k.x, k.y, fromX, fromY, skCfg.creaseRoomFt, skCfg.creaseLeaveRate * DT, wallTmp)) {
      k.x = wallTmp[0]!; k.y = wallTmp[1]!;
      const vn = k.vx * wallTmp[2]! + k.vy * wallTmp[3]!;
      if (vn < 0) { k.vx -= vn * wallTmp[2]!; k.vy -= vn * wallTmp[3]!; }
    }
    if (clampPointOutsideBothGoals(k.x, k.y, wallTmp)) {
      k.x = wallTmp[0]!; k.y = wallTmp[1]!;
      const vn = k.vx * wallTmp[2]! + k.vy * wallTmp[3]!;
      if (vn < 0) { k.vx -= vn * wallTmp[2]!; k.vy -= vn * wallTmp[3]!; }
    }

    // Separate facing from velocity: face puck/net when defending or carrying, travel direction when sprinting.
    let fx = pk.x - k.x, fy = pk.y - k.y;
    if (partying) { // the group faces the scorer, and the scorer the first to arrive
      const m = sim.skaters[i === scorerIdx(sim) ? (i - i % 3) + (i + 1) % 3 : scorerIdx(sim)]!;
      fx = m.x - k.x; fy = m.y - k.y;
    } else if (i === sim.carrier) { fx = targetGoalX(k.team) - k.x; fy = -k.y; }
    else if (vMag > 11 && dist(k.x, k.y, pk.x, pk.y) > 16 && k.role !== 'pressure' && k.role !== 'laneCover') {
      fx = k.vx; fy = k.vy;
    }
    blendSkaterFacing(k.fc, k.fs, fx, fy, skCfg.faceBlend, faceStepTmp);
    k.fc = faceStepTmp[0]!;
    k.fs = faceStepTmp[1]!;
  }

  // Hard body-separation pass
  const minBody = skCfg.minBodySep;
  for (let i = 0; i < 6; i++) {
    const a = sim.skaters[i]!;
    for (let j = i + 1; j < 6; j++) {
      const b = sim.skaters[j]!;
      const dx = a.x - b.x, dy = a.y - b.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < minBody && d > 1e-4) {
        const half = (minBody - d) * 0.5;
        const ux = dx / d, uy = dy / d;
        const ax = a.x, ay = a.y, bx = b.x, by = b.y; // bumping never sends anyone further into a crease
        a.x += ux * half; a.y += uy * half;
        b.x -= ux * half; b.y -= uy * half;
        if (clampPointToRink(a.x, a.y, SKATER_WALL_MARGIN, wallTmp)) { a.x = wallTmp[0]!; a.y = wallTmp[1]!; }
        if (clampPointOutsideBothCreases(a.x, a.y, ax, ay, skCfg.creaseRoomFt, 0, wallTmp)) { a.x = wallTmp[0]!; a.y = wallTmp[1]!; }
        if (clampPointOutsideBothGoals(a.x, a.y, wallTmp)) { a.x = wallTmp[0]!; a.y = wallTmp[1]!; }
        if (clampPointToRink(b.x, b.y, SKATER_WALL_MARGIN, wallTmp)) { b.x = wallTmp[0]!; b.y = wallTmp[1]!; }
        if (clampPointOutsideBothCreases(b.x, b.y, bx, by, skCfg.creaseRoomFt, 0, wallTmp)) { b.x = wallTmp[0]!; b.y = wallTmp[1]!; }
        if (clampPointOutsideBothGoals(b.x, b.y, wallTmp)) { b.x = wallTmp[0]!; b.y = wallTmp[1]!; }
      }
    }
  }

  if (sim.phase === 'goal') {
    // Keep integrating the game-winning puck so it hits the back twine and settles strictly inside the net.
    integratePuck(pk, sim.cfg.physics, sim.cfg.puckMotion.vertFrac);
    containPuckInsideGoal(pk, sim.winner === 'away' ? 1 : -1);
    sim.tick++;
    return;
  }

  // 4. Puck physics, goal detection, Home goalie collision, and Away goalie AI.
  if (sim.carrier >= 0 && (sim.puckState === 'controlled' || sim.puckState === 'corral')) {
    const c = sim.skaters[sim.carrier]!;
    const handSign = sim.carrier % 2 === 0 ? 1 : -1;
    const stickLat = handSign * 0.65;
    pk.x = clamp(c.x + c.fc * 1.52 + c.fs * stickLat, -MAX_X + 0.5, MAX_X - 0.5);
    pk.y = clamp(c.y + c.fs * 1.52 - c.fc * stickLat, -MAX_Y + 0.5, MAX_Y - 0.5);
    pk.z = PUCK_REST_Z;
    pk.vx = c.vx; pk.vy = c.vy; pk.vz = 0; pk.onIce = true;

    // Home goalie poke check can strip an approaching carrier in the crease!
    if (sim.homeGoalie.pokeTicks > 0 && pk.x < GX && pk.z <= sim.cfg.goalie.poke.maxZ) {
      const g = sim.homeGoalie, P = sim.cfg.goalie.poke;
      const gdx = pk.x - g.x, gdy = pk.y - g.y;
      const fwd = gdx * g.fx + gdy * g.fy;
      const d2 = gdx * gdx + gdy * gdy;
      const bdx = pk.x - g.world[6 * 3]!, bdy = pk.y - g.world[6 * 3 + 1]!;
      if (fwd > 0.2 && (d2 <= P.reachFt * P.reachFt || bdx * bdx + bdy * bdy <= 2.4 * 2.4)) {
        const side = pk.y >= 0 ? 1 : -1;
        launchPuck(pk, -36, side * 34, 2.5);
        sim.carrier = -1;
        sim.puckState = 'loose';
        c.cooldown = t + Math.round(0.6 * TICK_HZ);
        sim.stats.saves++;
        sim.events.push({ tick: t, kind: 'stick', strength: 0.8, x: pk.x, y: pk.y });
        triggerReactionLatency(sim);
      }
    }

    // Defensive stick strip / poke check on carrier
    const defBase = c.team === 'home' ? 3 : 0;
    for (let d = defBase; d < defBase + 3 && sim.carrier >= 0; d++) {
      const def = sim.skaters[d]!;
      if (t < def.cooldown) continue;
      if (dist(pk.x, pk.y, def.x, def.y) < 1.85) {
        // Turnover / loose poke!
        launchPuck(pk, def.fc * 22 + (nextDet01(sim.rngBox) - 0.5) * 12, def.fs * 22 + (nextDet01(sim.rngBox) - 0.5) * 12, 0.5);
        sim.carrier = -1;
        sim.puckState = 'loose';
        c.cooldown = t + Math.round(0.55 * TICK_HZ);
        def.cooldown = t + Math.round(0.22 * TICK_HZ);
        sim.events.push({ tick: t, kind: 'stick', strength: 0.6, x: pk.x, y: pk.y });
        triggerReactionLatency(sim);
        break;
      }
    }
    if (sim.carrier >= 0) {
      if (t >= sim.corralUntil) sim.puckState = 'controlled';
      evaluateCarrierAction(sim);
    }
  } else {
    const x0 = pk.x, y0 = pk.y, z0 = pk.z;
    integratePuck(pk, sim.cfg.physics, sim.cfg.puckMotion.vertFrac);
    const brd = boardBounce(pk, sim.cfg.physics);
    if (brd > 6) {
      sim.events.push({ tick: t, kind: 'board', strength: Math.min(1, brd / 75), x: pk.x, y: pk.y });
      if (sim.puckState === 'shotFlight') { sim.stats.missedShots++; sim.puckState = 'loose'; sim.shotTeam = null; }
      triggerReactionLatency(sim);
    }
    // Exterior net mesh hard boundary on both goals (+89 and -89) during live play.
    collidePuckOutsideGoal(pk, x0, y0, z0, 1);
    collidePuckOutsideGoal(pk, x0, y0, z0, -1);
    const x1 = pk.x, y1 = pk.y, z1 = pk.z;

    // Home goalie (+89) swept 8-box save / catch / rebound collision
    if (pk.x > GX - 12 && (sim.puckState === 'shotFlight' || sim.puckState === 'loose' || sim.puckState === 'passFlight')) {
      const g = sim.homeGoalie;
      let bestT = 2, bestIdx = -1;
      for (let i = 0; i < PART_COUNT; i++) {
        const tt = sweep(g.boxes[i]!, x0, y0, z0, x1, y1, z1, PUCK.radius);
        if (tt >= 0 && tt < bestT) { bestT = tt; bestIdx = i; }
      }
      if (bestIdx >= 0) {
        boxNormal(g.boxes[bestIdx]!, x0 + (x1 - x0) * bestT, y0 + (y1 - y0) * bestT, z0 + (z1 - z0) * bestT, nrmTmp);
        const vn = pk.vx * nrmTmp[0]! + pk.vy * nrmTmp[1]! + pk.vz * nrmTmp[2]!;
        if (vn < 0) {
          sim.stats.saves++;
          if (sim.puckState === 'shotFlight' && sim.shotTeam === 'away') sim.stats.homeSaves++;
          sim.events.push({ tick: t, kind: 'puck', strength: Math.min(1, -vn / 80), x: pk.x, y: pk.y });
          const sp = Math.sqrt(pk.vx * pk.vx + pk.vy * pk.vy);
          if (bestIdx === GLOVE && sp < 65 && (gInp.keys & KEY.COVER || nextDet01(sim.rngBox) < 0.35)) {
            triggerCover(sim, GX - 16, pk.y >= 0 ? 22 : -22, 'Home goalie save & cover');
            sim.tick++;
            return;
          }
          sim.stats.rebounds++;
          const q = bestIdx === GLOVE ? sim.cfg.equipment.gloveRim : sim.cfg.equipment[PART_NAMES[bestIdx]!];
          const pvx = (g.world[bestIdx * 3]! - g.prevWorld[bestIdx * 3]!) / DT;
          const pvy = (g.world[bestIdx * 3 + 1]! - g.prevWorld[bestIdx * 3 + 1]!) / DT;
          const pvz = (g.world[bestIdx * 3 + 2]! - g.prevWorld[bestIdx * 3 + 2]!) / DT;
          const steerZ = bestIdx === BLOCKER ? sim.cfg.equipment.blockerSteer : 0;
          resolveSurfaceCollision(pk, nrmTmp[0]!, nrmTmp[1]!, nrmTmp[2]!, pvx, pvy, pvz, q.e, q.mu, steerZ);
          if (pk.vz > 10) pk.vz = 10;
          sim.puckState = 'loose';
          sim.shotTeam = null;
          triggerReactionLatency(sim);
        }
      }
    }

    // Home goalie poke check on loose crease puck (identical to standard 5v5/Shootout)
    if (sim.puckState === 'loose' && sim.homeGoalie.pokeTicks > 0 && pk.x < GX && pk.z <= sim.cfg.goalie.poke.maxZ) {
      const g = sim.homeGoalie, P = sim.cfg.goalie.poke;
      const gdx = pk.x - g.x, gdy = pk.y - g.y;
      const fwd = gdx * g.fx + gdy * g.fy;
      const d2 = gdx * gdx + gdy * gdy;
      const bdx = pk.x - g.world[6 * 3]!, bdy = pk.y - g.world[6 * 3 + 1]!;
      if (fwd > 0.2 && (d2 <= P.reachFt * P.reachFt || bdx * bdx + bdy * bdy <= 2.4 * 2.4)) {
        const side = pk.y >= 0 ? 1 : -1;
        launchPuck(pk, -36, side * 34, 2.5);
        sim.events.push({ tick: t, kind: 'stick', strength: 0.8, x: pk.x, y: pk.y });
        triggerReactionLatency(sim);
      }
    }

    // Home goalie cover on slow loose crease puck (using shared cfg.goalie.cover)
    const cov = sim.cfg.goalie.cover;
    const pkHorizSpd = Math.sqrt(pk.vx * pk.vx + pk.vy * pk.vy);
    if (sim.puckState === 'loose' && (gInp.keys & KEY.COVER) && dist(pk.x, pk.y, sim.homeGoalie.x, sim.homeGoalie.y) < cov.reachFt && pk.z < cov.maxZ && pkHorizSpd < cov.maxSpeedFps) {
      triggerCover(sim, GX - 16, pk.y >= 0 ? 22 : -22, 'Home goalie cover');
      sim.tick++;
      return;
    }

    // Away goalie (-89) autonomous save/rebound/outlet
    stepAwayGoalie(sim);
    if (sim.phase !== 'live') { sim.tick++; return; }

    // Sudden-death goal line crossings (+89 = Away scores, -89 = Home scores)
    const goalXPos = GX + RINK.goalLineHalfWidth + PUCK.radius;
    if (x0 < goalXPos && x1 >= goalXPos) {
      const f = (goalXPos - x0) / Math.max(1e-6, x1 - x0);
      const gy = y0 + (y1 - y0) * f, gz = z0 + (z1 - z0) * f;
      if (Math.abs(gy) < NET.halfWidth - PUCK.radius && gz < NET.height - PUCK.radius) {
        registerGoal(sim, 'away');
        sim.tick++;
        return;
      }
    }
    const goalXNeg = -GX - RINK.goalLineHalfWidth - PUCK.radius;
    if (x0 > goalXNeg && x1 <= goalXNeg) {
      const f = (x0 - goalXNeg) / Math.max(1e-6, x0 - x1);
      const gy = y0 + (y1 - y0) * f, gz = z0 + (z1 - z0) * f;
      if (Math.abs(gy) < NET.halfWidth - PUCK.radius && gz < NET.height - PUCK.radius) {
        registerGoal(sim, 'home');
        sim.tick++;
        return;
      }
    }

    // Pass flight: defender interception / deflection & slipped-pass detection
    if (sim.puckState === 'passFlight') {
      const passTeam = sim.passFrom >= 0 ? sim.skaters[sim.passFrom]!.team : (sim.passTarget >= 0 ? sim.skaters[sim.passTarget]!.team : 'away');
      if (t >= sim.passStartTick + 8) {
        for (let i = 0; i < 6; i++) {
          const k = sim.skaters[i]!;
          if (k.team === passTeam || t < k.cooldown) continue;
          const d = dist(pk.x, pk.y, k.x, k.y);
          if (d < REBOUND_PASS_CFG.defInterceptReachFt && pk.z < 0.6) {
            sim.stats.passesIntercepted++;
            sim.passTarget = -1; sim.passFrom = -1;
            k.cooldown = t + Math.round(0.35 * TICK_HZ);
            if (d < 1.85) {
              // Clean interception -> immediate counterattack!
              if (sim.lastTouchTeam && sim.lastTouchTeam !== k.team) sim.stats.possessionChanges++;
              sim.carrier = i;
              sim.puckState = 'corral';
              sim.corralUntil = t + Math.round(0.12 * TICK_HZ);
              sim.lastTouchTeam = k.team;
              sim.lastTouchIdx = i;
              k.decision = 'intercepted!';
              sim.events.push({ tick: t, kind: 'stick', strength: 0.55, x: pk.x, y: pk.y });
              triggerReactionLatency(sim);
            } else {
              // Deflected into open ice
              launchPuck(pk, -pk.vx * 0.3 + k.fc * 14, -pk.vy * 0.3 + k.fs * 14, 1.0);
              sim.puckState = 'loose';
              sim.events.push({ tick: t, kind: 'stick', strength: 0.4, x: pk.x, y: pk.y });
              triggerReactionLatency(sim);
            }
            break;
          }
        }
      }
      // Check if pass slipped past intended receiver
      if (sim.puckState === 'passFlight' && sim.passTarget >= 0) {
        const r = sim.skaters[sim.passTarget]!;
        const dr = dist(pk.x, pk.y, r.x, r.y);
        if (dr < sim.passClosestDist) sim.passClosestDist = dr;
        if ((t >= sim.passStartTick + 16 && sim.passClosestDist < 8.5 && dr > sim.passClosestDist + 0.85 && dr > REBOUND_PASS_CFG.reachStretchFt) || t > sim.passUntil) {
          sim.stats.passesSlipped++;
          sim.puckState = 'loose';
          sim.passTarget = -1;
          sim.passFrom = -1;
        }
      }
    }

    // Shot timeout -> becomes loose puck if it slows down
    const pkSpd = Math.sqrt(pk.vx * pk.vx + pk.vy * pk.vy);
    if (sim.puckState === 'shotFlight' && (t >= sim.shotPendingUntil || pkSpd < 14)) {
      sim.puckState = 'loose';
      sim.shotTeam = null;
    }

    // Shot block by defender skater body
    if (sim.puckState === 'shotFlight' && t >= sim.shotPendingUntil - Math.round(1.52 * TICK_HZ)) {
      for (let i = 0; i < 6; i++) {
        const k = sim.skaters[i]!;
        if (k.team === sim.shotTeam) continue;
        if (dist(pk.x, pk.y, k.x, k.y) < 1.65 && pk.z < 3.8) {
          sim.stats.blockedShots++;
          launchPuck(pk, -pk.vx * 0.25 + (nextDet01(sim.rngBox) - 0.5) * 18, -pk.vy * 0.25 + (nextDet01(sim.rngBox) - 0.5) * 18, 1.5);
          sim.puckState = 'loose';
          sim.shotTeam = null;
          sim.events.push({ tick: t, kind: 'puck', strength: 0.5, x: pk.x, y: pk.y });
          triggerReactionLatency(sim);
          break;
        }
      }
    }

    // Skater pass reception & loose-puck acquisition
    if ((sim.puckState === 'passFlight' || sim.puckState === 'loose') && pk.z < 0.7 && pkSpd < 72) {
      for (let i = 0; i < 6; i++) {
        const k = sim.skaters[i]!;
        if (t < k.cooldown) continue;
        if (sim.puckState === 'passFlight' && i === sim.passFrom) continue;
        const isTarget = sim.puckState === 'passFlight' && i === sim.passTarget;
        const reach = isTarget ? REBOUND_PASS_CFG.reachStretchFt : 3.15;
        const d = dist(pk.x, pk.y, k.x, k.y);
        if (d < reach) {
          let extraBobble = 0;
          if (isTarget) {
            const toX = pk.x - k.x, toY = pk.y - k.y;
            const tl = Math.sqrt(toX * toX + toY * toY) || 1;
            const faceDot = k.fc * (toX / tl) + k.fs * (toY / tl);
            const rSpd = Math.sqrt(k.vx * k.vx + k.vy * k.vy);
            const behind = rSpd > 6 && (toX * k.vx + toY * k.vy) < -0.5;
            const qual = evaluateReceptionQuality(d, pkSpd, faceDot, rSpd, behind, sim.rngBox);
            if (qual === 'failedControl') {
              sim.stats.passesFailedControl++;
              launchPuck(pk, pk.vx * -0.25 + k.fc * 10, pk.vy * -0.25 + (pk.y >= 0 ? -12 : 12), 1.2);
              k.cooldown = t + Math.round(0.35 * TICK_HZ);
              sim.puckState = 'loose';
              sim.passTarget = -1; sim.passFrom = -1;
              sim.events.push({ tick: t, kind: 'stick', strength: 0.35, x: pk.x, y: pk.y });
              break;
            }
            if (qual === 'imperfect') { sim.stats.passesBobbled++; extraBobble = 0.22; }
            else sim.stats.passesCompleted++;
          } else {
            sim.stats.looseRecoveries++;
          }

          if (sim.lastTouchTeam && sim.lastTouchTeam !== k.team) sim.stats.possessionChanges++;
          sim.carrier = i;
          sim.puckState = 'corral';
          sim.corralUntil = t + Math.round((isTarget ? 0.08 : 0.14) * TICK_HZ + extraBobble * TICK_HZ);
          sim.passTarget = -1; sim.passFrom = -1;
          sim.lastTouchTeam = k.team;
          sim.lastTouchIdx = i;
          k.decision = isTarget ? 'received' : 'recovered';
          k.decisionUntil = sim.corralUntil;
          break;
        }
      }
    }
  }

  // Periodic skate sounds when skaters carve hard
  if (t > 0 && t % 120 === 0) {
    sim.events.push({ tick: t, kind: 'skate', strength: 0.25, x: pk.x, y: pk.y });
  }
  sim.tick++;
}

/** Write the current OvertimeSim state into the standard renderer snapshot `Float64Array(S_SIZE)`. */
export function writeOvertimeSnapshot(sim: OvertimeSim, b: Float64Array): void {
  const pk = sim.puck, g = sim.homeGoalie;
  b[S_PUCK] = pk.x; b[S_PUCK + 1] = pk.y; b[S_PUCK + 2] = pk.z;
  b[S_GOALIE] = g.x; b[S_GOALIE + 1] = g.y; b[S_GOALIE + 2] = g.alpha;
  b[S_CATCHES_RIGHT] = g.catches === 'R' ? 1 : 0;
  for (let i = 0; i < PART_COUNT; i++) {
    const o = S_PARTS + i * 6;
    b[o] = g.world[i * 3]!; b[o + 1] = g.world[i * 3 + 1]!; b[o + 2] = g.world[i * 3 + 2]!;
    b[o + 3] = g.local[i * 6 + 3]!; b[o + 4] = g.local[i * 6 + 4]!; b[o + 5] = g.local[i * 6 + 5]!;
  }
  goalieEye(g, b, S_EYE);
  b[S_LOOK] = g.look;
  b[S_PUCK_TILT] = 0; b[S_PUCK_TILT + 1] = 0;

  b.fill(0, S_MOOD);
  // All 6 skaters rendered in S_SKATERS slots 0..5 (role=4 for Home white jersey, role=3 for Away red jersey).
  for (let i = 0; i < MAX_SKATERS; i++) {
    const o = S_SKATERS + i * SKATER_FIELDS;
    if (i >= sim.skaters.length) { b[o + 4] = 0; continue; }
    const k = sim.skaters[i]!;
    b[o] = k.x; b[o + 1] = k.y; b[o + 2] = k.fc; b[o + 3] = k.fs;
    b[o + 4] = k.team === 'home' ? 4 : 3;
    b[o + 5] = k.anim;
    b[S_MOOD + 1 + i] = k.mood;
    if (sim.winner && i === scorerIdx(sim)) { b[S_LIGHT] = k.x; b[S_LIGHT + 1] = k.y; b[S_LIGHT + 2] = k.mood; }
    const dxp = pk.x - k.x, dyp = pk.y - k.y;
    const distPuckSq = dxp * dxp + dyp * dyp;
    const inFront = dxp * k.fc + dyp * k.fs > -0.4;
    if (i === sim.carrier) {
      b[o + 6] = pk.x; b[o + 7] = pk.y; b[o + 8] = Math.max(0.05, pk.z);
    } else if (distPuckSq < 3.4 * 3.4 && inFront && pk.z < 2.0) {
      b[o + 6] = pk.x; b[o + 7] = pk.y; b[o + 8] = Math.max(0.05, Math.min(1.6, pk.z));
    } else {
      const handSign = i % 2 === 0 ? 1 : -1;
      b[o + 6] = k.x + k.fc * 1.5 + k.fs * handSign * 0.65;
      b[o + 7] = bladeY(k.y, k.y + k.fs * 1.5 - k.fc * handSign * 0.65);
      b[o + 8] = 0.05;
    }
  }
}
