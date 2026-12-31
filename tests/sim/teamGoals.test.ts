import { describe, expect, it } from 'vitest';
import { planGame, shootoutShot } from '../../src/fullgame/plan';
import { createOvertimeSim, stepOvertime } from '../../src/ot/sim';
import { DEFAULT_CONFIG, RINK, TICK_HZ } from '../../src/sim/config';
import { createSim, playsOn, step, type Sim } from '../../src/sim/sim';

const IDLE = { keys: 0, aimLat: 0, aimH: 0 };
const C = DEFAULT_CONFIG.skating;
const played = (scenario: object, seed: number): Sim => {
  const sim = createSim({ ...scenario, goalieHeightFt: 6 } as Parameters<typeof createSim>[0], seed);
  while (!sim.outcome) step(sim, IDLE);
  return sim;
};
const shots = [3, 11].flatMap((s) => planGame(s, 'pro', 'college').shots);

describe("the player's team at the far net", () => {
  it('scores every goal it owes with a shot that crosses the line, and changes no result', () => {
    const waits: number[] = [];
    shots.forEach((s, i) => {
      const sim = played(s.scenario, s.seed), was = [sim.outcome, sim.resolvedTick];
      const two = i % 4 === 0;
      sim.ours = two ? ['goal', 'goal'] : ['goal'];
      let done = 0, from = sim.tick, px = sim.puck.x;
      while (done < sim.ours.length && sim.tick - from < 60 * TICK_HZ) {
        px = sim.puck.x;
        step(sim, IDLE, true);
        const st = sim.playOn;
        if (!st || st.done === done) continue;
        done = st.done;
        waits.push((sim.tick - from) / TICK_HZ);
        from = sim.tick;
        // over the line between the posts, under the bar, by a shot from out in front
        expect(px).toBeGreaterThan(-RINK.goalLineX - 0.6);
        expect(sim.puck.x).toBeLessThanOrEqual(-RINK.goalLineX);
        expect(Math.abs(sim.puck.y)).toBeLessThan(3);
        expect(sim.puck.z).toBeLessThan(4);
        expect(st.inFar).toBe(true);
        expect(sim.shot.play!.teams[st.scorer]).toBe('def');
      }
      expect(done).toBe(sim.ours.length);
      expect([sim.outcome, sim.resolvedTick]).toEqual(was);
    });
    waits.sort((a, b) => a - b);
    expect(waits.at(-1)!).toBeLessThan(45);
  }, 60_000);

  it('takes its attempt in a shootout, and it ends as planned', () => {
    const shot = shootoutShot(planGame(5, 'pro', 'college'), 0);
    for (const what of ['goal', 'stop'] as const) {
      const sim = played(shot.scenario, shot.seed), at = sim.tick;
      sim.ours = [what];
      while (!(sim.playOn && sim.playOn.done) && sim.tick - at < 40 * TICK_HZ) step(sim, IDLE, true);
      expect(sim.playOn!.done).toBe(1);
      for (let t = 0; t < 2 * TICK_HZ; t++) step(sim, IDLE, true);
      expect(sim.puck.x < -RINK.goalLineX && Math.abs(sim.puck.y) < 3).toBe(what === 'goal');
    }
  });
});

describe('the end of a game', () => {
  const atBench = (y: number) => y > RINK.halfWidth;
  it('sends both teams and both goalies to their own bench', () => {
    const last = shots.slice(-3).map((s) => played(s.scenario, s.seed));
    last.push(played(shootoutShot(planGame(5, 'pro', 'college'), 0).scenario, 5));
    for (const sim of last) {
      sim.leaving = true;
      const p = sim.playPos!, was = p.slice(), from = sim.tick;
      while (!sim.playOn?.bench?.done && sim.tick - from < 40 * TICK_HZ) {
        step(sim, IDLE, playsOn(sim) || sim.phase !== 'done');
        for (let k = 0; k < p.length; k += 4) expect(Math.sqrt((p[k]! - was[k]!) ** 2 + (p[k + 1]! - was[k + 1]!) ** 2)).toBeLessThan(C.playOn.maxStepFt + 1e-6);
        was.set(p);
      }
      const b = sim.playOn!.bench!;
      expect(b.done).toBe(true);
      sim.shot.play!.teams.forEach((t, i) => {
        expect(atBench(p[i * 4 + 1]!)).toBe(true);
        expect(p[i * 4]! > 0).toBe(t === 'def');
      });
      expect(atBench(sim.goalie.y) && sim.goalie.x > 0).toBe(true);
      expect(atBench(sim.playOn!.far!.y) && sim.playOn!.far!.x < 0).toBe(true);
      expect(new Set(b.seat).size).toBe(b.seat.length); // nobody shares a place
    }
  });

  it('does the same after overtime, once they have celebrated', () => {
    const sim = createOvertimeSim(4, 'pro');
    while (!sim.winner && sim.tick < 600 * TICK_HZ) stepOvertime(sim);
    expect(sim.winner).not.toBeNull();
    const at = sim.tick;
    while (!sim.bench?.done && sim.tick - at < 45 * TICK_HZ) stepOvertime(sim);
    expect(sim.bench?.done).toBe(true);
    for (const k of sim.skaters) expect(atBench(k.y) && k.x > 0 === (k.team === 'home')).toBe(true);
  });
});
