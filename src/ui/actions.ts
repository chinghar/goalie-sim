import { makeScenario, type Scenario } from '../sim/scenario';
import type { Analysis } from '../sim/analysis';
import type { ShotResult } from '../sim/sim';
import { DEFAULT_CONFIG } from '../sim/config';
import { stopGoalHorn, unlockAudio } from '../audio/sfx';
import { LOOK } from '../render/look';
import { resetSkating } from '../render/skating';
import { validatePlay } from '../sim/play';
import type { PossessionScenario } from '../sim/possession';
import { bestChoice, drawPossession, isRoutine, pickScript, planShot, RECORDED, ROUTINE_LENGTH, utcDay, type ModeId, type SaveChoice } from './drills';
import { loadHistory } from './history';
import type { Shared } from './playEdit';
import { session } from './session';
import { levelOffer } from './stats';
import { clearHomeWin } from '../render/homeWin';
import { freshDrill, useStore, yourGoalie } from './store';

/** Live view: behind the goalie, or through the goalie's eyes. */
export function toggleView(): void {
  const st = useStore.getState();
  st.setSettings({ liveCamera: st.settings.liveCamera === 'crease' ? 'firstPerson' : 'crease' });
}

/** The list of controls on screen, on or off. */
export function toggleControls(): void {
  const st = useStore.getState();
  st.setSettings({ showControls: !st.settings.showControls });
}

let drillSeed: number | null = null;
let drillKey = '';
let lastFreePossession: PossessionScenario | null = null;

export function randomSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0];
}

export function currentScenario(): Scenario {
  const { settings, setup } = useStore.getState();
  return {
    ...makeScenario(settings.preset, settings.difficulty),
    level: settings.level,
    shotType: setup.shotType === 'auto' ? null : setup.shotType,
    speedMph: setup.speedMph,
    release: setup.release,
    target: setup.target,
    handedness: setup.handedness === 'auto' ? null : setup.handedness,
    traffic: setup.traffic === 'auto' ? null : setup.traffic,
    puckMotion: setup.puckMotion === 'auto' ? null : setup.puckMotion,
    ...yourGoalie(settings),
    play: useStore.getState().activePlay,
  };
}

const A = DEFAULT_CONFIG.analysis;
const suggestedDepth = (dist: number): number => Math.min(A.depthMax, Math.max(A.depthMin, A.depthBase + A.depthPerFt * dist));

const DAILY_KEY = 'goalie-sim-daily';
/** Best daily-challenge saves for a UTC day, or null. */
export function dailyBest(day: string): number | null {
  try {
    const v = (JSON.parse(localStorage.getItem(DAILY_KEY) ?? '{}') as Record<string, number>)[day];
    return typeof v === 'number' ? v : null;
  } catch {
    return null;
  }
}
function saveDailyBest(day: string, saves: number): void {
  try {
    const all = JSON.parse(localStorage.getItem(DAILY_KEY) ?? '{}') as Record<string, number>;
    if (!(all[day] >= saves)) all[day] = saves;
    localStorage.setItem(DAILY_KEY, JSON.stringify(all));
  } catch {
    // Storage blocked: the score shows for this visit only.
  }
}

/** Update the drill run when a live shot's result is known. */
function onResult(result: ShotResult, analysis: Analysis | null): void {
  const st = useStore.getState();
  const mode = st.settings.mode;
  const d = { ...st.drill, scores: [...st.drill.scores] };
  d.i++;
  if (result.outcome === 'save' || result.outcome === 'goal') d.onNet++;
  if (result.outcome === 'save') d.saves++;
  let trackPct: number | null = null;
  if (mode === 'angle' && analysis) d.scores.push(analysis.anticipation);
  if (mode === 'tracking') {
    trackPct = session.track.total > 0 ? (100 * session.track.on) / session.track.total : 0;
    d.scores.push(trackPct);
  }
  if (mode === 'pick') d.scores.push(st.choice !== null && st.choice === bestChoice(result.netY, result.netZ, result.catches) ? 1 : 0);
  if (isRoutine(mode) && d.i >= ROUTINE_LENGTH) {
    d.finished = true;
    if (mode === 'daily') {
      const day = utcDay(Date.now());
      saveDailyBest(day, d.saves);
      d.best = dailyBest(day);
    }
  }
  // The shot is in the history by now. A penalty kill or empty net says little about the level.
  const offer = mode === 'free' && !st.possessionLock ? levelOffer(loadHistory()) : null;
  st.set({ drill: d, blackout: false, trackPct, offer });
}

