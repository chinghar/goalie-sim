import { describe, expect, it } from 'vitest';
import { AIM_UNITS_PER_FT } from '../../src/sim/config';
import { analyzeShot } from '../../src/sim/analysis';
import { KEY, type InputFrame } from '../../src/sim/input';
import { runReplay } from '../../src/sim/replay';
import { scenario } from './helpers';

const A = (ft: number) => Math.round(ft * AIM_UNITS_PER_FT);

describe('shot analysis', () => {
  it('a centered goalie on a straight-on shot is on the angle and covers most of the net', () => {
    const { sim } = runReplay({ version: 1, seed: 1, scenario: scenario({ release: { x: 60, y: 0 }, target: { y: 0, z: 2 } }), inputs: [] });
    const a = analyzeShot(sim)!;
    expect(Math.abs(a.positioning.angleErr)).toBeLessThan(0.05);
    expect(a.coverage).toBeGreaterThan(0.5);
    expect(a.anticipation).toBeGreaterThan(70);
  });

  it('a goalie shuffled to his right is off the angle by that much, covers less, and a far-side goal is a positioning goal', () => {
    // Shuffle right (+y) before the shot, then stop.
    const inputs: InputFrame[] = [{ tick: 10, keys: KEY.RIGHT, aimLat: 0, aimH: 0 }, { tick: 120, keys: 0, aimLat: 0, aimH: 0 }];
    const sc = scenario({ release: { x: 60, y: 0 }, target: { y: -2.4, z: 0.5 } });
    const { sim, result } = runReplay({ version: 1, seed: 1, scenario: sc, inputs });
    const a = analyzeShot(sim)!;
    expect(a.positioning.angleErr).toBeGreaterThan(1.5);
    const centered = analyzeShot(runReplay({ version: 1, seed: 1, scenario: sc, inputs: [] }).sim)!;
    expect(a.coverage).toBeLessThan(centered.coverage);
    expect(result!.outcome).toBe('goal');
    expect(a.reason).toBe('position');
  });

  it('first read: a move toward the shot is correct, away is wrong, none is none', () => {
    const sc = scenario({ release: { x: 60, y: 0 }, target: { y: -2.3, z: 3.3 } }); // glove side, high
    const probe = runReplay({ version: 1, seed: 1, scenario: sc, inputs: [] }).sim;
    const rt = probe.shot.releaseTick;
    const move = (lat: number): InputFrame[] => [{ tick: rt - 20, keys: 0, aimLat: 1, aimH: A(2) }, { tick: rt + 30, keys: 0, aimLat: A(lat), aimH: A(3.2) }];
    expect(analyzeShot(runReplay({ version: 1, seed: 1, scenario: sc, inputs: move(-1.8) }).sim)!.read).toBe('correct');
    expect(analyzeShot(runReplay({ version: 1, seed: 1, scenario: sc, inputs: move(1.8) }).sim)!.read).toBe('wrong');
    const none = analyzeShot(probe)!;
    expect(none.read).toBe('none');
    expect(none.late).toBe(true);
  });

  it('is deterministic', () => {
    const sc = scenario({ preset: 'point', difficulty: 'hard', traffic: null, puckMotion: null });
    const a = analyzeShot(runReplay({ version: 1, seed: 9, scenario: sc, inputs: [] }).sim);
    const b = analyzeShot(runReplay({ version: 1, seed: 9, scenario: sc, inputs: [] }).sim);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});
