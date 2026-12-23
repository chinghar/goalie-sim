import {
  DEFAULT_CONFIG, DT, GLOVE, BLOCKER, MPH_TO_FPS, NET, PART_COUNT, PART_NAMES, PUCK, RINK, TICK_HZ,
  type PartName, type PuckMotion, type ShotType, type SimConfig, type Traffic,
} from './config';
import type { SimEvent } from './events';
import { createGoalie, updateGoalie, type GoalieState } from './goalie';
import { KEY, type InputState } from './input';
import { boardBounce, integratePuck, launchPuck, makePuck, PUCK_REST_Z, type Puck } from './puck';
import { createRng } from './rng';
import type { Scenario } from './scenario';
import { boxNormal, capsuleNormal, makeCapsule, sweep, type Box, type Capsule } from './shapes';
import { redirectVelocity, resolveShot, type ResolvedShot } from './shot';

export type Outcome = 'save' | 'goal' | 'post' | 'crossbar' | 'miss';
export type Phase = 'ready' | 'approach' | 'windup' | 'flight' | 'resolved' | 'done';

export interface ShotResult {
  outcome: Outcome;
  shotType: ShotType;
  handedness: 'L' | 'R';
  speedMph: number;
  /** Where the shot went on the goal-line plane (y across, z up): where a goal crossed, else where it was headed. Null if it never got there. */
  netY: number | null;
  netZ: number | null;
  /** Ticks from release to the goalie's first input change, or null if none. */
  reactionTicks: number | null;
  releaseTick: number;
  resolvedTick: number;
  contactPart: PartName | null;
  traffic: Traffic;
  puckMotion: PuckMotion;
  oneTimer: boolean;
  distanceFt: number;
  angleDeg: number;
  /** This simulator's expected-goal estimate. */
  xg: number;
  /** The goalie stopped it without catching it; speed (mph) it came off the equipment. */
  rebound: boolean;
  /** The goalie smothered/covered a loose puck to stop play. */
  covered?: boolean;
  reboundMph: number;
  /** A tip or deflection changed the puck's direction. */
  redirected: boolean;
  /** Flight time from release to the goal line with no goalie, seconds, or null. */
  flightSeconds: number | null;
  /** Shots taken off rebounds in a scramble. */
  reboundShots: number;
}

export interface SimOptions {
  config?: SimConfig;
  /** Tests only: no goalie on the ice. */
  noGoalie?: boolean;
}

export interface Sim {
  cfg: SimConfig;
  scenario: Scenario;
  seed: number;
  tick: number;
  shot: ResolvedShot;
  goalie: GoalieState;
  hasGoalie: boolean;
  puck: Puck;
  phase: Phase;
  outcome: Outcome | null;
  /** First thing the puck touched among goalie and frame: decides save vs post/crossbar if no goal follows. */
  firstContact: 'save' | 'post' | 'crossbar' | null;
  pendingTick: number;
  resolvedTick: number;
  contactPart: number; // index into PART_NAMES, -1 if none
  caught: boolean;
  covered: boolean;
  reboundSpeed: number; // ft/s off the goalie after the first touch
  redirected: boolean;
  input: InputState;
  releaseInput: InputState;
  /** Input at the first reaction (the goalie's first move after release). */
  reactionInput: InputState;
  reactionTick: number;
  /** Fractional tick at which the puck center first crossed the goal line, or -1; and where. */
  lineCrossTick: number;
  crossY: number;
  crossZ: number;
  events: SimEvent[];
  frame: Capsule[]; // left post, right post, crossbar
  bodies: Capsule[]; // other skaters
  blade: Capsule | null;
  /** Goalie at the release tick: position, yaw and part boxes (for coverage and positioning analysis). */
  atRelease: { x: number; y: number; alpha: number; boxes: Box[] } | null;
  /** Scripted play: each skater's x, y, face cos, face sin this tick (null without a play). */
  playPos: Float64Array | null;
  /** Scripted play: each skater's release velocity (vx, vy) for post-release glide. */
  playVel: Float64Array | null;
  /** Rebound shooters (skater indices) and whether each has shot. */
  rebounders: number[];
  reboundShot: Uint8Array;
  /** Shots taken off rebounds. */
  reboundShots: number;
}

