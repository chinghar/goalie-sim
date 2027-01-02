import { beforeAll, describe, expect, it, vi } from 'vitest';
import { planGame, shotsFaced, type GamePlan, type GameShot, type ShotOutcome } from '../../src/fullgame/plan';
import { PLAN_VERSION } from '../../src/fullgame/version';
import { TICK_HZ } from '../../src/sim/config';
import { createSim } from '../../src/sim/sim';
import { runReplay } from '../../src/sim/replay';
import { S_GOALIE, MAX_SKATERS, S_PUCK, S_SHOOTER, S_SKATERS, SKATER_FIELDS } from '../../src/sim/snapshot';

// Whole games played without a browser, looked at after every frame.
type Press = 'at once' | 'late' | 'twice' | 'never';
let F: typeof import('../../src/ui/fullgame'), session: typeof import('../../src/ui/session')['session'], store: typeof import('../../src/ui/store')['useStore'];
let now = 0, queue: ((t: number) => void)[] = [];

beforeAll(async () => {
  vi.resetModules();
  const mem = new Map<string, string>();
  const localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); } };
  vi.stubGlobal('localStorage', localStorage);
  vi.stubGlobal('window', { localStorage, matchMedia: () => ({ matches: false }) });
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('requestAnimationFrame', (f: (t: number) => void) => queue.push(f));
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  ({ session } = await import('../../src/ui/session'));
  ({ useStore: store } = await import('../../src/ui/store'));
  F = await import('../../src/ui/fullgame');
  await import('../../src/sim/analysis');
});

function frame(dt: number): void {
  now += dt * 1000;
  session.advance(dt, 1);
  const l = queue;
  queue = [];
  for (const f of l) f(now);
}

function open(seed: number, on: boolean, faced: number, outcomes = Array<string>(faced).fill('save')): void {
  queue = [];
  localStorage.setItem('goalie-sim-game', JSON.stringify({ current: { planVersion: PLAN_VERSION, seed, level: 'pro', difficulty: 'college', outcomes, shootout: null, summary: { home: 0, away: 0, period: 1 } }, record: { wins: 0, losses: 0 } }));
  store.getState().set({ settings: { ...store.getState().settings, continuousPlay: on } });
  F.continueGame();
}

/** The shot of the plan that comes next. */
const nextShot = (plan: GamePlan): GameShot | null => shotsFaced(plan, F.currentGame()!.outcomes).next;
/** A game `back` shots from its end, with `goals` of its first shots gone in. */
function nearEnd(plan: GamePlan, back: number, goals: number): ShotOutcome[] {
  const out: ShotOutcome[] = [];
  while (shotsFaced(plan, out).next) out.push(out.length < goals ? 'goal' : 'save');
  return out.slice(0, out.length - back);
}

/** The shot on the ice has just begun, from its own first moment: nothing led into it. */
const fresh = (): boolean => {
  const s = session.sim!, own = createSim(s.scenario, s.seed);
  return s.tick <= 0.05 * TICK_HZ && !session.lastReplay!.goalie && !store.getState().game!.cut && s.shot.releaseTick === own.shot.releaseTick
    && s.playPos!.every((v, i) => Math.abs(v - own.playPos![i]!) < 1) && Math.abs(s.goalie.x - own.goalie.x) + Math.abs(s.goalie.y - own.goalie.y) < 0.1;
};

const spots = (): number[][] => {
  const v = session.cur, out: number[][] = [[v[S_SHOOTER]!, v[S_SHOOTER + 1]!]];
  for (let o = S_SKATERS; o < S_SKATERS + MAX_SKATERS * SKATER_FIELDS; o += SKATER_FIELDS) if (v[o + 4]) out.push([v[o]!, v[o + 1]!]);
  return out;
};

export interface Audit { longestWait: number; problems: string[]; cards: string[]; faced: number; plan: GamePlan; shortest: number; secondsPlayed: number; longestStill: number; clockHeld: number; last?: string | null; lastAt?: number }

