import { compileAi5v5 } from './ai5v5';
import { DT, MPH_TO_FPS, NET, PUCK, RINK, TICK_HZ, type Catches, type PuckMotion, type ShotType, type SimConfig, type Traffic } from './config';
import { clamp, datan2, dcos, dexp, dsin, PI, TWO_PI } from './math';
import { clampPointToRink, SKATER_WALL_MARGIN } from './rinkBounds';
const shotWallTmp = new Float64Array(4);
import { compilePlay, screened, type CompiledPlay, type Tendency } from './play';
import { keepMoving } from './keepMoving';
import { compilePossession, type PossessionScenario } from './possession';
import { integratePuck, launchPuck, makePuck, PUCK_REST_Z, type Puck } from './puck';
import { nextFloat, pick, range, type Rng } from './rng';
import type { Scenario } from './scenario';

export type SkaterRole = 'screen' | 'tip' | 'passer' | 'defender';

/** Another skater with deterministic pre-release skating and post-release glide. */
export interface Skater {
  role: SkaterRole;
  x: number;
  y: number;
  faceCos: number;
  faceSin: number;
  startX: number;
  startY: number;
  arriveTick: number;
  vxAfter: number;
  vyAfter: number;
}

const GLIDE_S = 0.8;

/** Deterministic skater pose at tick `t` (writes x, y, faceCos, faceSin into `out[0..3]`). */
export function skaterAt(k: Skater, t: number, pkX: number, pkY: number, out: Float64Array): void {
  const arrive = k.arriveTick > 0 ? k.arriveTick : 1;
  let x: number, y: number;
  if (t <= arrive) {
    const u = clamp(t / arrive, 0, 1);
    const u2 = u * u, u3 = u2 * u;
    const h00 = 1 - 3 * u2 + 2 * u3;
    const h10 = 3 * u2 - 2 * u3;
    const h11 = u3 - u2;
    const T = arrive * DT;
    x = h00 * k.startX + h10 * k.x + h11 * k.vxAfter * T;
    y = h00 * k.startY + h10 * k.y + h11 * k.vyAfter * T;
  } else {
    const dt = Math.min(GLIDE_S, (t - arrive) * DT);
    const s = dt - (0.5 * dt * dt) / GLIDE_S;
    const maxX = Math.max(k.x, RINK.goalLineX - 5.5);
    x = clamp(k.x + k.vxAfter * s, 25, maxX);
    y = clamp(k.y + k.vyAfter * s, -RINK.halfWidth + 2, RINK.halfWidth - 2);
  }
  if (clampPointToRink(x, y, SKATER_WALL_MARGIN, shotWallTmp)) {
    x = shotWallTmp[0]!;
    y = shotWallTmp[1]!;
  }
  const dx = pkX - x, dy = pkY - y;
  const d = Math.sqrt(dx * dx + dy * dy);
  out[0] = x;
  out[1] = y;
  if (d > 1) {
    out[2] = dx / d;
    out[3] = dy / d;
  } else {
    out[2] = k.faceCos;
    out[3] = k.faceSin;
  }
}

export interface ResolvedShot {
  type: ShotType;
  handedness: 'L' | 'R';
  speedMph: number;
  /** Puck position before the play starts (shooter's carry start, or the passer for a one-timer). */
  start: { x: number; y: number };
  release: { x: number; y: number };
  target: { y: number; z: number };
  /** Facing of the shooter toward the net center, as cos/sin. */
  faceCos: number;
  faceSin: number;
  launch: { vx: number; vy: number; vz: number };
  spin: number;
  puckMotion: PuckMotion;
  wob: { amp: number; w: number; p: number };
  traffic: Traffic;
  oneTimer: boolean;
  /** Ticks the one-timer pass takes; the pass ends at release. 0 if not a one-timer. */
  passTicks: number;
  skaters: Skater[];
  /** Stick blade that tips or deflects the shot: center and lateral unit axis. Null without one. */
  blade: { x: number; y: number; z: number; ux: number; uy: number } | null;
  /** Where a tip or deflection sends the puck (goal-line plane), and the speed kept. */
  redirect: { y: number; z: number; keep: number } | null;
  readyTicks: number;
  approachTicks: number;
  windupTicks: number;
  releaseTick: number;
  /** Where the shot crosses the goal-line plane with no goalie (after any tip or deflection), or null. */
  predicted: { y: number; z: number } | null;
  /** Distance from the release point to the net center, ft. */
  distanceFt: number;
  /** Degrees off the net's center line at release (0 = straight on). */
  angleDeg: number;
  /** This simulator's expected-goal estimate for the shot (0..1). */
  xg: number;
  /** The compiled play, for scripted scenarios; null for presets. */
  play: CompiledPlay | null;
}