export function createSim(scenario: Scenario, seed: number, opts: SimOptions = {}): Sim {
  const cfg = opts.config ?? DEFAULT_CONFIG;
  const rng = createRng(seed);
  const shot = resolveShot(cfg, scenario, rng);
  const gx = RINK.goalLineX, hw = NET.halfWidth, pr = NET.postRadius, top = NET.height + pr;
  const T = cfg.traffic;
  const body = (x: number, y: number) => makeCapsule(x, y, T.bodyRadius, x, y, T.bodyHeight - T.bodyRadius, T.bodyRadius);
  const bodies = shot.skaters.filter((k) => k.role !== 'passer').map((k) => body(k.x, k.y));
  const cp = shot.play;
  const rebounders: number[] = [];
  let playVel: Float64Array | null = null;
  if (cp) {
    // Skaters' collision bodies stay fixed at the release; post-release glide is visual follow-through.
    const o = cp.releaseTick * cp.n * 4;
    const t0 = cp.releaseTick > 72 ? cp.releaseTick - 72 : 0;
    const o0 = t0 * cp.n * 4;
    const vDt = Math.max(1, cp.releaseTick - t0) * DT;
    playVel = new Float64Array(cp.n * 2);
    for (let i = 0; i < cp.n; i++) {
      let vx = (cp.track[o + i * 4]! - cp.track[o0 + i * 4]!) / vDt;
      let vy = (cp.track[o + i * 4 + 1]! - cp.track[o0 + i * 4 + 1]!) / vDt;
      const sp = Math.sqrt(vx * vx + vy * vy);
      if (sp > 12) { vx *= 12 / sp; vy *= 12 / sp; }
      else if (sp < 1.5 && i !== cp.shooter && !cp.rebound[i]) {
        const sx = cp.track[o + i * 4]!, sy = cp.track[o + i * 4 + 1]!;
        if (sx < gx - 7) {
          const dx = gx - 6 - sx, dy = -sy * 0.35;
          const d = Math.sqrt(dx * dx + dy * dy) || 1;
          const drift = cp.teams[i] === 'att' ? 2.8 : 2.0;
          vx = (dx / d) * drift; vy = (dy / d) * drift;
        }
      }
      playVel[i * 2] = vx; playVel[i * 2 + 1] = vy;
      if (cp.rebound[i]) rebounders.push(i);
      else if (i !== cp.shooter) bodies.push(body(cp.track[o + i * 4]!, cp.track[o + i * 4 + 1]!));
    }
  }
  const b = shot.blade;
  const hl = T.bladeHalfLength;
  return {
    cfg, scenario, seed: seed >>> 0, tick: 0, shot,
    goalie: createGoalie(cfg, scenario.goalieHeightFt),
    hasGoalie: !opts.noGoalie,
    puck: makePuck(shot.start.x, shot.start.y),
    phase: 'ready', outcome: null, firstContact: null, pendingTick: -1, resolvedTick: -1, contactPart: -1,
    caught: false, covered: false, reboundSpeed: 0, redirected: false,
    input: { keys: 0, aimLat: 0, aimH: 0 },
    releaseInput: { keys: 0, aimLat: 0, aimH: 0 },
    reactionInput: { keys: 0, aimLat: 0, aimH: 0 },
    reactionTick: -1, lineCrossTick: -1, crossY: 0, crossZ: 0, events: [],
    frame: [
      makeCapsule(gx, -hw - pr, 0, gx, -hw - pr, top, pr),
      makeCapsule(gx, hw + pr, 0, gx, hw + pr, top, pr),
      makeCapsule(gx, -hw - pr, top, gx, hw + pr, top, pr),
    ],
    bodies,
    blade: b ? makeCapsule(b.x - b.ux * hl, b.y - b.uy * hl, b.z, b.x + b.ux * hl, b.y + b.uy * hl, b.z, T.bladeRadius) : null,
    atRelease: null,
    playPos: cp ? cp.track.slice(0, cp.n * 4) : null,
    playVel,
    rebounders,
    reboundShot: new Uint8Array(rebounders.length),
    reboundShots: 0,
  };
}

