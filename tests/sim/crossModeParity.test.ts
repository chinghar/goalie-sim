import { describe, expect, it } from 'vitest';
import { createOvertimeSim, stepOvertime, writeOvertimeSnapshot } from '../../src/ot/sim';
import { DEFAULT_CONFIG } from '../../src/sim/config';
import { KEY, type InputState } from '../../src/sim/input';
import { chase, newSkate, stepSkate } from '../../src/sim/skate';
import { S_SIZE, S_SKATERS, SKATER_FIELDS } from '../../src/sim/snapshot';

describe('cross-mode skating, shooting, and goalie parity', () => {
  it('shared skating engine: speed comes from pushes, a reversal takes a stop, and facing stays a unit vector', () => {
    const K = DEFAULT_CONFIG.skating, k = newSkate(0, 1, 0);
    let ahead = 0;
    for (let t = 0; t < 480; t++) {
      stepSkate(k, 26, 0, 26, 1, 0, true, K);
      if (t === 24) ahead = k.vx;
      expect(Math.hypot(k.vx, k.vy)).toBeLessThanOrEqual(26 * K.topOverCap);
    }
    expect(ahead).toBeGreaterThan(0);
    expect(ahead).toBeLessThan(8); // 0.1 s in: still getting going
    expect(k.vx).toBeGreaterThan(20); // 2 s in: near top speed

    const fast = k.vx;
    stepSkate(k, -26, 0, 26, -1, 0, false, K);
    expect(k.vx).toBeGreaterThan(fast - 0.5); // no snapping
    let ticks = 0;
    while (k.vx > 0 && ticks < 960) { stepSkate(k, -26, 0, 26, -1, 0, false, K); ticks++; }
    expect(ticks / 240).toBeGreaterThan(0.4);
    expect(ticks / 240).toBeLessThan(1.6);
    expect(Math.hypot(k.fc, k.fs)).toBeCloseTo(1, 8);
    expect(Math.hypot(k.hc, k.hs)).toBeCloseTo(1, 8);
  });

  it('a chaser matches the speed of a sliding puck instead of racing past it', () => {
    const K = DEFAULT_CONFIG.skating, k = newSkate(0, 1, 0), out = new Float64Array(2);
    let x = 0, puck = 18, near = 99, past = -99;
    for (let t = 0; t < 960 && near > 3; t++) {
      if (!chase(puck - x, 0, 15, 0, 27, K, out)) { out[0] = 27; out[1] = 0; }
      stepSkate(k, out[0]!, out[1]!, 27, 1, 0, true, K);
      x += k.mx / 240; puck += 15 / 240;
      near = Math.min(near, Math.abs(puck - x)); past = Math.max(past, x - puck);
    }
    expect(near).toBeLessThanOrEqual(3);
    expect(past).toBeLessThan(0);
    expect(k.vx - 15).toBeLessThan(13);
  });

  it('3-on-3 Overtime exports visible shot/pass follow-through animations (anim > 0) and uses shared config', () => {
    const ot = createOvertimeSim(4042, 'college', DEFAULT_CONFIG);
    const snap = new Float64Array(S_SIZE);
    let sawAnim = false;
    for (let t = 0; t < 3600 && ot.phase !== 'goal'; t++) {
      stepOvertime(ot, null);
      writeOvertimeSnapshot(ot, snap);
      for (let i = 0; i < 6; i++) {
        const anim = snap[S_SKATERS + i * SKATER_FIELDS + 5]!;
        if (anim > 0.25) sawAnim = true;
      }
    }
    expect(sawAnim).toBe(true);
    expect(ot.stats.passes + ot.stats.shotsOnGoal).toBeGreaterThan(2);
  });

  it('3-on-3 Overtime supports goalie poke check (KEY.POKE) to clear a loose crease puck', () => {
    const ot = createOvertimeSim(4042, 'college', DEFAULT_CONFIG);
    // Place puck directly in front of the Home goalie (+89) as a live loose puck.
    ot.phase = 'live';
    ot.puckState = 'loose';
    ot.carrier = -1;
    ot.puck.x = ot.homeGoalie.x - 2.4;
    ot.puck.y = ot.homeGoalie.y;
    ot.puck.z = 0.08;
    ot.puck.vx = 2;
    ot.puck.vy = 0;
    ot.puck.vz = 0;
    // Move skaters back so nobody interferes with the crease poke check.
    for (const k of ot.skaters) { k.x = 0; k.y = 0; }

    const pokeInp: InputState = { keys: KEY.POKE, aimLat: 0, aimH: 0 };
    stepOvertime(ot, pokeInp);
    // Poke check launches the puck firmly away from the net (-X direction).
    expect(ot.puck.vx).toBeLessThan(-20);
  });
});
