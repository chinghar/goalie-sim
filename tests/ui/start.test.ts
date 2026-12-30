import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TICK_HZ } from '../../src/sim/config';
import { getResult } from '../../src/sim/sim';
import { runReplay } from '../../src/sim/replay';
import { makeScenario } from '../../src/sim/scenario';
import { planGame } from '../../src/fullgame/plan';
import { LOOK } from '../../src/render/look';

type S = typeof import('../../src/ui/session')['session'];
type Store = typeof import('../../src/ui/store')['useStore'];
let session: S, store: Store;
const TOTAL = LOOK.start.settleS + LOOK.start.countS;
const run = (seconds: number) => { for (let i = 0; i < Math.round(seconds * 60); i++) session.advance(1 / 60, 1); };
const enter = () => {
  session.paused = false;
  session.startShot(makeScenario('slot', 'college'), 42);
  store.getState().set({ screen: 'play', panel: null, tutorialStep: null });
};

beforeAll(async () => {
  vi.resetModules();
  const mem = new Map<string, string>();
  const localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); } };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage, matchMedia: () => ({ matches: false }) } });
  ({ session } = await import('../../src/ui/session'));
  ({ useStore: store } = await import('../../src/ui/store'));
});
beforeEach(() => { store.getState().set({ screen: 'menu', sceneReady: true }); });

it('plays on after the result, and the replay still gives that result', () => {
  store.getState().set({ screen: 'play', panel: null, tutorialStep: null });
  for (const shot of planGame(11, 'pro', 'junior').shots.slice(0, 12)) {
    session.startShot(shot.scenario as Parameters<S['startShot']>[0], shot.seed);
    session.setStart(0);
    for (let i = 0; i < 40; i++) { session.keys = i % 2 ? 1 : 2; run(0.5); } // moving all through, long after the shot is over
    session.keys = 0;
    const sim = session.sim!, log = session.lastReplay!;
    expect(sim.phase).toBe('done');
    expect(sim.tick).toBeGreaterThan(sim.resolvedTick + 5 * TICK_HZ);
    expect(log.inputs.at(-1)!.tick).toBeLessThan(sim.resolvedTick + 2 * TICK_HZ); // nothing after the shot is recorded
    const again = runReplay(log);
    expect([again.sim.outcome, again.sim.resolvedTick, again.result]).toEqual([sim.outcome, sim.resolvedTick, getResult(sim)]);
  }
});

describe('the count before play', () => {
  it('holds the simulation at tick 0 while it counts 3, 2, 1, then lets it run', () => {
    enter();
    const seen: (number | null)[] = [store.getState().starting];
    const stop = store.subscribe((s) => { if (seen.at(-1) !== s.starting) seen.push(s.starting); });
    run(TOTAL - 0.1);
    expect(session.sim!.tick).toBe(0);
    expect(session.lastReplay!.inputs.length).toBe(0);
    session.keys = 1; // held as play begins
    run(0.3);
    session.keys = 0;
    stop();
    expect(seen).toEqual([0, 3, 2, 1, null]);
    expect(session.sim!.tick).toBeGreaterThan(0);
    expect(session.lastReplay!.inputs[0]!.tick).toBe(0); // recorded inputs still start at tick 0
  });

  it('gives the same shot as one without a count', () => {
    const end = () => { run(12); const s = session.sim!; return JSON.stringify([s.outcome, s.resolvedTick, s.lineCrossTick, s.crossY, s.crossZ, s.contactPart, s.reboundSpeed]); };
    enter();
    const counted = end();
    session.startShot(makeScenario('slot', 'college'), 42); // the next shot: no count
    expect(session.startIn).toBe(0);
    expect(end()).toBe(counted);
  });

  it('skips on a press, but not in the first moment', () => {
    enter();
    run(LOOK.start.guardS / 2);
    session.skipStart();
    expect(session.startIn).toBeGreaterThan(0);
    run(LOOK.start.guardS);
    expect(session.skipStart()).toBe(true);
    expect(session.startIn).toBe(0);
    expect(session.skipStart()).toBe(false); // nothing left to skip: the press is an ordinary one
  });

  it('starts again from 3 after a pause or a hidden tab, and ends when the player leaves', () => {
    enter();
    run(TOTAL - 0.5);
    expect(store.getState().starting).toBe(1);
    session.paused = true;
    run(5);
    expect(session.startIn).toBe(LOOK.start.countS);
    session.paused = false;
    run(1.5);
    session.recount();
    expect(store.getState().starting).toBe(3);
    store.getState().set({ screen: 'menu' });
    expect(session.startIn).toBe(0);
    expect(store.getState().starting).toBeNull();
  });

  it('leaves the tutorial alone', () => {
    store.getState().set({ screen: 'play', tutorialStep: 0 });
    expect(session.startIn).toBe(0);
  });
});
