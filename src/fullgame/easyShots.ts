import type { Play } from '../sim/play';

// Full-game mode's easier shots: a long look at the net with a clear lane and nobody waiting for a rebound.
// Drawn for a shooter at y > 0; the planner mirrors half of them.

export const EASY_SHOTS: readonly Play[] = [
  {
    name: 'Point shot',
    carrier: 'A1',
    skaters: [
      { id: 'A1', team: 'att', path: [{ x: 38, y: -19, t: 0 }, { x: 47, y: -9, t: 1.9 }] },
      { id: 'A2', team: 'att', path: [{ x: 36, y: 20, t: 0 }, { x: 48, y: 12, t: 1.9 }] },
      { id: 'A3', team: 'att', path: [{ x: 58, y: 1, t: 0 }, { x: 69, y: -8, t: 1.9 }] },
      { id: 'A4', team: 'att', path: [{ x: 63, y: 30, t: 0 }, { x: 74, y: 23, t: 1.9 }] },
      { id: 'A5', team: 'att', path: [{ x: 84, y: -18, t: 0 }, { x: 76, y: -11, t: 1.9 }] },
      { id: 'D1', team: 'def', path: [{ x: 52, y: 12, t: 0 }, { x: 60, y: 19, t: 1.9 }] },
      { id: 'D2', team: 'def', path: [{ x: 51, y: -15, t: 0 }, { x: 60, y: -8, t: 1.9 }] },
      { id: 'D3', team: 'def', path: [{ x: 65, y: 2, t: 0 }, { x: 73, y: -5, t: 1.9 }] },
      { id: 'D4', team: 'def', path: [{ x: 70, y: 19, t: 0 }, { x: 78, y: 13, t: 1.9 }] },
      { id: 'D5', team: 'def', path: [{ x: 79, y: -13, t: 0 }, { x: 81, y: -8, t: 1.9 }] },
    ],
    events: [{ kind: 'pass', t: 0.5, from: 'A1', to: 'A2' }, { kind: 'shot', t: 1.9, by: 'A2' }],
    shooter: { skill: 3, tendency: 'mixed' },
    random: { pos: 2, time: 0.15 },
  },
  {
    name: 'Half-wall shot',
    carrier: 'A4',
    skaters: [
      { id: 'A1', team: 'att', path: [{ x: 38, y: -18, t: 0 }, { x: 47, y: -10, t: 1.9 }] },
      { id: 'A2', team: 'att', path: [{ x: 37, y: 17, t: 0 }, { x: 46, y: 9, t: 1.9 }] },
      { id: 'A3', team: 'att', path: [{ x: 51, y: 31, t: 0 }, { x: 61, y: 22, t: 1.9 }] },
      { id: 'A4', team: 'att', path: [{ x: 86, y: 30, t: 0 }, { x: 77, y: 29, t: 1.9 }] },
      { id: 'A5', team: 'att', path: [{ x: 69, y: -20, t: 0 }, { x: 78, y: -12, t: 1.9 }] },
      { id: 'D1', team: 'def', path: [{ x: 49, y: 14, t: 0 }, { x: 57, y: 9, t: 1.9 }] },
      { id: 'D2', team: 'def', path: [{ x: 52, y: -15, t: 0 }, { x: 60, y: -8, t: 1.9 }] },
      { id: 'D3', team: 'def', path: [{ x: 66, y: 7, t: 0 }, { x: 73, y: 0, t: 1.9 }] },
      { id: 'D4', team: 'def', path: [{ x: 86, y: 27, t: 0 }, { x: 80, y: 20, t: 1.9 }] },
      { id: 'D5', team: 'def', path: [{ x: 75, y: -16, t: 0 }, { x: 81, y: -8, t: 1.9 }] },
    ],
    events: [{ kind: 'pass', t: 0.5, from: 'A4', to: 'A3' }, { kind: 'shot', t: 1.9, by: 'A3' }],
    shooter: { skill: 3, tendency: 'mixed' },
    random: { pos: 2, time: 0.15 },
  },
];

/** The same play from the other side of the ice. */
export const mirrored = (p: Play): Play => ({ ...p, skaters: p.skaters.map((s) => ({ ...s, path: s.path.map((w) => ({ ...w, y: -w.y })) })) });
