// Built-in plays (templates for the editor). Sim feet: the net is at x = 89, blue line at x = 25.
import type { Play } from './play';

export type PlayPresetId = 'twoOnOne' | 'powerPlay' | 'crossIce' | 'wraparound' | 'scramble' | 'shootout';
export const PLAY_PRESET_IDS: readonly PlayPresetId[] = ['twoOnOne', 'powerPlay', 'crossIce', 'wraparound', 'scramble', 'shootout'];

export const PLAY_PRESETS: Record<PlayPresetId, Play> = {
  twoOnOne: {
    name: '2-on-1',
    carrier: 'A1',
    skaters: [
      { id: 'A1', team: 'att', path: [{ x: 40, y: -14, t: 0 }, { x: 62, y: -12, t: 1.6 }, { x: 74, y: -9, t: 2.7 }] },
      { id: 'A2', team: 'att', path: [{ x: 38, y: 12, t: 0 }, { x: 64, y: 9, t: 1.7 }, { x: 77, y: 5, t: 2.8 }] },
      { id: 'D1', team: 'def', job: 'lane', path: [{ x: 62, y: 0, t: 0 }] },
      { id: 'D2', team: 'def', path: [{ x: 26, y: -6, t: 0 }, { x: 52, y: -4, t: 2.3 }] },
    ],
    events: [
      { kind: 'fake', t: 1.9, by: 'A1', chance: 0.3 },
      { kind: 'shot', t: 2.3, by: 'A1', passTo: 'A2', passChance: 0.55 },
    ],
    shooter: { skill: 3, tendency: 'mixed' },
    random: { pos: 2, time: 0.25 },
  },
  powerPlay: {
    name: 'Power play',
    carrier: 'W1',
    skaters: [
      { id: 'P1', team: 'att', path: [{ x: 58, y: 0, t: 0 }, { x: 60, y: 1, t: 1.2 }] },
      { id: 'W1', team: 'att', path: [{ x: 72, y: -20, t: 0 }, { x: 70, y: -21, t: 0.7 }] },
      { id: 'W2', team: 'att', path: [{ x: 70, y: 19, t: 0 }, { x: 69, y: 20, t: 1.5 }] },
      { id: 'H', team: 'att', path: [{ x: 75, y: -5, t: 0 }, { x: 74, y: -3, t: 2 }] },
      { id: 'N', team: 'att', path: [{ x: 80, y: 2.5, t: 0 }, { x: 81.5, y: 1.5, t: 2 }] },
      { id: 'D1', team: 'def', job: 'block', path: [{ x: 66, y: 10, t: 0 }] },
      { id: 'D2', team: 'def', job: 'lane', path: [{ x: 66, y: -6, t: 0 }] },
      { id: 'D3', team: 'def', job: 'netFront', path: [{ x: 82, y: -3, t: 0 }] },
      { id: 'D4', team: 'def', path: [{ x: 76, y: -14, t: 0 }, { x: 74, y: -16, t: 1.5 }] },
    ],
    events: [
      { kind: 'pass', t: 0.7, from: 'W1', to: 'P1' },
      { kind: 'pass', t: 1.8, from: 'P1', to: 'W2' },
      { kind: 'shot', t: 2.0, by: 'W2' },
    ],
    shooter: { skill: 4, tendency: 'farSide' },
    random: { pos: 1.5, time: 0.2 },
  },
  crossIce: {
    name: 'Cross-ice pass',
    carrier: 'A1',
    skaters: [
      { id: 'A1', team: 'att', path: [{ x: 62, y: -24, t: 0 }, { x: 72, y: -22, t: 1.2 }] },
      { id: 'A2', team: 'att', path: [{ x: 60, y: 22, t: 0 }, { x: 70, y: 18, t: 1.6 }] },
      { id: 'A3', team: 'att', path: [{ x: 78, y: -4, t: 0 }, { x: 80, y: -2, t: 1.6 }] },
      { id: 'A4', team: 'att', path: [{ x: 50, y: -14, t: 0 }, { x: 52, y: -12, t: 1.6 }] },
      { id: 'A5', team: 'att', path: [{ x: 50, y: 14, t: 0 }, { x: 53, y: 12, t: 1.6 }] },
      { id: 'D1', team: 'def', path: [{ x: 76, y: -12, t: 0 }, { x: 77, y: -15, t: 1.2 }] },
      { id: 'D2', team: 'def', path: [{ x: 80, y: 4, t: 0 }, { x: 79, y: 7, t: 1.8 }] },
      { id: 'D3', team: 'def', job: 'netFront', path: [{ x: 82, y: -4, t: 0 }] },
      { id: 'D4', team: 'def', path: [{ x: 64, y: -8, t: 0 }, { x: 66, y: -6, t: 1.6 }] },
    ],
    events: [
      { kind: 'pass', t: 1.1, from: 'A1', to: 'A2' },
      { kind: 'shot', t: 1.6, by: 'A2' },
    ],
    shooter: { skill: 3, tendency: 'farSide' },
    random: { pos: 2, time: 0.15 },
  },
  wraparound: {
    name: 'Wraparound',
    carrier: 'A1',
    skaters: [
      { id: 'A1', team: 'att', path: [{ x: 76, y: -26, t: 0 }, { x: 90, y: -16, t: 0.9 }, { x: 95, y: -6, t: 1.5 }, { x: 95.5, y: 2, t: 2.0 }, { x: 88.5, y: 7, t: 2.45 }, { x: 85, y: 10, t: 2.75 }] },
      { id: 'A2', team: 'att', path: [{ x: 74, y: -6, t: 0 }, { x: 79, y: -4, t: 2.2 }] },
      { id: 'A3', team: 'att', path: [{ x: 70, y: 14, t: 0 }, { x: 76, y: 12, t: 2.2 }] },
      { id: 'A4', team: 'att', path: [{ x: 52, y: -16, t: 0 }, { x: 54, y: -14, t: 2.2 }] },
      { id: 'A5', team: 'att', path: [{ x: 52, y: 16, t: 0 }, { x: 54, y: 14, t: 2.2 }] },
      { id: 'D1', team: 'def', path: [{ x: 80, y: -24, t: 0 }, { x: 92, y: -14, t: 1.2 }, { x: 96, y: -4, t: 2.0 }] },
      { id: 'D2', team: 'def', job: 'netFront', path: [{ x: 82, y: -2, t: 0 }] },
      { id: 'D3', team: 'def', path: [{ x: 76, y: 10, t: 0 }, { x: 79, y: 9, t: 2.2 }] },
      { id: 'D4', team: 'def', path: [{ x: 64, y: -10, t: 0 }, { x: 66, y: -8, t: 2.2 }] },
    ],
    events: [{ kind: 'shot', t: 2.45, by: 'A1' }],
    shooter: { skill: 3, tendency: 'low' },
    random: { pos: 1, time: 0.15 },
  },
  scramble: {
    name: 'Net-front scramble',
    carrier: 'A1',
    skaters: [
      { id: 'A1', team: 'att', path: [{ x: 52, y: -15, t: 0 }, { x: 56, y: -13, t: 1.45 }] },
      { id: 'A2', team: 'att', rebound: true, path: [{ x: 80, y: 7, t: 0 }, { x: 82, y: 5, t: 1.2 }] },
      { id: 'A3', team: 'att', rebound: true, path: [{ x: 79, y: -8, t: 0 }, { x: 82, y: -6, t: 1.2 }] },
      { id: 'A4', team: 'att', path: [{ x: 68, y: 18, t: 0 }, { x: 71, y: 16, t: 1.2 }] },
      { id: 'A5', team: 'att', path: [{ x: 50, y: 14, t: 0 }, { x: 53, y: 12, t: 1.2 }] },
      { id: 'D1', team: 'def', job: 'netFront', path: [{ x: 82, y: 0, t: 0 }] },
      { id: 'D2', team: 'def', path: [{ x: 80, y: 9, t: 0 }, { x: 82, y: 7, t: 1.2 }] },
      { id: 'D3', team: 'def', path: [{ x: 79, y: -10, t: 0 }, { x: 81, y: -8, t: 1.2 }] },
      { id: 'D4', team: 'def', path: [{ x: 64, y: -8, t: 0 }, { x: 66, y: -7, t: 1.2 }] },
    ],
    events: [{ kind: 'shot', t: 1.2, by: 'A1' }],
    shooter: { skill: 3, tendency: 'low' },
    random: { pos: 1.5, time: 0.2 },
  },
  shootout: {
    name: 'Shootout',
    carrier: 'A1',
    skaters: [
      { id: 'A1', team: 'att', path: [{ x: 2, y: 0, t: 0 }, { x: 40, y: -6, t: 1.6 }, { x: 62, y: 4, t: 2.6 }, { x: 76, y: -2, t: 3.3 }, { x: 81, y: 0, t: 3.75 }, { x: 84, y: 2, t: 4.15 }] },
    ],
    events: [
      { kind: 'fake', t: 3.0, by: 'A1', chance: 0.3 },
      { kind: 'deke', t: 3.3, by: 'A1', dy: 3, chance: 0.5 },
      { kind: 'shot', t: 3.75, by: 'A1' },
    ],
    shooter: { skill: 4, tendency: 'mixed' },
    random: { pos: 3, time: 0.3 },
  },
};