/** Take the offered difficulty and go on. */
export function takeOffer(): void {
  const st = useStore.getState();
  if (!st.offer) return;
  st.setSettings({ difficulty: st.offer.to });
  nextShot();
}

/** Start the next shot of the current mode. `restart` begins a new run (from the menu); a finished routine also restarts. */
export function nextShot(restart = false): void {
  if (session.startIn > 0 && !session.paused && !restart) return; // the shot being counted in comes first
  unlockAudio();
  const st = useStore.getState();
  if (st.tutorialStep !== null) {
    session.onTutorKey?.('next');
    return;
  }
  if (st.embed) {
    void import('./embed').then((m) => m.nextEmbedShot());
    return;
  }
  if (st.ot && !st.game) {
    void import('./overtime').then((m) => m.rematchOvertime()); // only once there is a winner
    return;
  }
  if (st.game) {
    void import('./fullgame').then((m) => m.gameForward());
    return;
  }
  if (st.challenge) {
    void import('./challenge').then((m) => m.nextChallengeStep());
    return;
  }
  if (st.shootout) {
    // Daily Shootout: back to the shootout screen (a shot left mid-way is settled there as a goal).
    session.paused = true;
    session.onLiveResult = null;
    st.set({ screen: 'shootout', shootout: null, shootoutDay: st.shootout.day, panel: null });
    return;
  }
  const mode = st.settings.mode;
  let drill = st.drill;
  if (restart || drill.finished) drill = freshDrill();
  const plan = planShot(mode, currentScenario(), drill.i, Date.now(), st.imported);
  if (!plan) {
    if (mode === 'imported') st.set({ notice: 'No imported shots yet. Open the Scenario creator and use Import shots.' });
    return;
  }
  let seed = plan.seed ?? st.seedOnce ?? randomSeed();
  if (mode === 'repeat') {
    const key = JSON.stringify(plan.scenario);
    if (drillSeed === null || restart || key !== drillKey) { drillSeed = seed; drillKey = key; }
    seed = drillSeed;
  }
  let liveScenario = plan.scenario;
  if (st.possessionLock) {
    liveScenario = { ...plan.scenario, play: null, ai5v5: true, possession: st.possessionLock };
  } else if (!plan.scenario.play && !plan.scenario.release && !plan.scenario.possession && mode !== 'imported') {
    // A seed that was given (the daily challenge's, a shared play's) is kept. Angle and depth wants shots from all over.
    const match = plan.seed === null && st.seedOnce === null && mode !== 'angle';
    ({ scenario: liveScenario, seed } = drawPossession(plan.scenario, seed, mode === 'free' ? lastFreePossession : null, match));
    if (mode === 'free') lastFreePossession = liveScenario.possession as PossessionScenario;
  }
  session.paused = false;
  session.freezeAtRelease = mode === 'reading' || mode === 'pick';
  session.track.active = mode === 'tracking';
  session.script = mode === 'pick' ? pickScript(() => useStore.getState().choice, suggestedDepth) : null;
  session.onFreeze = () => {
    const s = useStore.getState();
    s.set({ prompt: mode === 'reading' ? 'read' : 'pick', blackout: mode === 'reading' && s.settings.readingStyle === 'blackout' });
  };
  session.onLiveResult = onResult;
  session.startShot(liveScenario, seed, RECORDED.has(mode) ? mode : null);
  st.set({ screen: 'play', panel: null, shotCount: st.shotCount + 1, drill, prompt: null, guess: null, choice: null, blackout: false, trackPct: null, seedOnce: null, offer: null });
}

/** Modes that use the play as it is; the others build their own shots. */
const PLAY_MODES = new Set<ModeId>(['free', 'repeat', 'reading', 'pick']);

/** Open the scenario creator (pauses any shot in progress). Starts from the 2-on-1 if there is no play yet. */
export function openEditor(): void {
  const st = useStore.getState();
  if (st.shootout || st.game || st.challenge || st.embed || st.ot) return;
  session.paused = true;
  const openWith = (play: typeof st.play) =>
    useStore.getState().set({ screen: 'editor', panel: null, prompt: null, blackout: false, tutorialStep: null, play });
  if (st.play) { openWith(st.play); return; }
  void import('../sim/plays').then(({ PLAY_PRESETS }) => openWith(structuredClone(PLAY_PRESETS.twoOnOne)));
}

