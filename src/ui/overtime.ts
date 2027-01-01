// Lazy-loaded 3-on-3 Sudden-Death Overtime controller (zero entry-bundle cost).
import { crowdFrame, crowdReact } from '../audio/crowd';
import { playEvent, setVolume, startGoalHorn, stopGoalHorn, unlockAudio } from '../audio/sfx';
import { resolveMatchupJerseys } from '../fullgame/nhlTeams';
import { createOvertimeSim, stepOvertime, writeOvertimeSnapshot, type OtTeam, type OvertimeSim } from '../ot/sim';
import { clearFeedback, triggerFeedback } from '../render/feedbackState';
import { clearHomeWin, homeWinLevel } from '../render/homeWin';
import { LOOK } from '../render/look';
import { drawSkating, resetSkating, tickSkating } from '../render/skating';
import { DT, type Difficulty } from '../sim/config';
import { S_DISCRETE, S_EYE, S_GOALIE, S_SIZE } from '../sim/snapshot';
import { currentArena } from './arena';
import { randomSeed, toMenu } from './actions';
import { loadLastMatchup } from './gameSave';
import { session } from './session';
import { useStore } from './store';

/** An overtime inside a full game: it ends at the time limit, and the game takes over from there. */
export interface GameOvertime {
  seed: number; difficulty: Difficulty; limitS: number;
  /** The game's score going in. */
  home: number; away: number;
  /** Called once: the winner (null when time ran out) and the shots you faced. */
  onEnd: (winner: OtTeam | null, shots: number, saves: number) => void;
}

let otSim: OvertimeSim | null = null;
let match: GameOvertime | null = null;
let timeUp = false;
let acc = 0;
let eventIdx = 0;
let goalHandled = false;
let lastSaves = 0;
let lastUiSync = 0;

export function currentOvertimeSim(): OvertimeSim | null {
  return otSim;
}

function syncUi(force = false): void {
  if (!otSim) return;
  const now = performance.now();
  if (!force && now - lastUiSync < 180) return;
  lastUiSync = now;
  const prev = useStore.getState().ot;
  useStore.getState().set({
    ot: {
      active: true,
      cam: prev?.cam ?? 'goalie',
      winner: otSim.winner,
      scorer: otSim.winningScorer,
      elapsedS: otSim.stats.elapsedS,
      phase: otSim.tacticalPhase,
      homeScore: (match?.home ?? 0) + otSim.scoreHome,
      awayScore: (match?.away ?? 0) + otSim.scoreAway,
      limitS: match?.limitS,
      homeTeam: prev?.homeTeam,
      awayTeam: prev?.awayTeam,
    },
  });
}

function advanceOvertime(realDt: number): void {
  const sim = otSim;
  if (!sim) return;
  const st = useStore.getState();
  setVolume(st.settings.volume);
  const crowdLoud = LOOK.arenas[currentArena()].crowdNoise;
  const tension = Math.max(homeWinLevel() * LOOK.homeWin.roar, sim.phase === 'goal' ? 1.25 : sim.puckState === 'shotFlight' ? 1.0 : Math.abs(sim.puck.x) > 55 ? 0.72 : 0.35);
  session.crowdEnergy = crowdLoud > 0 && !session.paused ? Math.min(1, tension * 0.85) : 0;
  crowdFrame(crowdLoud > 0 && !session.paused, tension, crowdLoud);

  if (session.paused || timeUp) return;
  const dt = Math.min(realDt, 0.05);
  acc += dt;
  const playerControlsGoalie = st.ot?.cam === 'goalie';

  while (acc >= DT) {
    acc -= DT;
    session.prev.set(session.cur);
    stepOvertime(sim, playerControlsGoalie ? session.playerInput(sim.homeGoalie) : null);
    writeOvertimeSnapshot(sim, session.cur);
    session.gone = !!sim.bench && !sim.bench.party;
    tickSkating(session.prev, session.cur, sim.awayGoalie);

    if (!goalHandled && sim.stats.homeSaves > lastSaves) {
      lastSaves = sim.stats.homeSaves;
      triggerFeedback('save', sim.puck.x, sim.puck.y, sim.puck.z, null, 'home');
      if (crowdLoud > 0) crowdReact('save', crowdLoud);
    }

    for (; eventIdx < sim.events.length; eventIdx++) {
      const e = sim.events[eventIdx]!;
      if (e.kind === 'goal') {
        if (!goalHandled) {
          goalHandled = true;
          const scorer = sim.winner === 'home' ? 'home' : 'away';
          const homeWon = (scorer === 'home') === !st.teamColors?.your.isWhite; // here 'home' is the player's team, which may be the visitors
          triggerFeedback('goal', sim.puck.x, sim.puck.y, sim.puck.z, homeWon ? 'home' : 'away');
          if (homeWon) session.homeWins();
          else { if (crowdLoud > 0) crowdReact('goal', crowdLoud); if (scorer === 'home') startGoalHorn(); }
          syncUi(true);
          match?.onEnd(sim.winner, sim.stats.homeSaves + (sim.winner === 'away' ? 1 : 0), sim.stats.homeSaves);
        }
      } else {
        playEvent(e.kind, e.strength);
      }
    }
    if (sim.phase === 'goal') session.goalTick?.();
    if (match && !sim.winner && sim.stats.elapsedS >= match.limitS) {
      timeUp = true;
      acc = 0;
      playEvent('whistle', 1);
      syncUi(true);
      match.onEnd(null, sim.stats.homeSaves, sim.stats.homeSaves);
      break;
    }
  }

  const a = session.alpha = acc / DT;
  const p = session.prev, c = session.cur, v = session.view;
  for (let i = 0; i < S_SIZE; i++) v[i] = p[i]! + (c[i]! - p[i]!) * a;
  for (let k = 0; k < S_DISCRETE.length; k++) v[S_DISCRETE[k]!] = c[S_DISCRETE[k]!]!;
  v[S_GOALIE + 2] = p[S_GOALIE + 2]! + (c[S_GOALIE + 2]! - p[S_GOALIE + 2]!) * a;
  drawSkating(a);
  for (let i = 0; i < 3; i++) session.camEye[i] = v[S_EYE + i]!;

  syncUi(false);
}

