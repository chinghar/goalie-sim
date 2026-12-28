import type { Difficulty } from '../sim/config';
import type { ShotResult } from '../sim/sim';
import type { Replay } from '../sim/replay';
import { gameState, planGame, PLAN_VERSION, shootoutDone, shootoutShot, type GamePlan, type GameScenario, type ShotOutcome } from '../fullgame/plan';
import { resolveMatchupJerseys } from '../fullgame/nhlTeams';
import { unlockAudio } from '../audio/sfx';
import { randomSeed, toMenu } from './actions';
import { abandonGame, finishGame, loadGame, loadLastMatchup, saveCurrent, type SavedGame } from './gameSave';
import { session } from './session';
import { useStore } from './store';

// Full-game mode (loaded on first use): runs a planned game shot by shot, with intermissions, a shootout on a tie and a
// final card. The save (gameSave.ts) is written after every shot; everything else is rebuilt from the plan.

export type GameCard =
  | { kind: 'intermission'; period: 1 | 2; home: number; away: number; shots: number; saves: number; homeAbbr: string; awayAbbr: string }
  | { kind: 'shootout'; home: number; away: number; homeAbbr: string; awayAbbr: string }
  | { kind: 'final'; won: boolean; home: number; away: number; so: boolean; shots: number; saves: number; best: boolean; difficulty: Difficulty; homeAbbr: string; awayAbbr: string };

const homeAbbrOf = (g: SavedGame | null): string => g?.homeTeam ?? 'HOME';
const awayAbbrOf = (g: SavedGame | null): string => g?.awayTeam ?? 'AWAY';

let plan: GamePlan | null = null;
let game: SavedGame | null = null;
let best: { replay: Replay; mph: number } | null = null;
let card: GameCard | null = null;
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

function save(): void {
  if (!plan || !game) return;
  const st = gameState(plan, game.outcomes);
  game = { ...game, summary: { home: st.home, away: st.away, period: game.shootout ? 'SO' : st.period } };
  saveCurrent(game);
}

function face(scenario: GameScenario, seed: number, onResult: (r: ShotResult) => void): void {
  unlockAudio();
  liveShotBaseOutcomes = game ? game.outcomes.length : -1;
  const st = useStore.getState();
  session.paused = false;
  session.freezeAtRelease = false;
  session.track.active = false;
  session.script = null;
  session.onFreeze = null;
  session.onLiveResult = onResult;
  session.startShot({ ...scenario, goalieHeightFt: st.settings.heightFt }, seed, 'Full game');
  card = null;
  st.set({ screen: 'play', panel: null, game: { card: null, note: null }, shootout: null, realGame: null, prompt: null, guess: null, choice: null,
    blackout: false, trackPct: null, tutorialStep: null, shotCount: st.shotCount + 1 });
}

function faceRegulation(): void {
  const g = game!, k = g.outcomes.length, shot = plan!.shots[k]!;
  face(shot.scenario, shot.seed, (r) => {
    if (game !== g || g.outcomes.length !== k) return; // a stale shot (left or restarted)
    game = { ...g, outcomes: [...g.outcomes, toShot(r.outcome)] };
    if (r.outcome === 'save' && session.lastReplay && r.speedMph > (best?.mph ?? -1)) best = { replay: session.lastReplay, mph: r.speedMph };
    save();
    const st = gameState(plan!, game.outcomes);
    const hName = homeAbbrOf(game);
    let home = st.home - st.newGoals.length;
    show(null, st.newGoals.map((t) => `${hName} scores — ${++home}–${st.away}, ${ORD[t.period]} ${clockText(t.period * 1200 - t.t)}`).join(' · ') || null);
  });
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
    show(null, mine.length > so.mine.length ? `${hName} shooter ${att.homeScores ? 'scores' : 'is stopped'}` : null);
  });
}

function finish(won: boolean, so: boolean): void {
  const st = gameState(plan!, game!.outcomes);
  const homeAbbr = homeAbbrOf(game), awayAbbr = awayAbbrOf(game), difficulty = game!.difficulty;
  finishGame(won);
  game = null;
  session.onLiveResult = null;
  show({ kind: 'final', won, home: st.home + (so && won ? 1 : 0), away: st.away + (so && !won ? 1 : 0), so, shots: st.shots, saves: st.saves, best: !!best, difficulty, homeAbbr, awayAbbr });
}

/** Move the game on: from a result (Next) or a card's button. */
export function nextGameStep(): void {
  if (!plan || !game) return;
  if (card?.kind === 'final') return;
  const st = gameState(plan, game.outcomes);
  if (game.shootout) {
    const w = shootoutDone(game.shootout.theirs, game.shootout.mine);
    if (w) finish(w === 'home', true);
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
  if (st.home !== st.away) { finish(st.home > st.away, false); return; }
  game = { ...game, shootout: { theirs: [], mine: [] } };
  save();
  show({ kind: 'shootout', home: st.home, away: st.away, homeAbbr: homeAbbrOf(game), awayAbbr: awayAbbrOf(game) });
}

function begin(g: SavedGame): void {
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
  } else nextGameStep();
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
  plan = null;
  game = null;
  card = null;
  liveShotBaseOutcomes = -1;
  toMenu();
}
