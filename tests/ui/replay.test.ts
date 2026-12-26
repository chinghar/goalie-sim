import { expect, test, vi } from 'vitest';
import { makeScenario } from '../../src/sim/scenario';

test('replay starts immediately on outcome (before phase === done), restarts mid-replay, and unpauses', async () => {
  vi.resetModules();
  const mem = new Map<string, string>();
  const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); } };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: storage } });
  const { session } = await import('../../src/ui/session');
  const { useStore } = await import('../../src/ui/store');

  session.startShot(makeScenario('slot', 'college'), 42);
  // Advance until the shot produces an outcome (phase is typically 'resolved', not yet 'done').
  for (let i = 0; i < 400 && !session.sim?.outcome; i++) {
    session.advance(1 / 60, 1);
  }
  const firstOutcome = session.sim?.outcome;
  expect(firstOutcome).not.toBeNull();

  // Clicking Replay immediately (even while paused and before phase === 'done') must start & unpause.
  session.paused = true;
  expect(session.startReplay(true)).toBe(true);
  expect(session.mode).toBe('replay');
  expect(session.paused).toBe(false);
  expect(useStore.getState().replayActive).toBe(true);

  // Advance a few frames into the replay, then restart mid-replay.
  for (let i = 0; i < 10; i++) session.advance(1 / 60, 1);
  const midTick = session.sim!.tick;
  expect(session.startReplay(true)).toBe(true);
  expect(session.sim!.tick).toBeLessThan(midTick);

  // Let replay finish and verify it produces the exact same outcome.
  for (let i = 0; i < 400 && !useStore.getState().replayResult; i++) {
    session.advance(1 / 60, 1);
  }
  expect(useStore.getState().replayResult?.outcome).toBe(firstOutcome);
});
