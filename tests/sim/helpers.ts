import { DEFAULT_CONFIG, type SimConfig } from '../../src/sim/config';
import { makeScenario, type Scenario } from '../../src/sim/scenario';

export function scenario(over: Partial<Scenario> = {}): Scenario {
  return { ...makeScenario('slot', 'medium'), ...over };
}

export function noDrag(): SimConfig {
  return { ...DEFAULT_CONFIG, physics: { ...DEFAULT_CONFIG.physics, dragPerFt: 0 } };
}