function resolve(sim: Sim, outcome: Outcome, tick: number): void {
  if (sim.outcome) return;
  sim.outcome = outcome;
  sim.resolvedTick = tick;
  sim.phase = 'resolved';
  if (outcome !== 'goal') sim.events.push({ tick, kind: 'whistle', strength: sim.caught ? 0.85 : 0.6 });
}

const nrm = new Float64Array(3);
const vel = new Float64Array(3);

/** Puck position before release: carried by the shooter, or passed across for a one-timer. */
function carry(sim: Sim, t: number): void {
  const shot = sim.shot, pk = sim.puck;
  let f: number;
  if (shot.oneTimer) {
    const passStart = shot.releaseTick - shot.passTicks;
    f = t <= passStart ? 0 : (t - passStart) / shot.passTicks;
  } else if (sim.scenario.preset === 'breakaway') {
    // Shootout / breakaway: skate continuously right through windup and release in stride.
    f = t < shot.readyTicks ? 0 : (t - shot.readyTicks) / Math.max(1, shot.releaseTick - shot.readyTicks);
  } else {
    f = t < shot.readyTicks ? 0 : (t - shot.readyTicks) / Math.max(1, shot.approachTicks);
  }
  if (f > 1) f = 1;
  pk.x = shot.start.x + (shot.release.x - shot.start.x) * f;
  pk.y = shot.start.y + (shot.release.y - shot.start.y) * f;
  pk.z = PUCK_REST_Z;
}

/** Scripted play before the release: puck and skaters from the compiled tracks. */
function playTick(sim: Sim, t: number): void {
  const cp = sim.shot.play!, pk = sim.puck, pos = sim.playPos!;
  const tt = t < cp.releaseTick ? t : cp.releaseTick;
  pk.x = cp.puck[tt * 2]!; pk.y = cp.puck[tt * 2 + 1]!; pk.z = PUCK_REST_Z;
  const o = tt * cp.n * 4;
  for (let k = 0; k < cp.n * 4; k++) pos[k] = cp.track[o + k]!;
  for (const p of cp.passes) if (p.tick === t) sim.events.push({ tick: t, kind: 'stick', strength: 0.35 });
}

/** Post-release glide for non-shooter, non-rebounder skaters in a scripted play. */
function playGlide(sim: Sim, t: number): void {
  const cp = sim.shot.play!, pos = sim.playPos!, pvel = sim.playVel!;
  const glideS = 0.8;
  const dt = (t - cp.releaseTick) * DT;
  if (dt <= 0 || dt > glideS) return;
  const scale = (1 - dt / glideS) * DT;
  const maxX = RINK.halfLength - 2, maxY = RINK.halfWidth - 2;
  for (let i = 0; i < cp.n; i++) {
    if (i === cp.shooter || cp.rebound[i]) continue;
    const vx = pvel[i * 2]!, vy = pvel[i * 2 + 1]!;
    if (vx === 0 && vy === 0) continue;
    const o = i * 4;
    const nx = pos[o]! + vx * scale, ny = pos[o + 1]! + vy * scale;
    if (nx < -maxX || nx > maxX || ny < -maxY || ny > maxY) continue;
    if (nx > RINK.goalLineX - 5 && nx < RINK.goalLineX + 1 && ny > -4.5 && ny < 4.5) continue;
    pos[o] = nx; pos[o + 1] = ny;
  }
}