/** Fly a puck alone until its center crosses x = goal line. Returns y, z and time (s), or null. */
export function ghostFly(cfg: SimConfig, pk: Puck): { y: number; z: number; t: number } | null {
  const gx = RINK.goalLineX;
  const maxTicks = cfg.timing.timeoutSeconds * TICK_HZ;
  for (let i = 0; i < maxTicks; i++) {
    const x0 = pk.x, y0 = pk.y, z0 = pk.z;
    integratePuck(pk, cfg.physics, cfg.puckMotion.vertFrac);
    if (x0 < gx && pk.x >= gx) {
      const f = (gx - x0) / (pk.x - x0);
      return { y: y0 + (pk.y - y0) * f, z: z0 + (pk.z - z0) * f, t: (i + f) * DT };
    }
    if (pk.vx <= 0) return null;
  }
  return null;
}

/** Crossing of a shot launched from the ice at (x, y). */
export function ghostCross(cfg: SimConfig, x: number, y: number, vx: number, vy: number, vz: number, spin = 0): { y: number; z: number; t: number } | null {
  const pk = makePuck(x, y);
  launchPuck(pk, vx, vy, vz, spin);
  return ghostFly(cfg, pk);
}

/** Launch velocity at `speed` that reaches the target, corrected for drag, gravity and spin by re-flying. */
export function solveLaunch(cfg: SimConfig, rx: number, ry: number, ty: number, tz: number, speed: number, spin: number): { vx: number; vy: number; vz: number } {
  const g = cfg.physics.gravity;
  let ay = ty, az = tz;
  let out = { vx: speed, vy: 0, vz: 0 };
  for (let iter = 0; iter < 6; iter++) {
    const dx = RINK.goalLineX - rx, dy = ay - ry;
    const dh = Math.sqrt(dx * dx + dy * dy);
    let vh = speed, vz = 0;
    for (let k = 0; k < 4; k++) {
      const T = dh / vh;
      vz = (az - PUCK_REST_Z) / T + 0.5 * g * T;
      vz = clamp(vz, -speed * 0.9, speed * 0.9);
      vh = Math.sqrt(speed * speed - vz * vz);
    }
    out = { vx: (vh * dx) / dh, vy: (vh * dy) / dh, vz };
    const hit = ghostCross(cfg, rx, ry, out.vx, out.vy, out.vz, spin);
    if (!hit) break;
    ay += ty - hit.y;
    az += tz - hit.z;
  }
  return out;
}

/** Velocity that sends a puck from (x, y, z) at `speed` toward (goal line, ty, tz): ballistic, no drag. */
export function redirectVelocity(cfg: SimConfig, x: number, y: number, z: number, speed: number, ty: number, tz: number, out: Float64Array): void {
  const dx = RINK.goalLineX - x, dy = ty - y;
  const dh = Math.sqrt(dx * dx + dy * dy) || 1;
  const g = cfg.physics.gravity;
  let vh = speed, vz = 0;
  for (let k = 0; k < 4; k++) {
    const T = dh / vh;
    vz = clamp((tz - z) / T + 0.5 * g * T, -speed * 0.9, speed * 0.9);
    vh = Math.sqrt(speed * speed - vz * vz);
  }
  out[0] = (vh * dx) / dh; out[1] = (vh * dy) / dh; out[2] = vz;
}

function sampleTarget(rng: Rng, mode: 'center' | 'uniform' | 'corners'): { y: number; z: number } {
  const hw = NET.halfWidth, h = NET.height;
  // Always draw the same count of numbers so other fields don't shift.
  const a = nextFloat(rng), b = nextFloat(rng), c = nextFloat(rng), d = nextFloat(rng);
  if (mode === 'center') return { y: (a * 2 - 1) * 1.6, z: 0.3 + b * 2.2 };
  if (mode === 'uniform') return { y: (a * 2 - 1) * (hw - 0.3), z: 0.2 + b * (h - 0.5) };
  const side = c < 0.5 ? -1 : 1;
  return { y: side * (hw - 0.25 - a * 1.0), z: b < 0.5 ? 2.9 + d * 0.8 : 0.15 + d * 0.6 };
}

/** Where a launched shot is at x = px (flying the no-goalie path), or null if it never gets there. */
function pathAt(cfg: SimConfig, rx: number, ry: number, launch: { vx: number; vy: number; vz: number }, spin: number, px: number): { y: number; z: number; dx: number; dy: number } | null {
  const pk = makePuck(rx, ry);
  launchPuck(pk, launch.vx, launch.vy, launch.vz, spin);
  for (let i = 0; i < cfg.timing.timeoutSeconds * TICK_HZ; i++) {
    const x0 = pk.x, y0 = pk.y, z0 = pk.z;
    integratePuck(pk, cfg.physics, cfg.puckMotion.vertFrac);
    if (x0 < px && pk.x >= px) {
      const f = (px - x0) / (pk.x - x0);
      const l = Math.sqrt(pk.vx * pk.vx + pk.vy * pk.vy) || 1;
      return { y: y0 + (pk.y - y0) * f, z: z0 + (pk.z - z0) * f, dx: pk.vx / l, dy: pk.vy / l };
    }
    if (pk.vx <= 0) return null;
  }
  return null;
}

