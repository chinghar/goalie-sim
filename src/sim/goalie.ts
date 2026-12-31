import {
  AIM_UNITS_PER_FT, BLOCKER, DT, GLOVE, HEAD, NET, PART_COUNT, PART_NAMES, REFERENCE_HEIGHT_FT, RINK, STANCES_BY_HAND, TICK_HZ,
  type Catches, type SimConfig, type StanceId,
} from './config';
import { approach, clamp, datan2, dcos, dsin } from './math';
import { KEY, type InputState } from './input';
import type { Puck } from './puck';
import { makeBox, type Box } from './shapes';
import type { SimEvent } from './events';

export interface GoalieShotContext {
  /** True when a live incoming shot is flying toward the net (G triggers glove/blocker reaction, not cover). */
  inFlightShot: boolean;
  /** True when the shot is readable (past initial pre-hold / screen / deflection latency). */
  canRead: boolean;
  /** Projected puck lateral position in goalie-local coordinates (ft, + = goalie's right). */
  predLat: number;
  /** Projected puck height at the goalie's plane (ft). */
  predZ: number;
}

export interface GoalieState {
  x: number; y: number; vx: number; vy: number;
  /** Yaw offset from square to center ice (facing -x). */
  alpha: number;
  fx: number; fy: number; rx: number; ry: number;
  /** Height scale relative to the reference goalie. */
  s: number;
  catches: Catches;
  /** Side of the stick and blocker: 1 = the goalie's right (catches left), -1 = left. The glove is on the other side. */
  stickSide: 1 | -1;
  stance: StanceId;
  wasDown: boolean;
  recoverTicks: number;
  coverTicks: number;
  /** Active context-sensitive G glove/blocker snap timer and latched target. */
  gloveReactTicks: number;
  gloveTargetHand: number;
  gloveTargetLat: number;
  gloveTargetZ: number;
  /** Rising-edge latch and hand-reset cooldown ticks to prevent holding/spamming G. */
  prevCoverKey: boolean;
  gloveCooldownTicks: number;
  /** Poke-check stick lunge timer, cooldown, and rising-edge latch. */
  pokeTicks: number;
  pokeCooldownTicks: number;
  prevPokeKey: boolean;
  pushing: boolean;
  /** Extra head pitch down, radians (0 = looking at the play). */
  look: number;
  /** Per part: local center (fwd, lat, z) then half extents (fwd, lat, z). */
  local: Float64Array;
  world: Float64Array; // per part: world center xyz, end of tick
  prevWorld: Float64Array; // per part: world center xyz, start of tick
  boxes: Box[];
}

const isDown = (s: StanceId): boolean => s === 'butterfly' || s === 'postL' || s === 'postR';

export function createGoalie(cfg: SimConfig, heightFt: number, catches: Catches = 'L'): GoalieState {
  const G = cfg.goalie;
  const s = clamp(heightFt, G.minHeightFt, G.maxHeightFt) / REFERENCE_HEIGHT_FT;
  const g: GoalieState = {
    x: RINK.goalLineX - G.startDepth, y: 0, vx: 0, vy: 0, alpha: 0,
    fx: -1, fy: 0, rx: 0, ry: 1, s, catches, stickSide: catches === 'R' ? -1 : 1,
    stance: 'crouch', wasDown: false, recoverTicks: 0, coverTicks: 0,
    gloveReactTicks: 0, gloveTargetHand: -1, gloveTargetLat: 0, gloveTargetZ: 0,
    prevCoverKey: false, gloveCooldownTicks: 0,
    pokeTicks: 0, pokeCooldownTicks: 0, prevPokeKey: false,
    pushing: false, look: 0,
    local: new Float64Array(PART_COUNT * 6),
    world: new Float64Array(PART_COUNT * 3),
    prevWorld: new Float64Array(PART_COUNT * 3),
    boxes: PART_NAMES.map(() => makeBox()),
  };
  const pose = STANCES_BY_HAND[catches].crouch;
  for (let i = 0; i < PART_COUNT; i++) {
    const pp = pose[PART_NAMES[i]];
    for (let j = 0; j < 3; j++) {
      g.local[i * 6 + j] = pp.c[j] * s;
      g.local[i * 6 + 3 + j] = pp.e[j] * s;
    }
  }
  writeWorld(g);
  g.prevWorld.set(g.world);
  return g;
}