export function startOvertime(
  cam: 'broadcast' | 'goalie' = 'goalie',
  homeTeam?: string,
  awayTeam?: string,
  youAreHome?: boolean,
  inGame: GameOvertime | null = null,
): void {
  unlockAudio();
  stopGoalHorn();
  clearFeedback();
  clearHomeWin();
  const st = useStore.getState();
  const def = loadLastMatchup();
  const home = homeTeam ?? def.home;
  const away = awayTeam ?? def.away;
  const isHome = youAreHome ?? def.youAreHome;
  const jerseys = resolveMatchupJerseys(home, away, isHome);
  match = inGame;
  timeUp = false;
  otSim = createOvertimeSim(match?.seed ?? randomSeed(), match?.difficulty ?? st.settings.difficulty, undefined, st.settings.catches);
  acc = 0;
  eventIdx = 0;
  goalHandled = false;
  lastSaves = 0;
  lastUiSync = 0;
  writeOvertimeSnapshot(otSim, session.cur);
  session.prev.set(session.cur);
  session.view.set(session.cur);
  session.paused = false;
  session.otActive = true;
  session.gone = false;
  session.otTick = advanceOvertime;
  resetSkating(session.cur, otSim.awayGoalie);
  st.set({
    screen: 'play',
    panel: null,
    result: null,
    analysis: null,
    replayActive: false,
    game: match ? { card: null, note: null } : null,
    teamColors: { your: jerseys.your, opp: jerseys.opp },
    shootout: null,
    challenge: null,
    tutorialStep: null,
    activePlay: null,
    possessionLock: null,
    ot: {
      active: true,
      cam,
      winner: null,
      scorer: null,
      elapsedS: 0,
      phase: 'Opening faceoff',
      homeScore: match?.home ?? 0,
      awayScore: match?.away ?? 0,
      limitS: match?.limitS,
      homeTeam: home,
      awayTeam: away,
    },
  });
}

/** After the winner: the same teams again, from the same camera. */
export function rematchOvertime(): void {
  const ot = useStore.getState().ot;
  if (ot?.winner) startOvertime(ot.cam, ot.homeTeam, ot.awayTeam);
}

export function toggleOvertimeCam(): void {
  const ot = useStore.getState().ot;
  if (!ot) return;
  useStore.getState().set({ ot: { ...ot, cam: ot.cam === 'broadcast' ? 'goalie' : 'broadcast' } });
}

export function stopOvertime(): void {
  otSim = null;
  session.otActive = false;
  session.gone = false;
  session.otTick = null;
  resetSkating(session.cur);
  stopGoalHorn();
  clearFeedback();
  clearHomeWin();
}

export function exitOvertimeToMenu(): void {
  stopOvertime();
  toMenu();
}
