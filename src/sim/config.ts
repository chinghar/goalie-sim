// All tuning values live here. Units: feet, seconds, mph where named.

export const TICK_HZ = 240;
export const DT = 1 / TICK_HZ;
export const MPH_TO_FPS = 5280 / 3600;
/** Aim inputs are integers in 1/256 ft so replays round-trip through JSON exactly. */
export const AIM_UNITS_PER_FT = 256;

export const RINK = {
  halfLength: 100,
  halfWidth: 42.5,
  cornerRadius: 28,
  goalLineX: 89,
  goalLineHalfWidth: 1 / 12, // 2 in line
  blueLineX: 25,
  boardHeight: 3.5,
  glassHeight: 8,
} as const;

/** The painted crease: an arc around the middle of the goal, cut off straight at the sides. */
export const CREASE = { radius: 6, halfWidth: 4 } as const;

export const NET = {
  halfWidth: 3, // 6 ft opening
  height: 4, // 4 ft opening
  postRadius: 2.375 / 24, // 2 3/8 in pipe
  depth: 40 / 12,
  shelfDepth: 22 / 12,
  backBounce: 0.02, // share of its speed a scored puck keeps off the back netting
  dragPerTick: 0.02, // speed a scored puck loses each tick on the ice in the net, once it is not moving deeper
} as const;

export const PUCK = {
  radius: 1.5 / 12, // 3 in diameter
  halfThickness: 0.5 / 12, // 1 in thick
  weightOz: 6,
} as const;

export type ShotType = 'wrist' | 'snap' | 'slap' | 'backhand';
export const SHOT_TYPES: readonly ShotType[] = ['wrist', 'snap', 'slap', 'backhand'];
export type Difficulty = 'youth' | 'junior' | 'college' | 'pro';
export const DIFFICULTIES: readonly Difficulty[] = ['youth', 'junior', 'college', 'pro'];
/** Map current or legacy ('easy' | 'medium' | 'hard') difficulty values to the 4-tier hockey scale. */
export function normalizeDifficulty(v: unknown, fallback: Difficulty = 'college'): Difficulty {
  if (v === 'youth' || v === 'junior' || v === 'college' || v === 'pro') return v;
  if (v === 'easy') return 'youth';
  if (v === 'medium') return 'college';
  if (v === 'hard') return 'pro';
  return fallback;
}
/** Shooter level (Milestone 6 part 9). Missing means Pro. */
export type Level = 'youth' | 'junior' | 'pro';
export const LEVELS: readonly Level[] = ['youth', 'junior', 'pro'];
export type PresetId = 'point' | 'slot' | 'breakaway' | 'oneTimer';
export type Traffic = 'none' | 'screen' | 'tip' | 'deflection';
export const TRAFFIC: readonly Traffic[] = ['none', 'screen', 'tip', 'deflection'];
export type PuckMotion = 'clean' | 'wobble' | 'knuckle';
export const PUCK_MOTIONS: readonly PuckMotion[] = ['clean', 'wobble', 'knuckle'];
/** The hand the goalie catches with. 'R' is "full right": glove on the right hand, stick and blocker on the left. */
export type Catches = 'L' | 'R';
export type StanceId = 'standing' | 'crouch' | 'butterfly' | 'postL' | 'postR';

export const PART_NAMES = ['padL', 'padR', 'torso', 'head', 'glove', 'blocker', 'blade', 'paddle'] as const;
export type PartName = (typeof PART_NAMES)[number];
export const PART_COUNT = PART_NAMES.length;
export const TORSO = 2;
export const HEAD = 3;
export const GLOVE = 4;
export const BLOCKER = 5;

type V3 = readonly [number, number, number];
/** One part in goalie-local coordinates: [forward, lateral (+ = goalie's right), height]. */
export interface PartPose {
  c: V3;
  e: V3; // half extents
}
export type StancePose = Record<PartName, PartPose>;

const p = (c: V3, e: V3): PartPose => ({ c, e });
const PAD_UP: V3 = [0.35, 0.46, 1.3];
const PAD_FLAT: V3 = [0.3, 1.3, 0.45];
const HEAD_E: V3 = [0.35, 0.3, 0.42];
const GLOVE_E: V3 = [0.25, 0.42, 0.6];
const BLOCKER_E: V3 = [0.12, 0.35, 0.65];
const BLADE_E: V3 = [0.15, 0.65, 0.13];