function writeWorld(g: GoalieState): void {
  for (let i = 0; i < PART_COUNT; i++) {
    const o = i * 6;
    const cf = g.local[o], cl = g.local[o + 1];
    const wx = g.x + g.fx * cf + g.rx * cl;
    const wy = g.y + g.fy * cf + g.ry * cl;
    const wz = g.local[o + 2];
    g.world[i * 3] = wx; g.world[i * 3 + 1] = wy; g.world[i * 3 + 2] = wz;
    const b = g.boxes[i];
    b.cx = wx; b.cy = wy; b.cz = wz;
    b.fx = g.fx; b.fy = g.fy; b.rx = g.rx; b.ry = g.ry;
    b.hf = g.local[o + 3]; b.hl = g.local[o + 4]; b.hz = g.local[o + 5];
  }
}

/** Put the goalie somewhere, facing (fx, fy). */
export function placeGoalie(g: GoalieState, x: number, y: number, fx: number, fy: number): void {
  g.x = x; g.y = y; g.vx = g.vy = 0;
  g.fx = fx; g.fy = fy; g.rx = fy; g.ry = -fx;
  g.alpha = datan2(-fy, -fx);
  writeWorld(g);
}

/** Where a shot in flight will pass the goalie, in goalie-local lateral and height: what the glove button reaches for. */
export function predictShot(ctx: GoalieShotContext, g: GoalieState, pk: Puck, gravity: number): void {
  const dtPlane = Math.max(0, Math.min(0.7, (g.x - pk.x) / pk.vx));
  const predX = pk.x + pk.vx * dtPlane;
  const predY = pk.y + pk.vy * dtPlane;
  ctx.predLat = (predX - g.x) * g.rx + (predY - g.y) * g.ry;
  ctx.predZ = Math.max(0.1, pk.z + pk.vz * dtPlane - 0.5 * gravity * dtPlane * dtPlane);
}

