import { expect, test, vi } from 'vitest';

// A fake audio graph that records where the crowd bed's gain is headed.
const targets: number[] = [];
const node = () => ({ connect() {}, start() {}, stop() {}, frequency: { value: 0 }, Q: { value: 0 }, playbackRate: { value: 0 } });
vi.mock('../../src/audio/sfx', () => ({
  audioParts: () => ({
    ctx: {
      currentTime: 0,
      createBufferSource: () => ({ ...node(), buffer: null, loop: false }),
      createBiquadFilter: () => ({ ...node(), type: '' }),
      createGain: () => ({ connect() {}, gain: { value: 0, setTargetAtTime: (v: number) => void targets.push(v) } }),
    },
    master: {}, noise: {},
  }),
}));

test('crowd loudness change alone moves the bed level (arena switch while calm)', async () => {
  const { crowdFrame } = await import('../../src/audio/crowd');
  crowdFrame(true, 0, 0.6);
  crowdFrame(true, 0, 1);
  expect(targets.at(-1)).toBeCloseTo(0.05, 6);
});