function face(fromX: number, fromY: number, toX: number, toY: number): { c: number; s: number } {
  const a = datan2(toY - fromY, toX - fromX);
  return { c: dcos(a), s: dsin(a) };
}

/** Logistic of the expected-goal terms. This simulator's estimate, not real-world data. */
export function expectedGoal(cfg: SimConfig, s: { distanceFt: number; angleDeg: number; speedMph: number; type: ShotType; traffic: Traffic; puckMotion: PuckMotion; oneTimer: boolean }): number {
  const m = cfg.xg;
  const logit = m.base + m.perFt * s.distanceFt + m.perDegree * s.angleDeg + m.perMph * (s.speedMph - 70)
    + m.type[s.type] + m.traffic[s.traffic] + m.motion[s.puckMotion] + (s.oneTimer ? m.oneTimer : 0);
  return 1 / (1 + dexp(-clamp(logit, -6, 6)));
}

/** A target in the shooter's favorite area. Glove side is the goalie's left (-y), or right for one who catches right. */
function tendencyTarget(tend: Tendency, a: number, b: number, c: number, releaseY: number, catches: Catches = 'L'): { y: number; z: number } {
  const hw = NET.halfWidth;
  const side = c < 0.5 ? -1 : 1, stick = catches === 'R' ? -1 : 1;
  switch (tend) {
    case 'gloveHigh': return { y: -stick * (hw - 0.35 - a * 0.8), z: 2.8 + b * 0.9 };
    case 'blockerHigh': return { y: stick * (hw - 0.35 - a * 0.8), z: 2.8 + b * 0.9 };
    case 'low': return { y: side * (hw - 0.35 - a * 1.0), z: 0.15 + b * 0.45 };
    case 'fiveHole': return { y: (a * 2 - 1) * 0.3, z: 0.1 + b * 0.35 };
    case 'farSide': {
      const far = releaseY > 0.5 ? -1 : releaseY < -0.5 ? 1 : side;
      return { y: far * (hw - 0.35 - a * 0.9), z: 0.2 + b * 3.3 };
    }
    default: return { y: (a * 2 - 1) * (hw - 0.3), z: 0.2 + b * (NET.height - 0.5) };
  }
}

/** A scripted play: the compiled play decides who shoots, from where and when; the shooter's profile picks the shot. */
function resolvePlayShot(cfg: SimConfig, sc: Scenario, rng: Rng): ResolvedShot {
  const play = sc.play!;
  const cp = compilePlay(cfg, play, rng, sc.shotType);
  // Shot draws, after the play's.
  const rSpeedU = nextFloat(rng);
  const ta = nextFloat(rng), tb = nextFloat(rng), tc = nextFloat(rng);
  const nY = nextFloat(rng) * 2 - 1, nZ = nextFloat(rng) * 2 - 1;
  const rMotionU = nextFloat(rng), rWobP = nextFloat(rng);

  const skill = cfg.play.skill[clamp(play.shooter.skill, 1, 5) - 1]!;
  const lv = cfg.level[sc.level ?? 'pro'];
  const type = cp.type;
  const t = cfg.shots[type];
  const handedness = sc.handedness ?? cp.hands[cp.shooter]!;
  const speedMph = clamp(sc.speedMph ?? (t.minMph + (t.maxMph - t.minMph) * rSpeedU) * skill.speedScale * lv.speedScale, cfg.minMph, cfg.maxMph);
  const release = cp.release;
  const aim = tendencyTarget(play.shooter.tendency, ta, tb, tc, release.y, sc.goalieCatches);
  const target = sc.target ?? { y: aim.y + nY * (skill.aimNoise + lv.aimSpreadFt), z: Math.max(0.1, aim.z + nZ * (skill.aimNoise + lv.aimSpreadFt)) };
  const mc = cfg.traffic.motionChance[sc.difficulty];
  const puckMotion: PuckMotion = sc.puckMotion ?? (rMotionU < mc[0] ? 'wobble' : rMotionU < mc[0] + mc[1] ? 'knuckle' : 'clean');
  const forehand = type === 'backhand' ? -1 : 1;
  const spin = (handedness === 'R' ? -1 : 1) * forehand * cfg.spin[type];
  const motion = cfg.puckMotion[puckMotion];
  const wob = { amp: motion.amp, w: motion.w, p: rWobP * TWO_PI };
  const releaseTick = cp.releaseTick;
  const windupTicks = Math.min(releaseTick, Math.round(t.windup * skill.windupScale * lv.windupScale * TICK_HZ));
  const gx = RINK.goalLineX;
  const fc = face(release.x, release.y, gx, 0);
  const launch = solveLaunch(cfg, release.x, release.y, target.y, target.z, speedMph * MPH_TO_FPS, spin);
  const pk = makePuck(release.x, release.y);
  launchPuck(pk, launch.vx, launch.vy, launch.vz, spin, wob.amp, wob.w, wob.p, cfg.puckMotion.vertFrac);
  const cross = ghostFly(cfg, pk);
  const traffic: Traffic = screened(cfg, cp) ? 'screen' : 'none';
  const ddx = gx - release.x, ddy = release.y < 0 ? -release.y : release.y;
  const distanceFt = Math.sqrt(ddx * ddx + ddy * ddy);
  const angleDeg = (datan2(ddy, ddx < 0.01 ? 0.01 : ddx) * 180) / PI;
  const oneTimer = cp.oneTimer;
  return {
    type, handedness, speedMph,
    start: { x: cp.puck[0]!, y: cp.puck[1]! },
    release: { x: release.x, y: release.y },
    target: { y: target.y, z: target.z },
    faceCos: fc.c, faceSin: fc.s,
    launch, spin, puckMotion, wob, traffic, oneTimer,
    passTicks: 0,
    skaters: [],
    blade: null,
    redirect: null,
    readyTicks: 0,
    approachTicks: releaseTick - windupTicks,
    windupTicks,
    releaseTick,
    predicted: cross ? { y: cross.y, z: cross.z } : null,
    distanceFt,
    angleDeg,
    xg: expectedGoal(cfg, { distanceFt, angleDeg, speedMph, type, traffic, puckMotion, oneTimer }),
    play: cp,
  };
}