/** Leave the editor and face the play. Returns an error message if the play is invalid. */
export function playFromEditor(): string | null {
  const st = useStore.getState();
  const v = st.play ? validatePlay(st.play) : 'no play';
  if (typeof v === 'string') return v;
  if (!PLAY_MODES.has(st.settings.mode)) st.setSettings({ mode: 'free' });
  st.set({ play: v, activePlay: v });
  nextShot(true);
  return null;
}

/** Open a shared play in the editor, with its shot fields and seed. */
export function applyShare(s: Shared): void {
  const st = useStore.getState();
  st.setSetup({
    shotType: s.shot.shotType ?? 'auto',
    speedMph: s.shot.speedMph,
    target: s.shot.target,
    puckMotion: s.shot.puckMotion ?? 'auto',
  });
  // The draft it replaces is one Undo away.
  if (st.play) st.set({ playHistory: { past: [...st.playHistory.past, { play: st.play, setup: st.setup }], future: [] } });
  st.set({ play: s.play, seedOnce: s.seed, notice: null });
  openEditor();
}

/** Shot reading: the guess on the net. Scores the error against where the puck actually crosses, then lets the shot play. */
export function submitGuess(y: number, z: number): void {
  const st = useStore.getState();
  const p = session.sim?.shot.predicted ?? null;
  const err = p ? Math.hypot(p.y - y, p.z - z) : null;
  const drill = { ...st.drill, scores: err === null ? st.drill.scores : [...st.drill.scores, err] };
  st.set({ guess: { y, z, err }, prompt: null, drill });
  session.release();
}

/** Pick the save: the chosen save plays from here. */
export function submitChoice(c: SaveChoice): void {
  useStore.getState().set({ choice: c, prompt: null });
  session.release();
}

const TUTORIAL_WAIT_S = 36000; // ten hours: the shooter stands still for as long as the player needs

/** The tutorial's moves are tried with nobody shooting. */
export function tutorialWait(): void {
  if (session.sim?.scenario.readySeconds === TUTORIAL_WAIT_S && session.mode === 'live') return;
  session.startShot({ ...makeScenario('slot'), ...yourGoalie(useStore.getState().settings), traffic: 'none', puckMotion: 'clean', readySeconds: TUTORIAL_WAIT_S }, 1);
}

export function startTutorial(): void {
  unlockAudio();
  session.paused = false;
  session.freezeAtRelease = false;
  session.script = null;
  session.track.active = false;
  session.onLiveResult = null;
  tutorialWait();
  useStore.getState().set({ screen: 'play', panel: null, tutorialStep: 0, prompt: null, blackout: false });
}

/** Back (-1) or on (1) by one step. */
export function tutorialGo(by: 1 | -1): void {
  const st = useStore.getState();
  if (st.tutorialStep === null) return;
  session.paused = false;
  st.set({ panel: null, tutorialStep: Math.max(0, st.tutorialStep + by) });
}

/** Leave the tutorial for a real shot, with the usual count first. */
export function endTutorial(): void {
  useStore.getState().set({ tutorialStep: null });
  nextShot();
  session.setStart(LOOK.start.countS);
}

export function replay(): void {
  const st = useStore.getState();
  if (st.prompt || st.challenge?.card || st.embed?.error || st.ot) return;
  if (st.tutorialStep !== null) session.onTutorKey?.('replay');
  if (session.startReplay(true)) st.set({ panel: null });
}

export function togglePause(): void {
  const st = useStore.getState();
  if (st.screen !== 'play' || st.challenge?.card || st.embed) return;
  const open = st.panel === null;
  if (open) stopGoalHorn();
  session.paused = open;
  st.set({ panel: open ? 'pause' : null });
}

export function openSettings(): void {
  const st = useStore.getState();
  if (st.screen !== 'play' || st.challenge?.card || st.embed) return;
  stopGoalHorn();
  session.paused = true;
  st.set({ panel: 'settings' });
}

export function closePanels(): void {
  session.paused = false;
  useStore.getState().set({ panel: null });
}

export function toMenu(): void {
  stopGoalHorn();
  clearHomeWin();
  session.paused = true;
  session.saveStreak = 0;
  if (session.otActive) resetSkating(session.cur);
  session.otActive = false;
  session.otTick = null;
  session.onLiveResult = null;
  useStore.getState().set({ screen: 'menu', panel: null, activePlay: null, possessionLock: null, ot: null, teamColors: null, tutorialStep: null, prompt: null, blackout: false, shootout: null, shootoutDay: null, game: null, challenge: null, offer: null, drill: freshDrill() });
}
