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
});