/** Poses are for a goalie of REFERENCE_HEIGHT_FT and scale linearly with height. These catch left (glove on -lateral); STANCES_BY_HAND has both. */
export const REFERENCE_HEIGHT_FT = 6 + 1 / 12;

const postL: StancePose = {
  padL: p([0.3, -1.0, 0.45], PAD_FLAT),
  padR: p([0.3, 0.65, 0.9], [0.35, 0.46, 0.9]),
  torso: p([0.1, -0.3, 2.9], [0.45, 0.85, 1.0]),
  head: p([0.3, -0.3, 4.2], HEAD_E),
  glove: p([1.9, -1.4, 3.0], GLOVE_E),
  blocker: p([1.9, 1.2, 2.6], BLOCKER_E),
  blade: p([1.1, 0.2, 0.13], BLADE_E),
  paddle: p([1.05, 0.6, 0.8], [0.06, 0.15, 0.7]),
};

const mirrorPart = (q: PartPose): PartPose => p([q.c[0], -q.c[1], q.c[2]], q.e);
function mirrorBody(s: StancePose, glove: PartPose, blocker: PartPose): StancePose {
  return {
    padL: mirrorPart(s.padR),
    padR: mirrorPart(s.padL),
    torso: mirrorPart(s.torso),
    head: mirrorPart(s.head),
    glove,
    blocker,
    blade: mirrorPart(s.blade),
    paddle: mirrorPart(s.paddle),
  };
}

export const STANCES: Record<StanceId, StancePose> = {
  standing: {
    padL: p([0.1, -0.5, 1.3], PAD_UP),
    padR: p([0.1, 0.5, 1.3], PAD_UP),
    torso: p([0, 0, 3.95], [0.45, 0.85, 1.15]),
    head: p([0.05, 0, 5.55], HEAD_E),
    glove: p([2.3, -1.2, 3.8], GLOVE_E),
    blocker: p([2.3, 1.2, 3.5], BLOCKER_E),
    blade: p([1.0, 0.15, 0.13], BLADE_E),
    paddle: p([0.9, 0.6, 1.0], [0.06, 0.15, 0.85]),
  },
  crouch: {
    padL: p([0.25, -0.75, 1.25], [0.35, 0.46, 1.25]),
    padR: p([0.25, 0.75, 1.25], [0.35, 0.46, 1.25]),
    torso: p([0.3, 0, 3.15], [0.5, 0.9, 0.95]),
    head: p([0.5, 0, 4.45], HEAD_E),
    glove: p([2.5, -1.25, 3.1], GLOVE_E),
    blocker: p([2.5, 1.25, 2.8], BLOCKER_E),
    blade: p([1.4, 0.1, 0.13], BLADE_E),
    paddle: p([1.3, 0.55, 0.95], [0.06, 0.15, 0.8]),
  },
  butterfly: {
    padL: p([0.45, -1.25, 0.45], PAD_FLAT),
    padR: p([0.45, 1.25, 0.45], PAD_FLAT),
    torso: p([0.15, 0, 2.6], [0.5, 0.9, 0.95]),
    head: p([0.35, 0, 3.9], HEAD_E),
    glove: p([2.2, -1.35, 2.4], GLOVE_E),
    blocker: p([2.2, 1.35, 2.1], BLOCKER_E),
    blade: p([1.2, 0, 0.13], BLADE_E),
    paddle: p([1.15, 0.5, 0.7], [0.06, 0.15, 0.6]),
  },
  postL,
  postR: mirrorBody(postL, p([1.9, -1.2, 2.6], GLOVE_E), p([1.9, 1.4, 3.0], BLOCKER_E)),
};

const flip = (s: StancePose): StancePose => mirrorBody(s, mirrorPart(s.glove), mirrorPart(s.blocker));
/** A goalie who catches right is the mirror image, so each post seal comes from the other one. */
export const STANCES_BY_HAND: Record<Catches, Record<StanceId, StancePose>> = {
  L: STANCES,
  R: { standing: flip(STANCES.standing), crouch: flip(STANCES.crouch), butterfly: flip(STANCES.butterfly), postL: flip(STANCES.postR), postR: flip(STANCES.postL) },
};

