// Dynamic NHL offensive possession engine covering 10 authentic hockey scenarios:
// standardZone, twoOnOne, threeOnTwo, breakaway, crossCrease, pointShot,
// reboundScramble, deflectedShot, wraparound, sustainedPressure.
// Pure, deterministic 240 Hz simulation compiling emergent skater movement, passing,
// defensive lane coverage/interceptions, fakes, and shots into a CompiledPlay.
import { DT, RINK, TICK_HZ, type Difficulty, type PresetId, type ShotType, type SimConfig } from './config';
import { clamp, datan2, PI } from './math';
import { clampPointOutsideCrease, clampPointOutsideGoal, clampPointToRink, SKATER_GOAL_MARGIN, SKATER_WALL_MARGIN } from './rinkBounds';
import {
  evaluatePatternTransition,
  pickOffensivePattern,
  recordObservedPattern,
  type OffensivePatternId,
  type OffensiveTendencyContext,
} from './offensivePatterns';
import type { CompiledPlay, Team } from './play';
import { nextFloat, pick, range, type Rng } from './rng';

export type PossessionScenario =
  | 'standardZone'
  | 'twoOnOne'
  | 'threeOnTwo'
  | 'breakaway'
  | 'crossCrease'
  | 'pointShot'
  | 'reboundScramble'
  | 'deflectedShot'
  | 'wraparound'
  | 'sustainedPressure'
  | 'powerPlay5v4'
  | 'emptyNet6v5';

export const POSSESSION_SCENARIOS: readonly PossessionScenario[] = [
  'standardZone',
  'twoOnOne',
  'threeOnTwo',
  'breakaway',
  'crossCrease',
  'pointShot',
  'reboundScramble',
  'deflectedShot',
  'wraparound',
  'sustainedPressure',
  'powerPlay5v4',
  'emptyNet6v5',
];

export type ShotStyle =
  | 'wrist'
  | 'snap'
  | 'slap'
  | 'oneTimer'
  | 'backhand'
  | 'quickRelease'
  | 'point'
  | 'highSlot'
  | 'lowSlot'
  | 'sharpAngle'
  | 'rebound'
  | 'deflection'
  | 'wraparound';

export interface PossessionOptions {
  /** If true, a defender intercepting a pass terminates the possession immediately with intercepted=true. */
  allowInterception?: boolean;
  /** Optional shot type override. */
  shotTypeOverride?: ShotType | null;
  /** Optional explicit initial NHL offensive pattern override. */
  initialPattern?: OffensivePatternId;
}

export interface PossessionResult {
  play: CompiledPlay;
  scenario: PossessionScenario;
  shotStyle: ShotStyle;
  passCount: number;
  rotations: number;
  intercepted: boolean;
  sawCrowd: boolean;
  fakes: number;
  initialPattern: OffensivePatternId;
  finalPattern: OffensivePatternId;
  patternTransitions: number;
  lastDecision: string;
}

interface Agent {
  id: string;
  team: Team;
  role: string;
  hand: 'L' | 'R';
  x: number;
  y: number;
  vx: number;
  vy: number;
  fc: number;
  fs: number;
  maxSpeed: number;
  repostX: number;
  repostY: number;
  repostTimer: number;
}

const GX = RINK.goalLineX; // 89
const BLUE_X = 25;
const MAX_X = RINK.halfLength - 3.0; // 97
const MAX_Y = RINK.halfWidth - 3.0; // 39.5
const wallTmp = new Float64Array(4);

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

/** Map an offensive pattern ID to its corresponding simulation scenario. */
export function patternToScenario(pattern: OffensivePatternId, rng: Rng, preset?: PresetId): PossessionScenario {
  if (preset === 'breakaway') return 'breakaway';
  switch (pattern) {
    case 'boardCycle': return 'sustainedPressure';
    case 'lowToHigh': return nextFloat(rng) < 0.62 ? 'pointShot' : 'deflectedShot';
    case 'rushTransition': return nextFloat(rng) < 0.48 ? 'twoOnOne' : 'threeOnTwo';
    case 'halfWallSlot': return 'standardZone';
    case 'behindNet': return 'wraparound';
    case 'reboundBroken': return 'reboundScramble';
    case 'crossIceLateral': return 'crossCrease';
    case 'extendedReset': return 'sustainedPressure';
  }
}

/** Map a simulation scenario to its baseline initial NHL offensive pattern. */
export function scenarioToPattern(scenario: PossessionScenario): OffensivePatternId {
  switch (scenario) {
    case 'sustainedPressure': return 'boardCycle';
    case 'pointShot':
    case 'deflectedShot': return 'lowToHigh';
    case 'breakaway':
    case 'twoOnOne':
    case 'threeOnTwo': return 'rushTransition';
    case 'standardZone': return 'halfWallSlot';
    case 'wraparound': return 'behindNet';
    case 'reboundScramble': return 'reboundBroken';
    case 'crossCrease':
    case 'powerPlay5v4':
    case 'emptyNet6v5': return 'crossIceLateral';
  }
}

/** Context-aware weighted NHL scenario picker using configurable offensive pattern frequencies. */
export function pickPossessionScenario(
  preset: PresetId,
  rng: Rng,
  previous?: PossessionScenario | null,
  ctx?: OffensiveTendencyContext,
): PossessionScenario {
  if (preset === 'breakaway') return 'breakaway';
  const exclude: OffensivePatternId[] = ctx?.exclude ? [...ctx.exclude] : [];
  if (previous) {
    const prevPat = scenarioToPattern(previous);
    if (!exclude.includes(prevPat)) exclude.push(prevPat);
  }
  const pattern = pickOffensivePattern(rng, { ...ctx, preset, exclude });
  return patternToScenario(pattern, rng, preset);
}

/** Classify the shot style from release geometry, shot type, and scenario context. */
export function classifyShotStyle(
  scenario: PossessionScenario,
  type: ShotType,
  oneTimer: boolean,
  quickRelease: boolean,
  relX: number,
  relY: number,
  trafficHint?: 'screen' | 'tip' | 'deflection',
): ShotStyle {
  if (scenario === 'wraparound' && relX > GX - 5.5 && Math.abs(relY) > 4.5) return 'wraparound';
  if (trafficHint === 'deflection' || trafficHint === 'tip') return 'deflection';
  if (oneTimer) return 'oneTimer';
  if (quickRelease) return 'quickRelease';
  const dNet = dist(relX, relY, GX, 0);
  const angle = datan2(Math.abs(relY), Math.max(0.5, GX - relX)) * (180 / PI);
  if (dNet > 34) return 'point';
  if (angle > 52) return 'sharpAngle';
  if (dNet < 16 && Math.abs(relY) < 9) return 'lowSlot';
  if (dNet < 27 && Math.abs(relY) < 12) return 'highSlot';
  if (type === 'backhand') return 'backhand';
  if (type === 'slap') return 'slap';
  if (type === 'snap') return 'snap';
  return 'wrist';
}

function makeAgent(id: string, team: Team, role: string, x: number, y: number, maxSpeed: number, hand: 'L' | 'R'): Agent {
  const dx = GX - x, dy = -y;
  const d = Math.sqrt(dx * dx + dy * dy) || 1;
  return {
    id, team, role, hand,
    x: clamp(x, -RINK.halfLength + 6, MAX_X - 2),
    y: clamp(y, -MAX_Y + 2, MAX_Y - 2),
    vx: 0, vy: 0,
    fc: dx / d, fs: dy / d,
    maxSpeed: maxSpeed * 0.89,
    repostX: 0, repostY: 0, repostTimer: 0,
  };
}

