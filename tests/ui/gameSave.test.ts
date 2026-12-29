import { beforeEach, expect, test } from 'vitest';
import { PLAN_VERSION } from '../../src/fullgame/plan';
import { abandonGame, continueLabel, finishGame, loadGame, saveCurrent, type SavedGame } from '../../src/ui/gameSave';

// Full-game save: one game in progress plus a win-loss record, in this browser only.
const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
  });
});

const game = (over: Partial<SavedGame> = {}): SavedGame => ({
  planVersion: PLAN_VERSION, seed: 42, level: 'pro', difficulty: 'college', outcomes: ['save', 'goal', 'miss'],
  shootout: null, summary: { home: 1, away: 1, period: 1 }, ...over,
});

test('save and load round-trip', () => {
  saveCurrent(game());
  expect(loadGame()).toEqual({ current: game(), record: { wins: 0, losses: 0 }, dropped: false });
  saveCurrent(game({ shootout: { theirs: [true], mine: [false] }, summary: { home: 2, away: 2, period: 'SO' } }));
  expect(loadGame().current?.shootout).toEqual({ theirs: [true], mine: [false] });
});

test('a tie waiting for overtime, and a shootout after one, load again', () => {
  for (const over of [{ summary: { home: 2, away: 2, period: 'OT' } }, { overtime: { shots: 3, saves: 3 }, shootout: { theirs: [], mine: [] }, summary: { home: 2, away: 2, period: 'SO' } }] as Partial<SavedGame>[]) {
    saveCurrent(game(over));
    expect(loadGame().current).toEqual(game(over));
  }
  expect(continueLabel({ home: 2, away: 2, period: 'OT' })).toBe('Continue game (2–2, OT)');
  saveCurrent(game({ overtime: { shots: 'x', saves: 1 } as never }));
  expect(loadGame().dropped).toBe(true);
});

test('loadGame drops a bad or old save', () => {
  finishGame(true);
  for (const bad of [{ planVersion: 0 }, { outcomes: ['x'] }, { seed: 'a' }, { level: 'nhl' }, { summary: null }]) {
    saveCurrent(game(bad as Partial<SavedGame>));
    expect(loadGame()).toEqual({ current: null, record: { wins: 1, losses: 0 }, dropped: true });
    expect(loadGame().dropped).toBe(false); // dropped once: the bad save is removed
  }
  store.set('goalie-sim-game', '{not json');
  expect(loadGame()).toEqual({ current: null, record: { wins: 0, losses: 0 }, dropped: false });
});

test('finishing and abandoning keep the record', () => {
  saveCurrent(game());
  finishGame(true);
  expect(loadGame()).toEqual({ current: null, record: { wins: 1, losses: 0 }, dropped: false });
  saveCurrent(game());
  abandonGame();
  expect(loadGame()).toEqual({ current: null, record: { wins: 1, losses: 1 }, dropped: false });
});

test('continueLabel', () => {
  expect(continueLabel({ home: 2, away: 1, period: 2 })).toBe('Continue game (2–1, 2nd)');
  expect(continueLabel({ home: 0, away: 0, period: 1 })).toBe('Continue game (0–0, 1st)');
  expect(continueLabel({ home: 3, away: 3, period: 3 })).toBe('Continue game (3–3, 3rd)');
  expect(continueLabel({ home: 1, away: 1, period: 'SO' })).toBe('Continue game (1–1, SO)');
});

test('a dropped save is remembered for this visit', async () => {
  const { droppedThisVisit } = await import('../../src/ui/gameSave');
  saveCurrent(game({ planVersion: 0 }));
  loadGame();
  loadGame();
  expect(droppedThisVisit()).toBe(true);
});
