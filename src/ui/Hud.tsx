import { session } from './session';
import css from './app.module.css';
import { PRESET_LABEL, SPEEDS, Segmented } from './Segmented';
import { playSpeed, useStore, type CameraMode } from './store';
import { lazy, Suspense, useState } from 'react';
import { openEditor } from './actions';
import { useDrillStatus } from './DrillUI';
import { padHints } from './gamepad';
import { keyLabel, unboundKeys, unboundPad, ACTION_LABEL, type KeyAction } from './bindings';
import { useTouchActive } from './TouchControls';
import { scorebugText } from '../realgames/scorebug';
import { activeRun, lastRun, loadSeg, recordKey } from './realgames';

const Scoreboard = lazy(() => import('./GameUI').then((m) => ({ default: m.Scoreboard })));

const CAMS = [['goalie', 'cam1', 'Goalie'], ['shooter', 'cam2', 'Shooter'], ['overhead', 'cam3', 'Overhead'], ['puck', 'cam4', "Puck's eye"]] as const satisfies readonly (readonly [CameraMode, KeyAction, string])[];

export function Hud() {
  const settings = useStore((s) => s.settings);
  const setSettings = useStore((s) => s.setSettings);
  const shotCount = useStore((s) => s.shotCount);
  const replayActive = useStore((s) => s.replayActive);
  const clip = useStore((s) => s.clip);
  const camera = useStore((s) => s.camera);
  const set = useStore((s) => s.set);
  const tutorial = useStore((s) => s.tutorialStep);
  const level = session.sim?.scenario.level; // the running shot's level (the HUD re-renders on each shotCount)
  const device = useStore((s) => s.device);
  const touch = useTouchActive();
  const dragged = useStore((s) => s.dragged);
  const { keys, pad } = settings.a11y;
  const unbound = device === 'gamepad' ? unboundPad(pad) : device === 'keyboard' ? unboundKeys(keys) : [];
  const kl = (a: keyof typeof keys) => (keys[a].length ? [...new Set(keys[a].map(keyLabel))].join(' ') : '–');
  const [replaySpeed, setReplaySpeed] = useState(session.replaySpeed);
  const mode = useDrillStatus();
  const shootout = useStore((s) => s.shootout);
  const realGame = useStore((s) => s.realGame);
  const game = useStore((s) => s.game);
  const challenge = useStore((s) => s.challenge);
  const embed = useStore((s) => s.embed);
  const result = useStore((s) => s.result);
  const speed = playSpeed({ challenge, settings });
  const run = realGame ? activeRun() : null;
  return (
    <>
      <div className={css.hudTop}>
        <span>
          {/* Re-read each shot (shotCount changes): the running scenario may be a play. */}
          {embed ? (
            <>
              {embed.title} ·{' '}
              <a className={css.link} href={embed.openUrl} target="_blank" rel="noopener" style={{ pointerEvents: 'auto' }}>Open in Goalie Sim</a>
            </>
          ) : game ? <Suspense fallback={null}><Scoreboard /></Suspense> : challenge ? (
            `Challenge · shot ${Math.min(10, challenge.mine.length + (result ? 0 : 1))}/10`
          ) : realGame && run ? (
            <span className={css.scorebug} data-testid="scorebug">{scorebugText(run.game, run.seg, run.mode, realGame.k, (loadSeg(recordKey(run.seg, run.mode)).current ?? lastRun())?.mine ?? [])}</span>
          ) : shootout ? `Daily Shootout${shootout.practice ? ' · practice (not recorded)' : ' · one attempt'}` : (
            <>
              {mode} · {session.sim?.scenario.play?.name ?? PRESET_LABEL[settings.preset]} · {settings.difficulty[0].toUpperCase() + settings.difficulty.slice(1)}
              {level === 'youth' ? ' · Youth' : level === 'junior' ? ' · Junior' : ''}
              {tutorial === null && ` · Shot ${shotCount}`}
            </>
          )}
        </span>
        {speed !== 1 && !replayActive && <span className={css.badge}>{speed}x</span>}
        {replayActive && <span className={css.badge} data-testid="replay-badge">REPLAY</span>}
        {clip === 'rec' && <span className={css.badge} data-testid="clip-rec" style={{ color: '#ff6b6b' }}>● REC</span>}
        {session.sim?.scenario.play && tutorial === null && !shootout && !realGame && !game && !challenge && !embed && (
          <button type="button" className={css.small} onClick={openEditor} style={{ pointerEvents: 'auto' }}>Edit play (Tab)</button>
        )}
      </div>
      {replayActive && (
        <div className={css.replayBar}>
          <Segmented small value={camera} options={CAMS.map(([c, a, l]) => [c, `${keys[a].length ? `${keyLabel(keys[a][0])} ` : ''}${l}`] as const)} onChange={(c) => set({ camera: c })} />
          <span style={{ width: 8 }} />
          <Segmented small value={replaySpeed} options={SPEEDS} onChange={(v) => { session.replaySpeed = v; setReplaySpeed(v); }} />
          <span style={{ width: 8 }} />
          <button type="button" className={settings.showAnalysis ? css.smallOn : css.small} aria-pressed={settings.showAnalysis}
            onClick={() => setSettings({ showAnalysis: !settings.showAnalysis })}>Angle lines</button>
        </div>
      )}
      {touch && !dragged && !replayActive && <div className={css.touchHint}>Drag on the view to move the glove and blocker</div>}
      <div className={css.hintStack}>
        {device === 'gamepad' && !touch && (
          <div className={css.keys} data-testid="pad-hints">
            {padHints(pad).map(([b, what], i) => <span key={b}>{i > 0 && ' · '}<b>{b}</b> {what}</span>)}
          </div>
        )}
        {device !== 'gamepad' && !touch && <div className={css.keys} data-testid="key-hints">
          <b>Mouse</b> glove / blocker · <b>{kl('left')} {kl('right')}</b> shuffle · <b>{kl('tpush')}</b> T-push · <b>{kl('out')} {kl('in')}</b> out / in · <b>{kl('butterfly')}</b> butterfly ·{' '}
          <b>{kl('postL')} {kl('postR')}</b> post · <b>{kl('stand')}</b> stand / crouch · <b>{kl('lookDown')}</b> look down · <b>V</b> view · <b>{kl('replay')}</b> replay · <b>{kl('next')}</b> next{!embed && <> · <b>Esc</b> pause</>}
        </div>}
        {unbound.length > 0 && !touch && (
          <div className={css.keys} style={{ color: '#ffb454', order: -1 }} role="status" data-testid="unbound-notice">
            No {device === 'gamepad' ? 'button' : 'key'} for: {unbound.map((a) => ACTION_LABEL[a]).join(', ')}. Set one in Settings, Controls.
          </div>
        )}
      </div>
    </>
  );
}