/** Build initial skater roster and positions for the chosen NHL possession scenario. */
function buildRoster(scenario: PossessionScenario, side: 1 | -1, rng: Rng): { agents: Agent[]; carrier: number } {
  const jx = (s = 2.0) => range(rng, -s, s);
  const jy = (s = 2.0) => range(rng, -s, s);
  const hand = () => (nextFloat(rng) < 0.5 ? 'L' : 'R') as 'L' | 'R';

  if (scenario === 'breakaway') {
    // Full 5v5 on-ice roster: breakaway forward in front, 4 trailing attackers & 5 backchecking defenders skating up-ice.
    const agents: Agent[] = [
      makeAgent('C', 'att', 'BREAK', 28 + jx(3), side * 3 + jy(3), 33.5, hand()),
      makeAgent('LW', 'att', 'TRAIL_L', -6 + jx(3), 16 + jy(2.5), 31.0, hand()),
      makeAgent('RW', 'att', 'TRAIL_R', -8 + jx(3), -16 + jy(2.5), 31.0, hand()),
      makeAgent('LD', 'att', 'TRAIL_DL', -28 + jx(3), 13 + jy(2.5), 27.5, hand()),
      makeAgent('RD', 'att', 'TRAIL_DR', -30 + jx(3), -13 + jy(2.5), 27.5, hand()),
      makeAgent('D_LD', 'def', 'TRAIL', 16 + jx(2), side * 6 + jy(2), 29.5, hand()),
      makeAgent('D_RD', 'def', 'BACKCHECK_R', 6 + jx(2), -side * 8 + jy(2), 29.0, hand()),
      makeAgent('D_C', 'def', 'BACKCHECK', -4 + jx(2.5), side * 2 + jy(2), 30.2, hand()),
      makeAgent('D_LW', 'def', 'BACKCHECK_L', -18 + jx(2.5), 14 + jy(2), 29.5, hand()),
      makeAgent('D_RW', 'def', 'BACKCHECK_W', -20 + jx(2.5), -14 + jy(2), 29.5, hand()),
    ];
    return { agents, carrier: 0 };
  }

  if (scenario === 'twoOnOne') {
    // Full 5v5 on-ice roster: 2-on-1 rush in front, 3 trailing attackers & 3 backchecking defenders skating up-ice.
    const agents: Agent[] = [
      makeAgent('LW', 'att', 'RUSH_CARRIER', 34 + jx(2), side * 14 + jy(2), 32.0, hand()),
      makeAgent('RW', 'att', 'RUSH_WING', 32 + jx(2), -side * 12 + jy(2), 32.5, hand()),
      makeAgent('C', 'att', 'TRAIL_MID', 8 + jx(2.5), jy(2.5), 30.8, hand()),
      makeAgent('LD', 'att', 'TRAIL_DL', -12 + jx(3), 15 + jy(2.5), 27.5, hand()),
      makeAgent('RD', 'att', 'TRAIL_DR', -14 + jx(3), -15 + jy(2.5), 27.5, hand()),
      makeAgent('D_LD', 'def', 'RUSH_D', 58 + jx(2), side * 1.5 + jy(1.5), 27.5, hand()),
      makeAgent('D_C', 'def', 'BACKCHECK', 22 + jx(2), side * 4 + jy(2), 30.0, hand()),
      makeAgent('D_RD', 'def', 'BACKCHECK_R', 10 + jx(2), -side * 10 + jy(2), 28.5, hand()),
      makeAgent('D_LW', 'def', 'BACKCHECK_L', -6 + jx(2.5), 16 + jy(2), 29.2, hand()),
      makeAgent('D_RW', 'def', 'BACKCHECK_W', -8 + jx(2.5), -16 + jy(2), 29.2, hand()),
    ];
    return { agents, carrier: 0 };
  }

  if (scenario === 'threeOnTwo') {
    // Full 5v5 on-ice roster: 3-on-2 rush in front, 2 trailing D & 3 backchecking forwards skating up-ice.
    const midCarrier = nextFloat(rng) < 0.45;
    const agents: Agent[] = [
      makeAgent('C', 'att', 'RUSH_MID', 34 + jx(2), jy(2.5), 31.5, hand()),
      makeAgent('LW', 'att', 'RUSH_L', 36 + jx(2), 17 + jy(2), 32.0, hand()),
      makeAgent('RW', 'att', 'RUSH_R', 36 + jx(2), -17 + jy(2), 32.0, hand()),
      makeAgent('LD', 'att', 'TRAIL_DL', 6 + jx(2.5), 14 + jy(2), 27.5, hand()),
      makeAgent('RD', 'att', 'TRAIL_DR', 6 + jx(2.5), -14 + jy(2), 27.5, hand()),
      makeAgent('D_LD', 'def', 'RUSH_DL', 60 + jx(2), 8 + jy(1.5), 27.0, hand()),
      makeAgent('D_RD', 'def', 'RUSH_DR', 60 + jx(2), -8 + jy(1.5), 27.0, hand()),
      makeAgent('D_C', 'def', 'BACKCHECK', 18 + jx(2), jy(2.5), 30.0, hand()),
      makeAgent('D_LW', 'def', 'BACKCHECK_L', 8 + jx(2), 15 + jy(2), 29.5, hand()),
      makeAgent('D_RW', 'def', 'BACKCHECK_W', 8 + jx(2), -15 + jy(2), 29.5, hand()),
    ];
    return { agents, carrier: midCarrier ? 0 : (side > 0 ? 1 : 2) };
  }

  if (scenario === 'powerPlay5v4') {
    // Authentic NHL 1-3-1 power-play umbrella (5 attackers) vs compact 4-skater PK box/diamond.
    const agents: Agent[] = [
      makeAgent('PP_QB', 'att', 'PP_QB', 46 + jx(1.5), side * 2 + jy(2.0), 28.0, hand()),
      makeAgent('PP_L', 'att', 'PP_FLANK_L', 70 + jx(1.5), 21 + jy(1.5), 30.5, 'R'), // right-shot one-timer on left flank
      makeAgent('PP_R', 'att', 'PP_FLANK_R', 70 + jx(1.5), -21 + jy(1.5), 30.5, 'L'), // left-shot one-timer on right flank
      makeAgent('PP_BUMP', 'att', 'PP_BUMPER', 70 + jx(1.5), jy(2.0), 29.8, hand()),
      makeAgent('PP_NET', 'att', 'PP_NET', 81 + jx(1.0), -side * 2 + jy(1.2), 29.0, hand()),
      makeAgent('PK_DL', 'def', 'PK_DL', 80 + jx(1.0), 8 + jy(1.2), 26.2, hand()),
      makeAgent('PK_DR', 'def', 'PK_DR', 80 + jx(1.0), -8 + jy(1.2), 26.2, hand()),
      makeAgent('PK_HL', 'def', 'PK_HIGH_L', 63 + jx(1.2), 11 + jy(1.5), 27.8, hand()),
      makeAgent('PK_HR', 'def', 'PK_HIGH_R', 63 + jx(1.2), -11 + jy(1.5), 27.8, hand()),
    ];
    return { agents, carrier: nextFloat(rng) < 0.45 ? 0 : (side > 0 ? 1 : 2) };
  }

  if (scenario === 'emptyNet6v5') {
    // 6-on-5 extra-attacker empty-net siege: 1-3-1 umbrella + 6th attacker crashing weak-side/net-front vs 5 defenders.
    const agents: Agent[] = [
      makeAgent('PP_QB', 'att', 'PP_QB', 46 + jx(1.5), side * 3 + jy(2.0), 28.2, hand()),
      makeAgent('PP_L', 'att', 'PP_FLANK_L', 69 + jx(1.5), 21 + jy(1.5), 30.8, 'R'),
      makeAgent('PP_R', 'att', 'PP_FLANK_R', 69 + jx(1.5), -21 + jy(1.5), 30.8, 'L'),
      makeAgent('PP_BUMP', 'att', 'PP_BUMPER', 69 + jx(1.5), -side * 3 + jy(1.8), 30.0, hand()),
      makeAgent('PP_NET', 'att', 'PP_NET', 81 + jx(1.0), side * 3.5 + jy(1.0), 29.5, hand()),
      makeAgent('PP_EX', 'att', 'PP_EXTRA', 80 + jx(1.2), -side * 7.5 + jy(1.2), 30.5, hand()),
      makeAgent('D_LD', 'def', 'D_LD', 81 + jx(1.0), 7.5 + jy(1.0), 26.0, hand()),
      makeAgent('D_RD', 'def', 'D_RD', 81 + jx(1.0), -7.5 + jy(1.0), 26.0, hand()),
      makeAgent('D_C', 'def', 'D_C', 74 + jx(1.2), side * 2 + jy(1.2), 27.6, hand()),
      makeAgent('D_LW', 'def', 'D_LW', 61 + jx(1.2), 14 + jy(1.2), 27.6, hand()),
      makeAgent('D_RW', 'def', 'D_RW', 61 + jx(1.2), -14 + jy(1.2), 27.6, hand()),
    ];
    return { agents, carrier: nextFloat(rng) < 0.4 ? 0 : (side > 0 ? 1 : 2) };
  }

  // Full 5v5 offensive-zone formations (standardZone, crossCrease, pointShot, reboundScramble, deflectedShot, wraparound, sustainedPressure).
  const attInit: [string, number, number, number][] = [
    ['C', 70 + jx(), side * 3 + jy(), 29.5],
    ['LW', 74 + jx(), 19 + jy(), 30.2],
    ['RW', 74 + jx(), -19 + jy(), 30.2],
    ['LD', 47 + jx(), 17 + jy(), 26.8],
    ['RD', 47 + jx(), -17 + jy(), 26.8],
  ];
  const defInit: [string, number, number, number][] = [
    ['D_LD', 80 + jx(1.2), 8 + jy(1.2), 26.0],
    ['D_RD', 80 + jx(1.2), -8 + jy(1.2), 26.0],
    ['D_C', 73 + jx(1.2), side * 2 + jy(1.2), 27.6],
    ['D_LW', 59 + jx(1.2), 15 + jy(1.2), 27.6],
    ['D_RW', 59 + jx(1.2), -15 + jy(1.2), 27.6],
  ];

  if (scenario === 'wraparound') {
    const wIdx = side > 0 ? 1 : 2;
    attInit[wIdx] = [attInit[wIdx]![0], 81 + jx(1.2), side * 24 + jy(1.5), 31.2];
  } else if (scenario === 'pointShot' || scenario === 'deflectedShot') {
    attInit[0] = ['C', 78 + jx(1.2), -side * 2 + jy(1.5), 29.0];
  } else if (scenario === 'reboundScramble') {
    attInit[0] = ['C', 79 + jx(1.2), -side * 4 + jy(1.5), 29.8];
    const weakW = side > 0 ? 2 : 1;
    attInit[weakW] = [attInit[weakW]![0], 77 + jx(1.2), -side * 9 + jy(1.5), 30.2];
  }

  const agents: Agent[] = [];
  for (const [role, x, y, spd] of attInit) agents.push(makeAgent(role, 'att', role, x, y, spd, hand()));
  for (const [role, x, y, spd] of defInit) agents.push(makeAgent(role, 'def', role, x, y, spd, hand()));

  let carrier: number;
  if (scenario === 'pointShot' || scenario === 'deflectedShot') carrier = side > 0 ? 1 : 2; // works up to point D
  else if (scenario === 'wraparound') carrier = side > 0 ? 1 : 2;
  else if (scenario === 'reboundScramble') carrier = nextFloat(rng) < 0.5 ? (side > 0 ? 3 : 4) : (side > 0 ? 1 : 2);
  else if (scenario === 'crossCrease') carrier = side > 0 ? 1 : 2;
  else carrier = nextFloat(rng) < 0.65 ? (side > 0 ? 1 : 2) : (side > 0 ? 3 : 4);

  return { agents, carrier };
}

