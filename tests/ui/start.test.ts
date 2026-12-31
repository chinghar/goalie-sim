import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, RINK, TICK_HZ } from '../../src/sim/config';
import { KEY } from '../../src/sim/input';
import { createSim, getResult } from '../../src/sim/sim';
import { runReplay } from '../../src/sim/replay';
import { makeScenario } from '../../src/sim/scenario';
import { planGame } from '../../src/fullgame/plan';
import { MAX_SKATERS, S_PUCK, S_SHOOTER, S_SKATERS, SKATER_FIELDS } from '../../src/sim/snapshot';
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

it.each([true, false])('after the result play goes on with continuous play %s, and the replay still gives that result', (on) => {
  store.getState().set({ screen: 'play', panel: null, tutorialStep: null, settings: { ...store.getState().settings, continuousPlay: on } });
  for (const shot of planGame(11, 'pro', 'junior').shots.slice(0, 12)) {
    session.startShot(shot.scenario as Parameters<S['startShot']>[0], shot.seed);
    session.setStart(0);
    for (let i = 0; i < 40; i++) { session.keys = i % 2 ? 1 : 2; run(0.5); } // moving all through, long after the shot is over
    session.keys = 0;
    const sim = session.sim!, log = session.lastReplay!;
    expect(sim.phase).toBe('done');
    if (on) expect(sim.tick).toBeGreaterThan(sim.resolvedTick + 5 * TICK_HZ);
    else expect(sim.tick).toBeLessThan(sim.resolvedTick + 2 * TICK_HZ); // everything has stopped
    expect(log.inputs.at(-1)!.tick).toBeLessThan(sim.resolvedTick + 2 * TICK_HZ); // nothing after the shot is recorded
    const again = runReplay(log);
    expect([again.sim.outcome, again.sim.resolvedTick, again.result]).toEqual([sim.outcome, sim.resolvedTick, getResult(sim)]);
  }
});