/** After a save that is not a catch, rebound shooters skate to the loose puck and shoot it at the open side. */
function scramble(sim: Sim, t: number): void {
  if (sim.contactPart < 0 || sim.caught || sim.outcome) return;
  const cfg = sim.cfg, P = cfg.play, pk = sim.puck, pos = sim.playPos!;
  const speed = Math.sqrt(pk.vx * pk.vx + pk.vy * pk.vy + pk.vz * pk.vz);
  for (let r = 0; r < sim.rebounders.length; r++) {
    if (sim.reboundShot[r]) continue;
    const o = sim.rebounders[r]! * 4;
    const dx = pk.x - pos[o]!, dy = pk.y - pos[o + 1]!;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d > 1e-6) {
      const stepLen = Math.min(d, P.rebounderSpeed * DT);
      pos[o] += (dx / d) * stepLen; pos[o + 1] += (dy / d) * stepLen;
      pos[o + 2] = dx / d; pos[o + 3] = dy / d;
    }
    if (d < P.reach && pk.z < 0.6 && speed < P.reboundMaxPuckMph * MPH_TO_FPS && pk.x < RINK.goalLineX - 0.5) {
      // Shoot low at the side the goalie is not on.
      const ty = sim.goalie.y > 0 ? -(NET.halfWidth - 0.5) : NET.halfWidth - 0.5;
      redirectVelocity(cfg, pk.x, pk.y, PUCK_REST_Z, P.reboundShotMph * MPH_TO_FPS, ty, 0.35, vel);
      pk.z = PUCK_REST_Z;
      launchPuck(pk, vel[0]!, vel[1]!, vel[2]!);
      sim.reboundShot[r] = 1;
      sim.reboundShots++;
      sim.pendingTick = t; // the scramble window restarts with the new shot
      sim.events.push({ tick: t, kind: 'stick', strength: 0.6 });
      return;
    }
  }
}

/** Try to smother/cover a loose puck near the goalie to stop play and prevent rebounds. */
function tryCover(sim: Sim, t: number): void {
  if (!sim.hasGoalie || sim.caught || sim.outcome) return;
  const g = sim.goalie, pk = sim.puck, C = sim.cfg.goalie.cover;
  if ((sim.input.keys & KEY.COVER) === 0 && g.coverTicks <= 0) return;
  if (sim.contactPart < 0 && !pk.onIce) return;
  if (pk.x >= RINK.goalLineX || pk.z > C.maxZ) return;
  const sp2 = pk.vx * pk.vx + pk.vy * pk.vy + pk.vz * pk.vz;
  if (sp2 > C.maxSpeedFps * C.maxSpeedFps) return;
  const r2 = C.reachFt * C.reachFt;
  const gx = pk.x - g.x, gy = pk.y - g.y;
  const lx = pk.x - g.world[GLOVE * 3]!, ly = pk.y - g.world[GLOVE * 3 + 1]!;
  if (gx * gx + gy * gy > r2 && lx * lx + ly * ly > r2) return;
  sim.caught = true;
  sim.covered = true;
  pk.vx = 0; pk.vy = 0; pk.vz = 0;
  if (!sim.firstContact) { sim.firstContact = 'save'; sim.contactPart = GLOVE; }
  resolve(sim, 'save', t);
  sim.events.push({ tick: t, kind: 'puck', strength: 0.5 });
}