/** Compute dynamic steering target for an attacking player. */
function computeAttackTarget(
  a: Agent,
  idx: number,
  agents: Agent[],
  attCount: number,
  pkX: number,
  pkY: number,
  carrier: number,
  scenario: PossessionScenario,
  activePattern: OffensivePatternId,
  side: 1 | -1,
  elapsedS: number,
  slotCongestion: number,
  lowCollapse: number,
  carrierCrowd: number,
  dekeDir: number,
  wrapDecision: 'wrap' | 'slot' | 'point',
  out: Float64Array,
): void {
  const pkSide = pkY >= 0 ? 1 : -1;
  const wideBoost = slotCongestion >= 2 ? 4.5 : 0;

  // Trailing offensive skaters during breakaways and odd-man rushes skate hard up-ice toward offensive support lanes.
  if (a.role === 'TRAIL_L' || a.role === 'TRAIL_R' || a.role === 'TRAIL_MID') {
    out[0] = 66;
    out[1] = a.role === 'TRAIL_L' ? 17 : a.role === 'TRAIL_R' ? -17 : -pkSide * 2;
    return;
  }
  if (a.role === 'TRAIL_DL' || a.role === 'TRAIL_DR') {
    out[0] = 46;
    out[1] = a.role === 'TRAIL_DL' ? 15 : -15;
    return;
  }

  // Special rush / breakaway formations.
  if (scenario === 'breakaway') {
    if (idx === carrier) {
      // Skate directly at the net, with optional late deke angle change.
      const dekeLat = elapsedS > 1.3 ? dekeDir * 5.2 : side * 1.5;
      out[0] = clamp(79.5, BLUE_X + 6, GX - 6.5);
      out[1] = clamp(dekeLat, -12, 12);
      return;
    }
  }

  if (scenario === 'twoOnOne') {
    if (a.role === 'RUSH_CARRIER') {
      out[0] = 75.5;
      out[1] = side * 9.5;
      return;
    }
    if (a.role === 'RUSH_WING') {
      // Parallel / slightly trailing back-door lane for one-timer.
      const leadX = Math.min(79.5, Math.max(a.x + 12, agents[0]!.x + 2.5));
      out[0] = leadX;
      out[1] = -side * 7.5;
      return;
    }
  }

  if (scenario === 'threeOnTwo') {
    if (a.role === 'RUSH_MID') {
      out[0] = idx === carrier ? 72 : 77.5;
      out[1] = idx === carrier ? side * 2 : -pkSide * 3;
      return;
    }
    if (a.role === 'RUSH_L') {
      out[0] = idx === carrier ? 73.5 : 75.5;
      out[1] = 13.5;
      return;
    }
    if (a.role === 'RUSH_R') {
      out[0] = idx === carrier ? 73.5 : 75.5;
      out[1] = -13.5;
      return;
    }
  }

  if (scenario === 'powerPlay5v4' || scenario === 'emptyNet6v5') {
    // 1-3-1 umbrella positioning & rotation (plus 6th attacker in emptyNet6v5).
    if (a.role === 'PP_QB') {
      out[0] = clamp(47.5 + (lowCollapse >= 2 ? 4.5 : 0), BLUE_X + 6, 56);
      out[1] = clamp(pkSide * 6.5, -14, 14);
      return;
    }
    if (a.role === 'PP_FLANK_L' || a.role === 'PP_FLANK_R') {
      const mySide = a.role === 'PP_FLANK_L' ? 1 : -1;
      const isStrong = mySide === pkSide;
      out[0] = isStrong ? (idx === carrier ? 72.5 : 70.0) : 74.5;
      out[1] = mySide * (isStrong ? 19.5 : 15.5); // weak-side flank creeps in for lethal one-timer
      return;
    }
    if (a.role === 'PP_BUMPER') {
      out[0] = idx === carrier ? 74.5 : 71.0;
      out[1] = clamp(-pkSide * 2.5, -8, 8); // shifts into open high-slot seam
      return;
    }
    if (a.role === 'PP_NET') {
      out[0] = 81.5;
      out[1] = clamp(-pkSide * 1.8, -5, 5); // screen / tip directly in goalie's sightline
      return;
    }
    if (a.role === 'PP_EXTRA') {
      out[0] = 80.5;
      out[1] = clamp(-pkSide * 7.8, -12, 12); // back-door / second net-front crasher
      return;
    }
  }

  // Full 5v5 offensive-zone roles (C, LW, RW, LD, RD), driven dynamically by activePattern.
  if (idx === carrier) {
    let tx = a.x, ty = a.y;
    if (activePattern === 'behindNet' || scenario === 'wraparound') {
      // Skate behind the goal line around the back of the net toward the far post or slot outlet!
      if (a.x < 91.5 && Math.sign(a.y) === side) {
        tx = 93.8;
        ty = side * 10;
      } else if (Math.sign(a.y) === side) {
        tx = 94.8;
        ty = -side * 4;
      } else if (wrapDecision === 'wrap') {
        tx = 85.2;
        ty = -side * 5.8;
      } else {
        tx = 91.5;
        ty = -side * 12;
      }
    } else if (activePattern === 'extendedReset') {
      // Pull away from pressure to the perimeter/high wall to reorganize the attack.
      tx = a.role === 'LD' || a.role === 'RD' ? 46 : 64;
      ty = pkSide * 25;
    } else if (activePattern === 'boardCycle') {
      // Protect puck along boards below the circles to pull defenders out of interior structure.
      const deep = a.x > 80;
      tx = deep ? 89.5 : 82.5;
      ty = deep ? pkSide * 13 : pkSide * 25;
    } else if (activePattern === 'lowToHigh') {
      if (a.role === 'LD' || a.role === 'RD') {
        // Walk laterally along the blue line to improve shooting angle / open seam.
        tx = 50 + (lowCollapse >= 2 ? 5 : 0);
        ty = pkSide * (slotCongestion >= 2 ? 3.5 : 8.5);
      } else {
        tx = 72;
        ty = pkSide * 22;
      }
    } else if (activePattern === 'crossIceLateral') {
      tx = a.role === 'LD' || a.role === 'RD' ? 52 : 76;
      ty = pkSide * (18 + wideBoost * 0.4);
    } else if (activePattern === 'reboundBroken') {
      tx = a.role === 'LD' || a.role === 'RD' ? 56 : 73;
      ty = pkSide * 12;
    } else {
      // halfWallSlot: manipulate defender on half-wall / circle, cut toward middle when open.
      tx = a.role === 'LD' || a.role === 'RD' ? 53 : (carrierCrowd === 0 ? 76 : 73);
      ty = a.role === 'C' ? -pkSide * 3 : pkSide * (carrierCrowd === 0 ? 9.5 : 15 + wideBoost * 0.35);
    }

    if (carrierCrowd >= 1 && scenario !== 'wraparound') {
      let repX = 0, repY = 0;
      for (let d = attCount; d < agents.length; d++) {
        const def = agents[d]!;
        const dd = dist(a.x, a.y, def.x, def.y);
        if (dd < 11 && dd > 0.1) {
          const w = (11 - dd) / 11;
          repX += ((a.x - def.x) / dd) * w * 6.5;
          repY += ((a.y - def.y) / dd) * w * 6.5;
        }
      }
      tx += repX;
      ty += repY;
    }
    out[0] = clamp(tx, BLUE_X + 6, MAX_X - 1.2);
    out[1] = clamp(ty, -MAX_Y + 2, MAX_Y - 2);
    return;
  }

  // Off-puck 5v5 positioning.
  let tx = 68, ty = 0;
  const puckDeep = pkX > 76;
  const puckAtPoint = pkX < 58;

  if (a.role === 'C') {
    if (scenario === 'pointShot' || scenario === 'deflectedShot' || puckAtPoint) {
      tx = 80.5;
      ty = -pkSide * 2.0; // net-front screen & tip presence
    } else if (scenario === 'reboundScramble') {
      tx = 81.0;
      ty = -pkSide * 4.5;
    } else if (scenario === 'wraparound') {
      tx = 75.5;
      ty = -side * 3.5; // slot pass outlet
    } else if (scenario === 'sustainedPressure' && puckDeep) {
      tx = 74.0;
      ty = pkSide * 5.5;
    } else {
      tx = 72.5;
      ty = -pkSide * (3 + wideBoost * 0.45);
    }
  } else if (a.role === 'LW' || a.role === 'RW') {
    const mySide = a.role === 'LW' ? 1 : -1;
    const isStrong = mySide === pkSide;
    if (isStrong) {
      if (scenario === 'sustainedPressure') {
        tx = puckDeep ? 68 : 84;
        ty = mySide * (puckDeep ? 19 : 25);
      } else if (puckAtPoint) {
        tx = 77;
        ty = mySide * (13 + wideBoost * 0.4);
      } else {
        tx = clamp(pkX - 7, 56, 82);
        ty = mySide * (21 + wideBoost * 0.45);
      }
    } else {
      // Weak-side wing: cross-crease back-door or net-front crash.
      if (scenario === 'crossCrease') {
        tx = 79.5;
        ty = mySide * 8.5; // back-door crease lane
      } else if (scenario === 'reboundScramble' || scenario === 'pointShot' || scenario === 'deflectedShot') {
        tx = 80.5;
        ty = mySide * 7.0;
      } else {
        tx = puckDeep ? 77 : 72;
        ty = mySide * (13 + wideBoost * 0.5);
      }
    }
  } else {
    // LD (+y) / RD (-y)
    const mySide = a.role === 'LD' ? 1 : -1;
    const isStrong = mySide === pkSide;
    const creep = lowCollapse >= 2 ? 7.0 : lowCollapse >= 1 ? 3.5 : 0;
    tx = (isStrong ? 48.5 : 45.5) + creep;
    ty = mySide * (scenario === 'pointShot' || scenario === 'deflectedShot' ? (isStrong ? 10 : 17) : (isStrong ? 15 : 19));
  }

  if (a.repostTimer > 0) {
    tx += a.repostX * a.repostTimer;
    ty += a.repostY * a.repostTimer;
  }

  out[0] = clamp(tx, BLUE_X + 4, MAX_X - 3);
  out[1] = clamp(ty, -MAX_Y + 2, MAX_Y - 2);
}

