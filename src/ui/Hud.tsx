import { S_CATCHES_RIGHT } from '../sim/snapshot';
import { session } from './session';
import css from './app.module.css';
import { PRESET_LABEL, SPEEDS, Segmented } from './Segmented';
import { useFresh } from './exit';
import { playSpeed, useStore, type CameraMode } from './store';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { openEditor, openSettings, toggleView } from './actions';
import { useDrillStatus } from './DrillUI';
import { isRoutine } from './drills';
import { keyAction, keyLabel, padLabel, pauseKeys, unboundKeys, unboundPad, ACTION_LABEL, type KeyAction } from './bindings';
import { useTouchActive } from './TouchControls';
import { ControlsButton, ControlsHint } from './ControlsHint';

const Scoreboard = lazy(() => import('./GameUI').then((m) => ({ default: m.Scoreboard })));

const CAMS = [['goalie', 'cam1', 'Goalie'], ['shooter', 'cam2', 'Shooter'], ['overhead', 'cam3', 'Overhead'], ['puck', 'cam4', "Puck's eye"]] as const satisfies readonly (readonly [CameraMode, KeyAction, string])[];

/** Switches the live view. A click keeps no focus: Space is butterfly, not another press. */
export function ViewButton({ className }: { className: string }) {
  const crease = useStore((s) => s.settings.liveCamera === 'crease');
  const v = useStore((s) => keyAction(s.settings.a11y.keys, 'KeyV') === null);
  return <button type="button" className={className} data-testid="view-button" onMouseDown={(e) => e.preventDefault()} onClick={toggleView}>View: {crease ? 'Behind goalie' : 'First person'}{v && ' (V)'}</button>;
}

