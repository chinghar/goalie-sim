import { expect, test } from 'vitest';
import { FULL_GAME } from '../../src/sim/config';
import { KEY } from '../../src/sim/input';
import { createSim, step } from '../../src/sim/sim';
import { gameState, planGame, savePct, shotsFaced, shootoutDone, shootoutShot, type GamePlan, type GameShot, type ShotOutcome } from '../../src/fullgame/plan';

// Full-game mode: a seed plans the whole made-up game.
/** The shots that come whatever happens. */
const regular = (p: GamePlan) => p.shots.filter((s) => !s.spare);
const kind = (s: GameShot) => s.scenario.play ? s.scenario.play.name : s.scenario.preset;

test('same seed same game', () => {
  expect(planGame(7, 'pro', 'college')).toEqual(planGame(7, 'pro', 'college'));
  expect(planGame(8, 'pro', 'college')).not.toEqual(planGame(7, 'pro', 'college'));
});

test('counts and spacing', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const p = planGame(seed, 'pro', 'college');
    const chances = regular(p), n = chances.length;
    expect(n).toBeGreaterThanOrEqual(14);
    expect(n).toBeLessThanOrEqual(17);
    for (const per of [1, 2, 3] as const) {
      const ts = p.shots.filter((s) => s.period === per).map((s) => s.t);
      expect(Math.abs(chances.filter((s) => s.period === per).length - n / 3)).toBeLessThanOrEqual(2);
      for (let i = 0; i < ts.length; i++) {
        expect(ts[i]).toBeGreaterThanOrEqual((per - 1) * 1200);
        expect(ts[i]).toBeLessThan(per * 1200);
        if (i) expect(ts[i]! - ts[i - 1]!).toBeGreaterThanOrEqual(20);
      }
    }
    p.shots.forEach((s, k) => expect(s.k).toBe(k));
    expect(p.pps).toHaveLength(1);
    for (const pp of p.pps) {
      expect(pp.end - pp.start).toBe(120);
      expect(p.shots.filter((s) => s.t >= pp.start && s.t < pp.end && s.pp).length).toBeGreaterThanOrEqual(2);
    }
    for (const s of p.shots) expect(s.pp).toBe(p.pps.some((pp) => s.t >= pp.start && s.t < pp.end));
    expect(p.goals.length).toBeLessThanOrEqual(7);
    for (const g of p.goals) expect(g.t).toBeGreaterThan(p.shots[0]!.t);
    // Never two of your goals between the same two shots, so they do not pile up while you wait.
    const waits = p.goals.map((g) => `${g.period} ${regular(p).filter((s) => s.t < g.t).length}`);
    expect(new Set(waits).size).toBe(waits.length);
  }
});

test('every period has at least 5 shots on goal, however many miss', () => {
  for (let seed = 1; seed <= 400; seed++) {
    const p = planGame(seed, 'pro', 'college', seed % 2 ? { home: 'SJS', away: 'COL' } : undefined); // a strong opponent has more chances
    for (const unlucky of [0, 0.2, 0.4]) { // the share that misses the net
      const outs: ShotOutcome[] = [], onGoal = [0, 0, 0, 0];
      for (let next = shotsFaced(p, outs).next, last = next; next; next = shotsFaced(p, outs).next) {
        if (last && last !== next && last.period === next.period) expect(next.t - last.t).toBeGreaterThanOrEqual(20);
        last = next;
        const miss = (next.k * 3 + seed) % 10 < unlucky * 10;
        if (next.spare) expect(onGoal[next.period]).toBeLessThan(5); // a spare shot only when it is needed
        outs.push(miss ? 'miss' : 'save');
        if (!miss) onGoal[next.period]!++;
      }
      for (const per of [1, 2, 3]) { expect(onGoal[per]).toBeGreaterThanOrEqual(5); expect(onGoal[per]).toBeLessThanOrEqual(9); }
      expect(shotsFaced(p, outs).faced.length).toBe(outs.length);
      expect(gameState(p, outs)).toMatchObject({ next: null, regulationOver: true, shots: onGoal[1]! + onGoal[2]! + onGoal[3]! }); // misses are not counted
    }
  }
});

