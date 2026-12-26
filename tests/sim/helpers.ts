import { DEFAULT_CONFIG, type SimConfig } from '../../src/sim/config';
import { makeScenario, type Scenario } from '../../src/sim/scenario';

export function scenario(over: Partial<Scenario> = {}): Scenario {
  // Plain shots by default: no traffic, clean puck. Tests that need them say so.
  return { ...makeScenario('slot', 'college'), traffic: 'none', puckMotion: 'clean', ...over };
}

export function noDrag(): SimConfig {
  return { ...DEFAULT_CONFIG, physics: { ...DEFAULT_CONFIG.physics, dragPerFt: 0 } };
}
