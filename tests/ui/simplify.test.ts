import { expect, test } from 'vitest';
import { ellipsoid, sculpt } from '../../src/render/sdf';
import { simplify, simplifyReady } from '../../src/render/simplify';

test('dropping triangles keeps a sculpted shape closed, shaded and on its surface', async () => {
  await simplifyReady;
  const ball = ellipsoid([0, 0, 0], [0.4, 0.3, 0.3]);
  const full = sculpt(ball, [-0.5, -0.4, -0.4], [0.5, 0.4, 0.4], 0.04);
  const thin = sculpt(ball, [-0.5, -0.4, -0.4], [0.5, 0.4, 0.4], 0.04, ball, (m) => simplify(m, m.idx.length / 6));
  expect(thin.idx.length).toBeLessThan(full.idx.length * 0.55);
  expect(thin.idx.length).toBeGreaterThan(full.idx.length * 0.3);
  expect(thin.ao.length).toBe(thin.pos.length / 3);
  expect(thin.nor.length).toBe(thin.pos.length);
  for (let i = 0; i < thin.pos.length; i += 3) expect(Math.abs(ball(thin.pos[i]!, thin.pos[i + 1]!, thin.pos[i + 2]!))).toBeLessThan(0.01);
  // Every edge is shared by exactly two triangles, once in each direction: no cracks.
  const edges = new Set<string>();
  for (let t = 0; t < thin.idx.length; t += 3) for (let k = 0; k < 3; k++) edges.add(`${thin.idx[t + k]},${thin.idx[t + ((k + 1) % 3)]}`);
  expect(edges.size).toBe(thin.idx.length);
  for (const e of edges) expect(edges.has(e.split(',').reverse().join(','))).toBe(true);
});
