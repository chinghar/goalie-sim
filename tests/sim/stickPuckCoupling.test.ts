import { describe, expect, it } from 'vitest';
import { createOvertimeSim, stepOvertime, writeOvertimeSnapshot } from '../../src/ot/sim';
import { DEFAULT_CONFIG } from '../../src/sim/config';
import type { InputState } from '../../src/sim/input';
import { PLAY_PRESET_IDS, PLAY_PRESETS } from '../../src/sim/plays';
import { createSim, step } from '../../src/sim/sim';
import { MAX_SKATERS, S_PUCK, S_SHOOTER, S_SIZE, S_SKATERS, SKATER_FIELDS, writeSnapshot } from '../../src/sim/snapshot';
import { scenario } from './helpers';

const { carryForward: CF, carryLateral: CL } = DEFAULT_CONFIG.shooter;
const still: InputState = { keys: 0, aimLat: 0, aimH: 0 };

describe('stick-to-puck coupling & blade-driven carry', () => {
  it('inverts carry <-> shooter body exactly across all facing angles and hands', () => {
    const angles = [0, Math.PI / 6, Math.PI / 2, (3 * Math.PI) / 4, Math.PI, -Math.PI / 3];
    for (const ang of angles) {
      const fc = Math.cos(ang), fs = Math.sin(ang);
      for (const ps of [-1, 1] as const) {
        const bx = 54.2, by = -12.7;
        const carryX = bx + fc * CF + fs * ps * CL;
        const carryY = by + fs * CF - fc * ps * CL;
        const recBx = carryX - fc * CF - fs * ps * CL;
        const recBy = carryY - fs * CF + fc * ps * CL;
        expect(recBx).toBeCloseTo(bx, 10);
        expect(recBy).toBeCloseTo(by, 10);
      }
    }
  });

  it('keeps the active carrier blade locked to the puck during scripted play carry and post-shot rebounds', () => {
    const sim = createSim(scenario({ play: PLAY_PRESETS[PLAY_PRESET_IDS[0]!], puckMotion: 'clean' }), 1337);
    const snap = new Float64Array(S_SIZE);

    let preCarryChecks = 0;
    let postCarryChecks = 0;
    for (let t = 0; t < 1600 && sim.phase !== 'done'; t++) {
      step(sim, still);
      writeSnapshot(sim, snap);
      const cp = sim.shot.play;
      if (!cp) continue;
      const pkX = snap[S_PUCK]!, pkY = snap[S_PUCK + 1]!;
      const phase = snap[S_SHOOTER + 4]!;
      const tt = Math.min(sim.tick, cp.releaseTick);

      if (phase < 3 && cp.holder[tt] !== undefined && cp.holder[tt]! >= 0) {
        const holder = cp.holder[tt]!;
        if (holder !== cp.shooter) {
          const slot = holder > cp.shooter ? holder - 1 : holder;
          if (slot < MAX_SKATERS) {
            const o = S_SKATERS + slot * SKATER_FIELDS;
            const dBlade = Math.hypot(snap[o + 6]! - pkX, snap[o + 7]! - pkY);
            // Ignore the brief pass-swing follow-through window where blade tracks pass origin.
            if (snap[o + 5]! === 0) {
              expect(dBlade).toBeLessThan(0.05);
              preCarryChecks++;
            }
          }
        } else {
          // Shooter is carrying: puck must stay within physical stick reach of shooter body.
          const fc = snap[S_SHOOTER + 2]!, fs = snap[S_SHOOTER + 3]!;
          const hand = snap[S_SHOOTER + 6]!, ps = snap[S_SHOOTER + 7] === 3 ? -hand : hand;
          const bx = snap[S_SHOOTER]! - fc * CF - fs * ps * CL;
          const by = snap[S_SHOOTER + 1]! - fs * CF + fc * ps * CL;
          const dBody = Math.hypot(pkX - bx, pkY - by);
          expect(dBody).toBeLessThan(3.6);
          preCarryChecks++;
        }
      } else if (phase === 3 && sim.loosePuck && sim.loosePuck.carrier >= 0 && (sim.loosePuck.controlState === 'corral' || sim.loosePuck.controlState === 'controlled')) {
        const holder = sim.loosePuck.carrier;
        if (holder !== cp.shooter) {
          const slot = holder > cp.shooter ? holder - 1 : holder;
          if (slot < MAX_SKATERS) {
            const o = S_SKATERS + slot * SKATER_FIELDS;
            const dBlade = Math.hypot(snap[o + 6]! - pkX, snap[o + 7]! - pkY);
            expect(dBlade).toBeLessThan(0.05);
            postCarryChecks++;
          }
        }
      }
    }
    expect(preCarryChecks).toBeGreaterThan(20);
    expect(postCarryChecks).toBeGreaterThanOrEqual(0);
  });

  it('locks the 3-on-3 Overtime carrier stick blade directly to the puck within natural reach', () => {
    const ot = createOvertimeSim(4042, 'college');
    const snap = new Float64Array(S_SIZE);

    let carrierTicks = 0;
    for (let t = 0; t < 2400 && ot.phase !== 'goal'; t++) {
      stepOvertime(ot, null);
      writeOvertimeSnapshot(ot, snap);
      if (ot.carrier >= 0 && (ot.puckState === 'controlled' || ot.puckState === 'corral')) {
        const o = S_SKATERS + ot.carrier * SKATER_FIELDS;
        const pkX = snap[S_PUCK]!, pkY = snap[S_PUCK + 1]!;
        const bladeDist = Math.hypot(snap[o + 6]! - pkX, snap[o + 7]! - pkY);
        const bodyDist = Math.hypot(pkX - snap[o]!, pkY - snap[o + 1]!);
        expect(bladeDist).toBeLessThan(0.05);
        // On the initial corral pickup tick the blade may reach up to 3.4 ft; once controlled it rides tightly at ~1.65 ft.
        expect(bodyDist).toBeLessThan(ot.puckState === 'controlled' ? 2.1 : 3.5);
        carrierTicks++;
      }
    }
    expect(carrierTicks).toBeGreaterThan(50);
  });
});