/** Coordinated 5v5 offensive-zone possession: live steering, passes, rotations, and net-front traffic. */
function resolveAi5v5Shot(cfg: SimConfig, sc: Scenario, rng: Rng): ResolvedShot {
  const cp = sc.possession
    ? compilePossession(cfg, sc.possession as PossessionScenario, sc.difficulty, rng, { shotTypeOverride: sc.shotType }).play
    : compileAi5v5(cfg, sc.preset, sc.difficulty, rng, sc.shotType).play;
  // Skaters placed overlapping are moved apart on tick 1: start everyone there, so nobody jumps as play begins.
  cp.track.copyWithin(0, cp.n * 4, cp.n * 8);
  cp.puck.copyWithin(0, 2, 4);
  if (sc.keepMoving) keepMoving(cfg, cp);
  const diff = cfg.difficulty[sc.difficulty];
  const lv = cfg.level[sc.level ?? 'pro'];
  const T = cfg.traffic;

  const rSpeedU = nextFloat(rng);
  const rTarget = sampleTarget(rng, diff.target);
  const aimNoise = diff.aimNoise + lv.aimSpreadFt;
  const noiseY = range(rng, -aimNoise, aimNoise);
  const noiseZ = range(rng, -aimNoise, aimNoise);
  const rTrafficU = nextFloat(rng), rTrafficKind = nextFloat(rng), rMotionU = nextFloat(rng), rWobP = nextFloat(rng);
  const rPos = nextFloat(rng), rRedirY = nextFloat(rng) * 2 - 1, rRedirZ = nextFloat(rng) * 2 - 1;

  const type = cp.type;
  const t = cfg.shots[type];
  const handedness = sc.handedness ?? cp.hands[cp.shooter]!;
  const speedMph = clamp(sc.speedMph ?? (t.minMph + (t.maxMph - t.minMph) * rSpeedU) * diff.speedScale * lv.speedScale, cfg.minMph, cfg.maxMph);
  const release = cp.release;
  const rawTargetZ = Math.max(0.1, rTarget.z + noiseZ);
  const target = sc.target ?? { y: rTarget.y + noiseY, z: cp.lowReboundBias ? clamp(rawTargetZ * 0.42, 0.12, 1.05) : rawTargetZ };
  const mc = T.motionChance[sc.difficulty];
  const puckMotion: PuckMotion = sc.puckMotion ?? (rMotionU < mc[0] ? 'wobble' : rMotionU < mc[0] + mc[1] ? 'knuckle' : 'clean');
  const forehand = type === 'backhand' ? -1 : 1;
  const spin = (handedness === 'R' ? -1 : 1) * forehand * cfg.spin[type];
  const motion = cfg.puckMotion[puckMotion];
  const wob = { amp: motion.amp, w: motion.w, p: rWobP * TWO_PI };

  const gx = RINK.goalLineX;
  const fc = face(release.x, release.y, gx, 0);
  const launch = solveLaunch(cfg, release.x, release.y, target.y, target.z, speedMph * MPH_TO_FPS, spin);

  // Net-front screen, tip, or deflection on top of the 5v5 possession.
  let traffic: Traffic = 'none';
  let blade: ResolvedShot['blade'] = null;
  let redirect: ResolvedShot['redirect'] = null;
  if (sc.traffic != null) {
    traffic = sc.traffic;
  } else if (cp.trafficHint) {
    traffic = cp.trafficHint;
  } else if (rTrafficU < T.chance[sc.difficulty]) {
    traffic = rTrafficKind < T.weights.screen ? 'screen' : rTrafficKind < T.weights.screen + T.weights.tip ? 'tip' : 'deflection';
  }
  if (traffic === 'tip' || traffic === 'deflection') {
    const bx = traffic === 'tip'
      ? gx - (T.tipDist[0] + (T.tipDist[1] - T.tipDist[0]) * rPos)
      : release.x + (gx - release.x) * (T.deflectFrac[0] + (T.deflectFrac[1] - T.deflectFrac[0]) * rPos);
    const p = pathAt(cfg, release.x, release.y, launch, spin, bx);
    if (p && p.z < 4.5 && bx > release.x + 3 && bx < gx - 2) {
      blade = { x: bx, y: p.y, z: p.z, ux: -p.dy, uy: p.dx };
      redirect = traffic === 'tip'
        ? { y: target.y + rRedirY * T.tipNoise, z: clamp(target.z + rRedirZ * T.tipNoise, 0.1, 3.8), keep: T.tipSpeedKeep }
        : { y: target.y + rRedirY * T.deflectNoise[0], z: clamp(target.z + 0.5 + rRedirZ * T.deflectNoise[1], 0.1, 5), keep: T.deflectSpeedKeep };
    } else {
      traffic = 'none';
    }
  }
  if (traffic === 'none' || traffic === 'screen') {
    traffic = screened(cfg, cp) ? 'screen' : 'none';
  }

  let pk: Puck;
  if (blade && redirect) {
    const v = new Float64Array(3);
    redirectVelocity(cfg, blade.x, blade.y, blade.z, speedMph * MPH_TO_FPS * redirect.keep, redirect.y, redirect.z, v);
    pk = makePuck(blade.x, blade.y);
    pk.z = blade.z;
    launchPuck(pk, v[0]!, v[1]!, v[2]!);
    if (blade.z > PUCK_REST_Z + 1e-6) pk.onIce = false;
  } else {
    pk = makePuck(release.x, release.y);
    launchPuck(pk, launch.vx, launch.vy, launch.vz, spin, wob.amp, wob.w, wob.p, cfg.puckMotion.vertFrac);
  }
  const cross = ghostFly(cfg, pk);

  const releaseTick = cp.releaseTick;
  const windupTicks = Math.min(releaseTick, Math.round(t.windup * diff.windupScale * lv.windupScale * TICK_HZ));
  const ddx = gx - release.x, ddy = release.y < 0 ? -release.y : release.y;
  const distanceFt = Math.sqrt(ddx * ddx + ddy * ddy);
  const angleDeg = (datan2(ddy, ddx < 0.01 ? 0.01 : ddx) * 180) / PI;
  const oneTimer = cp.oneTimer;
  return {
    type, handedness, speedMph,
    start: { x: cp.puck[0]!, y: cp.puck[1]! },
    release: { x: release.x, y: release.y },
    target: { y: target.y, z: target.z },
    faceCos: fc.c, faceSin: fc.s,
    launch, spin, puckMotion, wob, traffic, oneTimer,
    passTicks: 0,
    skaters: [],
    blade,
    redirect,
    readyTicks: 0,
    approachTicks: releaseTick - windupTicks,
    windupTicks,
    releaseTick,
    predicted: cross ? { y: cross.y, z: cross.z } : null,
    distanceFt,
    angleDeg,
    xg: expectedGoal(cfg, { distanceFt, angleDeg, speedMph, type, traffic, puckMotion, oneTimer }),
    play: cp,
  };
}

