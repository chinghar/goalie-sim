import { prefersReducedMotion } from '../render/feedbackConfig';
import { FULL_GAME, TICK_HZ, type Difficulty } from '../sim/config';
import { leadProgress } from '../sim/leadIn';
import type { ShotResult } from '../sim/sim';
import type { Replay } from '../sim/replay';
import { gameState, planGame, type GameShot, PLAN_VERSION, shootoutDone, shootoutShot, type GamePlan, type GameScenario, type ShotOutcome } from '../fullgame/plan';
import { resolveMatchupJerseys } from '../fullgame/nhlTeams';
import { startGoalHorn, stopGoalHorn, unlockAudio } from '../audio/sfx';
import { pushCaption } from './captions';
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
 * The break after a shot, with the game clock running on. Play goes on until it arrives at the next shot (`flows`);
 * at the end of a period and in the shootout there is none to arrive at, and the break lasts `left` seconds.
 * `jumped`: the picture was cut to a later moment of it. `cut`: all of it was skipped, and the clock with it.
 */
let gap: { from: number; to: number; left: number; flows: boolean; jumped: boolean; cut: boolean } | null = null;
const GAP_S = 7, CLOCK_S = 5; // length of a break that leads nowhere, and how many seconds of it the clock takes
const HORN_S = 6; // play goes on for longer than the horn should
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

function show(c: GameCard | null, note: string | null = null): void {
  card = c;
  useStore.getState().set({ game: { card: c, note } });
}

/** Game time (seconds from the opening faceoff) shown during a break, or null outside one. */
export const gapTime = (): number | null => (gap && !gap.cut
  ? gap.from + (gap.to - gap.from) * (gap.flows ? leadProgress(session.sim!) : Math.min(1, (GAP_S - gap.left) / CLOCK_S)) : null);

/** Your team's goals from `after` to `until`, one line each. */
function goalNote(after: number, until: number): string | null {
  const st = gameState(plan!, game!.outcomes), before = plan!.goals.filter((g) => g.t <= after).length;
  return plan!.goals.filter((g) => g.t > after && g.t <= until)
    .map((t, i) => `${homeAbbrOf(game)} scores — ${before + i + 1}–${st.away}, ${ORD[t.period]} ${clockText(t.period * 1200 - t.t)}`).join(' · ') || null;
}

