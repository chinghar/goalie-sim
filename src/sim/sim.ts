import { DEFAULT_CONFIG, GLOVE, NET, PART_COUNT, PART_NAMES, PUCK, RINK, TICK_HZ, type PartName, type ShotType, type SimConfig } from './config';
import type { SimEvent } from './events';
import { createGoalie, updateGoalie, type GoalieState } from './goalie';
import type { InputState } from './input';
import { integratePuck, launchPuck, PUCK_REST_Z, type Puck } from './puck';
import { createRng } from './rng';
import type { Scenario } from './scenario';
import { capsuleNormal, makeCapsule, sweep, type Capsule } from './shapes';
import { resolveShot, type ResolvedShot } from './shot';

export type Outcome = 'save' | 'goal' | 'post' | 'crossbar' | 'miss';
export type Phase = 'ready' | 'approach' | 'windup' | 'flight' | 'resolved' | 'done';

export interface ShotResult {
  outcome: Outcome;
  shotType: ShotType;
  handedness: 'L' | 'R';
  speedMph: number;
  /** Where the shot was headed on the goal-line plane (y across, z up), or null if it never got there. */
  netY: number | null;
  netZ: number | null;
  /** Ticks from release to the goalie's first input change, or null if none. */
  reactionTicks: number | null;
  releaseTick: number;
  resolvedTick: number;
  contactPart: PartName | null;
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
  frameHit: 'post' | 'crossbar' | null;
  frameHitTick: number;
  resolvedTick: number;
  contactPart: number; // index into PART_NAMES, -1 if none
  input: InputState;
  releaseInput: InputState;
  reactionTick: number;
  /** Fractional tick at which the puck center first crossed the goal line, or -1. */
  lineCrossTick: number;
  events: SimEvent[];
  frame: Capsule[]; // left post, right post, crossbar
}

export function createSim(scenario: Scenario, seed: number, opts: SimOptions = {}): Sim {
  const cfg = opts.config ?? DEFAULT_CONFIG;
  const rng = createRng(seed);
  const shot = resolveShot(cfg, scenario, rng);
  const gx = RINK.goalLineX, hw = NET.halfWidth, pr = NET.postRadius, top = NET.height + pr;
  return {
    cfg, scenario, seed: seed >>> 0, tick: 0, shot,
    goalie: createGoalie(cfg, scenario.goalieHeightFt),
    hasGoalie: !opts.noGoalie,
    puck: { x: shot.start.x, y: shot.start.y, z: PUCK_REST_Z, vx: 0, vy: 0, vz: 0, onIce: true },
    phase: 'ready', outcome: null, frameHit: null, frameHitTick: -1, resolvedTick: -1, contactPart: -1,
    input: { keys: 0, aimLat: 0, aimH: 0 },
    releaseInput: { keys: 0, aimLat: 0, aimH: 0 },
    reactionTick: -1, lineCrossTick: -1, events: [],
    frame: [
      makeCapsule(gx, -hw - pr, 0, gx, -hw - pr, top, pr),
      makeCapsule(gx, hw + pr, 0, gx, hw + pr, top, pr),
      makeCapsule(gx, -hw - pr, top, gx, hw + pr, top, pr),
    ],
  };
}

function resolve(sim: Sim, outcome: Outcome, tick: number): void {
  if (sim.outcome) return;
  sim.outcome = outcome;
  sim.resolvedTick = tick;
  sim.phase = 'resolved';
}

const nrm = new Float64Array(3);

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
    if (input.keys !== ri.keys || Math.abs(input.aimLat - ri.aimLat) + Math.abs(input.aimH - ri.aimH) > thr) sim.reactionTick = t;
  }

  // Shooter carries the puck until release.
  const approachEnd = shot.readyTicks + shot.approachTicks;
  if (t < shot.releaseTick) {
    if (t < shot.readyTicks) sim.phase = 'ready';
    else if (t < approachEnd) {
      sim.phase = 'approach';
      if (t === shot.readyTicks) sim.events.push({ tick: t, kind: 'skate', strength: 0.4 });
    } else sim.phase = 'windup';
    const f = t < shot.readyTicks ? 0 : t >= approachEnd ? 1 : (t - shot.readyTicks) / shot.approachTicks;
    pk.x = shot.start.x + (shot.release.x - shot.start.x) * f;
    pk.y = shot.start.y + (shot.release.y - shot.start.y) * f;
    pk.z = PUCK_REST_Z;
    sim.tick++;
    return;
  }
  if (t === shot.releaseTick) {
    pk.x = shot.release.x; pk.y = shot.release.y; pk.z = PUCK_REST_Z;
    launchPuck(pk, shot.launch.vx, shot.launch.vy, shot.launch.vz);
    sim.phase = 'flight';
    sim.events.push({ tick: t, kind: 'stick', strength: cfg.shots[shot.type].stickStrength });
  }

  if (sim.phase === 'flight') flightTick(sim, t);
  else afterResultTick(sim);

  if (sim.phase === 'flight') {
    const rel = t - shot.releaseTick;
    const sp2 = pk.vx * pk.vx + pk.vy * pk.vy + pk.vz * pk.vz;
    const stop = cfg.physics.stopSpeed;
    if (sim.frameHit && t - sim.frameHitTick > cfg.timing.framePendingSeconds * TICK_HZ) resolve(sim, sim.frameHit, t);
    else if ((pk.onIce && sp2 < stop * stop) || rel > cfg.timing.timeoutSeconds * TICK_HZ) resolve(sim, sim.frameHit ?? 'miss', t);
  }
  if (sim.phase === 'resolved' && t - sim.resolvedTick >= cfg.timing.holdSeconds * TICK_HZ) sim.phase = 'done';
  sim.tick++;
}

