import { describe, expect, it } from 'vitest';
import { DT, RINK } from '../../src/sim/config';
import { runReplay } from '../../src/sim/replay';
import { noDrag, scenario } from './helpers';

describe('puck flight timing', () => {
  it('with drag disabled, a 90 mph shot from 60 ft reaches the net in 0.45 s (+/- 0.01)', () => {
    for (const z of [0.3, 1.5, 3]) {
      const sc = scenario({ speedMph: 90, release: { x: RINK.goalLineX - 60, y: 0 }, target: { y: 0, z }, shotType: 'slap' });
      const { sim, result } = runReplay({ version: 1, seed: 5, scenario: sc, inputs: [] }, { config: noDrag(), noGoalie: true });
      expect(result?.outcome).toBe('goal');
      const t = (sim.lineCrossTick - sim.shot.releaseTick) * DT;
      expect(Math.abs(t - 0.45)).toBeLessThanOrEqual(0.01);
    }
  });

  it('drag slows the puck: the same shot arrives later with drag on', () => {
    const sc = scenario({ speedMph: 90, release: { x: RINK.goalLineX - 60, y: 0 }, target: { y: 0, z: 2 } });
    const a = runReplay({ version: 1, seed: 5, scenario: sc, inputs: [] }, { config: noDrag(), noGoalie: true }).sim;
    const b = runReplay({ version: 1, seed: 5, scenario: sc, inputs: [] }, { noGoalie: true }).sim;
    expect(b.lineCrossTick - b.shot.releaseTick).toBeGreaterThan(a.lineCrossTick - a.shot.releaseTick);
  });

  it('shots land on their aim point within 0.05 ft (drag and gravity compensated)', () => {
    const sc = scenario({ speedMph: 70, release: { x: 60, y: -15 }, target: { y: 2.2, z: 3.1 } });
    const { sim } = runReplay({ version: 1, seed: 5, scenario: sc, inputs: [] }, { noGoalie: true });
    expect(Math.abs(sim.shot.predicted!.y - 2.2)).toBeLessThan(0.05);
    expect(Math.abs(sim.shot.predicted!.z - 3.1)).toBeLessThan(0.05);
  });
});