/** Compute dynamic defensive target for a defending skater (lane protection, slot cover, net-front, pressure). */
function computeDefenseTarget(
  a: Agent,
  agents: Agent[],
  attCount: number,
  pkX: number,
  pkY: number,
  carrier: number,
  scenario: PossessionScenario,
  out: Float64Array,
): void {
  const cx = carrier >= 0 ? agents[carrier]!.x : pkX;
  const cy = carrier >= 0 ? agents[carrier]!.y : pkY;
  const pkSide = pkY >= 0 ? 1 : -1;

  if (a.role === 'TRAIL' || a.role === 'BACKCHECK' || a.role === 'BACKCHECK_R' || a.role === 'BACKCHECK_L' || a.role === 'BACKCHECK_W') {
    // Backcheck hard up-ice toward the slot / defensive lanes without warping ahead of the rush.
    const latOff = a.role === 'BACKCHECK_L' ? 12 : a.role === 'BACKCHECK_W' ? -12 : a.role === 'BACKCHECK_R' ? -6 : 0;
    out[0] = clamp(cx - 4.5, 22, GX - 8.5);
    out[1] = clamp(cy * 0.55 + latOff, -MAX_Y + 3, MAX_Y - 3);
    return;
  }

  if (a.role === 'RUSH_D') {
    // 2-on-1 lone defender: protect the passing lane between A1 and A2 while giving gap.
    const a0 = agents[0]!, a1 = agents[1]!;
    out[0] = clamp(Math.max(a0.x, a1.x) + 6.5, 52, GX - 7.5);
    out[1] = clamp((a0.y + a1.y) * 0.42, -11, 11);
    return;
  }

  if (a.role === 'RUSH_DL' || a.role === 'RUSH_DR') {
    // 3-on-2 defenders maintain compact 2-lane defensive gap.
    const mySide = a.role === 'RUSH_DL' ? 1 : -1;
    out[0] = clamp(cx + 8.5, 54, GX - 7.5);
    out[1] = clamp(mySide * 7.5 + pkY * 0.2, -16, 16);
    return;
  }

  if (a.role === 'PK_DL' || a.role === 'PK_DR') {
    const mySide = a.role === 'PK_DL' ? 1 : -1;
    if (mySide === pkSide && cx > 66) {
      out[0] = clamp(cx + (GX - cx) * 0.34, 72, 83);
      out[1] = clamp(cy * 0.72, -16, 16);
    } else {
      out[0] = 81.0;
      out[1] = clamp(mySide * 5.8 + pkSide * 1.5, -12, 12);
    }
    return;
  }

  if (a.role === 'PK_HIGH_L' || a.role === 'PK_HIGH_R') {
    const mySide = a.role === 'PK_HIGH_L' ? 1 : -1;
    const isStrong = mySide === pkSide;
    out[0] = clamp(isStrong ? (pkX < 58 ? 55 : 66) : 69, 52, 75);
    out[1] = clamp(isStrong ? cy * 0.72 : mySide * 7.5 + pkSide * 2.0, -18, 18);
    return;
  }

  // Standard 5v5 defensive coverage.
  let tx = 76, ty = 0;
  if (a.role === 'D_LD' || a.role === 'D_RD') {
    const mySide = a.role === 'D_LD' ? 1 : -1;
    if (scenario === 'wraparound' && mySide === pkSide && cx > 78) {
      // Pursue carrier behind the net to disrupt wraparound.
      tx = clamp(cx - 1.5, 80, MAX_X - 2);
      ty = clamp(cy * 0.9, -22, 22);
    } else if (mySide === pkSide && cx > 65) {
      tx = cx + (GX - cx) * 0.28;
      ty = cy * 0.85;
    } else {
      // Box out closest net-front attacker.
      let markX = 81, markY = mySide * 6, best = 999;
      for (let i = 0; i < attCount; i++) {
        if (i === carrier) continue;
        const att = agents[i]!;
        if (att.x > 70 && att.y * mySide >= -4) {
          const dd = dist(att.x, att.y, GX - 6, mySide * 5);
          if (dd < best) { best = dd; markX = att.x + 2.1; markY = att.y * 0.78; }
        }
      }
      tx = clamp(markX, 75, 83);
      ty = clamp(markY, -14, 14);
    }
  } else if (a.role === 'D_C') {
    const cAtt = agents[0]!;
    tx = clamp((cAtt.x + GX - 6) * 0.5, 68, 81);
    ty = clamp((cAtt.y + pkY * 0.35) * 0.65, -13, 13);
  } else {
    const mySide = a.role === 'D_LW' ? 1 : -1;
    const pt = agents[mySide > 0 ? 3 : 4]!;
    const pinch = pkX > 74 ? 0.55 : 0.3;
    tx = clamp(pt.x + (GX - pt.x) * pinch, 54, 72);
    ty = clamp(pt.y * (1 - pinch * 0.35) + pkSide * 2, -24, 24);
  }

  out[0] = clamp(tx, BLUE_X + 6, scenario === 'wraparound' ? MAX_X - 2 : GX - 4.2);
  out[1] = clamp(ty, -MAX_Y + 3, MAX_Y - 3);
}