/** Run the break after a result. Pausing holds it. Watching a replay ends it: the next shot then waits for the button. */
function startGap(from: number, to: number, note: string | null, flows = false, cut = false): void {
  const mine = gap = { from, to, left: GAP_S, flows, jumped: cut, cut };
  let last = performance.now(), said: string | null = null, was = '', horn = HORN_S;
  const frame = (now: number) => {
    if (gap !== mine) return;
    const st = useStore.getState(), dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (st.replayActive || st.screen !== 'play') {
      gap = null;
      if (st.game) st.set({ game: { card: null, note: [note, goalNote(from, to)].filter(Boolean).join(' · ') || null } });
      return;
    }
    if (!session.paused && !st.panel) mine.left -= dt * session.forward;
    if (flows && session.sim!.playOn?.ready) {
      gap = null;
      stopGoalHorn();
      faceRegulation(true, mine.jumped && was !== 'soon');
      return;
    }
    if (!flows && mine.left <= 0) { nextGameStep(); return; }
    if (horn > 0 && !session.paused && (horn -= dt * session.forward) <= 0) stopGoalHorn();
    const scored = cut ? null : goalNote(from, gapTime()!);
    const forward = session.forwarded ? 'soon' : session.forward > 1 ? 'fast' : 'play';
    if (scored !== said || was !== forward) {
      if (scored !== said) { horn = HORN_S; startGoalHorn(); pushCaption('[goal horn]', now); }
      said = scored;
      was = forward;
      st.set({ game: { card: null, note: [note, scored].filter(Boolean).join(' · ') || null, forward, cut: forward === 'soon' && mine.jumped } });
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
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
  st.set({ screen: 'play', panel: null, game: { card: null, note: null, cut: cut || !flows }, shootout: null, prompt: null, guess: null, choice: null,
    blackout: false, trackPct: null, tutorialStep: null, shotCount: st.shotCount + 1 });
}

const leadInto = (next: GameShot): boolean => session.leadInto({ ...next.scenario, ...yourGoalie(useStore.getState().settings) }, next.seed);

/**
 * The next shot. Unless play has already `arrived` at it, it opens a few seconds early on play leading into it, so it never
 * comes right after a button. Not possible for a shot from the menu (which has its own count) or a shot faced again.
 */
function faceRegulation(arrived = false, cut = false): void {
  const g = game!, k = g.outcomes.length, shot = plan!.shots[k]!;
  if (!arrived && useStore.getState().screen === 'play' && leadInto(shot)) {
    session.paused = false;
    card = null;
    liveShotBaseOutcomes = -1; // the shot still on the ice is in the score already, or in a game that is over
    session.fastForward(FORWARD, true);
    startGap(shot.t, shot.t, null, true, true);
    useStore.getState().set({ panel: null, game: { card: null, note: null, forward: 'soon', cut: true } });
    return;
  }
  face(shot.scenario, shot.seed, (r) => {
    if (game !== g || g.outcomes.length !== k) return; // a stale shot (left or restarted)
    game = { ...g, outcomes: [...g.outcomes, toShot(r.outcome)] };
    if (r.outcome === 'save' && session.lastReplay && r.speedMph > (best?.mph ?? -1)) best = { replay: session.lastReplay, mph: r.speedMph };
    save();
    const until = plan!.shots[k + 1]?.t ?? Infinity;
    if (!useStore.getState().settings.continuousPlay) { show(null, goalNote(shot.t, until)); return; }
    const to = Math.min(until, shot.period * FULL_GAME.periodS);
    show(null);
    const next = plan!.shots[k + 1];
    startGap(Math.min(to, shot.t + session.sim!.tick / TICK_HZ), to, null, next?.period === shot.period && leadInto(next));
  }, cut);
}

function faceShootout(): void {
  const g = game!, so = g.shootout!, round = so.theirs.length, att = shootoutShot(plan!, round);
  face(att.scenario, att.seed, (r) => {
    if (game !== g) return;
    const theirs = [...so.theirs, r.outcome === 'goal'];
    const mine = shootoutDone(theirs, so.mine) ? so.mine : [...so.mine, att.homeScores];
    game = { ...g, shootout: { theirs, mine } };
    save();
    const hName = homeAbbrOf(game);
    const note = mine.length > so.mine.length ? `${hName} shooter ${att.homeScores ? 'scores' : 'is stopped'}` : null;
    show(null, note);
    if (useStore.getState().settings.continuousPlay) startGap(0, 0, note);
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
  session.onLiveResult = null;
  if (useStore.getState().screen !== 'play') { // continued from the menu with nothing left to play
    useStore.getState().set({ screen: 'play', panel: null, result: null });
    session.setStart(0);
  }
  show({ kind: 'final', won, home: st.home + (by && won ? 1 : 0), away: st.away + (by && !won ? 1 : 0), by, shots: st.shots + ot.shots, saves: st.saves + ot.saves, best: !!best, difficulty, homeAbbr, awayAbbr });
}

/** The Next control. During a break it fast-forwards, and pressed again it skips the rest: up to a few seconds before the next shot, if there is one. */
export function gameForward(): void {
  const jump = session.forward > 1 || session.paused || prefersReducedMotion();
  if (gap?.flows) {
    session.paused = false;
    useStore.getState().set({ panel: null });
    if (session.forwarded) return;
    session.fastForward(FORWARD, jump);
    gap.jumped = jump;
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
    show({ kind: 'intermission', period: ended, home: plan.goals.filter((g) => g.t < ended * 1200).length, away: st.away, shots: st.shots, saves: st.saves, homeAbbr: homeAbbrOf(game), awayAbbr: awayAbbrOf(game) });
    return;
  }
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