/** ft/s of each skater over the 0.1 s before tick t. */
const speeds = (cp: NonNullable<ReturnType<typeof createSim>['shot']['play']>, t: number): number[] => Array.from({ length: cp.n }, (_, i) => {
  const a = (t * cp.n + i) * 4, b = ((t - 24) * cp.n + i) * 4;
  return Math.hypot(cp.track[a]! - cp.track[b]!, cp.track[a + 1]! - cp.track[b + 1]!) * 10;
});

test('attackers and defenders keep skating until every shot, and the shot is the one the play had anyway', () => {
  let all = 0, standing = 0;
  for (let seed = 1; seed <= 25; seed++) for (const s of planGame(seed, 'pro', seed % 2 ? 'college' : 'youth').shots) {
    const sc = { ...s.scenario, goalieHeightFt: 6.2 }, sim = createSim(sc, s.seed), cp = sim.shot.play!, was = createSim({ ...sc, keepMoving: false }, s.seed).shot, end = cp.releaseTick * cp.n * 4;
    expect(cp.scenario).toBeTruthy(); // live 5-on-5, never a drawn-up play
    // The same shot, with every attacker in the same place, and the same defenders in its way.
    expect({ ...sim.shot, play: null, start: null }).toEqual({ ...was, play: null, start: null });
    for (let i = 0; i < cp.n * 4; i++) if (cp.teams[i >> 2] === 'att') expect(cp.track[end + i]).toBeCloseTo(was.play!.track[end + i]!, 6);
    const still = { att: 0, def: 0 }, one = Array<number>(cp.n).fill(0);
    for (let t = 24; t <= cp.releaseTick; t += 24) {
      const v = speeds(cp, t);
      for (const team of ['att', 'def'] as const) {
        const own = v.filter((_, i) => cp.teams[i] === team);
        still[team] = own.reduce((a, b) => a + b, 0) / own.length < 4 ? still[team] + 0.1 : 0;
        expect(still[team], `${team} still, game ${seed} shot ${s.k} ${cp.scenario}`).toBeLessThan(0.35);
      }
      v.forEach((x, i) => { all++; if (x < 3) standing++; one[i] = x < 3 ? one[i]! + 0.1 : 0; expect(one[i], `${cp.ids[i]} stands, game ${seed} shot ${s.k} ${cp.scenario}`).toBeLessThan(1.5); });
      for (let i = 0; i < cp.n; i++) for (let j = 0; j < i; j++) {
        const a = (t * cp.n + i) * 4, b = (t * cp.n + j) * 4;
        expect(Math.hypot(cp.track[a]! - cp.track[b]!, cp.track[a + 1]! - cp.track[b + 1]!)).toBeGreaterThan(1.9); // nobody skates through anybody
      }
    }
  }
  expect(standing / all).toBeLessThan(0.07);
}, 60_000);

