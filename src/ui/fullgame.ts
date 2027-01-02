import { prefersReducedMotion } from '../render/feedbackConfig';
import { DEFAULT_CONFIG, DT, FULL_GAME, type Difficulty } from '../sim/config';
import type { ShotResult } from '../sim/sim';
import type { Replay } from '../sim/replay';
import { gameState, planGame, shotsFaced, type GameShot, PLAN_VERSION, shootoutDone, shootoutShot, type GamePlan, type GameScenario, type ShotOutcome, type TeamGoal } from '../fullgame/plan';
import { resolveMatchupJerseys } from '../fullgame/nhlTeams';
import { playEvent, stopGoalHorn, unlockAudio } from '../audio/sfx';
import { randomSeed, toMenu } from './actions';
import { abandonGame, finishGame, loadGame, loadLastMatchup, saveCurrent, type SavedGame } from './gameSave';
import { startOvertime, stopOvertime } from './overtime';
import { session } from './session';
import { useStore, yourGoalie } from './store';

// Full-game mode (loaded on first use): runs a planned game shot by shot, with intermissions, a 3-on-3 overtime and
// then a shootout on a tie, and a final card. The save (gameSave.ts) is written after every shot; everything else is rebuilt from the plan.

export type GameCard =
  | { kind: 'intermission'; period: 1 | 2; home: number; away: number; shots: number; saves: number; homeAbbr: string; awayAbbr: string }
  | { kind: 'overtime' | 'shootout'; home: number; away: number; homeAbbr: string; awayAbbr: string }
  | { kind: 'final'; won: boolean; home: number; away: number; by: 'OT' | 'SO' | null; shots: number; saves: number; best: boolean; difficulty: Difficulty; homeAbbr: string; awayAbbr: string };

const homeAbbrOf = (g: SavedGame | null): string => g?.homeTeam ?? 'HOME';
const awayAbbrOf = (g: SavedGame | null): string => g?.awayTeam ?? 'AWAY';

let plan: GamePlan | null = null;
let game: SavedGame | null = null;
let best: { replay: Replay; mph: number } | null = null;
let card: GameCard | null = null;
/**
 * The break after a shot, with the game clock running on. Your team's goals come on the ice, in order (`goals`; in a shootout,
 * your team's attempt), counted off as they are decided. Then comes the `next` shot of the period, or its end.
 * `waits`: continuous play is off, so play and the clock have stopped until the button is pressed, and the next shot then starts
 * from its own beginning, with nothing leading into it. On, the clock runs
 * fast, by `rate`, and everything is under way at once. `hurry`: the button was pressed, and `hold` seconds after the last goal
 * it goes on. `jumped`: the picture was cut to a later moment. `left`: seconds left of a break in the shootout, which has no clock.
 */
let gap: { goals: TeamGoal[]; next: GameShot | null; due: number; asked: boolean; done: number; base: number; left: number; hold: number; tick: number; rate: number; waits: boolean; hurry: boolean; jumped: boolean } | null = null;
/** The game clock, in seconds from the opening faceoff, and when the shot being played began by it. */
let clock = 0, shotFrom = 0;
let period: 1 | 2 | 3 = 1;
/** When each of your team's goals was shown, by that clock. */
let shownAt: number[] = [];
/** Your team's goals so far, as shown. */
let shown = 0;
/** Your team's attempt in this round of the shootout, until it has been taken. */
let attempt: 'goal' | 'stop' | null = null;
let cuts = 0;
const GAP_S = 7; // length of a break in the shootout
const FAST_S = 12, END_S = 5; // continuous play on: about how long the clock takes to get to the next shot or goal, and to the end of a period
const FORWARD = 8; // how many times faster fast forward is
/** Number of outcomes recorded when the current live shot began (detects unrecorded live goals). */
let liveShotBaseOutcomes = -1;

