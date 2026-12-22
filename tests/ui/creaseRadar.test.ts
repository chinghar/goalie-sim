import { expect, test } from 'vitest';
import { computeRadar, RADAR, type RadarOut } from '../../src/ui/creaseRadarMath';

const fresh = (): RadarOut => ({ gx: 0, gy: 0, px: 0, py: 0, coneX1: 0, coneY1: 0, coneX2: 0, coneY2: 0, postEdge: 0, postTight: false });

test('computeRadar maps crease center and depth accurately', () => {
  const out = computeRadar(85, 0, 0, 69, 0, fresh()); // 4 ft out from goal line, centered; puck 20 ft out
  expect(out.gx).toBe(RADAR.cx);
  expect(out.gy).toBe(RADAR.goalY - 16);
  expect(out.px).toBe(RADAR.cx);
  expect(out.py).toBe(RADAR.pad); // clamped to top edge on true center line
  expect(out.postEdge).toBe(0);
  expect(out.coneY1).toBeLessThan(out.gy); // facing up (down-ice)
  expect(out.coneX1).toBeLessThan(out.gx);
  expect(out.coneX2).toBeGreaterThan(out.gx);
});

test('computeRadar detects left and right post anchoring and clamps far shots along angle', () => {
  const left = computeRadar(88, -3, -0.4, 79, -15, fresh());
  expect(left.postEdge).toBe(-1);
  expect(left.postTight).toBe(true);
  expect(left.px).toBe(RADAR.pad); // clamped to left edge
  expect(left.py).toBeLessThan(RADAR.goalY);

  const right = computeRadar(88, 3.1, 0.4, 79, 15, fresh());
  expect(right.postEdge).toBe(1);
  expect(right.postTight).toBe(true);
  expect(right.px).toBe(RADAR.w - RADAR.pad);
});