test('every play makes hockey sense: the carrier attacks with pace, a defender is on them from the net side, and the others have a man', () => {
  let carried = 0, slow = 0, alone = 0, netSide = 0, threats = 0, marked = 0, rushes = 0, back = 0;
  for (let seed = 1; seed <= 16; seed++) for (const s of planGame(seed, 'pro', seed % 2 ? 'college' : 'youth').shots) {
    const cp = createSim({ ...s.scenario, goalieHeightFt: 6.2 }, s.seed).shot.play!, rush = cp.scenario === 'twoOnOne', at = (t: number, i: number) => [cp.track[(t * cp.n + i) * 4]!, cp.track[(t * cp.n + i) * 4 + 1]!] as const;
    const apart = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!), net = [89, 0] as const;
    const team = (t: 'att' | 'def') => cp.teams.flatMap((x, i) => (x === t ? [i] : []));
    for (let t = 24; t < cp.releaseTick; t += 24) {
      const h = cp.holder[t]!, D = team('def').map((i) => at(t, i));
      if (h >= 0) {
        const p = at(t, h), v = speeds(cp, t)[h]!, gap = Math.min(...D.map((d) => apart(d, p)));
        if (rush) { rushes++; if (D.some((d) => apart(d, net) < apart(p, net))) back++; } else { // a rush has beaten all but one, who backs up with it
          carried++;
          if (v < 8 && gap > 6) slow++;
          if (gap > 12) alone++;
          if (D.some((d) => apart(d, p) < 14 && apart(d, net) < apart(p, net))) netSide++;
        }
      }
      if (!rush) for (const i of team('att')) { const p = at(t, i); if (p[0] > 60 && p[0] < 86) { threats++; if (D.some((d) => apart(d, p) < 11 && apart(d, net) < apart(p, net) + 1)) marked++; } }
    }
  }
  expect(carried).toBeGreaterThan(1500);
  expect(slow / carried, 'dawdles in open ice').toBeLessThan(0.03);
  expect(alone / carried, 'nobody near the puck').toBeLessThan(0.06);
  expect(netSide / carried, 'nobody between the puck and the net').toBeGreaterThan(0.94);
  expect(marked / threats, 'open men near the net').toBeGreaterThan(0.85);
  expect(back / rushes, 'a rush nobody is back for').toBeGreaterThan(0.97);
}, 60_000);

test('kinds', () => {
  const seen = new Set<string>();
  for (let seed = 1; seed <= 50; seed++) {
    const p = planGame(seed, 'youth', 'pro');
    let run = 1;
    p.shots.forEach((s, i, all) => {
      seen.add(kind(s));
      if (i && kind(s) === kind(all[i - 1]!)) run++; else run = 1;
      expect(run).toBeLessThanOrEqual(3);
      expect(s.scenario.level).toBe('youth');
      expect(s.scenario.difficulty).toBe('pro');
      expect(s.scenario.preset).not.toBe('breakaway');
      if (s.scenario.play) expect(s.scenario.preset).toBe('slot');
      if (s.pp) expect(s.scenario.play?.name === 'Power play' || ['screen', 'tip'].includes(s.scenario.traffic ?? '')).toBe(true);
    });
  }
  expect(seen.size).toBeGreaterThanOrEqual(Object.keys(FULL_GAME.mix).length);
});

test('gameState follows the plan', () => {
  const p = planGame(11, 'pro', 'college'), outs: ShotOutcome[] = [];
  while (shotsFaced(p, outs).next) outs.push(outs.length === 2 ? 'goal' : outs.length === 3 ? 'miss' : 'save');
  const shots = shotsFaced(p, outs).faced;
  const st0 = gameState(p, []);
  expect(st0).toMatchObject({ home: 0, away: 0, period: 1, shots: 0, saves: 0, endOfPeriod: false, regulationOver: false });
  expect(st0.next).toBe(shots[0]);
  expect(st0.clock).toBe(1200 - shots[0]!.t);
  for (let n = 1; n < shots.length; n++) {
    const st = gameState(p, outs.slice(0, n));
    const next = shots[n]!;
    expect(st.next).toBe(next);
    expect(st.home).toBe(p.goals.filter((g) => g.t < next.t).length);
    expect(st.away).toBe(n > 2 ? 1 : 0);
    expect(st.shots).toBe(n > 3 ? n - 1 : n);
    expect(st.endOfPeriod).toBe(next.period > shots[n - 1]!.period);
    expect(st.period).toBe(next.period);
    expect(st.clock).toBe(next.period * 1200 - next.t);
    expect(st.pp).toBe(next.pp);
    const prevT = shots[n - 1]!.t;
    expect(st.newGoals).toEqual(p.goals.filter((g) => g.t > prevT && g.t < next.t));
  }
});

