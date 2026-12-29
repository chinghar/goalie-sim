import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { KEY } from '../../src/sim/input';
import { makeScenario } from '../../src/sim/scenario';

// A press can start and end between two drawn frames. The simulation must still get it, once.

type S = typeof import('../../src/ui/session')['session'];
type Store = typeof import('../../src/ui/store')['useStore'];
let session: S, store: Store, ot: typeof import('../../src/ui/overtime'), detach: () => void;
let win: EventTarget;
const frame = () => session.advance(1 / 60, 1);
const key = (type: 'keydown' | 'keyup', code: string) => win.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { code, repeat: false }));
const tap = (code: string) => { key('keydown', code); key('keyup', code); };
/** The keys of every change in the shot's input log. */
const logged = () => session.lastReplay!.inputs.map((f) => f.keys);
const shot = () => session.startShot(makeScenario('slot', 'college'), 42);

beforeAll(async () => {
  vi.resetModules();
  const mem = new Map<string, string>();
  const localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); } };
  win = Object.assign(new EventTarget(), { localStorage });
  vi.stubGlobal('window', win);
  vi.stubGlobal('document', new EventTarget());
  for (const c of ['Element', 'HTMLInputElement', 'HTMLSelectElement']) vi.stubGlobal(c, class {});
  const none = () => {};
  vi.doMock('../../src/audio/sfx', () => ({ playEvent: none, setVolume: none, startGoalHorn: none, stopGoalHorn: none, unlockAudio: none }));
  vi.doMock('../../src/audio/crowd', () => ({ crowdFrame: none, crowdReact: none, playOrganCharge: none }));
  ({ session } = await import('../../src/ui/session'));
  ({ useStore: store } = await import('../../src/ui/store'));
  ot = await import('../../src/ui/overtime');
  const { attachInput } = await import('../../src/ui/input');
  detach = attachInput(new EventTarget() as HTMLElement);
  return () => { detach(); vi.unstubAllGlobals(); };
});
beforeEach(() => {
  store.getState().set({ screen: 'play', panel: null, tutorialStep: null, sceneReady: true });
  session.setStart(0);
  session.paused = false;
  shot();
  frame();
});
afterEach(() => { if (session.otActive) ot.stopOvertime(); });

describe('a press shorter than one frame', () => {
  it('reaches the simulation for one tick, from the keyboard', () => {
    tap('KeyG');
    frame();
    frame();
    expect(logged()).toEqual([KEY.COVER, 0]);
    const [on, off] = session.lastReplay!.inputs;
    expect(off!.tick - on!.tick).toBe(1);
  });

  it('reaches it from the touch controls', () => {
    session.press('touchKeys', KEY.BUTTERFLY);
    session.touchKeys &= ~KEY.BUTTERFLY;
    frame();
    expect(logged()).toEqual([KEY.BUTTERFLY, 0]);
  });

  it('waits through a frame too short for a tick', () => {
    tap('KeyG');
    session.advance(0.0001, 1);
    expect(logged()).toEqual([]);
    frame();
    expect(logged()).toEqual([KEY.COVER, 0]);
  });

  it('reaches overtime', () => {
    ot.startOvertime('goalie');
    session.setStart(0);
    const got: number[] = [];
    const play = session.playerInput.bind(session);
    session.playerInput = (g) => { const i = play(g); got.push(i.keys); return i; };
    tap('KeyG');
    frame();
    session.playerInput = play;
    expect(got[0]).toBe(KEY.COVER);
    expect(got.slice(1).every((k) => k === 0)).toBe(true);
  });

  it('a held key still counts for as long as it is held, and ends when it is let go', () => {
    key('keydown', 'KeyG');
    frame();
    frame();
    const held = session.sim!.tick;
    key('keyup', 'KeyG');
    frame();
    expect(logged()).toEqual([KEY.COVER, 0]);
    expect(session.lastReplay!.inputs[1]!.tick).toBe(held);
  });
});

describe('a quick press is dropped, not saved up', () => {
  const stays = () => { frame(); frame(); expect(logged()).toEqual([]); };

  it('while paused', () => {
    session.paused = true;
    tap('KeyG');
    frame();
    session.paused = false;
    stays();
  });
  it('during the count before play', () => {
    session.setStart(1);
    tap('KeyG');
    frame();
    session.setStart(0);
    stays();
  });
  it('while the shot is held for a drill question', () => {
    session.held = true;
    tap('KeyG');
    frame();
    session.release();
    stays();
  });
  it('when the window loses focus', () => {
    tap('KeyG');
    win.dispatchEvent(new Event('blur'));
    stays();
  });
  it('between shots', () => {
    tap('KeyG');
    shot();
    stays();
  });
  it('while watching overtime', () => {
    ot.startOvertime('broadcast');
    session.setStart(0);
    tap('KeyG');
    frame();
    ot.toggleOvertimeCam();
    expect(session.playerInput(session.sim!.goalie).keys).toBe(0);
  });
  it('while the Controls panel waits for a key', () => {
    store.getState().set({ rebinding: true });
    tap('KeyG');
    store.getState().set({ rebinding: false });
    stays();
  });
});