/** Advance exactly one tick (1/240 s) with the given input. */
export function step(sim: Sim, input: InputState): void {
  if (sim.phase === 'done') return;
  const t = sim.tick;
  const { cfg, shot, puck: pk } = sim;
  sim.input.keys = input.keys; sim.input.aimLat = input.aimLat; sim.input.aimH = input.aimH;

  if (sim.hasGoalie) updateGoalie(sim.goalie, sim.input, t < shot.releaseTick, pk.x, pk.y, cfg, sim.events, t);

  // Reaction: first input change after release.
  if (t === shot.releaseTick) {
    sim.releaseInput.keys = input.keys; sim.releaseInput.aimLat = input.aimLat; sim.releaseInput.aimH = input.aimH;
  } else if (t > shot.releaseTick && sim.reactionTick < 0) {
    const thr = cfg.goalie.reactionAimThreshold * 256;
    const ri = sim.releaseInput;
    if (input.keys !== ri.keys || Math.abs(input.aimLat - ri.aimLat) + Math.abs(input.aimH - ri.aimH) > thr) {
      sim.reactionTick = t;
      sim.reactionInput.keys = input.keys; sim.reactionInput.aimLat = input.aimLat; sim.reactionInput.aimH = input.aimH;
    }
  }

  const approachEnd = shot.readyTicks + shot.approachTicks;
  if (t < shot.releaseTick) {
    if (t < shot.readyTicks) sim.phase = 'ready';
    else if (t < approachEnd) {
      sim.phase = 'approach';
      if (t === shot.readyTicks && !shot.oneTimer) sim.events.push({ tick: t, kind: 'skate', strength: 0.4 });
    } else sim.phase = 'windup';
    // Periodic skate-blade scrapes while skaters move and pass before the shot.
    if (t >= shot.readyTicks && t > 0 && t % 96 === 0 && (shot.play || !shot.oneTimer)) {
      sim.events.push({ tick: t, kind: 'skate', strength: 0.28 });
    }
    if (shot.oneTimer && t === shot.releaseTick - shot.passTicks) sim.events.push({ tick: t, kind: 'stick', strength: 0.35 });
    if (shot.play) playTick(sim, t);
    else carry(sim, t);
    sim.tick++;
    return;
  }
  if (t === shot.releaseTick) {
    if (shot.play) playTick(sim, t);
    pk.x = shot.release.x; pk.y = shot.release.y; pk.z = PUCK_REST_Z;
    launchPuck(pk, shot.launch.vx, shot.launch.vy, shot.launch.vz, shot.spin, shot.wob.amp, shot.wob.w, shot.wob.p, cfg.puckMotion.vertFrac);
    sim.phase = 'flight';
    sim.events.push({ tick: t, kind: 'stick', strength: cfg.shots[shot.type].stickStrength });
    const g = sim.goalie;
    sim.atRelease = { x: g.x, y: g.y, alpha: g.alpha, boxes: g.boxes.map((b) => ({ ...b })) };
  }

  if (!sim.caught) {
    flightTick(sim, t);
    tryCover(sim, t);
    if (shot.play && t > shot.releaseTick) playGlide(sim, t);
    if (sim.rebounders.length && !sim.caught) scramble(sim, t);
  } else {
    if (shot.play && t > shot.releaseTick) playGlide(sim, t);
    // Caught: the puck rides in the glove.
    const g = sim.goalie;
    pk.x = g.world[GLOVE * 3]; pk.y = g.world[GLOVE * 3 + 1]; pk.z = g.world[GLOVE * 3 + 2];
  }
  if (sim.outcome === 'goal') {
    const back = RINK.goalLineX + NET.depth - PUCK.radius;
    if (pk.x > back) { pk.x = back; pk.vx = 0; pk.vy = 0; }
  }

  if (sim.phase === 'flight') {
    const rel = t - shot.releaseTick;
    const sp2 = pk.vx * pk.vx + pk.vy * pk.vy + pk.vz * pk.vz;
    const stop = cfg.physics.stopSpeed;
    // With rebound shooters, a save stays open for the scramble.
    const scrambling = sim.rebounders.length > 0 && sim.firstContact === 'save' && !sim.caught;
    const pending = (scrambling ? cfg.play.scrambleSeconds : cfg.timing.framePendingSeconds) * TICK_HZ;
    if (sim.firstContact && t - sim.pendingTick > pending) resolve(sim, sim.firstContact, t);
    else if (!scrambling && ((pk.onIce && sp2 < stop * stop) || rel > cfg.timing.timeoutSeconds * TICK_HZ)) resolve(sim, sim.firstContact ?? 'miss', t);
  }
  if (sim.phase === 'resolved' && t - sim.resolvedTick >= cfg.timing.holdSeconds * TICK_HZ) sim.phase = 'done';
  sim.tick++;
}

