import { describe, expect, it } from 'vitest';
import { analyzeShot } from '../../src/sim/analysis';
import { planGame } from '../../src/fullgame/plan';
import { createOvertimeSim, stepOvertime } from '../../src/ot/sim';
import { DEFAULT_CONFIG, TICK_HZ } from '../../src/sim/config';
import { KEY } from '../../src/sim/input';
import { createLeadIn, drawnAs, easeGap, pictureGap } from '../../src/sim/leadIn';
import { PLAY_PRESET_IDS, PLAY_PRESETS } from '../../src/sim/plays';
import { creaseGap, puckInCrease } from '../../src/sim/rinkBounds';
import { makeScenario, type Scenario } from '../../src/sim/scenario';
import { createSim, getResult, step, type Sim } from '../../src/sim/sim';
import { S_SHOOTER, S_SIZE, S_SKATERS, SKATER_FIELDS, writeSnapshot } from '../../src/sim/snapshot';

const none = { keys: 0, aimLat: 0, aimH: 0 };
const PLAY_ON = DEFAULT_CONFIG.skating.playOn;
const dist = (p: Float64Array, a: number, b: number) => Math.hypot(p[a * 4]! - p[b * 4]!, p[a * 4 + 1]! - p[b * 4 + 1]!);

function finish(scenario: Omit<Scenario, 'goalieHeightFt'>, seed: number, keys = 0): Sim {
  const sim = createSim({ ...scenario, goalieHeightFt: 6 }, seed);
  while (!sim.outcome) step(sim, { ...none, keys: sim.tick % 40 < 20 ? keys : 0 });
  return sim;
}

/** Every shot of four full games, two thirds of them with the goalie trying to cover, sorted by how they ended. */
const shots = [11, 12, 13, 14].flatMap((g) => planGame(g * 7919, 'pro', 'college').shots).map((s, i) => ({ ...s, keys: i % 3 ? KEY.COVER : 0 }));
const endings = { live: [] as typeof shots, whistle: [] as typeof shots, goal: [] as typeof shots };
for (const s of shots) {
  const sim = finish(s.scenario, s.seed, s.keys);
  endings[sim.caught ? 'whistle' : sim.outcome === 'goal' ? 'goal' : 'live'].push(s);
}

