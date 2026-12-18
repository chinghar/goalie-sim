import { makeScenario, type Scenario } from '../sim/scenario';
import { unlockAudio } from '../audio/sfx';
import { session } from './session';
import { useStore } from './store';

let drillSeed: number | null = null;
let drillKey = '';

function randomSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0];
}

export function currentScenario(): Scenario {
  const { settings, setup } = useStore.getState();
  return {
    ...makeScenario(settings.preset, settings.difficulty),
    shotType: setup.shotType === 'auto' ? null : setup.shotType,
    speedMph: setup.speedMph,
    release: setup.release,
    target: setup.target,
    handedness: setup.handedness === 'auto' ? null : setup.handedness,
    traffic: setup.traffic === 'auto' ? null : setup.traffic,
    puckMotion: setup.puckMotion === 'auto' ? null : setup.puckMotion,
    goalieHeightFt: settings.heightFt,
  };
}

/** Start the next shot: a new seed in free play, the same shot in the repeat drill. */
export function nextShot(newDrill = false): void {
  unlockAudio();
  const st = useStore.getState();
  const scenario = currentScenario();
  let seed = randomSeed();
  if (st.settings.mode === 'repeat') {
    const key = JSON.stringify(scenario);
    if (drillSeed === null || newDrill || key !== drillKey) { drillSeed = seed; drillKey = key; }
    seed = drillSeed;
  }
  session.paused = false;
  session.startShot(scenario, seed, st.settings.mode);
  st.set({ screen: 'play', panel: null, shotCount: st.shotCount + 1 });
}

export function startTutorial(): void {
  unlockAudio();
  session.paused = false;
  session.startShot({ ...currentScenario(), preset: 'slot', readySeconds: 600 }, 1);
  useStore.getState().set({ screen: 'play', panel: null, tutorialStep: 0 });
}

export function replay(): void {
  if (session.startReplay()) useStore.getState().set({ panel: null });
}

export function togglePause(): void {
  const st = useStore.getState();
  if (st.screen !== 'play') return;
  const open = st.panel === null;
  session.paused = open;
  st.set({ panel: open ? 'pause' : null });
}

export function closePanels(): void {
  session.paused = false;
  useStore.getState().set({ panel: null });
}

export function toMenu(): void {
  session.paused = true;
  useStore.getState().set({ screen: 'menu', panel: null, tutorialStep: null });
}
