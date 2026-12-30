import { describe, expect, it } from 'vitest';
import { defaultA11y, rebindKey } from '../../src/ui/bindings';
import { CONTROL_STEPS, controlSteps, practiceResult, practiceShots, TUTORIAL_STEPS } from '../../src/ui/tutorialSteps';
import { KEY } from '../../src/sim/input';
import { createSim, getResult, step, type Sim } from '../../src/sim/sim';

const a11y = defaultA11y(false);
const DEVICES = ['keyboard', 'touch', 'gamepad'] as const;

describe('controls tutorial', () => {
  it('has one step for each control, in every set of words', () => {
    for (const d of DEVICES) for (const manual of [false, true]) {
      const steps = controlSteps(d, a11y.keys, a11y.pad, manual);
      expect(steps.map((s) => s.title)).toEqual(['Move side to side', 'Move out and back', 'T-push', 'Butterfly', 'Glove and blocker', 'Seal the left post', 'Seal the right post',
        'Stand and crouch', 'Replay', 'Next shot', 'Pause']);
      expect(steps.length).toBe(CONTROL_STEPS);
      expect(steps.length + practiceShots(d, a11y.keys, a11y.pad, manual, 6).length).toBe(TUTORIAL_STEPS);
      if (d === 'touch') expect(JSON.stringify(steps)).not.toMatch(/mouse|keyboard|gamepad|Esc|Space/);
      expect(JSON.stringify(steps)).not.toContain('not set');
    }
  });

  it("uses the player's own keys, and says when a control has none", () => {
    const own = rebindKey(a11y.keys, 'butterfly', 'KeyB');
    if (own === 'reserved') throw new Error();
    const fly = controlSteps('keyboard', own.keys, a11y.pad, false)[3]!;
    expect(fly.text).toContain('Hold B ');
    expect(fly.parts[0]!.show).toEqual(['B']);
    expect(controlSteps('keyboard', { ...a11y.keys, stand: [] }, a11y.pad, false)[7]!.hint).toContain('This control has no key');
  });

  it('practice shots go in if nobody moves, and the move just taught stops them at any goalie height', () => {
    for (const catches of ['L', 'R'] as const) {
    const face = (i: number, height: number, keys: (sim: Sim) => number) => {
      const p = practiceShots('keyboard', a11y.keys, a11y.pad, false, height, catches)[i]!;
      const sim = createSim(p.scenario, p.seed);
      while (sim.phase !== 'done') step(sim, { keys: keys(sim), aimLat: 0, aimH: 0 });
      return getResult(sim)!.outcome;
    };
    const after = (s: Sim) => (s.tick - s.shot.releaseTick) / 240;
    for (const height of [5.5, 6, 6.17, 6.5]) {
      if (height <= 6.17) for (let i = 0; i < 3; i++) expect(face(i, height, () => 0), `shot ${i}, ${height} ft`).toBe('goal');
      for (const react of [0.05, 0.15, 0.25]) {
        expect(face(0, height, (s) => (after(s) > react && after(s) < react + 0.1 ? KEY.COVER : 0)), `glove ${react}`).toBe('save');
        expect(face(1, height, (s) => (after(s) > react ? KEY.BUTTERFLY : 0)), `butterfly ${react}`).toBe('save');
      }
      expect(face(1, height, () => KEY.BUTTERFLY)).toBe('save');
      for (const slide of [0.4, 0.5, 0.8]) expect(face(2, height, (s) => (s.tick < slide * 240 ? KEY.RIGHT : 0)), `slide ${slide}, ${height} ft, ${catches}`).toBe('save');
    }
    }
  });

  it('names the right side for the glove of either hand', () => {
    const words = (catches: 'L' | 'R') => [controlSteps('keyboard', a11y.keys, a11y.pad, true, catches)[4]!.text, practiceShots('keyboard', a11y.keys, a11y.pad, true, 6, catches)[0]!.text];
    expect(words('L')[0]).toContain('left for your glove');
    expect(words('L')[1]).toContain('on your left');
    expect(words('R')[0]).toMatch(/left for your blocker.*right for your glove/);
    expect(words('R')[1]).toContain('on your right');
  });

  it('says what happened, whatever happened', () => {
    const p = practiceShots('touch', a11y.keys, a11y.pad, false, 6)[1]!;
    expect(practiceResult({ outcome: 'save' }, p)).toContain('stopped it');
    expect(practiceResult({ outcome: 'goal' }, p)).toContain('Hold Butterfly a little earlier');
    expect(practiceResult({ outcome: 'miss' }, p)).toContain('missed the net');
    expect(practiceResult({ outcome: 'post' }, p)).toContain('stayed out');
  });
});