/** Full-game mode (Milestone 6 part 11): how a made-up game is planned. Changing a planning value means bumping PLAN_VERSION in src/fullgame/plan.ts. */
export const FULL_GAME = {
  // Every shot you face is a real scoring chance, so a game has fewer than an NHL total: with more, no goalie could win.
  shots: [14, 17] as const, // shots against that always come, per game, uniform
  /** Every full period has at least this many shots on goal. */
  minOnGoal: 5,
  spares: [5, 4] as const, // more shots before and after a period's last one, each only taken if the period is going to be short of `minOnGoal`
  lateS: 120, // a period's last regular shot comes this late
  emptyNetChance: 0.45, // the game's last shot, when it is a plain even-strength one, comes with their goalie pulled
  periodS: 1200,
  periodMoves: 2, // up to this many shots move between periods (each stays within a third ± `periodSpread`)
  periodSpread: 1,
  edgeS: 5, // no shot in the first or last 5 s of a period
  minGapS: 20,
  pps: 1, // opponent power plays per game
  ppS: 120,
  teamGoalsMean: 4.5, // your team's goals: Poisson
  teamGoalsCap: 7,
  overtimeS: 120, // a tie after regulation: 3-on-3, next goal wins, then the shootout
  shootoutRounds: 3,
  homeShootoutChance: 0.32,
  maxRun: 3, // no more than 3 shots of one kind in a row
  ppPlayChance: 0.5, // power-play shots: the Power play play, else a preset shot with a screen or tip
  /** Even-strength shot kinds in the 3 regulation periods (5v5 and 2v2 only; no 1-on-0 breakaways). */
  mix: { point: 3, slot: 3, oneTimer: 2, twoOnOne: 2, crossIce: 1.5, wraparound: 1, scramble: 1.5 },
  traffic: { none: 4, screen: 2, tip: 2, deflection: 2 }, // even-strength preset shots
};

/** Friend challenges (Milestone 6 part 12). Changing `shots` or `kinds` alters existing links' shots: bump CHALLENGE_VERSION in src/challenge/challenge.ts. */
export const CHALLENGE = {
  shots: 10,
  maxRows: 8, // players in one link
  nameMax: 16, // code points
  noReactionMs: 1000, // an on-net shot with no reaction counts this much in the tie-break
  maxMs: 5000,
  /** Shot kinds in order: presets, plus the 2-on-1 and cross-ice plays. */
  kinds: ['point', 'slot', 'oneTimer', 'twoOnOne', 'slot', 'breakaway', 'point', 'crossIce', 'oneTimer', 'slot'] as const,
};

