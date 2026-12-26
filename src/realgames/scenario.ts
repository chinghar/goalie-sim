// A real shot as a scripted play: the shooter skates in the way the shot's tag says and shoots from the real spot.
import { DEFAULT_CONFIG, RINK } from '../sim/config';
import { clamp, datan2, dexp, PI } from '../sim/math';
import type { Play, PlayEvent } from '../sim/play';
import { makeScenario, type Scenario } from '../sim/scenario';
import { expectedGoal } from '../sim/shot';
import { DEKE_TYPES, hash, missTarget, unit } from '../shootout/daily';
import type { Hand, RealShot } from './types';

type ShotIn = Pick<RealShot, 'x' | 'y' | 'type' | 'rawType' | 'result' | 'missReason' | 'tag'>;

export const shotSeed = (segmentId: string, k: number): number => hash(`real#${segmentId}#${k}`);

/** This simulator's goal chance for a real shot (not real-world data); rebounds and rushes get a logit bump. */
export function realXg(shot: Pick<RealShot, 'x' | 'y' | 'type' | 'tag'>): number {
  const R = DEFAULT_CONFIG.realGames;
  const ddx = RINK.goalLineX - shot.x, ddy = shot.y < 0 ? -shot.y : shot.y;
  const p = expectedGoal(DEFAULT_CONFIG, {
    distanceFt: Math.sqrt(ddx * ddx + ddy * ddy),
    angleDeg: (datan2(ddy, ddx < 0.01 ? 0.01 : ddx) * 180) / PI,
    speedMph: R.speedMph[shot.type], type: shot.type, traffic: 'none', puckMotion: 'clean', oneTimer: false,
  });
  const bump = shot.tag === 'rebound' ? R.reboundXg : shot.tag === 'rush' ? R.rushXg : 0;
  // Adding to the logit multiplies the odds.
  const odds = (p / (1 - p)) * dexp(bump);
  return odds / (1 + odds);
}