export const currentPlan = (): GamePlan | null => plan;
export const currentGame = (): SavedGame | null => game;
export const isLiveShotRecorded = (): boolean => !game || game.outcomes.length > liveShotBaseOutcomes;
const toShot = (o: ShotResult['outcome']): ShotOutcome => (o === 'goal' || o === 'save' ? o : 'miss');
const ORD = ['', '1st', '2nd', '3rd'];
export const clockText = (s: number): string => {
  const clamped = Math.max(0, s);
  if (clamped < 60 && clamped % 1 !== 0) return clamped.toFixed(1);
  const whole = Math.floor(clamped);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};

const continuous = (): boolean => useStore.getState().settings.continuousPlay;

function show(c: GameCard | null, note: string | null = null): void {
  card = c;
  useStore.getState().set({ game: { card: c, note } });
}

/** The period being played and the seconds left in it. */
export const gameClock = (): { period: 1 | 2 | 3; left: number } => ({ period, left: Math.max(0, period * FULL_GAME.periodS - clock) });

export const goalsShown = (): number => shown;
export const attemptToCome = (): boolean => attempt !== null;

/** Your team's goals after game time `after` that have been shown, one line each. */
function goalNote(after: number): string | null {
  const st = gameState(plan!, game!.outcomes);
  return plan!.goals.slice(0, shown).map((t, i) => (t.t <= after ? '' : `${homeAbbrOf(game)} scores — ${i + 1}–${st.away}, ${ORD[t.period]} ${clockText(Math.ceil(t.period * FULL_GAME.periodS - (shownAt[i] ?? t.t)))}`)).filter(Boolean).join(' · ') || null;
}

/** Your team's goals before game time `until` that nobody has seen yet. */
const goalsDue = (until: number): TeamGoal[] => plan!.goals.slice(shown).filter((g) => g.t < until);

/** Play goes on, to everything that is still to come. */
function ask(g: NonNullable<typeof gap>): void {
  if (g.asked) return;
  g.asked = true;
  if (!game!.shootout || g.hurry) session.goOn();
  if (attempt) { session.showOurs([attempt]); return; }
  if (g.goals.length) session.showOurs(g.goals.map(() => 'goal'));
  if (g.next && continuous()) leadInto(g.next);
}

/** Move the clock on by `dt` seconds of play. It never runs past what has yet to come, and never back. */
function runClock(g: NonNullable<typeof gap>, dt: number): void {
  const end = period * FULL_GAME.periodS, goal = g.goals[g.done], to = goal?.t ?? g.next?.t ?? end, togo = to - clock, soon = session.arrivesIn;
  if (dt > 0 && session.sim!.playOn!.liveFrom >= 0) {
    if (!g.rate) g.rate = !continuous() ? 1 : Math.max(1, togo / (goal || g.next ? FAST_S : END_S));
    const rate = soon >= 0 ? Math.max(1, togo / (soon + dt)) : togo > 2 || !(goal || g.next) ? g.rate : 1;
    clock = Math.max(clock, Math.min(clock + dt * rate, end - (goal ? 1 : g.next ? FULL_GAME.edgeS : 0)));
  }
}

/** After a jump the clock reads what is left until it comes. */
function clockAfterCut(g: NonNullable<typeof gap>): void {
  const to = g.goals[g.done]?.t ?? g.next?.t, soon = session.arrivesIn;
  if (to !== undefined && soon >= 0) clock = Math.max(clock, to - soon);
  g.tick = session.sim!.tick;
}

