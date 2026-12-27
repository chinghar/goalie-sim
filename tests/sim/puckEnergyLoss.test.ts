import { createPuckPrediction, updatePuckPrediction } from '../../src/sim/puckPredict';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, RINK } from '../../src/sim/config';
import {
  boardBounce, integratePuck, launchPuck, makePuck, resolveSurfaceCollision, type CollisionTelemetry,
} from '../../src/sim/puck';

function emptyTelemetry(): CollisionTelemetry {
  return { surface: 'none', inSpeed: 0, outSpeed: 0, restitution: 0, energyRetainedPct: 0, nx: 0, ny: 0, nz: 0, surfaceMoving: false };
}

describe('Puck collision energy loss & surface-specific restitution', () => {
  it('never injects kinetic energy on stationary surfaces (head-on & glancing, even with steering)', () => {
    const E = DEFAULT_CONFIG.equipment;
    const surfaces: [string, number, number, number][] = [
      ['post', DEFAULT_CONFIG.physics.frameRestitution, 0, 0],
      ['blocker', E.blocker.e, E.blocker.mu, E.blockerSteer],
      ['padL', E.padL.e, E.padL.mu, 0.11],
      ['torso', E.torso.e, E.torso.mu, 0],
      ['gloveRim', E.gloveRim.e, E.gloveRim.mu, 0],
      ['blade', E.blade.e, E.blade.mu, 0.14],
    ];

    for (const [name, e, mu, steerFrac] of surfaces) {
      for (const [vx, vy] of [[100, 0], [80, 45], [30, 30], [0.4, 0]] as const) {
        const pk = makePuck(80, 0);
        launchPuck(pk, vx, vy, 0);
        const tel = emptyTelemetry();
        const inSpd = Math.sqrt(vx * vx + vy * vy);
        resolveSurfaceCollision(pk, -1, 0, 0, 0, 0, 0, e, mu, 0, steerFrac * vx, E.minSeparation, name, tel);
        expect(tel.outSpeed).toBeLessThanOrEqual(inSpd + 1e-6);
        expect(tel.energyRetainedPct).toBeLessThanOrEqual(100.01);
        expect(tel.surfaceMoving).toBe(false);
      }
    }
  });

  it('produces distinctly different energy retention across chest < pads < blocker < goalpost', () => {
    const E = DEFAULT_CONFIG.equipment;
    const hit = (e: number, mu: number, name: string) => {
      const pk = makePuck(80, 0);
      launchPuck(pk, 100, 15, 0);
      const tel = emptyTelemetry();
      resolveSurfaceCollision(pk, -1, 0, 0, 0, 0, 0, e, mu, 0, 0, 0, name, tel);
      return tel.energyRetainedPct;
    };

    const chestKE = hit(E.torso.e, E.torso.mu, 'torso');
    const padKE = hit(E.padL.e, E.padL.mu, 'padL');
    const blockerKE = hit(E.blocker.e, E.blocker.mu, 'blocker');
    const postKE = hit(DEFAULT_CONFIG.physics.frameRestitution, 0, 'post');

    expect(chestKE).toBeLessThan(8); // chest absorbs >92% of kinetic energy
    expect(padKE).toBeGreaterThan(chestKE);
    expect(blockerKE).toBeGreaterThan(padKE);
    expect(postKE).toBeGreaterThan(blockerKE);
    expect(postKE).toBeLessThan(70); // even steel posts lose energy
  });

  it('transfers momentum accurately when a moving blocker/stick strikes the puck and ignores separating contacts', () => {
    const pk = makePuck(80, 0);
    launchPuck(pk, 40, 0, 0);
    const tel = emptyTelemetry();
    // Moving blocker punching forward (-x) into incoming puck (+x)
    resolveSurfaceCollision(pk, -1, 0, 0, -18, 0, 0, DEFAULT_CONFIG.equipment.blocker.e, DEFAULT_CONFIG.equipment.blocker.mu, 0, 0, 0, 'blocker', tel);
    expect(tel.surfaceMoving).toBe(true);
    expect(pk.vx).toBeLessThan(-35); // moving equipment adds real outgoing velocity

    // Second call while already separating (pk.vx < 0, normal = -1 -> vn > 0) must do nothing!
    const vxAfter = pk.vx;
    const imp2 = resolveSurfaceCollision(pk, -1, 0, 0, 0, 0, 0, 0.5, 0.2, 0, 0, 0, 'blocker', tel);
    expect(imp2).toBe(0);
    expect(pk.vx).toBe(vxAfter);
  });

  it('decays successive ice bounces cleanly and loses realistic energy + adds spin on board impacts', () => {
    // Successive ice bounces settle to onIce = true rather than bouncing forever
    const pk = makePuck(50, 0);
    launchPuck(pk, 35, 0, 18, 40);
    let bounceHeights: number[] = [];
    let prevVz = pk.vz;
    for (let t = 0; t < 1200 && !pk.onIce; t++) {
      integratePuck(pk, DEFAULT_CONFIG.physics);
      if (prevVz <= 0 && pk.vz > 0) bounceHeights.push(pk.vz);
      prevVz = pk.vz;
    }
    expect(pk.onIce).toBe(true);
    expect(bounceHeights.length).toBeGreaterThanOrEqual(1);
    if (bounceHeights.length >= 2) {
      expect(bounceHeights[1]!).toBeLessThan(bounceHeights[0]! * 0.35);
    }

    // Glancing board impact loses speed and induces spin
    const bp = makePuck(0, RINK.halfWidth + 0.2);
    launchPuck(bp, 50, 40, 0, 0);
    const inSpd = Math.sqrt(bp.vx * bp.vx + bp.vy * bp.vy);
    const impact = boardBounce(bp, DEFAULT_CONFIG.physics);
    const outSpd = Math.sqrt(bp.vx * bp.vx + bp.vy * bp.vy);
    expect(impact).toBeCloseTo(40, 2);
    expect(outSpd).toBeLessThan(inSpd * 0.9);
    expect(Math.abs(bp.spin)).toBeGreaterThan(5);
  });

  it('boards and glass deaden the puck, never add energy, and are predicted the same way', () => {
    const phys = DEFAULT_CONFIG.physics;
    // The share of speed kept: head-on, at 60 degrees and at 10 degrees to the boards.
    for (const [deg, lo, hi] of [[90, 0.35, 0.45], [60, 0.5, 0.6], [10, 0.8, 1]] as const) {
      const a = (deg * Math.PI) / 180, pk = makePuck(0, RINK.halfWidth + 0.1);
      launchPuck(pk, 88 * Math.cos(a), 88 * Math.sin(a), 0);
      boardBounce(pk, phys);
      const kept = Math.hypot(pk.vx, pk.vy) / 88;
      expect(kept).toBeGreaterThanOrEqual(lo);
      expect(kept).toBeLessThanOrEqual(hi);
    }
    const still = { ...phys, dragPerFt: 0, iceFriction: 0 }; // only the bounce changes the speed
    for (const [x, y, vx, vy, vz] of [
      [0, 42.4, 10, 60, 0], [0, -42.4, 80, -8, 0], [99.9, 5, 70, 20, 0], [99.9, 0, 90, 0, 12], [92, 35, 50, 50, 0], [92, 35, 60, -10, -6],
    ] as const) {
      const pk = makePuck(x, y);
      launchPuck(pk, vx, vy, vz);
      if (vz !== 0) { pk.onIce = false; pk.vz = vz; pk.z = 5; }
      const pred = createPuckPrediction();
      updatePuckPrediction(pred, pk, still, 0, true);
      pk.x += pk.vx * pred.ptsT[0]!; pk.y += pk.vy * pred.ptsT[0]!; // the prediction moves one step, then bounces
      expect(boardBounce(pk, phys)).toBeGreaterThan(0);
      expect(Math.hypot(pk.vx, pk.vy, pk.vz)).toBeLessThan(Math.hypot(vx, vy, vz));
      expect(Math.abs(pk.vz)).toBeCloseTo(Math.abs(vz) * phys.boardVerticalKeep, 6);
      const dt = pred.ptsT[1]! - pred.ptsT[0]!;
      expect((pred.ptsX[1]! - pred.ptsX[0]!) / dt).toBeCloseTo(pk.vx, 6);
      expect((pred.ptsY[1]! - pred.ptsY[0]!) / dt).toBeCloseTo(pk.vy, 6);
    }
  });

  it('a rim still comes out of the corner', () => {
    let sum = 0;
    const gaps = [0.5, 1, 2, 3, 5, 8];
    for (const gap of gaps) {
      const pk = makePuck(60, RINK.halfWidth - gap - 0.13);
      launchPuck(pk, 88, 0, 0);
      let t = 0;
      while (pk.y > RINK.halfWidth - RINK.cornerRadius && t++ < 1200) { integratePuck(pk, DEFAULT_CONFIG.physics); boardBounce(pk, DEFAULT_CONFIG.physics); }
      expect(t).toBeLessThan(1200);
      sum += Math.hypot(pk.vx, pk.vy);
    }
    expect(sum / gaps.length).toBeGreaterThan(88 * 0.5);
  });
});
