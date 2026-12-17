import { DT, MPH_TO_FPS, NET, RINK, TICK_HZ, type ShotType, type SimConfig } from './config';
import { clamp, datan2, dcos, dsin } from './math';
import { integratePuck, launchPuck, PUCK_REST_Z, type Puck } from './puck';
import { nextFloat, pick, range, type Rng } from './rng';
import type { Scenario } from './scenario';

export interface ResolvedShot {
  type: ShotType;
  handedness: 'L' | 'R';
  speedMph: number;
  start: { x: number; y: number };
  release: { x: number; y: number };
  target: { y: number; z: number };
  /** Facing of the shooter toward the net center, as cos/sin. */
  faceCos: number;
  faceSin: number;
  launch: { vx: number; vy: number; vz: number };
  readyTicks: number;
  approachTicks: number;
  windupTicks: number;
  releaseTick: number;
  /** Where the shot crosses the goal-line plane with no goalie, or null if it never gets there. */
  predicted: { y: number; z: number } | null;
}

/** Fly a puck alone until its center crosses x = goal line. Returns y, z and time (s), or null. */
export function ghostCross(cfg: SimConfig, x: number, y: number, vx: number, vy: number, vz: number): { y: number; z: number; t: number } | null {
  const pk: Puck = { x, y, z: PUCK_REST_Z, vx: 0, vy: 0, vz: 0, onIce: true };
  launchPuck(pk, vx, vy, vz);
  const gx = RINK.goalLineX;
  const maxTicks = cfg.timing.timeoutSeconds * TICK_HZ;
  for (let i = 0; i < maxTicks; i++) {
    const x0 = pk.x, y0 = pk.y, z0 = pk.z;
    integratePuck(pk, cfg.physics);
    if (x0 < gx && pk.x >= gx) {
      const f = (gx - x0) / (pk.x - x0);
      return { y: y0 + (pk.y - y0) * f, z: z0 + (pk.z - z0) * f, t: (i + f) * DT };
    }
    if (pk.vx <= 0) return null;
  }
  return null;
}

/** Launch velocity at `speed` that reaches the target, corrected for drag and gravity by re-flying. */
function solveLaunch(cfg: SimConfig, rx: number, ry: number, ty: number, tz: number, speed: number): { vx: number; vy: number; vz: number } {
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
    const hit = ghostCross(cfg, rx, ry, out.vx, out.vy, out.vz);
    if (!hit) break;
    ay += ty - hit.y;
    az += tz - hit.z;
  }
  return out;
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

export function resolveShot(cfg: SimConfig, sc: Scenario, rng: Rng): ResolvedShot {
  const preset = cfg.presets[sc.preset];
  const diff = cfg.difficulty[sc.difficulty];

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
  const noiseY = range(rng, -diff.aimNoise, diff.aimNoise);
  const noiseZ = range(rng, -diff.aimNoise, diff.aimNoise);

  const type = sc.shotType ?? rType;
  const t = cfg.shots[type];
  const speedMph = clamp(sc.speedMph ?? (t.minMph + (t.maxMph - t.minMph) * rSpeedU) * diff.speedScale, cfg.minMph, cfg.maxMph);
  const release = sc.release ?? rRelease;
  const target = sc.target ?? { y: rTarget.y + noiseY, z: Math.max(0.1, rTarget.z + noiseZ) };
  const start = { x: release.x + preset.approach[0], y: release.y + preset.approach[1] + rApproachY };

  const face = datan2(-release.y, RINK.goalLineX - release.x);
  const adx = release.x - start.x, ady = release.y - start.y;
  const approachDist = Math.sqrt(adx * adx + ady * ady);

  const readyTicks = Math.round((sc.readySeconds ?? cfg.shooter.readySeconds) * TICK_HZ);
  const approachTicks = Math.round((approachDist / preset.approachSpeed) * TICK_HZ);
  const windupTicks = Math.round(t.windup * diff.windupScale * TICK_HZ);
  const launch = solveLaunch(cfg, release.x, release.y, target.y, target.z, speedMph * MPH_TO_FPS);
  const cross = ghostCross(cfg, release.x, release.y, launch.vx, launch.vy, launch.vz);

  return {
    type,
    handedness: sc.handedness ?? rHand,
    speedMph,
    start,
    release: { x: release.x, y: release.y },
    target: { y: target.y, z: target.z },
    faceCos: dcos(face),
    faceSin: dsin(face),
    launch,
    readyTicks,
    approachTicks,
    windupTicks,
    releaseTick: readyTicks + approachTicks + windupTicks,
    predicted: cross ? { y: cross.y, z: cross.z } : null,
  };
}
