import { makeScenario, type Scenario } from '../sim/scenario';
import { unlockAudio } from '../audio/sfx';
import { randomSeed } from './actions';
import { decodeShare, encodeShare } from './playEdit';
import { session } from './session';
import { useStore } from './store';

// Play-only embed mode (?embed=1#s=...): runs a single shared scenario in memory without touching saved plays or history.

let scenario: Scenario | null = null;

function face(seed: number): void {
  if (!scenario) return;
  unlockAudio();
  const st = useStore.getState();
  session.paused = false;
  session.freezeAtRelease = false;
  session.track.active = false;
  session.script = null;
  session.onFreeze = null;
  session.onLiveResult = null;
  session.startShot(scenario, seed, null);
  st.set({
    screen: 'play', panel: null, game: null, challenge: null, shootout: null, realGame: null,
    prompt: null, guess: null, choice: null, blackout: false, trackPct: null, tutorialStep: null, shotCount: st.shotCount + 1,
  });
}

export function openEmbed(hash: string): void {
  const base = location.origin + location.pathname;
  const decoded = decodeShare(hash);
  if (!decoded || typeof decoded === 'string') {
    scenario = null;
    session.paused = true;
    session.onLiveResult = null;
    useStore.getState().set({
      screen: 'play', panel: null, game: null, challenge: null, shootout: null, realGame: null, tutorialStep: null,
      embed: { title: 'Goalie Sim', openUrl: base, error: decoded || 'no scenario in the link' },
    });
    return;
  }
  const { settings } = useStore.getState();
  scenario = {
    ...makeScenario('slot', settings.difficulty),
    level: settings.level,
    shotType: decoded.shot.shotType,
    speedMph: decoded.shot.speedMph,
    target: decoded.shot.target,
    puckMotion: decoded.shot.puckMotion,
    goalieHeightFt: settings.heightFt,
    play: decoded.play,
  };
  useStore.getState().set({ embed: { title: decoded.play.name, openUrl: `${base}#${encodeShare(decoded)}` } });
  face(decoded.seed ?? randomSeed());
}

export function nextEmbedShot(): void {
  const st = useStore.getState();
  if (!scenario || st.embed?.error || !st.result) return;
  face(randomSeed());
}