describe('fast forward to the next shot of a full game', () => {
  const HOLD = DEFAULT_CONFIG.skating.playOn.shotAfterS * TICK_HZ;
  const shots = planGame(11, 'pro', 'college').shots.map((x) => ({ seed: x.seed, scenario: { ...x.scenario, goalieHeightFt: 6 } }));
  /** Face shot `k` and lead into the next one; `wait` seconds later the button is pressed. Returns the tick control came back. */
  const press = (k: number, wait: number, jump: boolean): number => {
    session.startShot(shots[k]!.scenario, shots[k]!.seed);
    session.setStart(0);
    while (!session.sim!.outcome) run(1 / 60);
    expect(session.leadInto(shots[k + 1]!.scenario, shots[k + 1]!.seed)).toBe(true);
    for (let i = 0; i < wait * 60 && !session.sim!.playOn?.ready; i++) run(1 / 60);
    session.fastForward(8, jump);
    while (!session.forwarded) run(1 / 60);
    run(1 / 60);
    expect(session.forward).toBe(1);
    return session.sim!.lead!.resumeAt;
  };
  beforeEach(() => { store.getState().set({ screen: 'play', panel: null, tutorialStep: null }); });

  it('gives the goalie back at least 3 seconds before the release, pressed early, late or twice', () => {
    const waits: number[] = [];
    for (let k = 0; k + 1 < shots.length; k++) {
      const back = press(k, [0, 5, 60][k % 3]!, k % 2 === 1), sim = session.sim!;
      expect(sim.tick - back).toBeLessThan(10); // it stops there, not some frames of fast forward later
      const again = sim.lead!.resumeAt;
      session.fastForward(8, true); // a third press changes nothing
      expect([sim.lead!.resumeAt, session.forward]).toEqual([again, 1]);
      while (!sim.playOn!.ready) session.advance(1 / 240, 1);
      waits.push(sim.tick - back + createSim(shots[k + 1]!.scenario, shots[k + 1]!.seed).shot.releaseTick);
    }
    expect(waits.length).toBeGreaterThan(14);
    expect(Math.min(...waits)).toBeGreaterThanOrEqual(HOLD);
    expect(waits.filter((w) => w > HOLD + 2).length).toBeLessThan(waits.length / 2); // and no longer, unless the shot itself takes longer
  });

  it('has everyone skating from the first moment, and on into the shot without a stop or a jump', () => {
    const spots = (): number[][] => {
      // The shooter is stored as the point where the puck is carried.
      const v = session.cur, S = S_SHOOTER, c = v[S + 2]!, n = v[S + 3]!, { carryForward: F, carryLateral: L } = DEFAULT_CONFIG.shooter;
      const side = v[S + 7] === 3 ? -v[S + 6]! : v[S + 6]!, out = [[v[S]! - c * F - n * side * L, v[S + 1]! - n * F + c * side * L]];
      for (let o = S_SKATERS; o < S_SKATERS + MAX_SKATERS * SKATER_FIELDS; o += SKATER_FIELDS) if (v[o + 4]) out.push([v[o]!, v[o + 1]!]);
      return out;
    };
    let ticks = 0, close = 0, slowest = 99;
    for (let k = 0; k + 1 < shots.length; k++) {
      const next = shots[k + 1]!, uneven = createSim(shots[k]!.scenario, 1).shot.play!.n !== createSim(next.scenario, 1).shot.play!.n;
      press(k, [0, 2, 9][k % 3]!, k % 4 !== 1);
      if (uneven) continue; // someone comes on or leaves
      let was = spots(), t = 0, carried = session.cur[S_PUCK]!;
      const speeds: number[] = [];
      for (; t < 2.6 * TICK_HZ && !(session.sim!.lead === null && session.sim!.tick >= session.sim!.shot.releaseTick - 1); t++) {
        if (session.sim!.playOn?.ready) expect(session.startShot(next.scenario, next.seed)).toBe(true);
        session.advance(1 / 240, 1);
        const now = spots();
        // Who is drawn in which place changes with the shot: each is matched to the nearest a tick ago.
        const moved = now.map((a) => Math.min(...was.map((b) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!))));
        expect(Math.max(...moved)).toBeLessThan(0.16);
        expect(Math.abs(session.cur[S_PUCK]! - carried)).toBeLessThan(0.5);
        speeds.push(moved.reduce((a, b) => a + b, 0) / moved.length * 240);
        if (session.sim!.lead) for (let i = 1; i < now.length; i++) for (let j = 0; j < i; j++) if (Math.hypot(now[i]![0]! - now[j]![0]!, now[i]![1]! - now[j]![1]!) < 1.5) close++;
        was = now; carried = session.cur[S_PUCK]!; if (session.sim!.lead) ticks++;
      }
      for (let i = 2; i + 24 < Math.min(speeds.length, 1.2 * TICK_HZ); i += 24) slowest = Math.min(slowest, speeds.slice(i, i + 24).reduce((a, b) => a + b, 0) / 24);
    }
    expect(slowest).toBeGreaterThan(4); // feet per second on average over a tenth of a second: nobody waits for the play
    expect(close / ticks).toBeLessThan(0.02);
  });

  it('starts the shot with the goalie where the player has them, and its replay gives the same result', () => {
    let moved = 0;
    for (let k = 0; k + 1 < shots.length; k++) {
      press(k, 0, k % 2 === 0);
      const home = { x: session.sim!.goalie.x, y: session.sim!.goalie.y };
      expect(Math.hypot(home.x - (RINK.goalLineX - DEFAULT_CONFIG.goalie.startDepth), home.y)).toBeLessThan(0.1); // back in the usual place first, wherever the last shot left them
      session.keys = k % 2 ? KEY.LEFT : KEY.RIGHT;
      while (!session.sim!.playOn!.ready) session.advance(1 / 240, 1);
      const { x, y } = session.sim!.goalie, lead = session.sim!.lead!;
      expect(session.startShot(shots[k + 1]!.scenario, shots[k + 1]!.seed)).toBe(true);
      expect([session.sim!.goalie.x, session.sim!.goalie.y]).toEqual([x, y]);
      if (lead.readyFrom - lead.resumeAt > 0.5 * TICK_HZ) { expect(Math.hypot(x - home.x, y - home.y)).toBeGreaterThan(1); moved++; } // a shot that takes 3 s by itself leaves no time before it
      session.keys = k % 2 ? KEY.RIGHT : KEY.LEFT;
      while (session.sim!.phase !== 'done') run(1 / 60);
      session.keys = 0;
      expect(runReplay(session.lastReplay!).result).toEqual(getResult(session.sim!));
    }
    expect(moved).toBeGreaterThan(4);
  });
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