/** Advance the goalie one tick from input. While `track` is set, the goalie squares up to the puck at puckX/Y. */
export function updateGoalie(
  g: GoalieState,
  input: InputState,
  track: boolean,
  puckX: number,
  puckY: number,
  cfg: SimConfig,
  events: SimEvent[],
  tick: number,
  shotCtx?: GoalieShotContext | null,
): void {
  const G = cfg.goalie;
  const s = g.s;
  const k = input.keys;
  const stance: StanceId =
    k & KEY.POST_L ? 'postL' : k & KEY.POST_R ? 'postR' : k & KEY.BUTTERFLY ? 'butterfly' : k & KEY.STAND ? 'standing' : 'crouch';
  const down = isDown(stance);
  if (g.wasDown && !down) g.recoverTicks = Math.round(G.recoverDelay * TICK_HZ);
  if (down && !g.wasDown) events.push({ tick, kind: 'skate', strength: 0.6 });
  g.wasDown = down;
  g.stance = stance;
  const recovering = g.recoverTicks > 0;
  if (recovering) g.recoverTicks--;
  // Context-sensitive G (KEY.COVER): rising-edge only with realistic hand-reset cooldown & spam lockout.
  // During a readable incoming shot it snaps the glove/blocker; on a loose rebound it covers/smothers the puck.
  if (g.gloveCooldownTicks > 0) g.gloveCooldownTicks--;
  const inFlight = !!shotCtx?.inFlightShot;
  const coverDown = (k & KEY.COVER) !== 0;
  const coverPressed = coverDown && !g.prevCoverKey;
  g.prevCoverKey = coverDown;
  if (coverPressed) {
    const cdTicks = Math.round(G.gloveReact.cooldownSeconds * TICK_HZ);
    const spamAdd = Math.round(G.gloveReact.spamPenaltySeconds * TICK_HZ);
    const maxCd = Math.round(G.gloveReact.maxCooldownSeconds * TICK_HZ);
    if (g.gloveCooldownTicks > 0) {
      // Spamming G during hand reset extends the lockout rather than giving a free reaction.
      g.gloveCooldownTicks = Math.min(maxCd, g.gloveCooldownTicks + spamAdd);
    } else if (inFlight) {
      if (shotCtx!.canRead) {
        const commitTicks = Math.round(G.gloveReact.commitSeconds * TICK_HZ);
        g.gloveReactTicks = commitTicks;
        g.gloveTargetHand = shotCtx!.predLat * g.stickSide <= 0 ? GLOVE : BLOCKER;
        g.gloveTargetLat = shotCtx!.predLat;
        g.gloveTargetZ = shotCtx!.predZ;
        g.gloveCooldownTicks = cdTicks;
      } else {
        // Early bite before the shot is readable puts hands on reset cooldown.
        g.gloveCooldownTicks = cdTicks;
      }
    } else if (g.coverTicks === 0) {
      g.coverTicks = Math.round(G.cover.commitSeconds * TICK_HZ);
      g.gloveCooldownTicks = cdTicks;
    }
  }
  if (g.gloveReactTicks > 0) {
    g.gloveReactTicks--;
    if (inFlight && shotCtx!.canRead) {
      g.gloveTargetHand = shotCtx!.predLat * g.stickSide <= 0 ? GLOVE : BLOCKER;
      g.gloveTargetLat = shotCtx!.predLat;
      g.gloveTargetZ = shotCtx!.predZ;
    }
  } else {
    g.gloveTargetHand = -1;
  }
  const covering = g.coverTicks > 0 && !inFlight;
  if (g.coverTicks > 0) g.coverTicks--;

  // Rising-edge Poke Check (KEY.POKE): extends stick blade/paddle forward while briefly opening five-hole.
  if (g.pokeCooldownTicks > 0) g.pokeCooldownTicks--;
  const pokeDown = (k & KEY.POKE) !== 0;
  const pokePressed = pokeDown && !g.prevPokeKey;
  g.prevPokeKey = pokeDown;
  if (pokePressed && g.pokeCooldownTicks === 0) {
    const lungeTicks = Math.round(G.poke.lungeSeconds * TICK_HZ);
    g.pokeTicks = lungeTicks;
    g.pokeCooldownTicks = lungeTicks + Math.round(G.poke.cooldownSeconds * TICK_HZ);
    events.push({ tick, kind: 'skate', strength: 0.7 });
  }
  const pokeFrac = g.pokeTicks > 0 ? dsin((g.pokeTicks / Math.max(1, Math.round(G.poke.lungeSeconds * TICK_HZ))) * 3.14159265) : 0;
  if (g.pokeTicks > 0) g.pokeTicks--;

  // Movement
  let alphaTarget = g.alpha;
  if (stance === 'postL' || stance === 'postR') {
    const postPad = STANCES_BY_HAND[g.catches].postL.padL;
    const reach = (-postPad.c[1] + postPad.e[1]) * s;
    const ax = RINK.goalLineX - G.postAnchorDepth * s;
    const ay = (stance === 'postL' ? -1 : 1) * (NET.halfWidth - reach);
    const dx = ax - g.x, dy = ay - g.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    const stepLen = G.postMoveSpeed * DT;
    if (d <= stepLen) { g.x = ax; g.y = ay; } else { g.x += (dx / d) * stepLen; g.y += (dy / d) * stepLen; }
    g.vx = 0; g.vy = 0;
    if (track) {
      const pdx = puckX - g.x, pdy = puckY - g.y;
      const sameSide = (stance === 'postL' && pdy < 0) || (stance === 'postR' && pdy > 0);
      alphaTarget = sameSide && pdx * pdx + pdy * pdy > 0.25
        ? clamp(datan2(-pdy, -pdx), -G.maxYaw, G.maxYaw)
        : 0;
    }
  } else {
    let latIn = (k & KEY.RIGHT ? 1 : 0) - (k & KEY.LEFT ? 1 : 0);
    let fwdIn = (k & KEY.OUT ? 1 : 0) - (k & KEY.IN ? 1 : 0);
    if (recovering) { latIn = 0; fwdIn = 0; }
    const tpush = (k & KEY.TPUSH) !== 0 && latIn !== 0 && stance !== 'butterfly';
    const latMax = (stance === 'butterfly' ? G.butterflySlideSpeed : tpush ? G.tPushSpeed : G.shuffleSpeed) * (covering ? 0.45 : 1);
    const latAcc = stance === 'butterfly' ? G.butterflySlideAccel : tpush ? G.tPushAccel : G.shuffleAccel;
    // Butterfly slides glide with lower pad-on-ice friction; skate edges bite crisply when stopping upright.
    const latDecel = stance === 'butterfly' ? G.stopDecel * 0.46 : G.stopDecel * 1.12;
    let vf = g.vx * g.fx + g.vy * g.fy;
    let vl = g.vx * g.rx + g.vy * g.ry;
    const hardEdgeStop = !down && latIn !== 0 && vl * latIn < -5.5;
    if (hardEdgeStop && tick % 18 === 0) events.push({ tick, kind: 'skate', strength: 0.55 });
    vl = approach(vl, latIn * latMax, (latIn !== 0 ? latAcc : latDecel) * DT);
    vf = approach(vf, fwdIn * G.depthSpeed, (fwdIn !== 0 ? G.depthAccel : G.stopDecel) * DT);
    g.vx = vf * g.fx + vl * g.rx;
    g.vy = vf * g.fy + vl * g.ry;
    const pushing = latIn !== 0 || fwdIn !== 0;
    if (pushing && !g.pushing) events.push({ tick, kind: 'skate', strength: tpush ? 1 : 0.5 });
    g.pushing = pushing;
    g.x += g.vx * DT;
    g.y += g.vy * DT;
    const minX = RINK.goalLineX - G.maxDepth, maxX = RINK.goalLineX - G.minDepth;
    if (g.x < minX) { g.x = minX; g.vx = 0; } else if (g.x > maxX) { g.x = maxX; g.vx = 0; }
    if (g.y < -G.maxAbsY) { g.y = -G.maxAbsY; g.vy = 0; } else if (g.y > G.maxAbsY) { g.y = G.maxAbsY; g.vy = 0; }
    const dx = puckX - g.x, dy = puckY - g.y;
    if (track && dx * dx + dy * dy > 0.25) alphaTarget = clamp(datan2(-dy, -dx), -G.maxYaw, G.maxYaw);
  }
  g.alpha = approach(g.alpha, alphaTarget, G.yawRate * DT);
  g.look = approach(g.look, k & KEY.LOOK_DOWN ? G.lookDownMax : 0, G.lookDownRate * DT);
  const ca = dcos(g.alpha), sa = dsin(g.alpha);
  g.fx = -ca; g.fy = -sa; g.rx = -sa; g.ry = ca;

  // Body parts move toward the stance pose at limited speed (with subtle lateral weight transfer on crease pushes).
  const pose = STANCES_BY_HAND[g.catches][stance];
  const bodyStep = (down ? G.dropSpeed : G.recoverSpeed) * DT;
  const latVel = g.vx * g.rx + g.vy * g.ry;
  const weightShift = clamp(latVel * 0.011, -0.14, 0.14) * s;
  for (let i = 0; i < PART_COUNT; i++) {
    if (i === GLOVE || i === BLOCKER || recovering) continue;
    const pp = pose[PART_NAMES[i]];
    const o = i * 6;
    const shiftLat = (i === 2 || i === HEAD) ? weightShift : 0; // torso & head lean subtly into lateral push
    for (let j = 0; j < 3; j++) {
      const targetC = pp.c[j] * s + (j === 1 ? shiftLat : 0);
      g.local[o + j] = approach(g.local[o + j], targetC, bodyStep);
      g.local[o + 3 + j] = approach(g.local[o + 3 + j], pp.e[j] * s, bodyStep);
    }
  }

  // Hands: manual aim (aimLat/aimH) when provided; otherwise context-sensitive G glove/blocker reaction.
  const manualAim = input.aimLat !== 0 || input.aimH !== 0;
  const reactActive = !manualAim && g.gloveReactTicks > 0 && g.gloveTargetHand >= 0;
  const aimLat = manualAim ? input.aimLat / AIM_UNITS_PER_FT : reactActive ? g.gloveTargetLat : 0;
  const aimH = manualAim ? input.aimH / AIM_UNITS_PER_FT : reactActive ? g.gloveTargetZ : 0;
  const maxZ = (pose.head.c[2] + G.handAboveHead) * s;
  const clampedH = clamp(aimH, G.handMinZ * s, maxZ);
  const aiming = manualAim || reactActive;
  const stick = g.stickSide, toStick = aimLat * stick; // + = toward the stick side
  const active = manualAim
    ? (toStick < -G.handDeadzone ? GLOVE : toStick > G.handDeadzone ? BLOCKER : -1)
    : reactActive ? g.gloveTargetHand : -1;
  for (let hand = GLOVE; hand <= BLOCKER; hand++) {
    const rest = hand === GLOVE ? pose.glove : pose.blocker;
    const range = hand === GLOVE ? G.gloveLatRange : G.blockerLatRange;
    const stepLen = (hand === GLOVE ? G.gloveSpeed : G.blockerSpeed) * DT;
    const o = hand * 6;
    const restZ = rest.c[2] * s;
    const tl = hand === active ? clamp(toStick, range[0] * s, range[1] * s) * stick : rest.c[1] * s;
    const coopZ = clamp(restZ + (clampedH - restZ) * 0.6, G.handMinZ * s, maxZ);
    const tz = covering ? G.handMinZ * s : !aiming ? restZ : hand === active || active < 0 ? clampedH : coopZ;
    g.local[o] = approach(g.local[o], rest.c[0] * s, stepLen);
    g.local[o + 1] = approach(g.local[o + 1], tl, stepLen);
    g.local[o + 2] = approach(g.local[o + 2], tz, stepLen);
    for (let j = 0; j < 3; j++) g.local[o + 3 + j] = approach(g.local[o + 3 + j], rest.e[j] * s, stepLen);
  }
  // Apply poke-check stick extension & slight five-hole risk during lunge.
  if (pokeFrac > 0.01) {
    const ext = pokeFrac * G.poke.extendFt * s;
    const gap = pokeFrac * G.poke.fiveHoleGapFt * s;
    g.local[6 * 6] = pose.blade.c[0] * s + ext;
    g.local[7 * 6] = pose.paddle.c[0] * s + ext * 0.78;
    g.local[1] -= gap; // padL shifts slightly outward
    g.local[7] += gap; // padR shifts slightly outward
  }

  g.prevWorld.set(g.world);
  writeWorld(g);
}

/** Eye position (world), written to out[0..2]: at the head center, slightly raised. */
export function goalieEye(g: GoalieState, out: Float64Array | number[], o = 0): void {
  const h = HEAD * 3;
  out[o] = g.world[h];
  out[o + 1] = g.world[h + 1];
  out[o + 2] = g.world[h + 2] + 0.05 * g.s;
}