function firstTouch(sim: Sim, kind: 'save' | 'post' | 'crossbar', t: number): void {
  if (sim.firstContact) return;
  sim.firstContact = kind;
  sim.pendingTick = t;
}

/**
 * Move the puck one tick and handle the earliest contact along its path. Runs after the result too
 * (the puck keeps bouncing for the replay); resolve() ignores outcomes once one is set.
 */
function flightTick(sim: Sim, t: number): void {
  const pk = sim.puck;
  const cfg = sim.cfg;
  const R = PUCK.radius;
  const x0 = pk.x, y0 = pk.y, z0 = pk.z;
  const wasOnIce = pk.onIce;
  const landed = integratePuck(pk, cfg.physics, cfg.puckMotion.vertFrac);
  if (landed && !wasOnIce) sim.events.push({ tick: t, kind: 'puck', strength: 0.15 });
  const board = boardBounce(pk, cfg.physics);
  if (board > 5) sim.events.push({ tick: t, kind: 'board', strength: Math.min(1, board / 80) });
  const x1 = pk.x, y1 = pk.y, z1 = pk.z;
  const gx = RINK.goalLineX;

  if (sim.lineCrossTick < 0 && x0 < gx && x1 >= gx) {
    const f = (gx - x0) / (x1 - x0);
    sim.lineCrossTick = t + f;
    sim.crossY = y0 + (y1 - y0) * f;
    sim.crossZ = z0 + (z1 - z0) * f;
  }

  // Earliest event along this tick's path.
  let bestT = 2;
  let bestKind = 0; // 1 goalie, 2 frame, 3 goal, 4 miss, 5 skater body, 6 blade
  let bestIdx = -1;
  if (sim.hasGoalie) {
    const g = sim.goalie;
    for (let i = 0; i < PART_COUNT; i++) {
      // Relative motion: puck start expressed against the part's end-of-tick position.
      const ox = g.world[i * 3] - g.prevWorld[i * 3];
      const oy = g.world[i * 3 + 1] - g.prevWorld[i * 3 + 1];
      const oz = g.world[i * 3 + 2] - g.prevWorld[i * 3 + 2];
      const tt = sweep(g.boxes[i], x0 + ox, y0 + oy, z0 + oz, x1, y1, z1, R);
      if (tt < 0 || tt >= bestT) continue;
      if (tt === 0) {
        // Already touching: ignore if the puck is moving away (leaving after a rebound).
        boxNormal(g.boxes[i], x0 + ox, y0 + oy, z0 + oz, nrm);
        const rvx = pk.vx - ox / DT, rvy = pk.vy - oy / DT, rvz = pk.vz - oz / DT;
        if (rvx * nrm[0] + rvy * nrm[1] + rvz * nrm[2] >= 0) continue;
      }
      bestT = tt; bestKind = 1; bestIdx = i;
    }
  }
  for (let i = 0; i < 3; i++) {
    const tt = sweep(sim.frame[i], x0, y0, z0, x1, y1, z1, R);
    if (tt >= 0 && tt < bestT) { bestT = tt; bestKind = 2; bestIdx = i; }
  }
  for (let i = 0; i < sim.bodies.length; i++) {
    const tt = sweep(sim.bodies[i], x0, y0, z0, x1, y1, z1, R);
    if (tt >= 0 && tt < bestT) { bestT = tt; bestKind = 5; bestIdx = i; }
  }
  if (sim.blade && !sim.redirected) {
    const tt = sweep(sim.blade, x0, y0, z0, x1, y1, z1, R);
    if (tt >= 0 && tt < bestT) { bestT = tt; bestKind = 6; }
  }
  const goalX = gx + RINK.goalLineHalfWidth + R;
  if (x0 < goalX && x1 >= goalX) {
    const tt = (goalX - x0) / (x1 - x0);
    const yy = y0 + (y1 - y0) * tt, zz = z0 + (z1 - z0) * tt;
    if (yy > -NET.halfWidth && yy < NET.halfWidth && zz < NET.height && tt < bestT) { bestT = tt; bestKind = 3; }
  }
  const missX = gx + 2 * NET.postRadius + R + 0.01;
  if (x0 < missX && x1 >= missX && bestKind !== 3) {
    const tt = (missX - x0) / (x1 - x0);
    if (tt < bestT) { bestT = tt; bestKind = 4; }
  }
  if (bestKind === 0) return;
  if (bestKind === 4) {
    resolve(sim, sim.firstContact ?? 'miss', t);
    return;
  }

  const cx = x0 + (x1 - x0) * bestT, cy = y0 + (y1 - y0) * bestT, cz = z0 + (z1 - z0) * bestT;
  if (bestKind === 3) {
    if (!sim.outcome) sim.events.push({ tick: t, kind: 'net', strength: 0.6 });
    resolve(sim, 'goal', t);
    return;
  }
  const speed = Math.sqrt(pk.vx * pk.vx + pk.vy * pk.vy + pk.vz * pk.vz);
  if (bestKind === 6) {
    // Tip or deflection: the puck leaves the blade toward the redirect point.
    const rd = sim.shot.redirect!;
    redirectVelocity(cfg, cx, cy, cz, speed * rd.keep, rd.y, rd.z, vel);
    pk.x = cx; pk.y = cy; pk.z = cz < PUCK_REST_Z ? PUCK_REST_Z : cz;
    launchPuck(pk, vel[0], vel[1], vel[2]);
    if (pk.z > PUCK_REST_Z + 1e-6) pk.onIce = false;
    sim.redirected = true;
    sim.events.push({ tick: t, kind: 'stick', strength: 0.3 });
    return;
  }

  let e: number, mu: number;
  let pvx = 0, pvy = 0, pvz = 0; // velocity of what was hit
  const g = sim.goalie;
  if (bestKind === 1) {
    const i = bestIdx;
    pvx = (g.world[i * 3] - g.prevWorld[i * 3]) / DT;
    pvy = (g.world[i * 3 + 1] - g.prevWorld[i * 3 + 1]) / DT;
    pvz = (g.world[i * 3 + 2] - g.prevWorld[i * 3 + 2]) / DT;
    if (sim.contactPart < 0) sim.contactPart = i;
    firstTouch(sim, 'save', t);
    sim.events.push({ tick: t, kind: 'puck', strength: Math.min(1, speed / 140) });
    if (i === GLOVE && !sim.outcome) {
      pk.x = cx; pk.y = cy; pk.z = cz;
      pk.vx = 0; pk.vy = 0; pk.vz = 0;
      sim.caught = true;
      resolve(sim, sim.firstContact!, t);
      return;
    }
    boxNormal(g.boxes[i], cx, cy, cz, nrm);
    const q = cfg.equipment[PART_NAMES[i]];
    e = q.e; mu = q.mu;
  } else if (bestKind === 2) {
    capsuleNormal(sim.frame[bestIdx], cx, cy, cz, nrm);
    e = cfg.physics.frameRestitution; mu = 0;
    firstTouch(sim, bestIdx === 2 ? 'crossbar' : 'post', t);
  } else {
    capsuleNormal(sim.bodies[bestIdx], cx, cy, cz, nrm);
    e = cfg.traffic.bodyRestitution; mu = 0.3;
    sim.events.push({ tick: t, kind: 'puck', strength: Math.min(1, speed / 160) });
  }

  // Bounce: relative velocity, restitution along the normal, friction along the surface.
  let rx = pk.vx - pvx, ry = pk.vy - pvy, rz = pk.vz - pvz;
  const vn = rx * nrm[0] + ry * nrm[1] + rz * nrm[2];
  if (vn < 0) {
    const tx = rx - vn * nrm[0], ty = ry - vn * nrm[1], tz = rz - vn * nrm[2];
    let out = -vn * e;
    if (bestKind === 1 && out < cfg.equipment.minSeparation) out = cfg.equipment.minSeparation;
    rx = tx * (1 - mu) + out * nrm[0];
    ry = ty * (1 - mu) + out * nrm[1];
    rz = tz * (1 - mu) + out * nrm[2];
    if (bestKind === 1 && bestIdx === BLOCKER) {
      const steer = cfg.equipment.blockerSteer * -vn;
      rx += g.rx * steer; ry += g.ry * steer;
    }
    if (bestKind === 2) sim.events.push({ tick: t, kind: 'post', strength: Math.min(1, -vn / 100) });
  }
  pk.vx = rx + pvx; pk.vy = ry + pvy; pk.vz = rz + pvz;
  pk.wobA = 0;
  // Place at contact, nudged out so the next sweep starts clear.
  pk.x = cx + nrm[0] * 1e-3; pk.y = cy + nrm[1] * 1e-3; pk.z = cz + nrm[2] * 1e-3;
  if (pk.z < PUCK_REST_Z) pk.z = PUCK_REST_Z;
  pk.onIce = pk.z <= PUCK_REST_Z + 1e-6 && pk.vz <= 0;
  if (pk.onIce) pk.vz = 0;
  if (bestKind === 1 && sim.reboundSpeed === 0) sim.reboundSpeed = Math.sqrt(pk.vx * pk.vx + pk.vy * pk.vy + pk.vz * pk.vz);
}

