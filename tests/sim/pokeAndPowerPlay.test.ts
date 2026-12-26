import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, PART_NAMES, TICK_HZ } from '../../src/sim/config';
import { KEY, type InputState } from '../../src/sim/input';
import { compilePossession } from '../../src/sim/possession';
import { createRng } from '../../src/sim/rng';
import { makeScenario } from '../../src/sim/scenario';
import { createSim, getResult, step } from '../../src/sim/sim';
import { MAX_SKATERS, S_SIZE, S_SKATERS, SKATER_FIELDS, writeSnapshot } from '../../src/sim/snapshot';
import { gearColors, MASK_STYLES_ALL, PAD_STYLES_ALL, sanitizeGear } from '../../src/render/look';
import { gearShapes } from '../../src/render/gear';
import { GEAR_PRESETS } from '../../src/ui/gearPresets';

const idle = (): InputState => ({ keys: 0, aimLat: 0, aimH: 0 });

describe('Poke check (high-risk / high-reward stick lunge)', () => {
  it('extends the stick forward on rising edge, opens the five-hole slightly, and enforces cooldown', () => {
    const sim = createSim({ ...makeScenario('slot', 'college'), possession: null, ai5v5: false }, 101);
    const bladeIdx = PART_NAMES.indexOf('blade') * 6;
    const padLIdx = PART_NAMES.indexOf('padL') * 6 + 1;
    const padRIdx = PART_NAMES.indexOf('padR') * 6 + 1;

    step(sim, idle());
    const baseBladeFwd = sim.goalie.local[bladeIdx]!;
    const baseFiveHoleGap = sim.goalie.local[padRIdx]! - sim.goalie.local[padLIdx]!;

    // Rising edge triggers poke check
    step(sim, { keys: KEY.POKE, aimLat: 0, aimH: 0 });
    expect(sim.goalie.pokeTicks).toBeGreaterThan(0);
    expect(sim.goalie.pokeCooldownTicks).toBeGreaterThan(0);

    // Advance to mid-lunge (~0.11s)
    for (let i = 0; i < 24; i++) step(sim, { keys: KEY.POKE, aimLat: 0, aimH: 0 });
    expect(sim.goalie.local[bladeIdx]!).toBeGreaterThan(baseBladeFwd + 1.5);
    expect(sim.goalie.local[padRIdx]! - sim.goalie.local[padLIdx]!).toBeGreaterThan(baseFiveHoleGap + 0.15);

    // Holding KEY.POKE must not re-trigger after lunge ends
    for (let i = 0; i < Math.round(0.6 * TICK_HZ); i++) step(sim, { keys: KEY.POKE, aimLat: 0, aimH: 0 });
    expect(sim.goalie.pokeTicks).toBe(0);
  });

  it('cleanly strips a puck within stick-lunge reach', () => {
    const sim = createSim({ ...makeScenario('slot', 'college'), possession: null, ai5v5: false }, 202);
    // Advance into flight and place puck right in front of the goalie's crease within poke reach
    while (sim.phase !== 'flight' && sim.tick < 1500) step(sim, idle());
    expect(sim.phase).toBe('flight');
    sim.puck.x = sim.goalie.x + sim.goalie.fx * 4.0;
    sim.puck.y = sim.goalie.y + sim.goalie.fy * 4.0;
    sim.puck.z = 0.25;
    sim.puck.vx = 18;
    sim.puck.vy = 0;
    sim.puck.vz = 0;
    step(sim, { keys: KEY.POKE, aimLat: 0, aimH: 0 });
    expect(sim.poked).toBe(true);
    expect(sim.puck.vx).toBeLessThan(0); // puck cleanly knocked away from the crease
    while (!sim.outcome && sim.tick < 2000) step(sim, idle());
    expect(sim.outcome).toBe('save');
    expect(getResult(sim)?.poked).toBe(true);
  });
});

describe('5v4 Penalty Kill & 6v5 Empty-Net formations', () => {
  it('compiles 5v4 powerPlay5v4 with 5 umbrella attackers and 4 PK defenders', () => {
    const res = compilePossession(DEFAULT_CONFIG, 'powerPlay5v4', 'college', createRng(5401));
    expect(res.scenario).toBe('powerPlay5v4');
    const att = res.play.teams.filter((t) => t === 'att').length;
    const def = res.play.teams.filter((t) => t === 'def').length;
    expect(att).toBe(5);
    expect(def).toBe(4);
    expect(res.play.ids).toContain('PP_QB');
    expect(res.play.ids).toContain('PP_BUMP');
    expect(res.play.releaseTick).toBeGreaterThan(0);
  });

  it('compiles 6v5 emptyNet6v5 with 6 attackers, 5 defenders, and fits in render snapshot', () => {
    const res = compilePossession(DEFAULT_CONFIG, 'emptyNet6v5', 'pro', createRng(6501));
    expect(res.scenario).toBe('emptyNet6v5');
    const att = res.play.teams.filter((t) => t === 'att').length;
    const def = res.play.teams.filter((t) => t === 'def').length;
    expect(att).toBe(6);
    expect(def).toBe(5);
    expect(MAX_SKATERS).toBeGreaterThanOrEqual(10);

    const sim = createSim({ ...makeScenario('slot', 'pro'), possession: 'emptyNet6v5', ai5v5: true }, 6501);
    const snap = new Float64Array(S_SIZE);
    writeSnapshot(sim, snap);
    let visibleOthers = 0;
    for (let i = 0; i < MAX_SKATERS; i++) {
      if (snap[S_SKATERS + i * SKATER_FIELDS + 4]! > 0) visibleOthers++;
    }
    expect(visibleOthers).toBe(10); // 11 total skaters = 1 shooter + 10 others
  });
});

describe('Goalie Mask & Pad Customizer expansion', () => {
  it('sanitizes all padStyle and maskStyle options and builds valid geometries', () => {
    for (const padStyle of PAD_STYLES_ALL) {
      for (const maskStyle of MASK_STYLES_ALL) {
        const g = sanitizeGear({ ...GEAR_PRESETS.classic, padStyle, maskStyle });
        expect(g.padStyle).toBe(padStyle);
        expect(g.maskStyle).toBe(maskStyle);
        const shapes = gearShapes(gearColors(g));
        expect(shapes.parts.padL.attributes.position.count).toBeGreaterThan(0);
        expect(shapes.parts.head.attributes.position.count).toBeGreaterThan(0);
      }
    }
    expect(sanitizeGear({ padStyle: 'bogus', maskStyle: 'bogus' })).toEqual(GEAR_PRESETS.classic);
  });
});