function flightTick(sim: Sim, t: number): void {
  const pk = sim.puck;
  const R = PUCK.radius;
  const x0 = pk.x, y0 = pk.y, z0 = pk.z;
  const landed = integratePuck(pk, sim.cfg.physics);
  if (landed) sim.events.push({ tick: t, kind: 'puck', strength: 0.15 });
  const x1 = pk.x, y1 = pk.y, z1 = pk.z;
  const gx = RINK.goalLineX;

  if (sim.lineCrossTick < 0 && x0 < gx && x1 >= gx) sim.lineCrossTick = t + (gx - x0) / (x1 - x0);

  // Earliest event along this tick's path.
  let bestT = 2;
  let bestKind = 0; // 1 goalie, 2 frame, 3 goal, 4 miss
  let bestIdx = -1;
  if (sim.hasGoalie) {
    const g = sim.goalie;
    for (let i = 0; i < PART_COUNT; i++) {
      // Relative motion: puck start expressed against the part's end-of-tick position.
      const ox = g.world[i * 3] - g.prevWorld[i * 3];
      const oy = g.world[i * 3 + 1] - g.prevWorld[i * 3 + 1];
      const oz = g.world[i * 3 + 2] - g.prevWorld[i * 3 + 2];
      const tt = sweep(g.boxes[i], x0 + ox, y0 + oy, z0 + oz, x1, y1, z1, R);
      if (tt >= 0 && tt < bestT) { bestT = tt; bestKind = 1; bestIdx = i; }
    }
  }
  for (let i = 0; i < 3; i++) {
    const tt = sweep(sim.frame[i], x0, y0, z0, x1, y1, z1, R);
    if (tt >= 0 && tt < bestT) { bestT = tt; bestKind = 2; bestIdx = i; }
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

  const cx = x0 + (x1 - x0) * bestT, cy = y0 + (y1 - y0) * bestT, cz = z0 + (z1 - z0) * bestT;
  if (bestKind === 1) {
    pk.x = cx; pk.y = cy; pk.z = cz;
    const speed = Math.sqrt(pk.vx * pk.vx + pk.vy * pk.vy + pk.vz * pk.vz);
    pk.vx = 0; pk.vy = 0; pk.vz = pk.vz < 0 ? pk.vz : 0;
    pk.onIce = pk.z <= PUCK_REST_Z;
    sim.contactPart = bestIdx;
    sim.events.push({ tick: t, kind: 'puck', strength: Math.min(1, speed / 140) });
    resolve(sim, sim.frameHit ?? 'save', t);
  } else if (bestKind === 2) {
    const cap = sim.frame[bestIdx];
    capsuleNormal(cap, cx, cy, cz, nrm);
    const e = sim.cfg.physics.frameRestitution;
    const vn = pk.vx * nrm[0] + pk.vy * nrm[1] + pk.vz * nrm[2];
    if (vn < 0) {
      pk.vx -= (1 + e) * vn * nrm[0];
      pk.vy -= (1 + e) * vn * nrm[1];
      pk.vz -= (1 + e) * vn * nrm[2];
    }
    // Place at contact, nudged out so the next sweep starts clear.
    pk.x = cx + nrm[0] * 1e-3; pk.y = cy + nrm[1] * 1e-3; pk.z = cz + nrm[2] * 1e-3;
    if (pk.z < PUCK_REST_Z) pk.z = PUCK_REST_Z;
    pk.onIce = pk.z <= PUCK_REST_Z + 1e-6 && pk.vz <= 0;
    if (!sim.frameHit) { sim.frameHit = bestIdx === 2 ? 'crossbar' : 'post'; sim.frameHitTick = t; }
    sim.events.push({ tick: t, kind: 'post', strength: Math.min(1, Math.abs(vn) / 100) });
  } else if (bestKind === 3) {
    sim.events.push({ tick: t, kind: 'net', strength: 0.6 });
    resolve(sim, 'goal', t);
  } else {
    resolve(sim, sim.frameHit ?? 'miss', t);
  }
}

/** After the result: no more scoring. The puck settles for the replay. */
function afterResultTick(sim: Sim): void {
  const pk = sim.puck;
  if (sim.outcome === 'save' || (sim.contactPart >= 0)) {
    if (sim.contactPart === GLOVE) {
      // Caught: the puck rides in the glove.
      const g = sim.goalie;
      pk.x = g.world[GLOVE * 3]; pk.y = g.world[GLOVE * 3 + 1]; pk.z = g.world[GLOVE * 3 + 2];
      return;
    }
    pk.vx = 0; pk.vy = 0;
    integratePuck(pk, sim.cfg.physics);
    return;
  }
  integratePuck(pk, sim.cfg.physics);
  const back = RINK.goalLineX + NET.depth - PUCK.radius;
  if (sim.outcome === 'goal' && pk.x > back) { pk.x = back; pk.vx = 0; pk.vy = 0; }
  const end = RINK.halfLength - PUCK.radius;
  if (pk.x > end) { pk.x = end; pk.vx = 0; pk.vy = 0; }
}

export function getResult(sim: Sim): ShotResult | null {
  if (!sim.outcome) return null;
  const s = sim.shot;
  return {
    outcome: sim.outcome,
    shotType: s.type,
    handedness: s.handedness,
    speedMph: s.speedMph,
    netY: s.predicted ? s.predicted.y : null,
    netZ: s.predicted ? s.predicted.z : null,
    reactionTicks: sim.reactionTick >= 0 ? sim.reactionTick - s.releaseTick : null,
    releaseTick: s.releaseTick,
    resolvedTick: sim.resolvedTick,
    contactPart: sim.contactPart >= 0 ? PART_NAMES[sim.contactPart] : null,
  };
}