export function resolveShot(cfg: SimConfig, sc: Scenario, rng: Rng): ResolvedShot {
  if (sc.possession) return resolveAi5v5Shot(cfg, sc, rng);
  if (sc.play) return resolvePlayShot(cfg, sc, rng);
  if ((sc.ai5v5 || (!sc.release && sc.traffic == null)) && sc.preset !== 'breakaway') return resolveAi5v5Shot(cfg, sc, rng);
  const preset = cfg.presets[sc.preset];
  const diff = cfg.difficulty[sc.difficulty];
  const lv = cfg.level[sc.level ?? 'pro'];
  const T = cfg.traffic;

  // Draw every random value in a fixed order, then apply overrides.
  const rType = pick(rng, preset.types);
  const rHand: 'L' | 'R' = nextFloat(rng) < 0.6 ? 'L' : 'R';
  const rSpeedU = nextFloat(rng);
  const side = preset.mirrorY && nextFloat(rng) < 0.5 ? -1 : 1;
  const rRelease = {
    x: preset.release[0] + range(rng, -preset.jitter[0], preset.jitter[0]),
    y: side * preset.release[1] + range(rng, -preset.jitter[1], preset.jitter[1]),
  };
  const rApproachY = range(rng, -preset.approachJitterY, preset.approachJitterY);
  const rTarget = sampleTarget(rng, diff.target);
  const aimNoise = diff.aimNoise + lv.aimSpreadFt;
  const noiseY = range(rng, -aimNoise, aimNoise);
  const noiseZ = range(rng, -aimNoise, aimNoise);
  // Milestone 2 draws, after the Milestone 1 ones.
  const rTrafficU = nextFloat(rng), rTrafficKind = nextFloat(rng), rMotionU = nextFloat(rng), rWobP = nextFloat(rng);
  const rPos = nextFloat(rng), rSide = nextFloat(rng), rRedirY = nextFloat(rng) * 2 - 1, rRedirZ = nextFloat(rng) * 2 - 1;

  const type = sc.shotType ?? rType;
  const t = cfg.shots[type];
  const handedness = sc.handedness ?? rHand;
  const speedMph = clamp(sc.speedMph ?? (t.minMph + (t.maxMph - t.minMph) * rSpeedU) * diff.speedScale * lv.speedScale, cfg.minMph, cfg.maxMph);
  const release = sc.release ?? rRelease;
  const oneTimer = sc.preset === 'oneTimer';
  const autoTraffic: Traffic = sc.preset === 'breakaway' || rTrafficU >= T.chance[sc.difficulty]
    ? 'none'
    : rTrafficKind < T.weights.screen ? 'screen' : rTrafficKind < T.weights.screen + T.weights.tip ? 'tip' : 'deflection';
  let traffic = sc.traffic ?? autoTraffic;
  const mc = T.motionChance[sc.difficulty];
  const puckMotion: PuckMotion = sc.puckMotion ?? (rMotionU < mc[0] ? 'wobble' : rMotionU < mc[0] + mc[1] ? 'knuckle' : 'clean');
  let target = sc.target ?? { y: rTarget.y + noiseY, z: Math.max(0.1, rTarget.z + noiseZ) };
  // Shooters look for the tipper's stick: keep the shot low.
  if (traffic === 'tip' && !sc.target) target = { y: target.y * 0.6, z: Math.min(target.z, 0.6) };

  const gx = RINK.goalLineX;
  const fc = face(release.x, release.y, gx, 0);
  const forehand = type === 'backhand' ? -1 : 1;
  const spin = (handedness === 'R' ? -1 : 1) * forehand * cfg.spin[type];
  const motion = cfg.puckMotion[puckMotion];
  const wob = { amp: motion.amp, w: motion.w, p: rWobP * TWO_PI };

  // Timing. A one-timer's pass ends at release; the windup overlaps it.
  const readyTicks = Math.round((sc.readySeconds ?? cfg.shooter.readySeconds) * TICK_HZ);
  const windupTicks = Math.round(t.windup * diff.windupScale * lv.windupScale * TICK_HZ);
  let start: { x: number; y: number }, approachTicks: number, passTicks = 0, releaseTick: number;
  if (oneTimer) {
    const sy = release.y < 0 ? -1 : 1;
    start = { x: release.x + preset.approach[0], y: release.y + sy * preset.approach[1] + rApproachY };
    const pdx = release.x - start.x, pdy = release.y - start.y;
    passTicks = Math.round((Math.sqrt(pdx * pdx + pdy * pdy) / preset.approachSpeed) * TICK_HZ);
    releaseTick = readyTicks + (passTicks > windupTicks ? passTicks : windupTicks);
    approachTicks = releaseTick - windupTicks - readyTicks;
  } else {
    start = { x: release.x + preset.approach[0], y: release.y + preset.approach[1] + rApproachY };
    const adx = release.x - start.x, ady = release.y - start.y;
    approachTicks = Math.round((Math.sqrt(adx * adx + ady * ady) / preset.approachSpeed) * TICK_HZ);
    releaseTick = readyTicks + approachTicks + windupTicks;
  }

  const launch = solveLaunch(cfg, release.x, release.y, target.y, target.z, speedMph * MPH_TO_FPS, spin);

  // Traffic placement along the shot's path (each skater skates into position and glides after release).
  const skaters: Skater[] = [];
  let blade: ResolvedShot['blade'] = null;
  let redirect: ResolvedShot['redirect'] = null;
  const passTick = releaseTick - passTicks;
  if (oneTimer) {
    const f = face(start.x, start.y, release.x, release.y);
    const px = start.x - f.c * 1.7, py = start.y - f.s * 1.7;
    skaters.push({
      role: 'passer', x: px, y: py, faceCos: f.c, faceSin: f.s,
      startX: clamp(px - 5, 30, gx - 5), startY: clamp(py + (py >= 0 ? 3 : -3), -RINK.halfWidth + 3, RINK.halfWidth - 3),
      arriveTick: passTick > 0 ? passTick : releaseTick, vxAfter: 1.5, vyAfter: 0,
    });
  }
  const clearance = T.bodyRadius + PUCK.radius + T.screenGap;
  if (traffic === 'screen') {
    const sx = gx - (T.screenDist[0] + (T.screenDist[1] - T.screenDist[0]) * rPos);
    const p = pathAt(cfg, release.x, release.y, launch, spin, sx);
    if (p) {
      // Between the shot path and the goalie's line of sight to the release point.
      const eyeY = release.y * (1 - (sx - release.x) / (gx - cfg.goalie.startDepth - release.x));
      const s = eyeY > p.y + 0.05 ? 1 : eyeY < p.y - 0.05 ? -1 : rSide < 0.5 ? -1 : 1;
      const syPos = p.y + s * clearance;
      const f = face(sx, p.y, release.x, release.y);
      skaters.push({
        role: 'screen', x: sx, y: syPos, faceCos: f.c, faceSin: f.s,
        startX: clamp(sx - 5.5, 35, gx - 6), startY: clamp(syPos - s * 5.5, -RINK.halfWidth + 3, RINK.halfWidth - 3),
        arriveTick: releaseTick, vxAfter: 2.5, vyAfter: s * 1.5,
      });
    }
  } else if (traffic === 'tip' || traffic === 'deflection') {
    const bx = traffic === 'tip'
      ? gx - (T.tipDist[0] + (T.tipDist[1] - T.tipDist[0]) * rPos)
      : release.x + (gx - release.x) * (T.deflectFrac[0] + (T.deflectFrac[1] - T.deflectFrac[0]) * rPos);
    const p = pathAt(cfg, release.x, release.y, launch, spin, bx);
    if (p && p.z < 4.5) {
      blade = { x: bx, y: p.y, z: p.z, ux: -p.dy, uy: p.dx };
      // Body behind the blade, on the side away from the incoming puck.
      const s = release.y > p.y ? -1 : 1;
      const ky = p.y + s * 1.4, kx = bx - 1.0;
      const f = face(bx, p.y, release.x, release.y);
      skaters.push({
        role: traffic === 'tip' ? 'tip' : 'defender', x: kx, y: ky, faceCos: f.c, faceSin: f.s,
        startX: clamp(kx - 5, 35, gx - 6), startY: clamp(ky + s * 5, -RINK.halfWidth + 3, RINK.halfWidth - 3),
        arriveTick: releaseTick, vxAfter: traffic === 'tip' ? 3 : 2, vyAfter: -s * 1.2,
      });
      redirect = traffic === 'tip'
        ? { y: target.y + rRedirY * T.tipNoise, z: clamp(target.z + rRedirZ * T.tipNoise, 0.1, 3.8), keep: T.tipSpeedKeep }
        : { y: target.y + rRedirY * T.deflectNoise[0], z: clamp(target.z + 0.5 + rRedirZ * T.deflectNoise[1], 0.1, 5), keep: T.deflectSpeedKeep };
    }
  }

  // Traffic that could not be placed on this path (e.g. a shot too high to tip) is dropped.
  if ((traffic === 'tip' || traffic === 'deflection') && !blade) traffic = 'none';
  if (traffic === 'screen' && skaters.every((k) => k.role !== 'screen')) traffic = 'none';

  // Realistic dynamic 5v5 zone presence on non-breakaway presets (up to 9 other skaters: 4 teammates + 5 defenders).
  // Release positions stay well clear of the shot corridor so ambient skaters never accidentally block clean shots.
  if (sc.preset !== 'breakaway') {
    const sy = release.y >= 0 ? 1 : -1;
    const candidates: { role: SkaterRole; x: number; y: number; dx0: number; dy0: number; vx: number; vy: number }[] = [
      // Defenders: net-front boxout, strong-side gap, weak-side collapse, high backcheckers
      { role: 'defender', x: 80, y: -sy * 7, dx0: -3, dy0: sy * 5.5, vx: 1.5, vy: -sy * 2.0 },
      { role: 'defender', x: 75, y: sy * 12, dx0: -8, dy0: sy * 3, vx: 3.5, vy: -sy * 1.0 },
      { role: 'defender', x: 66, y: -sy * 14, dx0: -7, dy0: -sy * 4, vx: 3.5, vy: sy * 2.0 },
      { role: 'defender', x: 64, y: sy * 18, dx0: -10, dy0: sy * 3, vx: 4.5, vy: -sy * 1.5 },
      { role: 'defender', x: 58, y: -sy * 6, dx0: -11, dy0: -sy * 3, vx: 5.0, vy: sy * 1.0 },
      // Attacking teammates: back-door driver, weak-side slot support, blue-line D pair shifting laterally
      { role: 'passer', x: 78, y: -sy * 13, dx0: -10, dy0: -sy * 4, vx: 4.5, vy: sy * 2.5 },
      { role: 'passer', x: 68, y: -sy * 20, dx0: -9, dy0: -sy * 3, vx: 4.0, vy: sy * 2.0 },
      { role: 'passer', x: 54, y: -sy * 16, dx0: -3, dy0: -sy * 7, vx: 1.5, vy: sy * 3.0 },
      { role: 'passer', x: 52, y: sy * 16, dx0: -4, dy0: sy * 6, vx: 2.0, vy: -sy * 2.5 },
    ];
    const segDx = gx - release.x, segDy = target.y - release.y;
    const segLen2 = segDx * segDx + segDy * segDy || 1;
    let attCount = skaters.filter((k) => k.role !== 'defender').length;
    let defCount = skaters.filter((k) => k.role === 'defender').length;
    for (const c of candidates) {
      if (skaters.length >= 9) break;
      if (c.role === 'defender' && defCount >= 5) continue;
      if (c.role !== 'defender' && attCount >= 4) continue;
      const proj = clamp(((c.x - release.x) * segDx + (c.y - release.y) * segDy) / segLen2, 0, 1);
      const lx = release.x + segDx * proj, ly = release.y + segDy * proj;
      const dlx = c.x - lx, dly = c.y - ly;
      if (dlx * dlx + dly * dly < 12.25) continue; // >= 3.5 ft clear of shot line
      const drx = c.x - release.x, dry = c.y - release.y;
      if (drx * drx + dry * dry < 25) continue; // >= 5 ft from shooter
      if (skaters.some((k) => { const dx = c.x - k.x, dy = c.y - k.y; return dx * dx + dy * dy < 16; })) continue; // >= 4 ft from other skaters
      const f = face(c.x, c.y, release.x, release.y);
      skaters.push({
        role: c.role, x: c.x, y: c.y, faceCos: f.c, faceSin: f.s,
        startX: clamp(c.x + c.dx0, 28, gx - 5),
        startY: clamp(c.y + c.dy0, -RINK.halfWidth + 3, RINK.halfWidth - 3),
        arriveTick: releaseTick,
        vxAfter: c.vx, vyAfter: c.vy,
      });
      if (c.role === 'defender') defCount++;
      else attCount++;
    }
  }

  // Where it goes with no goalie: the launch with spin and swerve, or the redirect off the blade.
  let pk: Puck;
  if (blade && redirect) {
    const v = new Float64Array(3);
    redirectVelocity(cfg, blade.x, blade.y, blade.z, speedMph * MPH_TO_FPS * redirect.keep, redirect.y, redirect.z, v);
    pk = makePuck(blade.x, blade.y);
    pk.z = blade.z;
    launchPuck(pk, v[0], v[1], v[2]);
    if (blade.z > PUCK_REST_Z + 1e-6) pk.onIce = false;
  } else {
    pk = makePuck(release.x, release.y);
    launchPuck(pk, launch.vx, launch.vy, launch.vz, spin, wob.amp, wob.w, wob.p, cfg.puckMotion.vertFrac);
  }
  const cross = ghostFly(cfg, pk);

  const ddx = gx - release.x, ddy = release.y < 0 ? -release.y : release.y;
  const distanceFt = Math.sqrt(ddx * ddx + ddy * ddy);
  const angleDeg = (datan2(ddy, ddx < 0.01 ? 0.01 : ddx) * 180) / PI;
  const xg = expectedGoal(cfg, { distanceFt, angleDeg, speedMph, type, traffic, puckMotion, oneTimer });

  return {
    type,
    handedness,
    speedMph,
    start,
    release: { x: release.x, y: release.y },
    target: { y: target.y, z: target.z },
    faceCos: fc.c,
    faceSin: fc.s,
    launch,
    spin,
    puckMotion,
    wob,
    traffic,
    oneTimer,
    passTicks,
    skaters,
    blade,
    redirect,
    readyTicks,
    approachTicks,
    windupTicks,
    releaseTick,
    predicted: cross ? { y: cross.y, z: cross.z } : null,
    distanceFt,
    angleDeg,
    xg,
    play: null,
  };
}
