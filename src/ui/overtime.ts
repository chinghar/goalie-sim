// Lazy-loaded 3-on-3 Sudden-Death Overtime controller (zero entry-bundle cost).
import { crowdFrame, crowdReact } from '../audio/crowd';
import { playEvent, setVolume, startGoalHorn, stopGoalHorn, unlockAudio } from '../audio/sfx';
import { resolveMatchupJerseys } from '../fullgame/nhlTeams';
import { createOvertimeSim, stepOvertime, writeOvertimeSnapshot, type OvertimeSim } from '../ot/sim';
import { clearFeedback, triggerFeedback } from '../render/feedbackState';
import { LOOK } from '../render/look';
import { DT } from '../sim/config';
import { KEY, type InputState } from '../sim/input';
import { S_DISCRETE, S_EYE, S_GOALIE, S_SIZE } from '../sim/snapshot';
import { currentArena } from './arena';
import { randomSeed, toMenu } from './actions';
import { loadLastMatchup } from './gameSave';
import { session } from './session';
import { useStore } from './store';

let otSim: OvertimeSim | null = null;
let acc = 0;
let eventIdx = 0;
let goalHandled = false;
let lastSaves = 0;
let lastUiSync = 0;
const inpTmp: InputState = { keys: 0, aimLat: 0, aimH: 0 };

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
      cam: prev?.cam ?? 'broadcast',
      winner: otSim.winner,
      scorer: otSim.winningScorer,
      elapsedS: otSim.stats.elapsedS,
      phase: otSim.tacticalPhase,
      homeScore: otSim.scoreHome,
      awayScore: otSim.scoreAway,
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
  const tension = sim.phase === 'goal' ? 1.25 : sim.puckState === 'shotFlight' ? 1.0 : Math.abs(sim.puck.x) > 55 ? 0.72 : 0.35;
  session.crowdEnergy = crowdLoud > 0 && !session.paused ? Math.min(1, tension * 0.85) : 0;
  crowdFrame(crowdLoud > 0 && !session.paused, tension, crowdLoud);

  if (session.paused) return;
  const dt = Math.min(realDt, 0.05);
  acc += dt;
  const playerControlsGoalie = st.ot?.cam === 'goalie';

  while (acc >= DT) {
    acc -= DT;
    session.prev.set(session.cur);
    let gInp: InputState | null = null;
    if (playerControlsGoalie) {
      inpTmp.keys = session.keys | session.padKeys | session.touchKeys | session.vrKeys | (session.stand ? KEY.STAND : 0);
      inpTmp.aimLat = 0;
      inpTmp.aimH = 0;
      gInp = inpTmp;
    }
    stepOvertime(sim, gInp);
    writeOvertimeSnapshot(sim, session.cur);

    if (!goalHandled && sim.stats.saves > lastSaves) {
      lastSaves = sim.stats.saves;
      triggerFeedback('save', sim.puck.x, sim.puck.y, sim.puck.z, null, 'home');
      if (crowdLoud > 0) crowdReact('save', crowdLoud);
    }

    for (; eventIdx < sim.events.length; eventIdx++) {
      const e = sim.events[eventIdx]!;
      if (e.kind === 'goal') {
        if (!goalHandled) {
          goalHandled = true;
          const scorer = sim.winner === 'home' ? 'home' : 'away';
          triggerFeedback('goal', sim.puck.x, sim.puck.y, sim.puck.z, scorer);
          if (crowdLoud > 0) crowdReact(scorer === 'home' ? 'homeGoal' : 'goal', crowdLoud);
          if (scorer === 'home') startGoalHorn();
          syncUi(true);
        }
      } else {
        playEvent(e.kind, e.strength);
      }
    }
    if (sim.phase === 'goal') session.goalTick?.();
  }

  const a = session.alpha = acc / DT;
  const p = session.prev, c = session.cur, v = session.view;
  for (let i = 0; i < S_SIZE; i++) v[i] = p[i]! + (c[i]! - p[i]!) * a;
  for (let k = 0; k < S_DISCRETE.length; k++) v[S_DISCRETE[k]!] = c[S_DISCRETE[k]!]!;
  v[S_GOALIE + 2] = p[S_GOALIE + 2]! + (c[S_GOALIE + 2]! - p[S_GOALIE + 2]!) * a;
  for (let i = 0; i < 3; i++) session.camEye[i] = v[S_EYE + i]!;

  // Publish live Away goalie (-89) state to FarGoalie renderer (zero allocations).
  session.otFarGoalie.active = true;
  session.otFarGoalie.x = sim.awayGoalie.x;
  session.otFarGoalie.y = sim.awayGoalie.y;
  session.otFarGoalie.yaw = sim.awayGoalie.yaw;
  session.otFarGoalie.down = sim.awayGoalie.down;

  syncUi(false);
}

export function startOvertime(
  cam: 'broadcast' | 'goalie' = 'broadcast',
  homeTeam?: string,
  awayTeam?: string,
  youAreHome?: boolean,
): void {
  unlockAudio();
  stopGoalHorn();
  clearFeedback();
  const st = useStore.getState();
  const def = loadLastMatchup();
  const home = homeTeam ?? def.home;
  const away = awayTeam ?? def.away;
  const isHome = youAreHome ?? def.youAreHome;
  const jerseys = resolveMatchupJerseys(home, away, isHome);
  otSim = createOvertimeSim(randomSeed(), st.settings.difficulty);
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
  session.otTick = advanceOvertime;
  session.otFarGoalie.active = true;
  st.set({
    screen: 'play',
    panel: null,
    result: null,
    analysis: null,
    replayActive: false,
    game: null,
    teamColors: { your: jerseys.your, opp: jerseys.opp },
    shootout: null,
    realGame: null,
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
      homeScore: 0,
      awayScore: 0,
      homeTeam: home,
      awayTeam: away,
    },
  });
}

export function toggleOvertimeCam(): void {
  const ot = useStore.getState().ot;
  if (!ot) return;
  useStore.getState().set({ ot: { ...ot, cam: ot.cam === 'broadcast' ? 'goalie' : 'broadcast' } });
}

export function stopOvertime(): void {
  otSim = null;
  session.otActive = false;
  session.otTick = null;
  session.otFarGoalie.active = false;
  stopGoalHorn();
  clearFeedback();
}

export function exitOvertimeToMenu(): void {
  stopOvertime();
  toMenu();
}
