import { expect, test } from 'vitest';
import { createHeadFilter, findFaceCenter } from '../../src/ui/headTrackMath';

function makeFrame(w: number, h: number, patch?: { x0: number; y0: number; x1: number; y1: number; rgb: [number, number, number] }) {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const hit = patch && x >= patch.x0 && x < patch.x1 && y >= patch.y0 && y < patch.y1;
      buf[i] = hit ? patch.rgb[0] : 20;
      buf[i + 1] = hit ? patch.rgb[1] : 30;
      buf[i + 2] = hit ? patch.rgb[2] : 40;
      buf[i + 3] = 255;
    }
  }
  return buf;
}

test('findFaceCenter detects a skin-toned region and rejects blank/dark frames', () => {
  expect(findFaceCenter(makeFrame(64, 48), 64, 48)).toBeNull();
  const c = findFaceCenter(makeFrame(64, 48, { x0: 24, y0: 16, x1: 40, y1: 32, rgb: [210, 165, 135] }), 64, 48);
  expect(c).not.toBeNull();
  expect(c!.x).toBeCloseTo(0.5, 1);
  expect(c!.y).toBeCloseTo(0.5, 1);

  const left = findFaceCenter(makeFrame(64, 48, { x0: 8, y0: 16, x1: 24, y1: 32, rgb: [165, 115, 85] }), 64, 48);
  expect(left).not.toBeNull();
  expect(left!.x).toBeLessThan(0.35);
});

test('createHeadFilter calibrates on first face, mirrors lean, respects deadzone, recenters, and decays on loss', () => {
  const f = createHeadFilter();
  // First sample sets the baseline center -> zero offset.
  expect(f.update({ x: 0.5, y: 0.5 }, 1)).toEqual({ leanY: 0, leanZ: 0, yaw: -0, pitch: 0 });
  // Tiny movement inside deadzone stays zero.
  expect(f.update({ x: 0.505, y: 0.5 }, 1).leanY).toBe(0);
  // Leaning right moves raw.x left (< 0.5) -> positive leanY (right), negative yaw (turn right).
  let out = f.update({ x: 0.3, y: 0.4 }, 1);
  for (let i = 0; i < 15; i++) out = f.update({ x: 0.3, y: 0.4 }, 1);
  expect(out.leanY).toBeGreaterThan(0.15);
  expect(out.leanZ).toBeGreaterThan(0.05);
  expect(out.yaw).toBeLessThan(-0.08);
  expect(out.pitch).toBeGreaterThan(0.02);
  // Half strength scales proportionally.
  const half = f.update({ x: 0.3, y: 0.4 }, 0.5);
  expect(Math.abs(half.leanY / out.leanY - 0.5)).toBeLessThan(0.05);
  // Recenter zeroes at the new position.
  f.recenter();
  expect(f.update({ x: 0.3, y: 0.4 }, 1).leanY).toBe(0);
  // Move again, then lose tracking -> decays back toward zero.
  for (let i = 0; i < 10; i++) out = f.update({ x: 0.1, y: 0.4 }, 1);
  const peak = out.leanY;
  for (let i = 0; i < 25; i++) out = f.update(null, 1);
  expect(out.leanY).toBeLessThan(peak * 0.4);
});
