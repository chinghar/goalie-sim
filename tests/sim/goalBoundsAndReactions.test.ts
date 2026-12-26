import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, NET, PUCK, RINK, TICK_HZ } from '../../src/sim/config';
import { createGoalie, updateGoalie } from '../../src/sim/goalie';
import { KEY, type InputState } from '../../src/sim/input';
import { createLoosePuckState, stepLoosePuck } from '../../src/sim/loosePuck';
import { compilePossession } from '../../src/sim/possession';
import { integratePuck, launchPuck, makePuck } from '../../src/sim/puck';
import {
  clampPointOutsideGoal, collidePuckOutsideGoal, containPuckInsideGoal, isOutsideGoal, SKATER_GOAL_MARGIN,
} from '../../src/sim/rinkBounds';
import { createRng } from '../../src/sim/rng';
import { gearShapes } from '../../src/render/gear';
import { gearColors } from '../../src/render/look';
import { GEAR_PRESETS } from '../../src/ui/gearPresets';

describe('Hard goal-cage boundary, NHL loose-puck reactions & solid goalie body', () => {
  it('pushes penetrating coordinates strictly outside the goal cage with outward normals', () => {
    const out = new Float64Array(4);
    const gx = RINK.goalLineX;
    // Inside the net mouth
    expect(clampPointOutsideGoal(gx + 1.5, 0, SKATER_GOAL_MARGIN, out)).toBe(true);
    expect(isOutsideGoal(out[0]!, out[1]!, SKATER_GOAL_MARGIN)).toBe(true);
    expect(out[2]! * out[2]! + out[3]! * out[3]!).toBeCloseTo(1, 4);

    // Near the right post
    expect(clampPointOutsideGoal(gx + 0.5, NET.halfWidth + 0.4, SKATER_GOAL_MARGIN, out)).toBe(true);
    expect(isOutsideGoal(out[0]!, out[1]!, SKATER_GOAL_MARGIN)).toBe(true);

    // Clearly behind the net stays untouched
    expect(clampPointOutsideGoal(gx + NET.depth + SKATER_GOAL_MARGIN + 1.0, 0, SKATER_GOAL_MARGIN, out)).toBe(false);
  });

  it('keeps every skater strictly outside the goal cage across wraparounds and crease scrambles', () => {
    for (const scen of ['wraparound', 'reboundScramble', 'standardZone'] as const) {
      for (const seed of [11, 27, 43]) {
        const { play: cp } = compilePossession(DEFAULT_CONFIG, scen, 'college', createRng(seed));
        const frames = Math.floor(cp.track.length / (cp.n * 4));
        for (let t = 0; t < frames; t += 4) {
          for (let i = 0; i < cp.n; i++) {
            const o = (t * cp.n + i) * 4;
            expect(isOutsideGoal(cp.track[o]!, cp.track[o + 1]!, SKATER_GOAL_MARGIN)).toBe(true);
          }
        }
      }
    }
  });

  it('applies realistic NHL human reaction latency on sudden puck rebounds (faster when facing the puck)', () => {
    const { play: cp } = compilePossession(DEFAULT_CONFIG, 'reboundScramble', 'college', createRng(303));
    const pos = new Float64Array(cp.n * 4);
    for (let i = 0; i < cp.n; i++) {
      pos[i * 4] = 74;
      pos[i * 4 + 1] = (i - 4) * 4;
      // Skater 0 faces the puck (+X), skater 1 faces away (-X)
      pos[i * 4 + 2] = i === 0 ? 1 : -1;
      pos[i * 4 + 3] = 0;
    }
    const pk = makePuck(84, 0);
    launchPuck(pk, 50, 0, 0); // incoming shot
    const st = createLoosePuckState(cp, null);
    st.vx.fill(14);

    // Tick 1: record initial shot velocity
    stepLoosePuck(DEFAULT_CONFIG, cp, pos, pk, 0, false, st, 100, -1, false);
    // Tick 2: sudden pad rebound reversing puck direction!
    launchPuck(pk, -24, 18, 0);
    stepLoosePuck(DEFAULT_CONFIG, cp, pos, pk, 0, false, st, 101, -1, false);

    expect(st.reactUntil[0]!).toBeGreaterThan(101 + 24); // >= 0.10 s human reaction window
    expect(st.reactUntil[1]!).toBeGreaterThan(st.reactUntil[0]!); // facing away reacts slower than facing play
  });

  it('builds solid articulated goalie torso geometry (chest, shoulders, sleeves, collar, breezers)', () => {
    for (const preset of Object.values(GEAR_PRESETS)) {
      const shapes = gearShapes(gearColors(preset));
      expect(shapes.parts.torso.attributes.position.count).toBeGreaterThan(600);
      expect(shapes.parts.head.attributes.position.count).toBeGreaterThan(100);
    }
  });

  it('traps scored pucks strictly inside the 3D net cavity and blocks exterior pucks from passing through the mesh', () => {
    const R = PUCK.radius;
    // 1. High-speed angled roof goal: must never escape back, side, or top netting
    const pk = makePuck(RINK.goalLineX + NET.depth + 2.0, NET.halfWidth + 1.5);
    pk.z = NET.height + 1.2;
    launchPuck(pk, 90, 45, 25);
    containPuckInsideGoal(pk, 1);
    expect(pk.x).toBeLessThanOrEqual(RINK.goalLineX + NET.depth - R + 1e-6);
    expect(Math.abs(pk.y)).toBeLessThanOrEqual(NET.halfWidth - R + 1e-6);
    expect(pk.z).toBeLessThanOrEqual(NET.height - R + 1e-6);
    expect(pk.vx).toBeLessThanOrEqual(0);
    expect(pk.vy).toBeLessThanOrEqual(0);
    expect(pk.vz).toBeLessThanOrEqual(0);

    // 2. Live puck behind the net moving toward the back mesh must bounce off and stay outside
    const backPk = makePuck(RINK.goalLineX + NET.depth - 0.5, 0.4);
    backPk.z = 0.5;
    launchPuck(backPk, -30, 0, 0);
    const hitBack = collidePuckOutsideGoal(backPk, RINK.goalLineX + NET.depth + 1.0, 0.4, 0.5, 1);
    expect(hitBack).toBe(true);
    expect(backPk.x).toBeGreaterThanOrEqual(RINK.goalLineX + NET.depth + R - 1e-6);
    expect(backPk.vx).toBeGreaterThan(0);

    // 3. Live puck entering through the open front mouth is NOT blocked (legal goal)
    const frontPk = makePuck(RINK.goalLineX + 0.5, 0);
    frontPk.z = 1.0;
    launchPuck(frontPk, 80, 0, 0);
    const hitFront = collidePuckOutsideGoal(frontPk, RINK.goalLineX - 1.0, 0, 1.0, 1);
    expect(hitFront).toBe(false);
  });

  it('keeps a scored puck in the net until it stops, at both ends', () => {
    for (const side of [1, -1] as const) for (const [y, z, vx, vy, vz] of [
      [2.2, 3.4, 150, 0, 5], [0, 0.3, 125, 0, 0], [1.3, 1.6, 95, 60, 0], [-0.8, 0.9, 24, 0, 9], [0, 3.8, 130, 0, 30], [2.5, 1, 170, -80, 0], [0, 0.05, 12, 0, 0],
    ] as const) {
      const pk = makePuck(side * (RINK.goalLineX + 0.1), y);
      launchPuck(pk, side * vx, vy, vz);
      pk.z = z;
      let out = 0;
      for (let t = 0; t < 3 * TICK_HZ; t++) {
        integratePuck(pk, DEFAULT_CONFIG.physics, DEFAULT_CONFIG.puckMotion.vertFrac);
        containPuckInsideGoal(pk, side);
        out = Math.max(out, RINK.goalLineX - pk.x * side);
      }
      expect(out).toBeLessThanOrEqual(0);
      expect(Math.abs(pk.vx) + Math.abs(pk.vy)).toBeLessThan(0.5);
    }
  });

  it('gives butterfly slides lower-friction glide momentum than upright skate-edge stops', () => {
    const gSlide = createGoalie(DEFAULT_CONFIG, DEFAULT_CONFIG.goalie.heightFt);
    const gUpright = createGoalie(DEFAULT_CONFIG, DEFAULT_CONFIG.goalie.heightFt);
    const pushSlide: InputState = { keys: KEY.BUTTERFLY | KEY.RIGHT, aimLat: 0, aimH: 0 };
    const pushUp: InputState = { keys: KEY.RIGHT, aimLat: 0, aimH: 0 };
    const coastSlide: InputState = { keys: KEY.BUTTERFLY, aimLat: 0, aimH: 0 };
    const coastUp: InputState = { keys: 0, aimLat: 0, aimH: 0 };

    // Build identical initial lateral velocity
    for (let t = 0; t < 40; t++) {
      updateGoalie(gSlide, pushSlide, false, 60, 0, DEFAULT_CONFIG, [], t);
      updateGoalie(gUpright, pushUp, false, 60, 0, DEFAULT_CONFIG, [], t);
    }
    gSlide.vy = 8;
    gUpright.vy = 8;
    const ySlide0 = gSlide.y;
    const yUp0 = gUpright.y;

    // Release movement keys: butterfly pad glide should carry farther than upright skate-edge stop
    for (let t = 40; t < 80; t++) {
      updateGoalie(gSlide, coastSlide, false, 60, 0, DEFAULT_CONFIG, [], t);
      updateGoalie(gUpright, coastUp, false, 60, 0, DEFAULT_CONFIG, [], t);
    }
    expect(gSlide.y - ySlide0).toBeGreaterThan(gUpright.y - yUp0);
  });
});