async function play(seed: number, on: boolean, press: Press, o: { tie?: boolean; faced?: number; missed?: boolean; until?: string; dt?: number } = {}): Promise<Audit> {
  const plan = planGame(seed, 'pro', 'college'), dt = o.dt ?? 1 / 60, faced = o.faced ?? 0;
  const a: Audit = { longestWait: 0, problems: [], cards: [], faced: 0, plan, shortest: 99, secondsPlayed: 0, longestStill: 0, clockHeld: 0 };
  const say = (s: string) => { if (a.problems.length < 40) a.problems.push(`${s} | shot ${F.currentGame()?.outcomes.length} at ${F.gameClock().period}/${F.gameClock().left.toFixed(1)} ${session.sim?.playOn?.kind ?? 'shot'}`); };
  open(seed, on, faced, o.tie ? nearEnd(plan, 2, plan.goals.length - 1) : o.missed ? Array<string>(faced).fill('miss') : undefined);
  let sim = session.sim, clock = F.gameClock(), score = [F.goalsShown(), F.currentGame()!.outcomes.filter((x) => x === 'goal').length], pressed = 0, since = 0, was = spots(), still = 0, held = 0, control = 0, cut = 0, card: string | null = null;
  let hurried = 1;
  for (;;) {
    hurried = session.forward;
    frame(dt);
    a.secondsPlayed += dt;
    if (a.secondsPlayed > 7200) { say('the game does not end'); break; }
    const st = store.getState(), g = F.currentGame(), c = st.game?.card ?? null, s = session.sim!, at = F.gameClock();
    if (s.outcome && !st.result && !c) await Promise.resolve();
    // Cards.
    const kind = c ? c.kind + (c.kind === 'intermission' ? c.period : '') : null;
    if (kind && kind !== card) {
      a.cards.push(kind);
      if (kind === 'intermission1' || kind === 'intermission2' || kind === 'overtime' || (c!.kind === 'final' && !c!.by)) { if (at.left !== 0) say(`${kind} with time left`); }
      if (kind === o.until || c!.kind === 'final') { if (c!.kind === 'final') score = [c!.home, c!.away]; break; }
      since = 0;
    }
    card = kind;
    if (c) { since += dt; if (since > 1.5) { F.nextGameStep(); since = 0; card = null; clock = F.gameClock();
        if (sim !== session.sim && !session.otActive && !F.currentGame()?.shootout) { // continuous play off: the period opens on its first shot
          a.faced++;
          if (on || !fresh() || session.sim!.seed !== nextShot(plan)!.seed) say('a period that does not open on its first shot');
        }
        sim = session.sim; was = spots(); control = 0; } continue; }
    if (session.otActive || g?.shootout) { // overtime has its own clock; the shootout none
      since += dt;
      if (g?.shootout && s.outcome && st.result && since > 1) { F.gameForward(); since = 0; }
      continue;
    }
    // The clock.
    const jump = !!st.game?.cut && st.game.cut !== cut;
    if (jump) cut = st.game!.cut as number;
    if (at.period === clock.period) {
      if (at.left > clock.left + 1e-6) say(`clock back ${clock.left.toFixed(2)} -> ${at.left.toFixed(2)}`);
      const ran = clock.left - at.left, live = !s.outcome || (s.playOn && s.playOn.liveFrom >= 0);
      if (ran > 1e-6 && !live && !jump && sim === s && session.oursDone === 0) say(`clock runs ${ran.toFixed(2)} while play is stopped`);
      if (!on && !jump && ran > dt * 1.8 + 0.01 && sim === s) say(`clock too fast ${ran.toFixed(2)}`);
      if (live && s.phase === 'done' && ran < 1e-6 && !jump) held += dt; else held = 0;
      a.clockHeld = Math.max(a.clockHeld, held);
    }
    clock = at;
    // The score.
    const now2 = [F.goalsShown(), g!.outcomes.filter((x) => x === 'goal').length];
    if (now2[0]! < score[0]! || now2[1]! < score[1]!) say(`score back ${score} -> ${now2}`);
    if (now2[0]! > score[0]! + 1) say(`two goals at once ${score} -> ${now2}`);
    score = now2;
    // Skaters: nobody jumps but at a cut, and they do not all stand still while the puck is in play.
    const here = spots();
    if (sim === s && !jump && here.length === was.length && hurried === 1 && session.startIn <= 0) {
      const step = here.map((p, i) => Math.hypot(p[0]! - was[i]![0]!, p[1]! - was[i]![1]!));
      if (Math.max(...step) > 45 * dt + 0.1) say(`a skater jumps ${Math.max(...step).toFixed(1)} ft`);
      const mean = step.reduce((x, y) => x + y, 0) / step.length / dt;
      if (mean < 2 && !(!on && s.outcome && !st.game?.forward) && (!s.playOn || s.playOn.liveFrom >= 0) && s.phase !== 'resolved') still += dt; else still = 0;
      a.longestStill = Math.max(a.longestStill, still);
      if (still > 1.5) { say('everyone stands still'); still = 0; }
    }
    was = here;
    if (!Number.isFinite(session.cur[S_PUCK]!)) say('puck lost');
    // Shots: each one once and in order. With continuous play on there are 3 seconds of the goalie before it; off, it starts from its own beginning.
    if (session.forwarded || jump) { if (jump || !control) control = a.secondsPlayed; }
    if (sim !== s) {
      const shot = nextShot(plan);
      if (!shot || s.seed !== shot.seed) say('not the planned shot');
      a.faced++;
      const wait = a.secondsPlayed - control + s.shot.releaseTick / TICK_HZ;
      if (!on) { if (!fresh()) say('a shot that does not start from its beginning'); }
      else if (control) a.shortest = Math.min(a.shortest, wait); else if (a.faced > 1) say('a shot without warning');
      const late = Math.abs((shot?.t ?? 0) - (at.period * 1200 - at.left));
      if (late > 12) say(`shot ${late.toFixed(1)} s from its time`);
      control = 0;
      sim = s; pressed = 0; since = 0;
    }
    // The button.
    if (s.outcome && st.result) {
      since += dt;
      if (press === 'never') a.longestWait = Math.max(a.longestWait, since);
      if (press === 'at once' && !pressed) { F.gameForward(); pressed = 1; }
      if (press === 'late' && !pressed && since > 6) { F.gameForward(); pressed = 1; }
      if (press === 'twice' && pressed < 2 && since > 0.5 + pressed * 0.4) { F.gameForward(); pressed++; }
      if (since > 40 && press !== 'never') { F.gameForward(); since = 0; }
    }
  }
  a.last = session.sim!.outcome; a.lastAt = session.sim!.resolvedTick / TICK_HZ;
  const last = store.getState().game?.card;
  if (last?.kind === 'final') {
    const extra = last.by && last.won ? 1 : 0;
    if (last.home - extra !== plan.goals.length) a.problems.push(`final score ${last.home} but ${plan.goals.length} goals planned`);
    const sure = plan.shots.filter((s) => !s.spare).length - faced;
    if (!o.tie && a.faced + 1 < sure) a.problems.push(`only ${a.faced + 1} of ${sure} shots`);
  }
  F.leaveGame();
  return a;
}

