import { expect, test } from 'vitest';
import { createParticles } from '../../src/render/broadcast/particles';
import { LOOK } from '../../src/render/look';

test('particles are drawn only while some are in the air, and the pool never grows', () => {
  const fx = createParticles();
  fx.step(0.016);
  expect(fx.mesh.visible).toBe(false);
  for (let i = 0; i < 200; i++) fx.burst(LOOK.effects.post, LOOK.effects.post.count, 80, 2, 0, -1, 0);
  fx.step(0.016);
  expect(fx.mesh.visible).toBe(true);
  const go = fx.mesh.geometry.getAttribute('aGo');
  expect(go.count).toBe(LOOK.effects.pool);
  for (let i = 0; i < go.count; i++) {
    expect(go.getW(i)).toBeGreaterThanOrEqual(LOOK.effects.post.life[0]);
    expect(go.getW(i)).toBeLessThanOrEqual(LOOK.effects.post.life[1]);
  }
  fx.step(LOOK.effects.post.life[1]);
  expect(fx.mesh.visible).toBe(false);
  fx.dispose();
});
