import { expect, test } from 'vitest';
import { AIM_UNITS_PER_FT } from '../../src/sim/config';
import { KEY } from '../../src/sim/input';
import { M_TO_FT, vrAimFromHands, vrControlsFromPads } from '../../src/ui/vrMath';

test('vrAimFromHands converts rig meters to sim aim units and picks the reaching hand', () => {
  const out = { active: false, lat: 0, h: 0 };
  vrAimFromHands(null, null, out);
  expect(out).toEqual({ active: false, lat: 0, h: 0 });

  // Left hand reaching high glove (-0.6 m left, 1.2 m up), right hand neutral (0.1 m, 0.85 m)
  vrAimFromHands({ x: -0.6, y: 1.2, z: -0.4 }, { x: 0.1, y: 0.85, z: -0.4 }, out);
  expect(out.active).toBe(true);
  expect(out.lat).toBe(Math.round(-0.6 * M_TO_FT * AIM_UNITS_PER_FT));
  expect(out.h).toBe(Math.round(1.2 * M_TO_FT * AIM_UNITS_PER_FT));

  // Right hand reaching far blocker (+0.8 m right, 0.6 m up) beats neutral left hand
  vrAimFromHands({ x: -0.1, y: 0.85, z: -0.4 }, { x: 0.8, y: 0.6, z: -0.4 }, out);
  expect(out.lat).toBeGreaterThan(2 * AIM_UNITS_PER_FT);

  // Clamps extreme values
  vrAimFromHands({ x: 5, y: -1, z: 0 }, null, out);
  expect(out.lat).toBe(4 * AIM_UNITS_PER_FT);
  expect(out.h).toBe(0);
});

test('vrControlsFromPads maps thumbsticks, trigger/grip, and A/B buttons', () => {
  const out = { keys: 0, next: false, replay: false };
  vrControlsFromPads([
    { axes: [0, 0, -0.8, -0.6], buttons: [{ pressed: true }, {}, {}, {}, { pressed: true }, {}] },
    { axes: [0, 0, 0, 0], buttons: [{}, {}, {}, {}, {}, { pressed: true }] },
  ], out);
  expect(out.keys).toBe(KEY.LEFT | KEY.OUT | KEY.BUTTERFLY);
  expect(out.next).toBe(true);
  expect(out.replay).toBe(true);

  vrControlsFromPads([{ axes: [0, 0, 0.1, -0.1], buttons: [] }], out);
  expect(out).toEqual({ keys: 0, next: false, replay: false });
});