/** Run the break after a result. Pausing holds it. Watching a replay ends it: what is left of it then waits for the button. */
function startGap(o: { goals?: TeamGoal[]; next?: GameShot | null; hurry?: boolean; waits?: boolean } = {}): void {
  const goals = o.goals ?? [], due = attempt ? 1 : goals.length, after = shotsFaced(plan!, game!.outcomes).faced.at(-1)?.t ?? 0;
  const mine = gap = { goals, next: o.next ?? null, due, asked: false, done: 0, base: session.oursDone, left: GAP_S, hold: 0, tick: session.sim!.tick, rate: 0, waits: !!o.waits, hurry: !!o.hurry, jumped: !!o.hurry };
  if (!mine.waits || mine.hurry) ask(mine);
  let last = performance.now(), note: string | null = null, was = '';
  const frame = (now: number) => {
    if (gap !== mine) return;
    const st = useStore.getState(), dt = session.paused || st.panel ? 0 : Math.min(0.1, (now - last) / 1000);
    last = now;
    if (st.replayActive || st.screen !== 'play') {
      gap = null;
      if (st.game) st.set({ game: { card: null, note } });
      return;
    }
    if (mine.waits && st.settings.continuousPlay) { mine.waits = false; ask(mine); } // just turned on
    if (session.oursDone - mine.base > mine.done) {
      const t = goals[mine.done]?.t;
      mine.done++;
      mine.rate = 0;
      mine.hold = DEFAULT_CONFIG.skating.ours.holdS;
      if (attempt) { note = `${homeAbbrOf(game)} shooter ${attempt === 'goal' ? 'scores' : 'is stopped'}`; attempt = null; }
      else { clock = Math.max(clock, t!); shownAt[shown++] = clock; note = goalNote(after); }
      mine.tick = session.sim!.tick;
    }
    const tick = session.sim!.tick, clocked = !game!.shootout && !!session.sim!.playOn;
    if (clocked) runClock(mine, (tick - mine.tick) * DT);
    mine.tick = tick;
    const coming = mine.done < mine.due;
    if (mine.hurry && mine.hold > 0 && (mine.hold -= dt) <= 0) {
      if (coming) session.toOurs(FORWARD, mine.jumped);
      else if (mine.next && session.sim!.lead) mine.jumped = session.fastForward(FORWARD, mine.jumped);
      else if (mine.next) { gap = null; stopGoalHorn(); faceRegulation(); return; }
      else { nextGameStep(); return; }
      if (mine.jumped) { cuts++; clockAfterCut(mine); }
      was = '';
    }
    if (!coming) mine.left -= dt * session.forward;
    if (mine.next && !coming && session.sim!.playOn?.ready) {
      gap = null;
      stopGoalHorn();
      faceRegulation(true, mine.jumped && !was.startsWith('soon'));
      return;
    }
    if (!coming && !mine.next && (clocked ? clock >= period * FULL_GAME.periodS : !mine.waits && mine.left <= 0)) { nextGameStep(); return; }
    const showing = mine.hurry && (mine.hold > 0 || (coming && session.nearOurs)); // the goal has the screen to itself
    const forward = showing || session.forwarded ? 'soon' : session.forward > 1 ? 'fast' : mine.waits ? undefined : 'play';
    const now2 = `${forward} ${note}`;
    if (was !== now2) {
      was = now2;
      st.set({ game: { card: null, note, forward, cut: forward === 'soon' && mine.jumped ? cuts : 0 } });
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

/** The clock during a shot. At 0:00 the period is over, whatever is going on. */
function runShotClock(g: SavedGame): void {
  const sim = session.sim, k = g.outcomes.length;
  const frame = () => {
    if (session.sim !== sim || game !== g || sim!.outcome) return;
    clock = Math.min(shotFrom + sim!.tick * DT, period * FULL_GAME.periodS);
    if (clock < period * FULL_GAME.periodS) { requestAnimationFrame(frame); return; }
    session.timeUp();
    game = { ...g, outcomes: [...g.outcomes, 'miss'] };
    liveShotBaseOutcomes = k;
    save();
    nextGameStep();
  };
  requestAnimationFrame(frame);
}

/** The period is over: 0:00, a whistle, and everyone to the bench. */
function endPeriod(): void {
  clock = period * FULL_GAME.periodS;
  playEvent('whistle', 0.85);
  session.leave();
}

function save(): void {
  if (!plan || !game) return;
  const st = gameState(plan, game.outcomes);
  game = { ...game, summary: { home: st.home, away: st.away, period: game.shootout ? 'SO' : st.regulationOver && st.home === st.away ? 'OT' : st.period } };
  saveCurrent(game);
}

/** Off the overtime rink, before a shot or a replay. */
function clearOvertime(): void {
  if (!session.otActive) return;
  stopOvertime();
  useStore.getState().set({ ot: null });
}

function face(scenario: GameScenario, seed: number, onResult: (r: ShotResult) => void, cut = false): void {
  unlockAudio();
  clearOvertime();
  liveShotBaseOutcomes = game ? game.outcomes.length : -1;
  const st = useStore.getState();
  session.paused = false;
  session.freezeAtRelease = false;
  session.track.active = false;
  session.script = null;
  session.onFreeze = null;
  session.onLiveResult = onResult;
  const flows = session.startShot({ ...scenario, ...yourGoalie(st.settings) }, seed, 'Full game');
  card = null;
  st.set({ screen: 'play', panel: null, game: { card: null, note: null, cut: continuous() && (cut || !flows) ? ++cuts : 0 }, shootout: null, prompt: null, guess: null, choice: null,
    blackout: false, trackPct: null, tutorialStep: null, shotCount: st.shotCount + 1 });
  if (session.startIn > 0) session.openPlay();
}

const leadInto = (next: GameShot): boolean => session.leadInto({ ...next.scenario, ...yourGoalie(useStore.getState().settings) }, next.seed);

/** The button on the way to something: cut to a few seconds before your team's goal if one is still to come, else (continuous play) before the next shot. */
function cutTo(goals: TeamGoal[], next: GameShot | null): void {
  session.paused = false;
  card = null;
  liveShotBaseOutcomes = -1; // the shot still on the ice is in the score already, or in a game that is over
  startGap({ goals, next, hurry: true });
  if (gap!.due) session.toOurs(FORWARD, true);
  else session.fastForward(FORWARD, true);
  if (!game!.shootout) clockAfterCut(gap!);
  useStore.getState().set({ panel: null, game: { card: null, note: null, forward: 'soon', cut: ++cuts } });
}

/**
 * The next shot, from its own beginning. With continuous play on, unless play has already `arrived` at it, it opens a few seconds
 * early on play leading into it. Not possible for a shot from the menu (which has its own count) or a shot faced again.
 * Your team's goals before the first shot of a period come first.
 */
function faceRegulation(arrived = false, cut = false): void {
  const g = game!, k = g.outcomes.length, shot = shotsFaced(plan!, g.outcomes).next!;
  const goals = goalsDue(shot.t);
  if (!arrived && useStore.getState().screen === 'play' && (continuous() ? leadInto(shot) : goals.length > 0 && session.showOurs([]))) {
    if (period !== shot.period) clock = (shot.period - 1) * FULL_GAME.periodS;
    period = shot.period;
    cutTo(goals, shot);
    return;
  }
  if (!arrived) clock = shot.t;
  shotFrom = clock;
  period = shot.period;
  shown = plan!.goals.filter((x) => x.t < shot.t).length;
  face(shot.scenario, shot.seed, (r) => {
    if (game !== g || g.outcomes.length !== k) return; // a stale shot (left or restarted)
    game = { ...g, outcomes: [...g.outcomes, toShot(r.outcome)] };
    if (r.outcome === 'save' && session.lastReplay && r.speedMph > (best?.mph ?? -1)) best = { replay: session.lastReplay, mph: r.speedMph };
    save();
    show(null);
    const next = shotsFaced(plan!, game.outcomes).next;
    const more = next?.period === shot.period ? next : null;
    startGap({ goals: goalsDue(more?.t ?? shot.period * FULL_GAME.periodS), next: more, waits: !continuous() });
  }, cut);
  runShotClock(g);
}

function faceShootout(): void {
  const g = game!, so = g.shootout!, round = so.theirs.length, att = shootoutShot(plan!, round);
  face(att.scenario, att.seed, (r) => {
    if (game !== g) return;
    const theirs = [...so.theirs, r.outcome === 'goal'];
    const mine = shootoutDone(theirs, so.mine) ? so.mine : [...so.mine, att.homeScores];
    game = { ...g, shootout: { theirs, mine } };
    save();
    attempt = mine.length > so.mine.length ? (att.homeScores ? 'goal' : 'stop') : null;
    if (attempt && !session.showOurs([])) attempt = null; // nobody on the ice to take it
    show(null);
    if (continuous() || attempt) startGap({ waits: !continuous() });
  });
}

function faceOvertime(): void {
  const g = game!, st = gameState(plan!, g.outcomes);
  card = null;
  // The seed is spread: neighboring seeds draw nearly the same first numbers.
  startOvertime('goalie', homeAbbrOf(g), awayAbbrOf(g), g.youAreHome !== false, {
    seed: Math.imul(g.seed, 2654435761) >>> 0, difficulty: g.difficulty, limitS: FULL_GAME.overtimeS, home: st.home, away: st.away,
    onEnd: (winner, shots, saves) => {
      if (game !== g) return;
      game = { ...g, overtime: { shots, saves } };
      if (winner) { finish(winner === 'home', 'OT'); return; }
      game = { ...game, shootout: { theirs: [], mine: [] } };
      save();
      show({ kind: 'shootout', home: st.home, away: st.away, homeAbbr: homeAbbrOf(game), awayAbbr: awayAbbrOf(game) });
    },
  });
}

function finish(won: boolean, by: 'OT' | 'SO' | null): void {
  const ot = game!.overtime ?? { shots: 0, saves: 0 };
  const st = gameState(plan!, game!.outcomes);
  const homeAbbr = homeAbbrOf(game), awayAbbr = awayAbbrOf(game), difficulty = game!.difficulty;
  finishGame(won);
  game = null;
  session.leave(won ? -1 : 1);
  session.onLiveResult = null;
  if (useStore.getState().screen !== 'play') { // continued from the menu with nothing left to play
    useStore.getState().set({ screen: 'play', panel: null, result: null });
    session.setStart(0);
  }
  show({ kind: 'final', won, home: st.home + (by && won ? 1 : 0), away: st.away + (by && !won ? 1 : 0), by, shots: st.shots + ot.shots, saves: st.saves + ot.saves, best: !!best, difficulty, homeAbbr, awayAbbr });
}

/** The Next control. During a break it fast-forwards, and pressed again it skips the rest: up to a few seconds before your team's goal, then before the next shot, if there is one. */
export function gameForward(): void {
  const jump = session.forward > 1 || session.paused || prefersReducedMotion() || !continuous();
  if (gap && gap.done < gap.due) {
    session.paused = false;
    gap.hurry = true;
    gap.jumped = jump;
    ask(gap);
    if (!session.nearOurs) { session.toOurs(FORWARD, jump); if (jump) { cuts++; if (!attempt) clockAfterCut(gap); } }
    useStore.getState().set({ panel: null });
  } else if (gap?.hurry && gap.hold > 0) {
    session.paused = false;
    useStore.getState().set({ panel: null });
    gap.hold = 1e-3; // seen enough: on with it
  } else if (gap?.next && continuous()) {
    session.paused = false;
    useStore.getState().set({ panel: null });
    if (session.forwarded) return;
    ask(gap);
    gap.jumped = session.fastForward(FORWARD, jump);
    if (gap.jumped) { cuts++; clockAfterCut(gap); }
    stopGoalHorn();
  } else if (gap && !jump) { session.forward = FORWARD; stopGoalHorn(); } else nextGameStep();
}

/** Move the game on: from a result or a card's button. */
export function nextGameStep(): void {
  gap = null;
  stopGoalHorn();
  if (!plan || !game) return;
  if (card?.kind === 'final' || (session.otActive && !card)) return; // over, or overtime is being played
  const st = gameState(plan, game.outcomes);
  if (!card && !session.otActive) { // your team's goals or attempt not seen yet, after a replay
    const last = shotsFaced(plan, game.outcomes).faced.at(-1), goals = game.shootout || !last ? [] : goalsDue(Math.min(st.next?.t ?? Infinity, last.period * FULL_GAME.periodS));
    if ((attempt || goals.length) && useStore.getState().screen === 'play' && session.showOurs(attempt ? [attempt] : goals.map(() => 'goal'))) {
      cutTo(goals, attempt || st.endOfPeriod ? null : st.next);
      return;
    }
    attempt = null;
    if (goals.length) shown += goals.length;
  }
  if (game.shootout) {
    const w = shootoutDone(game.shootout.theirs, game.shootout.mine);
    if (w) finish(w === 'home', 'SO');
    else faceShootout();
    return;
  }
  if (card?.kind === 'intermission' || (!st.regulationOver && !st.endOfPeriod)) { faceRegulation(); return; }
  if (st.endOfPeriod) {
    // The card's score stops at the end of the period (a goal early in the next one is not in it yet).
    const ended = (st.period - 1) as 1 | 2;
    endPeriod();
    show({ kind: 'intermission', period: ended, home: plan.goals.filter((g) => g.t < ended * 1200).length, away: st.away, shots: st.shots, saves: st.saves, homeAbbr: homeAbbrOf(game), awayAbbr: awayAbbrOf(game) });
    return;
  }
  if (!card) endPeriod();
  if (st.home !== st.away) { finish(st.home > st.away, null); return; }
  if (card?.kind === 'overtime') { faceOvertime(); return; }
  show({ kind: 'overtime', home: st.home, away: st.away, homeAbbr: homeAbbrOf(game), awayAbbr: awayAbbrOf(game) });
}

function begin(g: SavedGame): void {
  gap = null;
  game = g;
  plan = planGame(g.seed, g.level, g.difficulty, g.homeTeam && g.awayTeam ? { home: g.homeTeam, away: g.awayTeam } : undefined);
  best = null;
  card = null;
  attempt = null;
  shownAt = [];
  const { next } = shotsFaced(plan, g.outcomes);
  period = next?.period ?? 3;
  clock = next?.t ?? 3 * FULL_GAME.periodS;
  shown = plan.goals.filter((x) => x.t < (next?.t ?? Infinity)).length; // a game carried on from the menu has them already
  if (g.homeTeam && g.awayTeam) {
    const j = resolveMatchupJerseys(g.homeTeam, g.awayTeam, g.youAreHome !== false);
    useStore.getState().set({ teamColors: { your: j.your, opp: j.opp } });
  } else {
    useStore.getState().set({ teamColors: null });
  }
  const st = gameState(plan, g.outcomes);
  if (g.shootout || !st.regulationOver) {
    if (g.shootout) nextGameStep();
    else faceRegulation(); // a continued game opens on its next shot (an intermission left unread is skipped)
  } else if (st.home === st.away) faceOvertime();
  else nextGameStep();
}

export function startGame(homeTeam?: string, awayTeam?: string, youAreHome?: boolean, difficulty?: Difficulty): void {
  const { settings } = useStore.getState();
  const def = loadLastMatchup();
  const home = homeTeam ?? def.home;
  const away = awayTeam ?? def.away;
  const isHome = youAreHome ?? def.youAreHome;
  const g: SavedGame = {
    planVersion: PLAN_VERSION, seed: randomSeed(), level: settings.level, difficulty: difficulty ?? settings.difficulty,
    outcomes: [], shootout: null, summary: { home: 0, away: 0, period: 1 },
    homeTeam: home, awayTeam: away, youAreHome: isHome,
  };
  saveCurrent(g);
  begin(g);
}

export function continueGame(): void {
  const g = loadGame().current;
  if (g) begin(g);
}

/** "New game" over a saved one: the saved game counts as a loss. */
export function newGameOver(homeTeam?: string, awayTeam?: string, youAreHome?: boolean): void {
  abandonGame();
  startGame(homeTeam, awayTeam, youAreHome);
}

export function watchBestSave(): void {
  if (!best) return;
  const b = best.replay;
  clearOvertime();
  session.paused = false;
  // Right after the last result the play is still settling and a replay cannot start yet: retry for up to 3 s.
  const tryStart = (left: number): void => {
    session.lastReplay = b;
    if (session.startReplay(true)) useStore.getState().set({ panel: null });
    else if (left > 0) setTimeout(() => tryStart(left - 1), 100);
  };
  tryStart(30);
}

export function leaveGame(): void {
  gap = null;
  plan = null;
  game = null;
  card = null;
  liveShotBaseOutcomes = -1;
  toMenu();
}
