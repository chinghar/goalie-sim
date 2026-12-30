import { expect, test } from 'vitest';
import { DEFAULT_CONFIG } from '../../src/sim/config';
import { createGoalie, updateGoalie } from '../../src/sim/goalie';
import { KEY } from '../../src/sim/input';
import { PLAY_PRESETS } from '../../src/sim/plays';
import { createRng } from '../../src/sim/rng';
import { makeScenario } from '../../src/sim/scenario';
import { resolveShot } from '../../src/sim/shot';
import { createSim, getResult, step } from '../../src/sim/sim';

test('wraparound: goalie tracks puck behind the goal line and post play angles toward the puck', () => {
  const g = createGoalie(DEFAULT_CONFIG, DEFAULT_CONFIG.goalie.heightFt);
  const events: never[] = [];
  // Puck skating behind the net to the right post (x = 94, y = 6)
  for (let t = 0; t < 180; t++) {
    updateGoalie(g, { keys: 0, aimLat: 0, aimH: 0 }, true, 94, 6, DEFAULT_CONFIG, events, t);
  }
  expect(g.alpha).toBeLessThan(-1.2); // rotated past old 1.2 rad limit toward the right post (+y => negative alpha)

  // Holding POST_R while puck is at the right wraparound release (x = 88.5, y = 7) angles toward the puck
  for (let t = 180; t < 360; t++) {
    updateGoalie(g, { keys: KEY.POST_R, aimLat: 0, aimH: 0 }, true, 88.5, 7, DEFAULT_CONFIG, events, t);
  }
  expect(g.alpha).toBeLessThan(-0.8);
});

test('wraparound play is saveable when holding POST_R', () => {
  let saves = 0;
  for (let seed = 1; seed <= 100; seed++) {
    const sim = createSim({ ...makeScenario('slot', 'college'), play: PLAY_PRESETS.wraparound }, seed);
    while (sim.phase !== 'done') {
      step(sim, { keys: KEY.POST_R, aimLat: 0, aimH: 0 });
    }
    const r = getResult(sim);
    if (r && r.outcome !== 'goal') saves++;
  }
  expect(saves).toBeGreaterThan(50);
});

test('5v5 presence on non-breakaway presets and plays; breakaway & shootout stay 1-on-0', () => {
  for (const preset of ['point', 'slot', 'oneTimer'] as const) {
    const shot = resolveShot(DEFAULT_CONFIG, makeScenario(preset, 'college'), createRng(7));
    expect(shot.play).not.toBeNull();
    expect(shot.play!.n).toBe(10);
    expect(shot.play!.teams.filter((t) => t === 'def')).toHaveLength(5);
  }
  const brk = resolveShot(DEFAULT_CONFIG, makeScenario('breakaway', 'college'), createRng(7));
  expect(brk.skaters).toHaveLength(0);
  expect(PLAY_PRESETS.shootout.skaters).toHaveLength(1);
  expect(PLAY_PRESETS.wraparound.skaters).toHaveLength(9);
  expect(PLAY_PRESETS.crossIce.skaters).toHaveLength(9);
  expect(PLAY_PRESETS.scramble.skaters).toHaveLength(9);
});

test('deflections and tips occur frequently on medium difficulty', () => {
  let tipsOrDefl = 0;
  for (let seed = 1; seed <= 100; seed++) {
    const shot = resolveShot(DEFAULT_CONFIG, makeScenario('point', 'college'), createRng(seed));
    if (shot.traffic === 'tip' || shot.traffic === 'deflection') tipsOrDefl++;
  }
  expect(tipsOrDefl).toBeGreaterThanOrEqual(20);
});