/** Seconds from release until the no-goalie path reaches the goal line (re-flown once per result), or null. */
function ghostSeconds(sim: Sim): number | null {
  const ghost = createSim(sim.scenario, sim.seed, { config: sim.cfg, noGoalie: true });
  const none: InputState = { keys: 0, aimLat: 0, aimH: 0 };
  const end = ghost.shot.releaseTick + sim.cfg.timing.timeoutSeconds * TICK_HZ;
  while (ghost.lineCrossTick < 0 && ghost.tick < end && ghost.phase !== 'done') step(ghost, none);
  return ghost.lineCrossTick >= 0 ? (ghost.lineCrossTick - ghost.shot.releaseTick) * DT : null;
}

export function getResult(sim: Sim): ShotResult | null {
  if (!sim.outcome) return null;
  const s = sim.shot;
  const crossed = sim.outcome === 'goal' && sim.lineCrossTick >= 0;
  return {
    outcome: sim.outcome,
    shotType: s.type,
    handedness: s.handedness,
    speedMph: s.speedMph,
    netY: crossed ? sim.crossY : s.predicted ? s.predicted.y : null,
    netZ: crossed ? sim.crossZ : s.predicted ? s.predicted.z : null,
    reactionTicks: sim.reactionTick >= 0 ? sim.reactionTick - s.releaseTick : null,
    releaseTick: s.releaseTick,
    resolvedTick: sim.resolvedTick,
    contactPart: sim.contactPart >= 0 ? PART_NAMES[sim.contactPart] : null,
    traffic: s.traffic,
    puckMotion: s.puckMotion,
    oneTimer: s.oneTimer,
    distanceFt: s.distanceFt,
    angleDeg: s.angleDeg,
    xg: s.xg,
    rebound: sim.contactPart >= 0 && !sim.caught,
    covered: sim.covered,
    reboundMph: sim.reboundSpeed / MPH_TO_FPS,
    redirected: sim.redirected,
    flightSeconds: s.predicted ? ghostSeconds(sim) : null,
    reboundShots: sim.reboundShots,
  };
}
