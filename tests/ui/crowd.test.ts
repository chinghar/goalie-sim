import { expect, it } from 'vitest';
import { LOOK } from '../../src/render/look';
import { coatFor } from '../../src/render/LowStage';
import { isHomeFan, resolveCrowdKits } from '../../src/render/broadcast/Crowd';

it('the crowd wears the home colour, a few the visitors\', and hardly anyone anything else', () => {
  const worn: Record<string, number> = {}, N = 200;
  for (let i = 0; i < N; i++) for (let k = 0; k < 10; k++) { const c = coatFor((i + 0.5) / N, (k + 0.5) / 10, 'home', 'away'); worn[c] = (worn[c] ?? 0) + 1 / (N * 10); }
  expect(worn.home).toBeGreaterThan(0.75);
  expect(worn.away).toBeGreaterThan(0.05);
  expect(worn.away).toBeLessThan(0.15);
  expect(Object.keys(worn).length).toBeLessThanOrEqual(5);
  // Medium and High: everyone in a team shirt is for one side or the other.
  let home = 0;
  for (let i = 0; i < 5000; i++) if (isHomeFan(i, i % 18, i % 2)) home++;
  expect(home / 5000 * LOOK.crowd.shirts).toBeGreaterThan(0.75);
  expect(home / 5000).toBeLessThan(0.95);
});

it('the home colour is the home team\'s, whichever side you play on', () => {
  const blue = { base: '#0000ff', trim: '#ffffff', accent: '#111111' }, red = { base: '#ff0000', trim: '#ffffff', accent: '#222222' };
  expect(resolveCrowdKits({ your: blue, opp: { ...red, base: '#ffffff', trim: '#ff0000', isWhite: true } })).toMatchObject({ homeBase: '#0000ff', awayBase: '#ff0000' });
  expect(resolveCrowdKits({ your: { ...blue, base: '#ffffff', trim: '#0000ff', isWhite: true }, opp: red })).toMatchObject({ homeBase: '#ff0000', awayBase: '#0000ff' });
});