describe('a full game', () => {
  it.each([[true, 'never'], [true, 'at once'], [false, 'at once'], [false, 'late'], [false, 'twice']] as [boolean, Press][])('makes sense from start to end, continuous play %s, pressed %s', { timeout: 60000 }, async (on, press) => {
    for (const seed of [2, 6]) { const a = await play(seed, on, press); expect(a.problems).toEqual([]); expect(a.cards.slice(0, 2)).toEqual(['intermission1', 'intermission2']); if (on) expect(a.shortest).toBeGreaterThan(2.9); expect(a.longestWait).toBeLessThan(45); }
  });

  it('starts with continuous play off', () => {
    expect(store.getInitialState().settings.continuousPlay).toBe(false);
  });

  it.each(['save', 'goal'])('stops after a %s with continuous play off, until the button is pressed', { timeout: 60000 }, async (want) => {
    for (let k = 0; k < 200; k++) {
      open(1 + Math.floor(k / 12), false, k % 12);
      while (!session.sim!.outcome) frame(1 / 60);
      const { goals } = F.currentPlan()!, { faced, next } = shotsFaced(F.currentPlan()!, F.currentGame()!.outcomes), last = faced.at(-1)!; // none of your goals before the next shot, which is in the same period
      if (session.sim!.outcome === want && next?.period === last.period && !goals.some((g) => g.t > last.t && g.t < next!.t)) break;
      F.leaveGame();
    }
    expect(session.sim!.outcome).toBe(want);
    const sim = session.sim, start = F.gameClock().left;
    for (let i = 0; i < 75; i++) { frame(1 / 60); await Promise.resolve(); }
    const was = session.cur.slice(), left = F.gameClock().left;
    expect(start - left).toBeLessThan(0.1);
    for (let i = 0; i < 60 * 60; i++) frame(1 / 60);
    expect(session.cur).toEqual(was);
    expect(F.gameClock().left).toBe(left);
    expect(session.sim).toBe(sim);
    F.gameForward();
    frame(1 / 60);
    expect(session.sim!.seed).toBe(nextShot(F.currentPlan()!)!.seed); // the next shot, at once
    expect(fresh()).toBe(true);
    F.leaveGame();
  });

  it.each([[true, true], [true, false], [false, true], [false, false]])('ends with the winners celebrating, and the arena only for its own team: won %s, at home %s', { timeout: 60000 }, async (won, youAreHome) => {
    const { homeWin, homeWinLevel } = await import('../../src/render/homeWin');
    const teams = { home: 'TOR', away: 'BOS' } as const;
    let seed = 1, plan = planGame(seed, 'pro', 'college', teams);
    while (plan.goals.length < 2) plan = planGame(++seed, 'pro', 'college', teams);
    queue = [];
    const against = won ? 0 : plan.goals.length + 2;
    localStorage.setItem('goalie-sim-game', JSON.stringify({ current: {
      planVersion: PLAN_VERSION, seed, level: 'pro', difficulty: 'college', outcomes: nearEnd(plan, 1, against), shootout: null,
      summary: { home: 0, away: 0, period: 3 }, homeTeam: teams.home, awayTeam: teams.away, youAreHome,
    }, record: { wins: 0, losses: 0 } }));
    store.getState().set({ settings: { ...store.getState().settings, continuousPlay: false } });
    F.continueGame();
    for (let i = 0; i < 60 * 120 && !store.getState().game?.card; i++) {
      expect(homeWin.t0).toBe(0);
      frame(1 / 60);
      await Promise.resolve();
      if (session.sim!.outcome && store.getState().result && i % 60 === 0) F.gameForward();
    }
    expect(store.getState().game?.card).toMatchObject({ kind: 'final', won });
    expect(session.sim!.won).toBe(won ? -1 : 1);
    expect(homeWin.t0 > 0).toBe(won === youAreHome);
    for (let i = 0; i < 60 * 2; i++) frame(1 / 60);
    expect(homeWinLevel()).toBe(won === youAreHome ? 1 : 0);
    for (let i = 0; i < 60 * 6 && !session.sim!.playOn!.bench; i++) frame(1 / 60); // a goal of theirs is celebrated first
    expect(session.sim!.playOn!.bench!.won).toBe(won ? -1 : 1);
    for (let i = 0; i < 60 * 25; i++) frame(1 / 60);
    expect(homeWinLevel()).toBe(0); // a normal arena again
    F.leaveGame();
    expect(homeWin.t0).toBe(0);
  });

  it.each([0, 1.2])('has both teams skating while it counts 3, 2, 1, and the shot is the one it was anyway: skipped after %s s', { timeout: 60000 }, (skipAt) => {
    let slowest = 99, longest = 0;
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      store.getState().set({ screen: 'menu', sceneReady: true });
      open(seed, false, 0);
      const { scenario, seed: shotSeed } = session.sim!;
      let was = spots(), skipped = false, turned = 0;
      const speeds: number[] = [];
      for (let t = 0; session.startIn > 0; t++) {
        expect(session.sim!.tick).toBe(0);
        if (skipAt && t > skipAt * 60) { session.skipStart(); skipped = true; }
        frame(1 / 60);
        const now = spots(), moved = now.slice(1).map((b) => Math.min(...was.slice(1).map((c) => Math.hypot(b[0]! - c[0]!, b[1]! - c[1]!))));
        if (!skipped) { speeds.push(moved.reduce((x, y) => x + y, 0) / moved.length * 60); longest = Math.max(longest, ...moved); }
        was = now;
      }
      expect(speeds.length).toBeGreaterThan(60);
      for (let i = 1; i + 15 < speeds.length; i += 15) slowest = Math.min(slowest, speeds.slice(i, i + 15).reduce((x, y) => x + y, 0) / 15);
      for (let i = 0; i < 60 * 15 && !session.sim!.outcome; i++) { frame(1 / 60); turned = Math.max(turned, Math.abs(session.view[S_GOALIE + 2]!)); }
      expect(turned).toBeLessThan(1.9); // the goalie, and the camera with them, does not swing round past the puck
      const own = createSim(scenario, shotSeed).shot, { shot, outcome, resolvedTick } = session.sim!;
      expect([shot.releaseTick, shot.play!.track, shot.play!.puck]).toEqual([own.releaseTick, own.play!.track, own.play!.puck]);
      const again = runReplay(session.lastReplay!).sim;
      expect([again.outcome, again.resolvedTick]).toEqual([outcome, resolvedTick]);
      F.leaveGame();
    }
    expect(slowest).toBeGreaterThan(6); // feet per second, both teams on average, over each quarter of a second
    expect(longest * 60).toBeLessThan(40); // and nobody jumps
  });

  it('goes to overtime when it is tied after three periods', { timeout: 60000 }, async () => {
    const a = await play(5, false, 'at once', { tie: true });
    expect(a.problems).toEqual([]);
    expect(a.cards[0]).toBe('overtime');
  });

  it('ends the period at 0:00 in the middle of a shot, without a result', { timeout: 60000 }, async () => {
    // One of the few shots still going on at the buzzer: the last one of a period without enough shots on goal.
    const plan = planGame(1186, 'pro', 'college'), k = 27, shot = shotsFaced(plan, Array<ShotOutcome>(k).fill('miss')).next!;
    expect(shot.period * 1200 - shot.t).toBe(8);
    const a = await play(1186, false, 'at once', { faced: k, missed: true, until: 'intermission2' });
    expect(a.problems).toEqual([]);
    expect(a.faced).toBe(0);
    expect(a.last).toBe('miss');
    expect(a.lastAt).toBeCloseTo(shot.period * 1200 - shot.t, 1);
  });
});
