import { session } from './session';
import css from './app.module.css';
import { PRESET_LABEL, SPEEDS, Segmented } from './Segmented';
import { useStore, type CameraMode } from './store';
import { useState } from 'react';
import { openEditor } from './actions';
import { useDrillStatus } from './DrillUI';
import { PAD_HINTS } from './gamepad';
import { useTouchActive } from './TouchControls';
import { scorebugText } from '../realgames/scorebug';
import { activeRun, lastRun, loadSeg, recordKey } from './realgames';

const CAMS = [['goalie', '1 Goalie'], ['shooter', '2 Shooter'], ['overhead', '3 Overhead'], ['puck', "4 Puck's eye"]] as const satisfies readonly (readonly [CameraMode, string])[];

export function Hud() {
  const settings = useStore((s) => s.settings);
  const setSettings = useStore((s) => s.setSettings);
  const shotCount = useStore((s) => s.shotCount);
  const replayActive = useStore((s) => s.replayActive);
  const camera = useStore((s) => s.camera);
  const set = useStore((s) => s.set);
  const tutorial = useStore((s) => s.tutorialStep);
  const device = useStore((s) => s.device);
  const touch = useTouchActive();
  const [replaySpeed, setReplaySpeed] = useState(session.replaySpeed);
  const mode = useDrillStatus();
  const shootout = useStore((s) => s.shootout);
  const realGame = useStore((s) => s.realGame);
  const run = realGame ? activeRun() : null;
  return (
    <>
      <div className={css.hudTop}>
        <span>
          {/* Re-read each shot (shotCount changes): the running scenario may be a play. */}
          {realGame && run ? (
            <span className={css.scorebug} data-testid="scorebug">{scorebugText(run.game, run.seg, run.mode, realGame.k, (loadSeg(recordKey(run.seg, run.mode)).current ?? lastRun())?.mine ?? [])}</span>
          ) : shootout ? `Daily Shootout${shootout.practice ? ' · practice (not recorded)' : ' · one attempt'}` : (
            <>
              {mode} · {session.sim?.scenario.play?.name ?? PRESET_LABEL[settings.preset]} · {settings.difficulty[0].toUpperCase() + settings.difficulty.slice(1)}
              {tutorial === null && ` · Shot ${shotCount}`}
            </>
          )}
        </span>
        {settings.timeScale !== 1 && !replayActive && <span className={css.badge}>{settings.timeScale}x</span>}
        {replayActive && <span className={css.badge} data-testid="replay-badge">REPLAY</span>}
        {session.sim?.scenario.play && tutorial === null && !shootout && !realGame && (
          <button type="button" className={css.small} onClick={openEditor} style={{ pointerEvents: 'auto' }}>Edit play (Tab)</button>
        )}
      </div>
      {replayActive && (
        <div className={css.replayBar}>
          <Segmented small value={camera} options={CAMS} onChange={(c) => set({ camera: c })} />
          <span style={{ width: 8 }} />
          <Segmented small value={replaySpeed} options={SPEEDS} onChange={(v) => { session.replaySpeed = v; setReplaySpeed(v); }} />
          <span style={{ width: 8 }} />
          <button type="button" className={settings.showAnalysis ? css.smallOn : css.small} aria-pressed={settings.showAnalysis}
            onClick={() => setSettings({ showAnalysis: !settings.showAnalysis })}>Angle lines</button>
        </div>
      )}
      {device === 'gamepad' && !touch && (
        <div className={css.keys} data-testid="pad-hints">
          {PAD_HINTS.map(([b, what], i) => <span key={b}>{i > 0 && ' · '}<b>{b}</b> {what}</span>)}
        </div>
      )}
      {touch && <div className={css.touchHint}>Drag on the view to move the glove and blocker</div>}
      {device !== 'gamepad' && !touch && <div className={css.keys}>
        <b>Mouse</b> glove / blocker · <b>A D</b> shuffle · <b>Shift</b> T-push · <b>W S</b> out / in · <b>Space</b> butterfly ·{' '}
        <b>Q E</b> post · <b>C</b> stand / crouch · <b>F</b> look down · <b>R</b> replay · <b>N</b> next · <b>Esc</b> pause
      </div>}
    </>
  );
}