/** Pick best open pass target based on lanes, defender pressure, and scenario context. */
function choosePassTarget(
  agents: Agent[],
  attCount: number,
  carrier: number,
  lastPasser: number,
  scenario: PossessionScenario,
  carrierCrowd: number,
  slotCongestion: number,
  lowCollapse: number,
  rng: Rng,
): number {
  const ca = agents[carrier]!;
  if (scenario === 'breakaway') return -1;
  let bestIdx = -1;
  let bestScore = 0.25;

  for (let i = 0; i < attCount; i++) {
    if (i === carrier) continue;
    const t = agents[i]!;
    if ((scenario === 'twoOnOne' || scenario === 'threeOnTwo') && t.x < BLUE_X + 4) continue;
    const d = dist(ca.x, ca.y, t.x, t.y);
    if (d < 7 || d > 54) continue;

    let laneMin = 99;
    for (let j = attCount; j < agents.length; j++) {
      const def = agents[j]!;
      const sd = segDist(def.x, def.y, ca.x, ca.y, t.x, t.y);
      if (sd < laneMin) laneMin = sd;
    }
    if (laneMin < 2.4) continue;

    let spaceMin = 99;
    for (let j = attCount; j < agents.length; j++) {
      const def = agents[j]!;
      const dd = dist(t.x, t.y, def.x, def.y);
      if (dd < spaceMin) spaceMin = dd;
    }

    let score = Math.min(laneMin, 10) * 0.08 + Math.min(spaceMin, 12) * 0.06;
    // Passer body orientation & receiver momentum factor into realistic pass selection.
    const pdx = t.x - ca.x, pdy = t.y - ca.y;
    const faceDot = (ca.fc * pdx + ca.fs * pdy) / (d || 1);
    score += faceDot * 0.22;
    const crossIce = ca.y * t.y < -10;
    if (crossIce && laneMin < 4.5) score -= 0.45; // risky cross-ice pass through traffic
    if (scenario === 'powerPlay5v4' || scenario === 'emptyNet6v5') {
      if (crossIce && (t.role === 'PP_FLANK_L' || t.role === 'PP_FLANK_R')) score += 1.15;
      if (t.role === 'PP_BUMPER' && spaceMin > 4.0) score += 1.0;
      if (t.role === 'PP_QB' && (ca.role === 'PP_FLANK_L' || ca.role === 'PP_FLANK_R')) score += 0.65;
      if (t.role === 'PP_EXTRA' && crossIce) score += 0.9;
    }
    if ((scenario === 'pointShot' || scenario === 'deflectedShot') && (t.role === 'LD' || t.role === 'RD')) score += 0.95;
    if ((scenario === 'crossCrease' || scenario === 'twoOnOne') && crossIce) score += 0.95;
    if (scenario === 'threeOnTwo' && (crossIce || t.role === 'RUSH_MID')) score += 0.85;
    if (scenario === 'sustainedPressure' && d < 32) score += 0.85;
    if (scenario === 'standardZone' && (t.role === 'C' || (t.x > 64 && t.x < 82 && Math.abs(t.y) < 14))) score += 0.85;
    if (scenario === 'wraparound' && (t.role === 'C' || t.role === 'LD' || t.role === 'RD')) score += 0.8;
    if (lowCollapse >= 2 && (t.role === 'LD' || t.role === 'RD')) score += 0.45;
    if (slotCongestion >= 2 && Math.abs(t.y) > 12) score += 0.35;
    if (carrierCrowd >= 2) score += 0.4;
    // Strong anti-ping-pong penalty so two players don't mindlessly pass back and forth.
    if (i === lastPasser && carrierCrowd < 2) score -= 0.85;

    score += range(rng, -0.18, 0.18);
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestIdx;
}

/** Evaluate whether the carrier should shoot now given scenario, passes, and lane openness. */
function readyToShoot(
  agents: Agent[],
  attCount: number,
  carrier: number,
  scenario: PossessionScenario,
  passCount: number,
  elapsedS: number,
  twoOnOneShootPref: boolean,
  wrapDecision: 'wrap' | 'slot' | 'point',
): boolean {
  const ca = agents[carrier]!;
  if (scenario === 'breakaway') return ca.x >= 72 && elapsedS >= 1.55;
  if (scenario === 'wraparound') {
    if (wrapDecision === 'wrap') return ca.x < GX - 1.8 && elapsedS >= 1.8 && ca.x > 82 && Math.abs(ca.y) < 9.5;
    return passCount >= 1 && elapsedS >= 1.5 && ca.x < GX - 3.5;
  }
  if (ca.x > GX - 3.5 || ca.x < BLUE_X + 12) return false;
  if (Math.abs(ca.y) > 28) return false;

  if (scenario === 'twoOnOne') {
    if (ca.x < 64) return false;
    if (twoOnOneShootPref) return ca.x >= 70;
    return passCount >= 1 || ca.x >= 74;
  }
  if (scenario === 'threeOnTwo') {
    if (ca.x < 63) return false;
    return passCount >= 1 || ca.x >= 73;
  }
  if (scenario === 'powerPlay5v4' || scenario === 'emptyNet6v5') {
    if (passCount < 2 && elapsedS < 2.6) return false;
  } else if (scenario === 'sustainedPressure') {
    if (passCount < 2 && elapsedS < 2.8) return false;
  } else if (scenario === 'crossCrease') {
    if (passCount < 1 && elapsedS < 2.2) return false;
  } else if (scenario === 'pointShot' || scenario === 'deflectedShot') {
    if (ca.role !== 'LD' && ca.role !== 'RD' && elapsedS < 2.4) return false;
  } else {
    if (passCount < 1 && elapsedS < 2.0) return false;
  }
  if (elapsedS < 1.1) return false;

  let laneMin = 99;
  for (let j = attCount; j < agents.length; j++) {
    const def = agents[j]!;
    const sd = segDist(def.x, def.y, ca.x, ca.y, GX, 0);
    if (sd < laneMin) laneMin = sd;
  }
  const threshold = scenario === 'pointShot' || scenario === 'deflectedShot' ? 1.4 : 2.0;
  return laneMin >= threshold || elapsedS >= 2.8;
}

/** Compile any of the 10 NHL offensive possession scenarios into a deterministic CompiledPlay. */
export function compilePossession(
  cfg: SimConfig,
  scenario: PossessionScenario,
  difficulty: Difficulty,
  rng: Rng,
  opts: PossessionOptions = {},
): PossessionResult {
  const side: 1 | -1 = nextFloat(rng) < 0.5 ? 1 : -1;
  const { agents, carrier: initCarrier } = buildRoster(scenario, side, rng);
  const n = agents.length;
  const attCount = agents.filter((a) => a.team === 'att').length;

  const baseDuration =
    scenario === 'powerPlay5v4' || scenario === 'emptyNet6v5' ? 4.4
      : scenario === 'sustainedPressure' ? 4.2
        : scenario === 'wraparound' ? 3.5
          : scenario === 'breakaway' ? 2.6
            : scenario === 'twoOnOne' || scenario === 'threeOnTwo' ? 2.9
              : 3.1;
  const diffScale = difficulty === 'pro' ? 0.90 : difficulty === 'college' ? 0.98 : difficulty === 'junior' ? 1.06 : 1.16;
  const maxPossessionS = baseDuration * diffScale;
  const maxTicks = Math.round((maxPossessionS + 0.55) * TICK_HZ);

  const trackBuf = new Float64Array((maxTicks + 1) * n * 4);
  const puckBuf = new Float64Array((maxTicks + 1) * 2);
  const holderBuf = new Int8Array(maxTicks + 1);
  const passes: { tick: number; who: number }[] = [];
  const fakes: { t0: number; t1: number }[] = [];

  const tgt = new Float64Array(2);
  const maxAccel = 35.0;
  const slowR = 4.4;
  const passSpeed = cfg.play.passSpeed;

  // Scenario-specific seeded tendencies (so repeated runs vary authentically).
  const twoOnOneShootPref = nextFloat(rng) < 0.42;
  const dekeDir = nextFloat(rng) < 0.5 ? 1 : -1;
  const wrapRoll = nextFloat(rng);
  const wrapDecision: 'wrap' | 'slot' | 'point' = wrapRoll < 0.58 ? 'wrap' : wrapRoll < 0.82 ? 'slot' : 'point';
  const wantsFake = (scenario === 'twoOnOne' || scenario === 'breakaway' || scenario === 'standardZone') && nextFloat(rng) < 0.35;
  let didFake = false;

  const initialPattern: OffensivePatternId = opts.initialPattern ?? scenarioToPattern(scenario);
  recordObservedPattern(initialPattern);
  let activePattern: OffensivePatternId = initialPattern;
  let patternCommitUntil = Math.round(0.65 * TICK_HZ);
  let patternTransitions = 0;
  let lastDecision = `Start: ${initialPattern}`;

  let carrier = initCarrier;
  let lastPasser = -1;
  let holdTicks = 0;
  let passCount = 0;
  let rotations = 0;
  let sawCrowd = false;
  let oneTimer = false;
  let intercepted = false;
  let quickRelease = false;

  let passTo = -1;
  let passStartTick = 0;
  let passEndTick = 0;
  let passFromX = 0, passFromY = 0;
  let passToX = 0, passToY = 0;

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
    let carrierCrowd = 0, slotCongestion = 0, lowCollapse = 0;
    const refX = carrier >= 0 ? agents[carrier]!.x : pkX;
    const refY = carrier >= 0 ? agents[carrier]!.y : pkY;
    for (let d = attCount; d < n; d++) {
      const def = agents[d]!;
      if (dist(def.x, def.y, refX, refY) < 9.5) carrierCrowd++;
      if (def.x >= 66 && def.x <= 83 && Math.abs(def.y) < 11) slotCongestion++;
      if (def.x > 75) lowCollapse++;
    }
    if (carrierCrowd >= 2) sawCrowd = true;

    // 2. Puck state machine (pass flight / interception / carry / fake / windup / release).
    if (carrier < 0) {
      const u = clamp((t - passStartTick) / Math.max(1, passEndTick - passStartTick), 0, 1);
      const recv = agents[passTo]!;
      const stickX = recv.x + recv.fc * 1.4;
      const stickY = recv.y + recv.fs * 1.4;
      const endX = passToX + (stickX - passToX) * u;
      const endY = passToY + (stickY - passToY) * u;
      pkX = passFromX + (endX - passFromX) * u;
      pkY = passFromY + (endY - passFromY) * u;

      // Defender pass interception check when puck slides right across a defender's stick reach.
      if (opts.allowInterception && u > 0.2 && u < 0.85) {
        for (let d = attCount; d < n; d++) {
          const def = agents[d]!;
          if (dist(def.x, def.y, pkX, pkY) < 2.2) {
            intercepted = true;
            releaseTick = t;
            writeTick(t);
            break;
          }
        }
        if (intercepted) break;
      }

      if (t >= passEndTick) {
        carrier = passTo;
        passTo = -1;
        holdTicks = 0;
        const canOneTime = (scenario === 'crossCrease' || scenario === 'twoOnOne' || scenario === 'threeOnTwo' || scenario === 'pointShot' || scenario === 'deflectedShot' || scenario === 'powerPlay5v4' || scenario === 'emptyNet6v5')
          && readyToShoot(agents, attCount, carrier, scenario, passCount, elapsedS, twoOnOneShootPref, wrapDecision);
        const otChance = (scenario === 'powerPlay5v4' || scenario === 'emptyNet6v5') ? 0.85 : 0.78;
        if (canOneTime && nextFloat(rng) < otChance) {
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
        // Optional shot fake before shooting/passing.
        if (wantsFake && !didFake && elapsedS > 1.15 && ca.x > 58 && ca.x < 77) {
          didFake = true;
          fakes.push({ t0: t, t1: t + Math.round(0.24 * TICK_HZ) });
        }

        const decisionTick = holdTicks % 24 === 0;
        const urgentPass = carrierCrowd >= 2 && holdTicks >= 48;
        const maxPasses = (scenario === 'sustainedPressure' || scenario === 'powerPlay5v4' || scenario === 'emptyNet6v5') ? 4 : scenario === 'twoOnOne' ? 1 : 3;
        const canPassNow = scenario === 'twoOnOne'
          ? (!twoOnOneShootPref && ca.x >= 56) || (carrierCrowd >= 2 && ca.x >= 52)
          : (scenario === 'powerPlay5v4' || scenario === 'emptyNet6v5')
            ? (holdTicks >= 64 || urgentPass)
            : (holdTicks >= 84 || urgentPass);

        if (decisionTick || urgentPass) {
          // Evaluate dynamic in-possession tactical pattern transitions based on defensive response.
          if (attCount >= 5 && scenario !== 'powerPlay5v4' && scenario !== 'emptyNet6v5') {
            const pkSide = ca.y >= 0 ? 1 : -1;
            let weakSideOpen = false;
            for (let k = 0; k < attCount; k++) {
              if (k === carrier) continue;
              const ak = agents[k]!;
              if (ak.y * pkSide < -6 && ak.x > 66 && ak.x < 84) {
                let minD = 99;
                for (let d = attCount; d < n; d++) {
                  const dd = dist(ak.x, ak.y, agents[d]!.x, agents[d]!.y);
                  if (dd < minD) minD = dd;
                }
                if (minD > 8.0) { weakSideOpen = true; break; }
              }
            }
            const tr = evaluatePatternTransition({
              current: activePattern, carrierX: ca.x, carrierY: ca.y, carrierRole: ca.role,
              carrierCrowd, slotCongestion, lowCollapse, weakSideOpen, elapsedS, passCount, t, commitUntil: patternCommitUntil,
            });
            if (tr && tr.next !== activePattern) {
              activePattern = tr.next;
              patternCommitUntil = t + Math.round(0.65 * TICK_HZ);
              patternTransitions++;
              lastDecision = tr.reason;
            }
          }

          if (readyToShoot(agents, attCount, carrier, scenario, passCount, elapsedS, twoOnOneShootPref, wrapDecision)) {
            windupStart = t;
            lastDecision = `Shot (${activePattern}) by ${ca.id}`;
            quickRelease = (scenario === 'breakaway' || scenario === 'standardZone' || scenario === 'reboundScramble') && nextFloat(rng) < 0.35;
            const durS = quickRelease ? 0.11
              : (scenario === 'pointShot' || scenario === 'deflectedShot') ? 0.30
                : scenario === 'wraparound' ? 0.14
                  : 0.21;
            windupDur = Math.round(durS * TICK_HZ);
          } else if (attCount > 1 && canPassNow && passCount < maxPasses && elapsedS < maxPossessionS - 0.5) {
            const targetIdx = choosePassTarget(agents, attCount, carrier, lastPasser, scenario, carrierCrowd, slotCongestion, lowCollapse, rng);
            if (targetIdx >= 0) {
              const recv = agents[targetIdx]!;
              const d = dist(pkX, pkY, recv.x, recv.y);
              const travelS = clamp(d / passSpeed, 0.18, 0.85);
              passToX = clamp(recv.x + recv.vx * travelS * 0.55, BLUE_X + 4, MAX_X - 3);
              passToY = clamp(recv.y + recv.vy * travelS * 0.55, -MAX_Y + 2, MAX_Y - 2);
              passFromX = pkX;
              passFromY = pkY;
              passStartTick = t;
              passEndTick = t + Math.round(travelS * TICK_HZ);
              passTo = targetIdx;
              passes.push({ tick: t, who: carrier });
              passCount++;
              lastDecision = `Pass (${activePattern}) ${agents[carrier]!.id} -> ${recv.id}`;

              const passer = agents[carrier]!;
              passer.repostX = passer.role === 'LD' || passer.role === 'RD' ? 2.5 : 5.5;
              passer.repostY = passer.y > 0 ? -5.0 : 5.0;
              passer.repostTimer = 1.0;

              // Role rotation in standard 5v5 formations (keep 1-3-1 umbrella & rush roles stable).
              if (attCount === 5 && scenario !== 'powerPlay5v4' && scenario !== 'breakaway' && scenario !== 'twoOnOne' && scenario !== 'threeOnTwo') {
                if ((passer.role === 'C' && (recv.role === 'LW' || recv.role === 'RW')) || ((passer.role === 'LW' || passer.role === 'RW') && recv.role === 'C')) {
                  const tmp = passer.role;
                  passer.role = recv.role;
                  recv.role = tmp;
                  rotations++;
                } else if ((passer.role === 'LW' || passer.role === 'RW') && (recv.role === 'LD' || recv.role === 'RD') && scenario !== 'crossCrease') {
                  const cAg = agents.find((ag) => ag.role === 'C');
                  if (cAg) {
                    cAg.role = passer.role;
                    passer.role = 'C';
                    rotations++;
                  }
                }
              }

              lastPasser = carrier;
              carrier = -1;
            }
          }
        }

        if (t >= maxTicks - 12 && carrier >= 0) {
          releaseTick = t;
          writeTick(t);
          break;
        }
      }
    }

    // 3. Steering, separation, and smooth ice physics for all skaters.
    for (let i = 0; i < n; i++) {
      const a = agents[i]!;
      if (a.repostTimer > 0) a.repostTimer = Math.max(0, a.repostTimer - DT * 0.8);

      if (a.team === 'att') {
        if (i === passTo) {
          tgt[0] = passToX;
          tgt[1] = passToY;
        } else {
          computeAttackTarget(a, i, agents, attCount, pkX, pkY, carrier, scenario, activePattern, side, elapsedS, slotCongestion, lowCollapse, carrierCrowd, dekeDir, wrapDecision, tgt);
        }
      } else {
        computeDefenseTarget(a, agents, attCount, pkX, pkY, carrier, scenario, tgt);
      }

      const toX = tgt[0]! - a.x, toY = tgt[1]! - a.y;
      const toD = Math.sqrt(toX * toX + toY * toY);
      const speedCap = (i === carrier && windupStart >= 0) ? a.maxSpeed * 0.55 : a.maxSpeed;
      let desVx = 0, desVy = 0;
      if (toD > 0.2) {
        const spd = toD < slowR ? speedCap * (toD / slowR) : speedCap;
        desVx = (toX / toD) * spd;
        desVy = (toY / toD) * spd;
      }

      // Separation force so skaters never skate through each other or cluster.
      let sepX = 0, sepY = 0;
      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const b = agents[j]!;
        const minSep = a.team === b.team ? 5.6 : 4.2;
        const dx = a.x - b.x, dy = a.y - b.y;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d < minSep && d > 0.05) {
          const push = ((minSep - d) / minSep) * (a.team === b.team ? 11.5 : 8.5);
          sepX += (dx / d) * push;
          sepY += (dy / d) * push;
        }
      }

      // Goal cage & crease avoidance (allow behind-net skating for wraparound, never through cage).
      const netCx = GX + 1.8, netCy = 0;
      const ndx = a.x - netCx, ndy = a.y - netCy;
      const nd = Math.sqrt(ndx * ndx + ndy * ndy);
      if (nd < 5.0 && nd > 0.05) {
        const push = ((5.0 - nd) / 5.0) * 18.0;
        sepX += (ndx / nd) * push;
        sepY += (ndy / nd) * push;
      }
      const cdx = a.x - (GX - 2.0), cdy = a.y;
      const cd = Math.sqrt(cdx * cdx + cdy * cdy);
      if (cd < 6.0 && cd > 0.05 && a.x < GX + 1.0) {
        const push = ((6.0 - cd) / 6.0) * 14.0;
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
      const minX = scenario === 'breakaway' || scenario === 'twoOnOne' || scenario === 'threeOnTwo' ? -RINK.halfLength + 4 : BLUE_X + 2;
      const fromX = a.x, fromY = a.y;
      a.x = clamp(a.x + a.vx * DT, minX, MAX_X);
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

      const fx = i === carrier ? GX - a.x : pkX - a.x;
      const fy = i === carrier ? -a.y : pkY - a.y;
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

    // Hard body-collision resolution so skaters never skate through one another.
    const minBodyDist = 2.2;
    const minXBound = scenario === 'breakaway' || scenario === 'twoOnOne' || scenario === 'threeOnTwo' ? -RINK.halfLength + 4 : BLUE_X + 2;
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
          a.x = clamp(a.x + nx * half, minXBound, MAX_X);
          a.y = clamp(a.y + ny * half, -MAX_Y, MAX_Y);
          if (clampPointToRink(a.x, a.y, SKATER_WALL_MARGIN, wallTmp)) { a.x = wallTmp[0]!; a.y = wallTmp[1]!; }
          if (clampPointOutsideCrease(a.x, a.y, ax, ay, cfg.skating.creaseRoomFt, 0, wallTmp)) { a.x = wallTmp[0]!; a.y = wallTmp[1]!; }
          if (clampPointOutsideGoal(a.x, a.y, SKATER_GOAL_MARGIN, wallTmp)) { a.x = wallTmp[0]!; a.y = wallTmp[1]!; }
          b.x = clamp(b.x - nx * half, minXBound, MAX_X);
          b.y = clamp(b.y - ny * half, -MAX_Y, MAX_Y);
          if (clampPointToRink(b.x, b.y, SKATER_WALL_MARGIN, wallTmp)) { b.x = wallTmp[0]!; b.y = wallTmp[1]!; }
          if (clampPointOutsideCrease(b.x, b.y, bx, by, cfg.skating.creaseRoomFt, 0, wallTmp)) { b.x = wallTmp[0]!; b.y = wallTmp[1]!; }
          if (clampPointOutsideGoal(b.x, b.y, SKATER_GOAL_MARGIN, wallTmp)) { b.x = wallTmp[0]!; b.y = wallTmp[1]!; }
        }
      }
    }

    writeTick(t);
  }

  const shooter = carrier >= 0 ? carrier : (passTo >= 0 ? passTo : 0);
  const shA = agents[shooter]!;
  const relX = clamp(shA.x + shA.fc * 1.4, BLUE_X + 8, GX - 3.2);
  const relY = clamp(shA.y + shA.fs * 1.4, -MAX_Y + 2, MAX_Y - 2);
  const dNet = dist(relX, relY, GX, 0);

  const type: ShotType = opts.shotTypeOverride ?? (
    scenario === 'wraparound' ? 'backhand'
      : oneTimer ? (dNet > 32 ? 'slap' : 'snap')
        : (scenario === 'pointShot' || scenario === 'deflectedShot') ? pick(rng, ['slap', 'snap', 'wrist'] as const)
          : scenario === 'breakaway' ? pick(rng, ['wrist', 'snap', 'backhand'] as const)
            : dNet > 34 ? pick(rng, ['slap', 'snap'] as const)
              : dNet < 16 ? pick(rng, ['wrist', 'snap', 'backhand'] as const)
                : pick(rng, ['wrist', 'snap'] as const)
  );

  const trafficHint: 'screen' | 'tip' | 'deflection' | undefined =
    scenario === 'deflectedShot' ? 'tip'
      : (scenario === 'pointShot' || scenario === 'powerPlay5v4' || scenario === 'emptyNet6v5')
        ? (nextFloat(rng) < 0.55 ? 'screen' : 'tip')
        : undefined;

  const shotStyle = classifyShotStyle(scenario, type, oneTimer, quickRelease, relX, relY, trafficHint);

  // Mark crashing attackers as rebounders (up to 3 in reboundScramble/emptyNet6v5, 2 in 5v5/PP, 1 in 2-on-1).
  const rebound = Array.from({ length: n }, () => false);
  const maxRebounders = (scenario === 'reboundScramble' || scenario === 'emptyNet6v5') ? 3 : attCount >= 5 ? 2 : attCount >= 2 ? 1 : 0;
  const attByNet = Array.from({ length: attCount }, (_, i) => i)
    .filter((i) => i !== shooter)
    .sort((a, b) => dist(agents[a]!.x, agents[a]!.y, GX - 4, 0) - dist(agents[b]!.x, agents[b]!.y, GX - 4, 0));
  for (let r = 0; r < Math.min(maxRebounders, attByNet.length); r++) {
    rebound[attByNet[r]!] = true;
  }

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
    fakes,
    oneTimer,
    passed: passCount > 0,
    covered: false,
    type,
    release: { x: relX, y: relY },
    scenario,
    shotStyle,
    intercepted,
    trafficHint,
    lowReboundBias: scenario === 'reboundScramble',
    initialPattern,
    finalPattern: activePattern,
    patternTransitions,
    lastDecision,
  };

  return {
    play, scenario, shotStyle, passCount, rotations, intercepted, sawCrowd, fakes: fakes.length,
    initialPattern, finalPattern: activePattern, patternTransitions, lastDecision,
  };
}