describe('play after the result', () => {
  it('never changes the result, however long it goes on, and is the same every time', () => {
    for (const s of shots.slice(0, 24)) {
      const a = finish(s.scenario, s.seed, s.keys), b = finish(s.scenario, s.seed, s.keys);
      while (a.phase !== 'done') step(a, none);
      const details = JSON.stringify([getResult(a), analyzeShot(a)]);
      for (let k = 0; k < 12 * TICK_HZ; k++) step(a, none, true);
      while (b.tick < a.tick) step(b, none, true);
      expect(JSON.stringify([getResult(a), analyzeShot(a)])).toBe(details);
      expect([...b.playPos!, b.puck.x, b.puck.y]).toEqual([...a.playPos!, a.puck.x, a.puck.y]);
    }
  });

  it('nobody jumps, overlaps, enters the crease without the puck there or shoots, and the puck stays out of both nets', () => {
    let overlaps = 0, creased = 0, ticks = 0, longest = 0; // one check at the end: an expect per skater per tick takes most of the time
    for (const s of shots) {
      const sim = finish(s.scenario, s.seed, s.keys), n = sim.shot.play!.n, p = sim.playPos!, was = p.slice();
      const goal = sim.outcome === 'goal', rebounds = sim.reboundShots;
      let puckIn = -999;
      for (let k = 0; k < PLAY_ON.seconds * TICK_HZ; k++) {
        step(sim, none, true);
        ticks++;
        if (puckInCrease(sim.puck.x, sim.puck.y)) puckIn = k;
        for (let i = 0; i < n; i++) {
          longest = Math.max(longest, Math.hypot(p[i * 4]! - was[i * 4]!, p[i * 4 + 1]! - was[i * 4 + 1]!));
          for (let j = 0; j < i; j++) if (dist(p, i, j) < 1.9) overlaps++;
          if (p[i * 4]! < 89 && creaseGap(p[i * 4]!, p[i * 4 + 1]!) < -0.01 && k > TICK_HZ && k - puckIn > TICK_HZ && sim.playOn!.carrier !== i) creased++;
        }
        const x = Math.abs(sim.puck.x);
        if (!goal && !sim.caught && x > 89.3 && x < 92 && Math.abs(sim.puck.y) < 2.9 && sim.puck.z < 3.8) throw new Error(`puck in a net after ${sim.outcome}`);
        was.set(p);
      }
      expect(sim.reboundShots).toBe(rebounds);
    }
    expect(longest).toBeLessThan(0.16);
    expect(overlaps / ticks).toBeLessThan(0.01);
    expect(creased / ticks).toBeLessThan(0.002);
  });

  it('a loose puck stays in play: both teams get it, pass it and lose it', () => {
    expect(endings.live.length).toBeGreaterThan(15);
    let passes = 0, changes = 0, mixed = 0, looks = 0;
    const held = { att: 0, def: 0 };
    for (const s of endings.live) {
      const sim = finish(s.scenario, s.seed, s.keys), cp = sim.shot.play!;
      let from = -1, side = '';
      for (let k = 0; k < 7 * TICK_HZ; k++) {
        step(sim, none, true);
        const st = sim.playOn!, v = sim.lastVel!;
        if (st.passFrom >= 0 && st.passFrom !== from) passes++;
        from = st.passFrom;
        if (st.carrier >= 0) {
          const team = cp.teams[st.carrier]!;
          held[team]++;
          if (side && team !== side) changes++;
          side = team;
        }
        if (k % 60 === 0) {
          looks++;
          let left = 0, right = 0;
          for (let i = 0; i < cp.n; i++) if (v[i * 2]! < -2) left++; else if (v[i * 2]! > 2) right++;
          if (left && right) mixed++;
        }
      }
    }
    expect(passes / endings.live.length).toBeGreaterThan(1.5);
    expect(changes).toBeGreaterThan(endings.live.length / 3);
    expect(Math.min(held.att, held.def)).toBeGreaterThan(0.15 * (held.att + held.def));
    expect(mixed / looks).toBeGreaterThan(0.4); // not everyone skating the same way
  });

  it('after a goal the scoring team gathers around the scorer by the side boards, and the other team stays away', () => {
    expect(endings.goal.length).toBeGreaterThan(15);
    for (const s of endings.goal) {
      const sim = finish(s.scenario, s.seed, s.keys), cp = sim.shot.play!, p = sim.playPos!, scorer = sim.lastShooter;
      for (let k = 0; k < 3 * TICK_HZ; k++) step(sim, none, true);
      let close = 0, mates = 0;
      for (let i = 0; i < cp.n; i++) {
        if (i === scorer) continue;
        const d = dist(p, i, scorer);
        if (cp.teams[i] === 'att') { mates++; if (d < 8) close++; expect(sim.playOn!.mood[i]).toBeGreaterThan(0.3); }
        else { expect(d).toBeGreaterThan(5); expect(sim.playOn!.mood[i]).toBe(-1); }
      }
      expect(cp.teams[scorer]).toBe('att');
      expect(close).toBeGreaterThanOrEqual(mates - 1);
      expect(Math.abs(p[scorer * 4 + 1]!)).toBeGreaterThan(33);
    }
  });

  it('after a covered save the puck is dropped at the nearest dot 3 seconds later, with everyone there, and play goes on', () => {
    expect(endings.whistle.length).toBeGreaterThan(3);
    for (const s of endings.whistle) {
      const sim = finish(s.scenario, s.seed, s.keys), cp = sim.shot.play!, p = sim.playPos!, from = sim.tick;
      while (sim.playOn?.kind !== 'drop') step(sim, none, true);
      const st = sim.playOn!;
      expect((sim.tick - from) / TICK_HZ).toBeCloseTo(3, 1);
      expect([Math.abs(sim.puck.x), Math.abs(sim.puck.y)]).toEqual([69, 22]);
      for (let i = 0; i < cp.n; i++) expect(Math.hypot(p[i * 4]! - st.tx[i]!, p[i * 4 + 1]! - st.ty[i]!)).toBeLessThan(4);
      let held = false;
      for (let k = 0; k < 4 * TICK_HZ; k++) { step(sim, none, true); held ||= st.carrier >= 0; }
      expect(held).toBe(true);
      expect(sim.caught).toBe(true); // the save itself stays what it was
    }
  });

  it('with a next shot to come, play works its way into its opening places, and the picture carries on without a jump', () => {
    let ready = 0;
    const pairs = shots.slice(0, 24).flatMap((s, i) => (shots[i + 1]!.t > s.t ? [[s, shots[i + 1]!] as const] : []));
    for (const [s, to] of pairs) {
      const sim = finish(s.scenario, s.seed, s.keys), next = createSim({ ...to.scenario, goalieHeightFt: 6 }, to.seed);
      const lead = sim.lead = createLeadIn(sim, next)!, p = sim.playPos!, from = sim.tick;
      const result = () => JSON.stringify([getResult(sim), analyzeShot(sim)]);
      while (sim.phase !== 'done') step(sim, none);
      const before = result();
      while (!sim.playOn?.ready && sim.tick - from < 40 * TICK_HZ) step(sim, none, true);
      expect(sim.playOn!.ready).toBe(true);
      expect(result()).toBe(before);
      let far = Math.hypot(sim.puck.x - next.puck.x, sim.puck.y - next.puck.y);
      for (let i = 0; i < lead.from.length; i++) if (lead.from[i]! >= 0) far = Math.max(far, Math.hypot(p[i * 4]! - lead.at[i * 4]!, p[i * 4 + 1]! - lead.at[i * 4 + 1]!));
      if (far < 2) ready++;
      const was = new Float64Array(S_SIZE), now = new Float64Array(S_SIZE);
      writeSnapshot(sim, was); writeSnapshot(next, now);
      easeGap(now, pictureGap(sim, was, next, now, lead), 0);
      for (let k = 0; k < S_SHOOTER; k++) expect(now[k]).toBeCloseTo(was[k]!, 6); // puck and goalie
      const a = sim.shot.play!.shooter, b = next.shot.play!.shooter;
      for (let j = 0; j < lead.who.length; j++) {
        if (j === b || lead.who[j]! < 0 || lead.who[j] === a) continue;
        const o = S_SKATERS + (drawnAs(b, j) - 1) * SKATER_FIELDS, f = S_SKATERS + (drawnAs(a, lead.who[j]!) - 1) * SKATER_FIELDS;
        for (let k = 0; k < 4; k++) expect(now[o + k]).toBeCloseTo(was[f + k]!, 6);
      }
    }
    expect(pairs.length).toBeGreaterThan(15);
    expect(ready).toBeGreaterThan(pairs.length * 0.85);
  });

  it('works with uneven sides, down to a lone skater', () => {
    for (const id of PLAY_PRESET_IDS) {
      for (let seed = 1; seed <= 4; seed++) {
        const sim = finish({ ...makeScenario('slot', 'college'), play: PLAY_PRESETS[id] }, seed * 31);
        for (let k = 0; k < 12 * TICK_HZ; k++) step(sim, none, true);
        for (const v of sim.playPos!) expect(Number.isFinite(v)).toBe(true);
        if (sim.shot.play!.n < 2) expect(sim.playOn!.kind).toBe('leave');
      }
    }
  });
});

describe('the overtime winner', () => {
  it('the winners gather around the scorer and the others hang their heads', () => {
    let seen = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const ot = createOvertimeSim(seed * 999, 'college');
      while (!ot.winner && ot.tick < 90 * TICK_HZ) stepOvertime(ot);
      if (!ot.winner) continue;
      seen++;
      const was = ot.skaters.map((k) => [k.x, k.y]);
      for (let t = 0; t < 4 * TICK_HZ; t++) {
        stepOvertime(ot);
        ot.skaters.forEach((k, i) => {
          expect(Math.hypot(k.x - was[i]![0]!, k.y - was[i]![1]!)).toBeLessThan(0.16);
          was[i] = [k.x, k.y];
        });
      }
      const scorer = ot.skaters.find((k) => k.id === ot.winningScorer)!;
      for (const k of ot.skaters) {
        if (k.team === ot.winner) { expect(k.mood).toBeGreaterThan(0.5); expect(Math.hypot(k.x - scorer.x, k.y - scorer.y)).toBeLessThan(12); }
        else expect(k.mood).toBe(-1);
      }
    }
    expect(seen).toBeGreaterThan(3);
  });
});
