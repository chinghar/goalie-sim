import { session } from './session';
import css from './app.module.css';
import { SPEEDS, Segmented } from './Segmented';
import { useStore, type CameraMode } from './store';
import { useState } from 'react';

const CAMS = [['goalie', '1 Goalie'], ['shooter', '2 Shooter'], ['overhead', '3 Overhead']] as const satisfies readonly (readonly [CameraMode, string])[];

export function Hud() {
  const settings = useStore((s) => s.settings);
  const shotCount = useStore((s) => s.shotCount);
  const replayActive = useStore((s) => s.replayActive);
  const camera = useStore((s) => s.camera);
  const set = useStore((s) => s.set);
  const tutorial = useStore((s) => s.tutorialStep);
  const [replaySpeed, setReplaySpeed] = useState(session.replaySpeed);
  const mode = settings.mode === 'free' ? 'Free play' : 'Repeat drill';
  return (
    <>
      <div className={css.hudTop}>
        <span>
          {mode} · {settings.preset[0].toUpperCase() + settings.preset.slice(1)} · {settings.difficulty[0].toUpperCase() + settings.difficulty.slice(1)}
          {tutorial === null && ` · Shot ${shotCount}`}
        </span>
        {settings.timeScale !== 1 && !replayActive && <span className={css.badge}>{settings.timeScale}x</span>}
        {replayActive && <span className={css.badge} data-testid="replay-badge">REPLAY</span>}
      </div>
      {replayActive && (
        <div className={css.replayBar}>
          <Segmented small value={camera} options={CAMS} onChange={(c) => set({ camera: c })} />
          <span style={{ width: 8 }} />
          <Segmented small value={replaySpeed} options={SPEEDS} onChange={(v) => { session.replaySpeed = v; setReplaySpeed(v); }} />
        </div>
      )}
      <div className={css.keys}>
        <b>Mouse</b> glove / blocker · <b>A D</b> shuffle · <b>Shift</b> T-push · <b>W S</b> out / in · <b>Space</b> butterfly ·{' '}
        <b>Q E</b> post · <b>C</b> stand / crouch · <b>F</b> look down · <b>R</b> replay · <b>N</b> next · <b>Esc</b> pause
      </div>
    </>
  );
}
