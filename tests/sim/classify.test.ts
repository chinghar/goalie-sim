import { describe, expect, it } from 'vitest';
import { NET } from '../../src/sim/config';
import { runReplay } from '../../src/sim/replay';
import { scenario } from './helpers';

const PR = NET.postRadius;
function shoot(target: { y: number; z: number }, opts: { noGoalie?: boolean; release?: { x: number; y: number } } = {}) {
  const sc = scenario({ speedMph: 75, shotType: 'wrist', release: opts.release ?? { x: 60, y: 0 }, target });
  return runReplay({ version: 1, seed: 11, scenario: sc, inputs: [] }, { noGoalie: opts.noGoalie ?? true }).result!;
}

describe('outcome classification', () => {
  it('goal: inside the frame, no goalie', () => {
    expect(shoot({ y: 0, z: 2 }).outcome).toBe('goal');
    expect(shoot({ y: -2.5, z: 3.5 }).outcome).toBe('goal');
    expect(shoot({ y: 2.6, z: 0.2 }, { release: { x: 70, y: 20 } }).outcome).toBe('goal');
  });
  it('post: aimed at either post', () => {
    expect(shoot({ y: NET.halfWidth + PR, z: 2 }).outcome).toBe('post');
    expect(shoot({ y: -NET.halfWidth - PR, z: 1 }).outcome).toBe('post');
  });
  it('crossbar: aimed at the bar', () => {
    expect(shoot({ y: 0, z: NET.height + PR }).outcome).toBe('crossbar');
    expect(shoot({ y: -1.5, z: NET.height + PR * 0.5 }).outcome).toBe('crossbar');
  });
  it('miss: wide and high', () => {
    expect(shoot({ y: 4.5, z: 1 }).outcome).toBe('miss');
    expect(shoot({ y: -6, z: 0.5 }).outcome).toBe('miss');
    expect(shoot({ y: 0, z: 5.5 }).outcome).toBe('miss');
  });
  it('save: a shot into the goalie body', () => {
    const r = shoot({ y: 0, z: 2.5 }, { noGoalie: false });
    expect(r.outcome).toBe('save');
    expect(r.contactPart).not.toBeNull();
  });
  it('a puck that never reaches the net is a miss', () => {
    const sc = scenario({ speedMph: 20, release: { x: -60, y: 0 }, target: { y: 0, z: 0.1 } });
    expect(runReplay({ version: 1, seed: 3, scenario: sc, inputs: [] }, { noGoalie: true }).result!.outcome).toBe('miss');
  });
  it('reports where the shot was headed on the net', () => {
    const r = shoot({ y: 1.2, z: 2.4 });
    expect(r.netY!).toBeCloseTo(1.2, 1);
    expect(r.netZ!).toBeCloseTo(2.4, 1);
    expect(r.speedMph).toBe(75);
  });
});
