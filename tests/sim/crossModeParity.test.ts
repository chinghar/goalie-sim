import { describe, expect, it } from 'vitest';
import { createOvertimeSim, stepOvertime, writeOvertimeSnapshot } from '../../src/ot/sim';
import { DEFAULT_CONFIG } from '../../src/sim/config';
import { KEY, type InputState } from '../../src/sim/input';
import { blendSkaterFacing, stepSkaterVelocity } from '../../src/sim/skaterMove';
import { S_SIZE, S_SKATERS, SKATER_FIELDS } from '../../src/sim/snapshot';

describe('cross-mode skating, shooting, and goalie parity', () => {
  it('shared skater locomotion helper caps speed, applies braking, and blends facing deterministically', () => {
    const out = new Float64Array(2);
    // Acceleration from rest stays strictly within speedCap and moves toward desired direction.
    stepSkaterVelocity(0, 0, 40, 0, 26, true, false, DEFAULT_CONFIG.skating, out);
    expect(out[0]!).toBeGreaterThan(0);
    expect(out[0]!).toBeLessThanOrEqual(26);
    expect(out[1]!).toBe(0);

    // Reversing from high speed decelerates smoothly without snapping instantaneously.
    stepSkaterVelocity(20, 0, -20, 0, 26, false, false, DEFAULT_CONFIG.skating, out);
    expect(out[0]!).toBeLessThan(20);
    expect(out[0]!).toBeGreaterThan(18);

    // Facing blend keeps unit length.
    blendSkaterFacing(1, 0, 0, 1, DEFAULT_CONFIG.skating.faceBlend, out);
    const len = Math.hypot(out[0]!, out[1]!);
    expect(len).toBeCloseTo(1, 8);
    expect(out[1]!).toBeGreaterThan(0);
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