export function shotScenario(shot: ShotIn, hand: Hand, seedKey: string, goalieHeightFt: number): Scenario {
  const R = DEFAULT_CONFIG.realGames;
  const x = clamp(shot.x, R.minX, R.maxX), y = clamp(shot.y, -R.maxY, R.maxY);
  const s = y >= 0 ? 1 : -1;
  const u = unit(seedKey);
  const deke = shot.rawType !== null && DEKE_TYPES.has(shot.rawType);
  // The skater's body; the puck rides about 1.7 ft ahead. A deke pulls the puck 3 ft across, so the body starts 3 ft wide.
  const bx = x - 1.7, by = deke ? y + s * 3 : y;
  const point = x < R.pointX;
  let path: { x: number; y: number; t: number }[], end: number;
  if (shot.tag === 'rush') {
    end = 2.2;
    const sx = Math.min(30, bx - 6);
    path = [{ x: sx, y: s * 8, t: 0 }, { x: (sx + bx) / 2, y: 0, t: 1.1 }, { x: bx, y: by, t: end }];
  } else if (shot.tag === 'cycle') {
    end = 1.8;
    path = point
      ? [{ x: 32, y: -s * 10, t: 0 }, { x: (32 + bx) / 2, y: (by - s * 10) / 2, t: 0.9 }, { x: bx, y: by, t: end }]
      : [{ x: 75, y: s * 22, t: 0 }, { x: (75 + bx) / 2, y: (s * 22 + by) / 2, t: 0.9 }, { x: bx, y: by, t: end }];
  } else if (shot.tag === 'faceoff') {
    end = 0.8;
    path = [{ x: bx - 4, y: by, t: 0 }, { x: bx, y: by, t: end }];
  } else {
    end = 0.6;
    path = [{ x: bx - 6, y: by, t: 0 }, { x: bx, y: by, t: end }];
  }
  const events: PlayEvent[] = [];
  if (deke) events.push({ kind: 'deke', t: end - 0.4, by: 'S', dy: -s * 3, chance: 1 });
  else if (u < 0.25 && (shot.tag === 'rush' || shot.tag === 'cycle')) events.push({ kind: 'fake', t: end - 0.4, by: 'S', chance: 1 });
  events.push({ kind: 'shot', t: end + 0.05, by: 'S' });

  // Build coordinated 5v5 teammates and defenders around the real NHL shooter, staying clear of the shot corridor.
  const gx = RINK.goalLineX;
  const segDx = gx - x, segDy = -y;
  const segLen2 = segDx * segDx + segDy * segDy || 1;
  const isRush = shot.tag === 'rush';
  const rawOthers: { id: string; team: 'att' | 'def'; x0: number; y0: number; x1: number; y1: number; rebound?: boolean }[] = [
    // Attacking teammates: weak-side driver, high-slot support, point D pair
    { id: 'A2', team: 'att', x0: isRush ? 34 : 68, y0: -s * 16, x1: 79, y1: -s * 10, rebound: true },
    { id: 'A3', team: 'att', x0: isRush ? 36 : 70, y0: -s * 4, x1: 77, y1: -s * 3, rebound: true },
    { id: 'A4', team: 'att', x0: isRush ? 26 : 48, y0: s * 16, x1: 52, y1: s * 14 },
    { id: 'A5', team: 'att', x0: isRush ? 26 : 48, y0: -s * 16, x1: 52, y1: -s * 14 },
    // Defending skaters: net-front boxout, strong-side gap, weak-side slot, point coverage
    { id: 'D1', team: 'def', x0: isRush ? 58 : 79, y0: -s * 7, x1: 81, y1: -s * 6 },
    { id: 'D2', team: 'def', x0: isRush ? 56 : 73, y0: s * 11, x1: 76, y1: s * 9 },
    { id: 'D3', team: 'def', x0: isRush ? 46 : 67, y0: -s * 12, x1: 71, y1: -s * 10 },
    { id: 'D4', team: 'def', x0: isRush ? 40 : 58, y0: s * 15, x1: 62, y1: s * 13 },
    { id: 'D5', team: 'def', x0: isRush ? 40 : 58, y0: -s * 14, x1: 62, y1: -s * 12 },
  ];
  const skaters: Play['skaters'] = [{ id: 'S', team: 'att', hand, path }];
  for (const o of rawOthers) {
    const px = clamp(o.x1, 26, gx - 5);
    const py = clamp(o.y1, -RINK.halfWidth + 3, RINK.halfWidth - 3);
    const proj = clamp(((px - x) * segDx + (py - y) * segDy) / segLen2, 0, 1);
    const lx = x + segDx * proj, ly = y + segDy * proj;
    if ((px - lx) * (px - lx) + (py - ly) * (py - ly) < 16) continue; // >= 4 ft clear of real shot lane
    if ((px - bx) * (px - bx) + (py - by) * (py - by) < 25) continue; // >= 5 ft clear of real shooter
    skaters.push({
      id: o.id, team: o.team, rebound: o.rebound,
      path: [{ x: clamp(o.x0, 20, gx - 6), y: clamp(o.y0, -RINK.halfWidth + 3, RINK.halfWidth - 3), t: 0 }, { x: px, y: py, t: end }],
    });
  }

  const play: Play = {
    name: 'Real shot', carrier: 'S',
    skaters,
    events, shooter: { skill: 4, tendency: 'mixed' }, random: { pos: 0, time: 0 },
  };
  const r = point ? unit(seedKey + '#traffic') : 1;
  return {
    ...makeScenario('slot', 'college'),
    goalieHeightFt,
    shotType: shot.type,
    target: shot.result === 'miss' ? missTarget(shot.missReason, s) : null,
    traffic: r < R.screenChance ? 'screen' : r < R.screenChance + R.tipChance ? 'tip' : 'none',
    puckMotion: 'clean',
    play,
  };
}
