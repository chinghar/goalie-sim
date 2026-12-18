import { beforeEach, describe, expect, it } from 'vitest';
import { clearSegCache, finishRun, loadSeg, saveSeg, settleAbandoned, type Run, type SegRecord } from '../../src/ui/realgameRecords';

let store: Record<string, string> = {};
let blocked = false;
beforeEach(() => {
  store = {};
  clearSegCache();
  blocked = false;
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => { if (blocked) throw new Error('blocked'); store[k] = v; },
  };
});

const run = (n: number): Run => ({ mine: Array(n).fill('save'), logs: [], done: true, device: 'keyboard', heightFt: 6 });
const score = (m: string[]): number => m.length;

describe('real game records', () => {
  it('loadSeg survives corrupt and blocked storage', () => {
    store['goalie-sim-realgames'] = '{bad';
    expect(loadSeg('a|replay')).toEqual({ first: null, best: null, current: null, started: null });
    blocked = true;
    expect(() => saveSeg('a|replay', loadSeg('a|replay'))).not.toThrow();
  });

  it('blocked storage: a saved record loads back for this visit', () => {
    blocked = true;
    const r: SegRecord = { first: null, best: null, current: run(1), started: 1 };
    saveSeg('b|live', r);
    expect(loadSeg('b|live')).toEqual(r);
  });

  it('saves and loads a record', () => {
    const r: SegRecord = { first: run(1), best: null, current: null, started: null };
    saveSeg('a|live', r);
    expect(loadSeg('a|live')).toEqual(r);
  });

  it('abandoned run is discarded', () => {
    const r: SegRecord = { first: run(1), best: run(2), current: run(1), started: 2 };
    expect(settleAbandoned(r)).toEqual({ first: r.first, best: r.best, current: null, started: null });
    const idle: SegRecord = { ...r, current: null, started: null };
    expect(settleAbandoned(idle)).toBe(idle);
  });

  it('finishRun keeps the first and the best', () => {
    const [a, b, c] = [run(1), run(3), run(2)];
    let r: SegRecord = { first: null, best: null, current: null, started: null };
    for (const x of [a, b, c]) r = finishRun(r, x, score);
    expect(r.first).toBe(a);
    expect(r.best).toBe(b);
    expect(r.current).toBeNull();
  });
});
