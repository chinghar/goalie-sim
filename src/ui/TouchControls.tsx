import { useRef, useState } from 'react';
import { KEY } from '../sim/input';
import { nextShot, replay, togglePause, toggleView } from './actions';
import css from './app.module.css';
import { session } from './session';
import { useStore } from './store';
import { PHONE, PHONE_UPRIGHT, useMedia } from './screen';

const STICK_R = 56; // px: full deflection
const MOVE_ON = 0.45;

/** Left-thumb stick: drag to shuffle (left/right) and move out/in (up/down). */
function Stick() {
  const [knob, setKnob] = useState<[number, number]>([0, 0]);
  const origin = useRef<[number, number] | null>(null);
  const taught = useStore((s) => s.taught.includes('stick'));
  const update = (e: React.PointerEvent) => {
    e.stopPropagation();
    if (!origin.current) return;
    let dx = (e.clientX - origin.current[0]) / STICK_R, dy = (e.clientY - origin.current[1]) / STICK_R;
    const m = Math.hypot(dx, dy);
    if (m > 1) { dx /= m; dy /= m; }
    let k = 0;
    if (dx < -MOVE_ON) k |= KEY.LEFT; else if (dx > MOVE_ON) k |= KEY.RIGHT;
    if (dy < -MOVE_ON) k |= KEY.OUT; else if (dy > MOVE_ON) k |= KEY.IN;
    session.touchKeys &= ~(KEY.LEFT | KEY.RIGHT | KEY.OUT | KEY.IN) | k;
    session.press('touchKeys', k);
    setKnob([dx * STICK_R, dy * STICK_R]);
  };
  const end = (e: React.PointerEvent) => {
    e.stopPropagation();
    origin.current = null;
    session.touchKeys &= ~(KEY.LEFT | KEY.RIGHT | KEY.OUT | KEY.IN);
    setKnob([0, 0]);
  };
  return (
    <div
      className={taught ? css.stickTaught : css.stick}
      data-testid="touch-stick"
      onPointerDown={(e) => {
        e.stopPropagation();
        capture(e);
        const r = e.currentTarget.getBoundingClientRect();
        origin.current = [r.left + r.width / 2, r.top + r.height / 2];
        update(e);
      }}
      onPointerMove={update}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <div className={css.knob} style={{ transform: `translate(${knob[0]}px, ${knob[1]}px)` }} />
    </div>
  );
}

/** The tutorial lights up the control it is teaching. */
const useBtnClass = (label: string): string => useStore((s) => (s.taught.includes(label) ? css.touchBtnTaught : css.touchBtn));

/** Button held down for a KEY bit. */
function Hold({ bit, label }: { bit: number; label: string }) {
  const cls = useBtnClass(label);
  const off = (e: React.PointerEvent) => { e.stopPropagation(); session.touchKeys &= ~bit; };
  return (
    <button
      type="button"
      className={cls}
      onPointerDown={(e) => { e.stopPropagation(); capture(e); session.press('touchKeys', bit); if (bit === KEY.COVER) useStore.getState().set({ dragged: true }); }}
      onPointerUp={off}
      onPointerCancel={off}
      onPointerMove={(e) => e.stopPropagation()}
    >
      {label}
    </button>
  );
}

function Tap({ label, onTap }: { label: string; onTap: () => void }) {
  const cls = useBtnClass(label);
  return (
    <button type="button" className={cls} onPointerDown={(e) => e.stopPropagation()} onPointerMove={(e) => e.stopPropagation()} onClick={onTap}>
      {label}
    </button>
  );
}

const coarse = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches === true;

// Capture can throw if the pointer already ended; the control still works without it.
function capture(e: React.PointerEvent<HTMLElement>) {
  try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* pointer gone */ }
}

/** Whether the on-screen touch controls are showing (setting, or auto on touch screens). */
export function useTouchActive(): boolean {
  const pref = useStore((s) => s.settings.touchControls);
  return pref === 'on' || (pref === 'auto' && coarse);
}

/** On-screen controls for touch screens: a move stick on the left, actions on the right; drag on the view to aim. */
export function TouchControls() {
  const active = useTouchActive();
  const panel = useStore((s) => s.panel);
  const upright = useMedia(PHONE_UPRIGHT);
  const phone = useMedia(PHONE);
  // The result sheet (upright phone) and drill prompts take the bottom of the screen; their own buttons cover what is needed then.
  const resultShown = useStore((s) => s.result !== null && s.tutorialStep === null && s.game?.forward !== 'soon');
  const prompt = useStore((s) => s.prompt);
  const embed = useStore((s) => s.embed);
  const ot = useStore((s) => s.ot);
  const card = useStore((s) => !!(s.challenge?.card || (s.ot && s.game?.card))); // its own buttons are all that work
  const taught = useStore((s) => s.taught);
  const replaying = useStore((s) => s.replayActive);
  const tutorialEnd = useStore((s) => s.tutorialCard === 'end');
  if (tutorialEnd || card || ot?.winner || !active || panel || prompt || (upright && resultShown)) return null;
  // Watching overtime a computer plays the goalie, and the result on a sideways phone needs the room: only Pause is left.
  if (ot?.cam === 'broadcast' || (phone && resultShown)) return <div className={css.touch} data-testid="touch-controls"><div className={css.touchRight}><div className={css.touchRow}><Tap label="Pause" onTap={togglePause} /></div></div></div>;
  const stand = <Tap label="Stand" onTap={() => { session.stand = !session.stand; }} />;
  return (
    <div className={css.touch} data-testid="touch-controls">
      <Stick />
      <div className={css.touchRight}>
        {/* Upright, Replay is left out: the result sheet that covers these controls has it. */}
        <div className={css.touchRow}>
          {!embed && <Tap label="Pause" onTap={togglePause} />}
          {!replaying && <Tap label="View" onTap={toggleView} />}
          {(upright ? taught.includes('Replay') : !ot) && <Tap label="Replay" onTap={replay} />}
          {!ot && <Tap label="Next" onTap={() => nextShot()} />}
          {upright && !taught.includes('Replay') && stand}
        </div>
        <div className={css.touchRow}>
          <Hold bit={KEY.POST_L} label="Post L" />
          <Hold bit={KEY.POST_R} label="Post R" />
        </div>
        <div className={css.touchRow}>
          {!upright && stand}
          <Hold bit={KEY.COVER} label="Glove / Cover" />
          <Hold bit={KEY.TPUSH} label="T-push" />
          <Hold bit={KEY.BUTTERFLY} label="Butterfly" />
        </div>
      </div>
    </div>
  );
}