export function Hud() {
  const settings = useStore((s) => s.settings);
  const setSettings = useStore((s) => s.setSettings);
  const shotCount = useStore((s) => s.shotCount);
  const replayActive = useStore((s) => s.replayActive);
  const clip = useStore((s) => s.clip);
  const camera = useStore((s) => s.camera);
  const set = useStore((s) => s.set);
  const tutorial = useStore((s) => s.tutorialStep);
  const device = useStore((s) => s.device);
  const touch = useTouchActive();
  const dragged = useStore((s) => s.dragged);
  const { keys, pad } = settings.a11y;
  const unbound = device === 'gamepad' ? unboundPad(pad) : device === 'keyboard' ? unboundKeys(keys) : [];
  const panel = useStore((s) => s.panel);
  const handRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (touch || replayActive || panel) return;
    let raf = 0;
    const onPad = device === 'gamepad';
    const coverKey = onPad ? (pad.cover.length ? padLabel(pad.cover[0]!) : 'No button:') : keys.cover.length ? keyLabel(keys.cover[0]!) : 'G';
    const tick = () => {
      if (handRef.current) {
        const sim = session.sim;
        if (settings.handControl === 'auto') {
          const loose = !!sim && sim.contactPart >= 0 && !sim.caught && !sim.outcome;
          const react = !!sim && sim.goalie.gloveReactTicks > 0;
          const cd = sim ? sim.goalie.gloveCooldownTicks : 0;
          if (react) {
            handRef.current.textContent = `${coverKey} Glove active`;
            handRef.current.style.opacity = '1';
          } else if (cd > 0) {
            handRef.current.textContent = `${coverKey} Reset ${(cd / 240).toFixed(1)}s`;
            handRef.current.style.opacity = '0.55';
          } else {
            handRef.current.textContent = `${coverKey} ${loose ? 'Cover' : 'Glove'}`;
            handRef.current.style.opacity = '1';
          }
        } else {
          const px = session.view[S_CATCHES_RIGHT] ? -session.pointerX : session.pointerX;
          handRef.current.textContent = px < -0.05 ? 'Glove' : px > 0.05 ? 'Blocker' : 'Both hands';
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [touch, replayActive, panel, settings.handControl, keys.cover, device, pad.cover]);
  const [replaySpeed, setReplaySpeed] = useState(session.replaySpeed);
  const mode = useDrillStatus();
  const shootout = useStore((s) => s.shootout);
  const game = useStore((s) => s.game);
  const challenge = useStore((s) => s.challenge);
  const embed = useStore((s) => s.embed);
  const ot = useStore((s) => s.ot);
  const lock = useStore((s) => s.possessionLock);
  const result = useStore((s) => s.result);
  const noted = useFresh(game?.note);
  if (embed?.error || ot?.active) return null;
  const speed = playSpeed({ challenge, settings });
  const difficulty = session.sim?.scenario.difficulty ?? settings.difficulty;
  const flashClass = !replayActive && result
    ? result.outcome === 'save' ? css.flashSave
      : result.outcome === 'goal' ? css.flashGoal
      : result.outcome === 'post' || result.outcome === 'crossbar' ? css.flashPost
      : null
    : null;
  return (
    <>
      {/* A shot that starts from new places fades in. */}
      {game?.cut && <div key={`cut${game.cut}`} className={css.cut} aria-hidden="true" />}
      {game?.forward === 'soon' && noted && <p className={css.goalNote} role="status" data-testid="game-note">{game.note}</p>}
      {flashClass && <div key={`${shotCount}-${result?.outcome}`} className={flashClass} aria-hidden="true" />}
      <div className={css.hudTop} hidden={tutorial !== null}>
        <span>
          {/* Re-read each shot (shotCount changes): the running scenario may be a play. */}
          {embed ? (
            <>
              {embed.title} ·{' '}
              <a className={css.link} href={embed.openUrl} target="_blank" rel="noopener" style={{ pointerEvents: 'auto' }}>Open in Goalie Sim</a>
            </>
          ) : game ? <Suspense fallback={null}><Scoreboard /></Suspense> : challenge ? (
            <>Challenge {challenge.card !== 'intro' && <><span className={css.hudSep}>/</span> <span className={css.hudMeta}>Shot {Math.min(10, challenge.mine.length + (result ? 0 : 1))}/10</span> <span className={css.hudSep}>/</span> <span className={css.hudMeta}>{difficulty[0].toUpperCase() + difficulty.slice(1)}</span></>}</>
          ) : shootout ? (
            <>
              {/* A phone keeps the round, shooter and score. */}
              <span className={css.otExtra}>Daily Shootout <span className={css.hudSep}>/</span> <span className={css.hudMeta}>{shootout.practice ? 'Practice' : 'One attempt'}</span> <span className={css.hudSep}>/</span> </span>
              <span data-testid="shootout-turn">{shootout.round} · {shootout.shooter}{!shootout.practice && ` · You ${shootout.score[0]}–${shootout.score[1]}`}</span>
            </>
          ) : (
            <span data-testid="hud-shot">
              <span>{mode}</span>
              {/* The shot being faced: drills and routines pick their own setup and difficulty. Angle and depth and the daily challenge have no one setup. */}
              {(lock || (settings.mode !== 'angle' && settings.mode !== 'daily')) && <><span className={css.hudSep}>/</span>
              <span className={css.hudMeta}>{lock === 'powerPlay5v4' ? '5v4 Penalty kill' : lock === 'emptyNet6v5' ? '6v5 Empty net' : session.sim?.scenario.play?.name ?? PRESET_LABEL[session.sim?.scenario.preset ?? settings.preset]}</span></>}
              <span className={css.hudSep}>/</span>
              <span className={css.hudMeta}>{difficulty[0].toUpperCase() + difficulty.slice(1)}</span>
              {tutorial === null && !isRoutine(settings.mode) && settings.mode !== 'imported' && (
                <>
                  <span className={css.hudSep}>/</span>
                  <span>Shot {shotCount}</span>
                </>
              )}
            </span>
          )}
        </span>
        {speed !== 1 && !replayActive && <span className={css.badge}>{speed}x</span>}
        {replayActive && <span className={css.badge} data-testid="replay-badge">REPLAY</span>}
        {clip === 'rec' && <span className={css.badge} data-testid="clip-rec">● REC</span>}
        {session.sim?.scenario.play && tutorial === null && !shootout && !game && !challenge && !embed && (
          <button type="button" className={css.small} onClick={openEditor} style={{ pointerEvents: 'auto', whiteSpace: 'nowrap' }}>{touch ? 'Edit play' : 'Edit play (Tab)'}</button>
        )}
      </div>
      {replayActive && tutorial === null && (
        <div className={css.replayBar}>
          <Segmented small value={camera} options={CAMS.map(([c, a, l]) => [c, `${keys[a].length && !touch ? `${keyLabel(keys[a][0])} ` : ''}${l}`] as const)} onChange={(c) => set({ camera: c })} />
          <span className={css.replayGap} />
          <Segmented small value={replaySpeed} options={SPEEDS} onChange={(v) => { session.replaySpeed = v; setReplaySpeed(v); }} />
          <span className={css.replayGap} />
          <button type="button" className={css.small} aria-pressed={settings.showAnalysis}
            onClick={() => setSettings({ showAnalysis: !settings.showAnalysis })}>Angle lines</button>
        </div>
      )}
      {touch && !dragged && !result && !replayActive && !challenge?.card && tutorial === null && <div className={css.touchHint}>{settings.handControl === 'manual' ? 'Drag on the view to move the glove and blocker' : 'Press Glove / Cover as the shot comes'}</div>}
      <div className={css.hintStack}>
        {settings.showControls && !embed && !panel && !touch && !replayActive && tutorial === null && !challenge?.card && !game?.card && <ControlsHint />}
        {!embed && !panel && !touch && (
          <div className={css.hudBottomRow}>
            <button type="button" className={css.hudSettingsBtn} onClick={openSettings} aria-label="Settings" title={`Settings (${pauseKeys(settings.a11y.keys)})`} data-testid="hud-settings">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
              </svg>
            </button>
            {!replayActive && <ViewButton className={css.hudViewBtn} />}
            {!replayActive && tutorial === null && <ControlsButton className={css.hudViewBtn} />}
            {!replayActive && <span ref={handRef} className={css.handPill} data-testid="hand-indicator">Both hands</span>}
          </div>
        )}
        {unbound.length > 0 && !touch && (
          <div className={css.keys} role="status" data-testid="unbound-notice">
            No {device === 'gamepad' ? 'button' : 'key'} for: {unbound.map((a) => ACTION_LABEL[a]).join(', ')}. Set one in Settings, Controls.
          </div>
        )}
      </div>
    </>
  );
}