test('goals after the last shot count', () => {
  const p = planGame(11, 'pro', 'college'), shots = regular(p);
  const st = gameState(p, shots.map(() => 'save'));
  expect(st.next).toBeNull();
  expect(st.regulationOver).toBe(true);
  expect(st.home).toBe(p.goals.length);
  expect(st.saves).toBe(shots.length);
});

// One shot, against a goalie who stays on the angle and answers it 190 ms after it is taken, or one who never moves.
function face(shot: GameShot, moves: boolean) {
  const input = { keys: 0, aimLat: 0, aimH: 0 };
  const sim = createSim({ ...shot.scenario, goalieHeightFt: 6.1 }, shot.seed);
  let seen = 0;
  while (sim.phase !== 'done' && !sim.outcome) {
    const g = sim.goalie, pk = sim.puck;
    input.keys = 0;
    if (moves) {
      const dx = 89 - pk.x, d = Math.hypot(dx, pk.y) || 1;
      const x = 89 - (4 * dx) / d, y = (4 * pk.y) / d;
      if (g.y < y - 0.3) input.keys |= KEY.RIGHT; else if (g.y > y + 0.3) input.keys |= KEY.LEFT;
      if (g.x > x + 0.4) input.keys |= KEY.OUT; else if (g.x < x - 0.4) input.keys |= KEY.IN;
      seen = pk.vx > 45 && Math.abs(pk.y + (pk.vy * dx) / pk.vx) < 4.5 ? seen + 1 : 0;
      if (seen > 46) {
        const s = (g.x - pk.x) / pk.vx;
        input.keys |= pk.z + pk.vz * s - 16 * s * s > 1.6 ? KEY.COVER : KEY.BUTTERFLY;
      }
    }
    step(sim, input);
  }
  return sim;
}

function winShare(moves: boolean, games: number): number {
  let wins = 0;
  for (let i = 1; i <= games; i++) {
    const p = planGame(Math.imul(i, 2654435761) >>> 0, 'pro', 'college'), outs: ShotOutcome[] = [];
    for (let next = shotsFaced(p, outs).next; next; next = shotsFaced(p, outs).next) {
      const { outcome } = face(next, moves);
      outs.push(outcome === 'goal' || outcome === 'save' ? outcome : 'miss');
    }
    const against = outs.filter((o) => o === 'goal').length;
    wins += p.goals.length > against ? 1 : p.goals.length === against ? 0.5 : 0;
  }
  return wins / games;
}

test('a good goalie can win about half of College games, a still one cannot', () => {
  const good = winShare(true, 60);
  expect(good).toBeGreaterThan(0.38);
  expect(good).toBeLessThan(0.62);
  expect(winShare(false, 60)).toBeLessThan(0.1);
}, 120_000);

test('savePct', () => {
  expect(savePct(11, 12)).toBe('.917');
  expect(savePct(5, 5)).toBe('1.000');
  expect(savePct(0, 0)).toBe('—');
});

test('shootout ends when decided', () => {
  expect(shootoutDone([true, true], [false, false])).toBe('away');
  expect(shootoutDone([true], [false])).toBeNull();
  expect(shootoutDone([false, false, false], [false, false, false])).toBeNull();
  expect(shootoutDone([true, false, true], [true, true, true])).toBe('home');
  expect(shootoutDone([true, false, false, true], [false, true, false, false])).toBe('away');
  expect(shootoutDone([true, false, false, true], [false, true, false])).toBeNull();
  const p = planGame(3, 'pro', 'college');
  expect(shootoutShot(p, 0)).toEqual(shootoutShot(p, 0));
  expect(shootoutShot(p, 0).scenario.play?.name).toBe('Shootout');
  expect(shootoutShot(p, 1).seed).not.toBe(shootoutShot(p, 0).seed);
});
