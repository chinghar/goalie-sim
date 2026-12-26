import { describe, expect, it } from 'vitest';
import { AIM_UNITS_PER_FT, BLOCKER, DEFAULT_CONFIG, GLOVE } from '../../src/sim/config';
import { createGoalie, updateGoalie } from '../../src/sim/goalie';
import { KEY } from '../../src/sim/input';
import { makeScenario } from '../../src/sim/scenario';
import { createSim, step } from '../../src/sim/sim';
import { scenario } from './helpers';

describe('live skate audio, ref whistle, and cooperative dual-hand controls', () => {
  it('emits periodic skate sounds during 5v5 possession and a ref whistle on save/cover', () => {
    const sim = createSim(makeScenario('slot', 'college'), 12);
    while (sim.tick < sim.shot.releaseTick) step(sim, { keys: 0, aimLat: 0, aimH: 0 });
    const skateCount = sim.events.filter((e) => e.kind === 'skate').length;
    expect(skateCount).toBeGreaterThanOrEqual(2);

    // Covered save emits a whistle event.
    const sc = scenario({ release: { x: 65, y: 0 }, target: { y: 0.8, z: 0.3 }, speedMph: 65 });
    const cov = createSim(sc, 5);
    let hit = false;
    while (cov.phase !== 'done' && cov.tick < 2000) {
      if (cov.contactPart >= 0) hit = true;
      step(cov, { keys: hit ? (KEY.BUTTERFLY | KEY.COVER) : KEY.BUTTERFLY, aimLat: 0, aimH: 0 });
    }
    expect(cov.events.some((e) => e.kind === 'whistle')).toBe(true);
  });

  it('cooperative dual-hand tracking raises the off-hand along with high aim', () => {
    const g = createGoalie(DEFAULT_CONFIG, DEFAULT_CONFIG.goalie.heightFt);
    const restBlockerZ = g.local[BLOCKER * 6 + 2]!;
    const events: never[] = [];
    // Aim high on the glove side (-y, high z): glove tracks high AND blocker rises cooperatively.
    const input = { keys: 0, aimLat: Math.round(-1.5 * AIM_UNITS_PER_FT), aimH: Math.round(4.0 * AIM_UNITS_PER_FT) };
    for (let t = 0; t < 120; t++) updateGoalie(g, input, true, 60, 0, DEFAULT_CONFIG, events, t);
    expect(g.local[GLOVE * 6 + 2]!).toBeGreaterThan(3.5);
    expect(g.local[BLOCKER * 6 + 2]!).toBeGreaterThan(restBlockerZ + 0.4);
  });
});