export const DEFAULT_CONFIG = {
  physics: {
    gravity: 32.174,
    /** Quadratic drag: a = dragPerFt * |v| * v. From 0.5*rho*Cd*A/m with rho 1.22 kg/m^3, Cd 0.9, edge-on area. */
    dragPerFt: 0.0019,
    iceFriction: 0.05, // kinetic friction coefficient, puck on ice
    frameRestitution: 0.68, // energetic metallic goalpost and crossbar bounce (0.65-0.85)
    stopSpeed: 0.5, // ft/s; slower pucks count as stopped
    /** Sideways curve from spin: a = magnus * spin * (z x v). Small: about an inch over a slot shot. */
    magnus: 0.0002,
    iceRestitution: 0.25, // initial bounce off the ice when landing fast enough
    iceBounceDecay: 0.72, // restitution multiplier per successive ice bounce so pucks settle naturally
    iceBounceMinVz: 4.0, // ft/s of downward speed needed to bounce rather than settle
    iceBounceKeep: 0.88, // horizontal speed kept on an ice bounce
    spinBounceKick: 0.002, // sideways kick on an ice bounce, per (rad/s of spin * ft/s of impact)
    boardRestitution: 0.42, // speed kept straight off the boards: a dead thud
    boardFriction: 0.84, // least tangential speed kept off the boards, on a hard hit
    boardGrip: 0.2, // friction coefficient along the boards: a light touch, as in a rim, loses little
    boardVerticalKeep: 0.6, // vertical speed kept off the boards and glass
  },
  /** Spin (rad/s about the vertical) by shot type; the sign follows the shooter's hand. */
  spin: { wrist: 70, snap: 60, slap: 45, backhand: 30 } as Record<ShotType, number>,
  /** Puck motion: sideways (and 0.6x vertical) swerve of amplitude `amp` ft at `w` rad/s while airborne. */
  puckMotion: {
    clean: { amp: 0, w: 0 },
    wobble: { amp: 0.12, w: 22 },
    knuckle: { amp: 0.45, w: 11 },
    vertFrac: 0.6,
  },
  /** Equipment response on contact: restitution e and tangential friction mu. The glove pocket catches separately. */
  equipment: {
    padL: { e: 0.35, mu: 0.36 },
    padR: { e: 0.35, mu: 0.36 },
    torso: { e: 0.12, mu: 0.65 },
    head: { e: 0.32, mu: 0.40 },
    glove: { e: 0, mu: 1 },
    /** Outer rim/cuff of the glove deflects shots into a low-energy rebound instead of catching cleanly. */
    gloveRim: { e: 0.18, mu: 0.48 },
    /** Fraction of the glove box half-extents that counts as the clean catch pocket (rest is rim). */
    glovePocketFrac: 0.72,
    /** Hand stretch speed (ft/s) above which the catch pocket narrows to 0.50 (late desperate reach). */
    gloveStretchSpeed: 12,
    blocker: { e: 0.46, mu: 0.30 },
    blade: { e: 0.50, mu: 0.28 },
    paddle: { e: 0.34, mu: 0.38 },
    /** The blocker steers rebounds toward its own side, as a fraction of impact speed. */
    blockerSteer: 0.32,
    /** Separation floor (ft/s) so soft saves clear the pad face; never exceeds incoming relative speed. */
    minSeparation: 0.65,
  },
  /** Other skaters: screens, tips, deflections, the one-timer passer. */
  traffic: {
    chance: { youth: 0.08, junior: 0.25, college: 0.45, pro: 0.65 } as Record<Difficulty, number>,
    /** Split when traffic triggers: screen, tip, remainder = deflection (40%). */
    weights: { screen: 0.25, tip: 0.35 },
    bodyRadius: 0.75,
    bodyHeight: 5.6,
    bodyRestitution: 0.28,
    bladeHalfLength: 0.6,
    bladeRadius: 0.12,
    screenDist: [5, 9] as const, // ft out from the goal line
    screenGap: 0.25, // ft of clearance between the shot path and the screener's body
    tipDist: [7, 11] as const,
    tipSpeedKeep: 0.8,
    tipNoise: 0.8, // ft of spread on the tipped target
    deflectFrac: [0.35, 0.6] as const, // fraction of the way from release to goal line
    deflectSpeedKeep: 0.65,
    deflectNoise: [3, 1.5] as const, // ft of spread across and up
    /** Puck motion chances (wobble, knuckle) by difficulty; the rest are clean. */
    motionChance: {
      youth: [0, 0],
      junior: [0.06, 0],
      college: [0.15, 0.05],
      pro: [0.2, 0.1],
    } as Record<Difficulty, readonly [number, number]>,
  },
  goalie: {
    heightFt: REFERENCE_HEIGHT_FT,
    minHeightFt: 5,
    maxHeightFt: 6 + 8 / 12,
    startDepth: 3, // ft in front of the goal line
    minDepth: 0.5,
    maxDepth: 10,
    maxAbsY: 5,
    shuffleSpeed: 4.5,
    shuffleAccel: 30,
    tPushSpeed: 10,
    tPushAccel: 45,
    butterflySlideSpeed: 6,
    butterflySlideAccel: 25,
    depthSpeed: 4,
    depthAccel: 25,
    stopDecel: 35,
    postMoveSpeed: 8,
    postAnchorDepth: 0.7,
    yawRate: 7, // rad/s
    lookDownMax: 1.25, // rad of extra head pitch while looking down (old saved inputs only)
    lookDownRate: 5, // rad/s
    maxYaw: 1.55, // rad either side of square to center ice (tracks wraparounds to the post)
    dropSpeed: 7, // ft/s a body part moves into butterfly or post
    recoverSpeed: 4, // ft/s a body part moves back to the ready stance
    recoverDelay: 0.12, // s before recovery starts after a release
    gloveSpeed: 17,
    blockerSpeed: 14,
    handDeadzone: 0.08, // |aim lateral| below this: both hands track vertical height together
    gloveLatRange: [-2.6, 0.4] as const,
    blockerLatRange: [-0.4, 2.4] as const,
    handMinZ: 0.3,
    handAboveHead: 0.6,
    reactionAimThreshold: 0.08, // ft of aim movement that counts as a reaction
    cover: { reachFt: 3.6, maxZ: 0.8, maxSpeedFps: 38, commitSeconds: 0.35 },
    /** High-risk / high-reward stick poke check (old saved inputs only) to strip breakaways & loose crease pucks. */
    poke: { lungeSeconds: 0.22, cooldownSeconds: 0.55, extendFt: 2.5, reachFt: 5.4, maxZ: 1.2, fiveHoleGapFt: 0.22 },
    /** Context-sensitive G glove/blocker reaction parameters when facing a shot in flight. */
    gloveReact: {
      commitSeconds: 0.4,
      holdReadSeconds: 0.14,
      screenDelaySeconds: 0.11,
      redirectDelaySeconds: 0.11,
      minInFlightVx: 8,
      cooldownSeconds: 0.35,
      spamPenaltySeconds: 0.18,
      maxCooldownSeconds: 0.5,
    },
  },
  shooter: {
    readySeconds: 1.0,
    carryForward: 1.5, // puck ahead of the shooter's skates
    carryLateral: 0.95, // puck to the forehand side
  },
  /** Shared skater locomotion & shot-animation parameters across all live modes (5v5, Drills, 3v3 OT). */
  skating: {
    /** Skating around before the shot (keepMoving.ts), for possessions with `keepMoving`. */
    sense: { // full game: why everyone skates where they do until the shot (keepMoving.ts)
      speeds: [6, 10, 14, 18, 22], turns: [-2, -1, 0, 1, 2], // ft/s and rad/s an attacker's route is made of
      gripFts2: 38, // and nobody turns or brakes harder
      routes: 12, // how many routes are followed up at each step
      carryFts: 17, supportFts: 12, // the puck carrier attacks at about this speed, the others keep up
      spaceFt: 11, // attackers spread out
      passFts: [30, 82], squareUp: 4, // ft/s of a pass; and how much a shooter wants to come at the net as they shoot
      onsideX: 28,
      turnRadS: 7, // and turn their bodies this fast at most
      bodyFt: 2.5, // skaters stay this far apart
      pressFt: [4, 8], coverFt: [3.2, 10], // how far a defender is from the puck carrier, and from another man, near the net and far out
      jockey: [1.7, 2.6], // and they jockey for it: ft and rad/s
      keepManFt: 9, // men are switched only when someone else is closer by this much
      reactS: 0.12, readS: 0.15, // a defender sees a pass this late, and where their man is going this far ahead
      closeRate: 3.2, chaseFts: 27,
      laneFt: 2.6, clearS: 1.2, blockS: 1.3, // the shot goes past a defender, not through: who was not in its way is out of it by then
    },
    maxAccel: 39.0,           // ft/s^2 base skating acceleration
    carrierSpeedFactor: 0.96, // puck carrier top-speed multiplier
    urgentAccelMult: 1.12,    // explosive pursuit / pressure acceleration boost
    reverseAccelMult: 0.94,   // hockey-stop braking deceleration multiplier
    defReverseAccelMult: 0.85,
    steerGain: 5.0,
    urgentSteerGain: 5.8,
    reverseSteerGain: 4.8,
    defReverseSteerGain: 4.0,
    faceBlend: 6.8,           // facing turn rate blend
    prepFaceBlend: 11.0,      // faster orientation when prepping a pass or shot
    minBodySep: 2.2,          // hard skater-to-skater separation (ft)
    creaseRoomFt: 0.75,       // skaters stay this far outside the painted crease, unless they go in for a puck that is in it
    creaseLeaveRate: 8,       // ft/s a skater still inside after that is moved back out
    bodySepRate: 5,           // skaters already closer than that when a loose puck starts move apart this fast (ft/s)
    /** After the result (src/sim/playOn.ts): live play behind a loose puck, a faceoff lineup after a whistle, a celebration after a goal. */
    playOn: {
      seconds: 20, settleS: 1.5,            // how long it lasts, and how long everyone takes to coast to a stop at the end of it
      speedFts: [29.6, 33.2] as const,      // top speeds, as in overtime (scaled by otSpeedScale and the level's tempo there too)
      reactS: [0.04, 0.22] as const,        // each skater reads a loose puck this long before turning
      moodS: [0.15, 0.7] as const,          // the same after a whistle or a goal: they coast first
      assignS: 0.4,                         // a team's places are given out again this often
      turnAwayX: 58,                        // a carrier this deep turns up the boards: nobody goes to the net
      netClearFt: 9,                        // no pass along a line this close to the middle of a net
      regroupS: 2.2, regroupX: 50,          // the player's team turns back with a puck it wins further out than this, before it breaks out
      looseDrag: 0.9,                       // a loose puck bounces and rolls: it loses this share of its speed per second, so someone gets to it
      maxStepFt: 0.15,                      // nobody moves further than this in a tick
      gatherFts: 34,                        // the puck comes onto the blade no faster than this
      farGoalieOutFt: 3,                    // the far goalie turns pucks away this far in front of the goal line
      faceoffS: 3, faceoffMostS: 6,         // the puck is dropped this long after a whistle, or later if someone is still on the way
      lineupFts: 15, lineupMostFts: 27,     // skating to a faceoff: faster the further away
      watchEase: 5,                         // how fast the goalie's eyes move to the celebration or the dot, per second
      dropFt: 3.2, dropS: 0.4,              // the puck falls from this high; the draw is won this long after it leaves the hand
      leadAfterS: 6, leadAfterDrawS: 1.5, leadWaitS: 1.5, leadMostS: 12, // full game: play heads into the next shot after this long, once the attackers have the puck, and takes this long at most
      leadAheadFt: 18, leadPaceFts: 17,     // on the way attackers go this far ahead of the puck at most, and whoever has it keeps this pace
      leadPressFt: 5, leadStepUpFt: [26, 5] as const, // the nearest defender, if this close, steps up to this far from them, leaving their place by so much at most
      leadInFts: 20, leadInTurnS: 0.8,      // everyone skates into the next shot's places at about this speed, and over the last part turns to the way the play opens
      leadInMinS: 0.5, leadCarryS: 0.5,     // for this long at least; the play opens from a standstill, so they carry their speed into it for this long
      leadRoomFt: 5, leadRoomFts: 14, leadNetFt: 12,       // closer than this they move apart on that way, this fast at most
      leadCatchFts: 9.5, leadPatienceS: 4, leadPatience: 0.35, leadMostFts: 37, // whoever is this many feet off, for each second of that way, can still catch up on it (further after so many seconds of waiting), at up to this speed
      leadTurnShare: 0.16,                   // and the more they have to turn for it (ft/s), the less far off they may be
      leadCircleFts: 15,                     // whoever is there early circles at up to this speed until the others are
      leadPassFt: [10, 45] as const, leadPassFts: 62, leadPassEndS: 0.2, // on the way the puck is passed to whoever opens the play
      shotAfterS: 3,                        // full game: after a fast forward the next shot is released no sooner than this
      leaveFts: 11, leaveX: -20,
      celebrateS: 6, celebrateGlideFt: 14, celebrateX: [56, 64] as const, celebrateY: 37, // by the side boards
      scorerFts: 23, huddleFt: 3.2, huddleRush: 1.2, partyRoomFt: 12,
      beatenFts: 6,                         // the beaten team drifts
      moodRate: 2.6,                        // how fast arms go up and heads go down, per second
    },
    /** Full game: the player's team scores its goals, and takes its shootout attempts, at the far net. */
    ours: {
      afterS: 0.8, waitS: 1.5,              // the rush starts this long after the puck is in play, sooner if the player's team has it
      passX: -28, laneY: 17,                // past this the puck goes to a teammate, who shoots
      shootFt: 30, shootY: 17, slotFt: 18, settleS: 0.2, mostS: 12, shotFts: 105, // how far out and how wide a shot may be; after mostS from anywhere past center
      showS: 3, holdS: 4,                   // a button shows it from this long before it is decided, and the game moves on this long after
      soloAfterS: 2, soloFts: 25, soloShotFt: 20,
    },
    /**
     * The end of a game: places at the bench, feet from center ice, and how fast everyone goes there. The winners celebrate first,
     * for partyS: the player's team in an arc (radians apart) in front of the player, the others in a ring around their goalie at meetX.
     */
    bench: {
      firstX: 7.8, gapFt: 3.2, goalieSeat: 6, behindFt: 1.1, goalieBehindFt: 1.75, fts: 17, climbFts: 5.5,
      partyS: 14, partyFts: 24, arcFt: 8, arcRad: 0.42, ringFt: 4.5, meetX: 14, mates: 5,
    },
    otSpeedScale: 0.89,       // 3-on-3 OT continuous skating speed scale
    shotAnimSeconds: 0.42,    // duration of visible shot/pass follow-through
    otShotPrepSeconds: 0.12,  // brief readable blade load before OT shot release
  },
  /** 3-on-3 overtime balance. */
  overtime: {
    farGoalieReachFt: 1.1,    // how far to each side the far goalie stops a puck standing up
    farGoalieReactSeconds: 0.25, // after a shot leaves the stick the far goalie holds still this long (longer for slower levels)
    aimErrPerFt: 0.03,        // extra aim spread (ft) for each foot from the net: long shots are harder to place
    drawTieUpSeconds: 1.5,    // after a faceoff the centers and the losing team can't take the puck this long, so the draw is won cleanly
    ownNetClearFt: 7,         // no pass back along a line that crosses the goal line this close to the middle of the passer's own net
    settleSeconds: 4,         // after the opening faceoff the winners regroup this long before they attack
  },
  /** Scripted plays (Milestone 3): passes, defenders, rebounds, shooter skill. */
  play: {
    passSpeed: 57, // ft/s a pass slides
    defenderSpeed: 25, // ft/s a defender skates to its job spot
    blockDist: 7, // ft out from the release point where a blocking defender sets up
    blockJitter: 1.2, // ft either side of the shot line a blocker ends up
    laneRadius: 2.5, // ft from the passing line that counts as a covered lane
    coveredPassFactor: 0.15, // pass chance is multiplied by this when the lane is covered
    netFrontDist: 7, // ft out from the goal line where a net-front defender stands
    netFrontOffset: 2.2, // ft to the side of the shot line (screens without standing in it)
    reach: 3.0, // ft from a rebound shooter's body to the puck that counts as in reach
    rebounderSpeed: 26.8, // ft/s a rebound shooter skates to a loose puck
    reboundShotMph: 43,
    reboundMaxPuckMph: 40, // a loose puck faster than this can't be shot
    scrambleSeconds: 1.6, // legacy non-continuous scramble window
    continuousMaxSeconds: 8.0, // safety cap (s) after release if puck stays loose in-zone without cover/clear/goal
    reboundCooldownSeconds: 0.45, // per-attacker cooldown (s) before they can fire another loose-puck follow-up shot
    dekeSeconds: 0.3,
    fakeSeconds: 0.35,
    oneTimerWindow: 0.15, // s: a shot this soon after a pass arrives is a one-timer
    minShotSeconds: 0.6, // earliest shot time in a play
    turn: 0.05, // per tick, how far a skater's facing turns toward its heading
    movingSpeed: 3, // ft/s: slower than this, a skater faces the play instead of its heading
    screenLineDist: 1.6, // ft from the shot line that makes a skater count as a screen (xG)
    maxSkaters: 10,
    /** Shooter skill 1..5: aim noise (ft), shot speed and windup scale. */
    skill: [
      { aimNoise: 1.1, speedScale: 0.82, windupScale: 1.35 },
      { aimNoise: 0.7, speedScale: 0.9, windupScale: 1.15 },
      { aimNoise: 0.4, speedScale: 1.0, windupScale: 1.0 },
      { aimNoise: 0.25, speedScale: 1.06, windupScale: 0.9 },
      { aimNoise: 0.12, speedScale: 1.12, windupScale: 0.8 },
    ],
  },
  shots: {
    wrist: { windup: 0.42, minMph: 53, maxMph: 76, stickStrength: 0.5 },
    snap: { windup: 0.28, minMph: 62, maxMph: 86, stickStrength: 0.7 },
    slap: { windup: 0.85, minMph: 76, maxMph: 100, stickStrength: 1.0 },
    backhand: { windup: 0.38, minMph: 39, maxMph: 62, stickStrength: 0.4 },
  } as Record<ShotType, { windup: number; minMph: number; maxMph: number; stickStrength: number }>,
  difficulty: {
    youth: { speedScale: 0.52, windupScale: 1.55, target: 'center', aimNoise: 0.46, readChance: 0.05, tempoScale: 0.76 },
    junior: { speedScale: 0.76, windupScale: 1.22, target: 'uniform', aimNoise: 0.28, readChance: 0.35, tempoScale: 0.88 },
    college: { speedScale: 1.0, windupScale: 1.0, target: 'corners', aimNoise: 0.16, readChance: 0.74, tempoScale: 0.97 },
    pro: { speedScale: 1.1, windupScale: 0.82, target: 'corners', aimNoise: 0.09, readChance: 0.94, tempoScale: 1.05 },
  } as Record<Difficulty, { speedScale: number; windupScale: number; target: 'center' | 'uniform' | 'corners'; aimNoise: number; readChance: number; tempoScale: number }>,
  /** Shooter level, on top of difficulty or play skill: speed and windup multiply, aim spread (ft) adds to the aim noise. */
  level: {
    youth: { speedScale: 0.55, windupScale: 1.4, aimSpreadFt: 0.35 }, // about 10-13 years old
    junior: { speedScale: 0.85, windupScale: 1.15, aimSpreadFt: 0.1 }, // about 16-20
    pro: { speedScale: 1, windupScale: 1, aimSpreadFt: 0 },
  } as Record<Level, { speedScale: number; windupScale: number; aimSpreadFt: number }>,
  presets: {
    point: {
      release: [64, 17], mirrorY: true, jitter: [3, 4],
      approach: [-6, 0], approachJitterY: 0, approachSpeed: 14,
      types: ['slap', 'wrist', 'snap'],
    },
    slot: {
      release: [72, 0], mirrorY: false, jitter: [4, 7],
      approach: [-12, 0], approachJitterY: 8, approachSpeed: 25,
      types: ['wrist', 'snap', 'backhand'],
    },
    breakaway: {
      release: [78, 0], mirrorY: false, jitter: [3, 5],
      approach: [-38, 0], approachJitterY: 10, approachSpeed: 30.5,
      types: ['wrist', 'snap', 'backhand'],
    },
    // One-timer: `approach` is the passer's offset from the release point (y flips to the far side), speed is the pass.
    oneTimer: {
      release: [70, 14], mirrorY: true, jitter: [3, 3],
      approach: [-6, -28], approachJitterY: 4, approachSpeed: 51,
      types: ['slap', 'snap', 'wrist'],
    },
  } as Record<PresetId, {
    release: readonly [number, number]; mirrorY: boolean; jitter: readonly [number, number];
    approach: readonly [number, number]; approachJitterY: number; approachSpeed: number;
    types: readonly ShotType[];
  }>,
  /** Free play offers another difficulty after every `every` shots on net: easier at `easier` saves or fewer, harder at `harder` or more. */
  levelOffer: { every: 10, easier: 3, harder: 9 },
  /** Pick the save: how far to its side (ft from the goalie's middle) and how high (ft) a right pick may reach, and where a wrong one goes. */
  pickReach: {
    side: [0.4, 3.4] as readonly [number, number], high: [2, 4.2] as readonly [number, number], low: [0.2, 2.2] as readonly [number, number],
    wrongSide: 1.7, wrongHigh: 3.3, wrongLow: 1.3,
  },
  /** What each shot setup promises. The menu side redraws a shot's seed, up to `tries` times, until the shot fits. */
  setupFit: { slotMaxFt: 30, slotMaxDeg: 45, pointMinFt: 34, tries: 60 },
  /** How the result names a shot: closer than tightFt is "in tight", wider than sharpDeg is a sharp angle, and a scramble is within scrambleFt. */
  shotWords: { tightFt: 10, sharpDeg: 52, scrambleFt: 20 },
  timing: {
    timeoutSeconds: 3, // after release with no result: miss
    framePendingSeconds: 0.4, // after a goalie, post or crossbar touch, time allowed for it to still go in
    holdSeconds: 1.0, // after the result, before the shot is done
  },
  minMph: 20,
  maxMph: 120,
  /** Shot analysis: coverage grid, suggested position and feedback thresholds. */
  analysis: {
    gridY: 24, // coverage samples across the opening
    gridZ: 16, // and up
    /** Suggested depth (ft out from the goal line, along the line to the puck) = clamp(depthBase + depthPerFt * distance). */
    depthBase: 1.0,
    depthPerFt: 0.1,
    depthMin: 1.5,
    depthMax: 4.5,
    angleTolerance: 0.6, // ft off the puck-to-net-center line before positioning counts as off
    depthTolerance: 1.5, // ft of depth error before positioning counts as off
    lateFraction: 0.55, // first move later than this fraction of the flight time counts as late
    centerBand: 0.9, // |y| ft from the goalie's center that counts as "at the body"
    lowZ: 1.0, // ft: shots below this are low
  },
  /** Expected-goal model (this simulator's estimate, not real-world data): logistic in these terms. */
  xg: {
    base: 0.2,
    perFt: -0.075, // per ft of distance to the net center
    perDegree: -0.018, // per degree off the center line
    perMph: 0.012, // per mph above 70
    type: { wrist: 0, snap: 0.1, slap: 0.05, backhand: -0.2 } as Record<ShotType, number>,
    traffic: { none: 0, screen: 0.6, tip: 0.8, deflection: 0.5 } as Record<Traffic, number>,
    motion: { clean: 0, wobble: 0.1, knuckle: 0.35 } as Record<PuckMotion, number>,
    oneTimer: 0.5,
  },
};

export type SimConfig = typeof DEFAULT_CONFIG;
