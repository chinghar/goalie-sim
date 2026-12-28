import { useEffect, useState } from 'react';
import { KEY } from '../sim/input';
import { nextShot } from './actions';
import css from './app.module.css';
import { session } from './session';
import { keyLabel, padLabel, type KeyAction, type PadAction } from './bindings';
import { useStore } from './store';
import { useTouchActive } from './TouchControls';

const STEP_MS = 9000; // 7 steps, the last shorter: under 60 s even if no step is completed
const LAST_MS = 3500;
const DONE_MS = 700; // how long "Got it" shows
type Device = 'keyboard' | 'touch' | 'gamepad';
const inputs = () => session.lastReplay?.inputs ?? [];
/** Recorded inputs when the step began: a tap too short to be caught while held is still in the log. */
let from = 0;
const held = (bits: number) => ((session.keys | session.padKeys | session.touchKeys) & bits) !== 0 || inputs().slice(from).some((f) => (f.keys & bits) !== 0);
const manual = () => useStore.getState().settings.handControl === 'manual';
/** The hands are on a button unless Settings gives them to the mouse, a finger or the right stick. */
function gloveText(button: string): Record<Device, string> {
  const does = 'as a shot comes: the glove or blocker reaches for it. Near a loose puck, it covers.';
  return { keyboard: `Press ${button} ${does}`, gamepad: `Press ${button} ${does}`, touch: `Press Glove / Cover ${does}` };
}
/** `k` names the key or button bound to an action, for a keyboard or a gamepad. */
const STEPS: { text: (k: (a: PadAction) => string, key: (a: KeyAction) => string) => Record<Device, string>; done: () => boolean }[] = [
  { text: (k) => manual() ? ({
    keyboard: 'Move the mouse. Left of center moves the glove, right moves the blocker.',
    touch: 'Drag on the view. Left of center moves the glove, right moves the blocker.',
    gamepad: 'Move the right stick. Left moves the glove, right moves the blocker.',
  }) : gloveText(k('cover')), done: () => manual() ? session.pointerMoved && Math.abs(session.pointerX) > 0.3 : held(KEY.COVER) },
  { text: (k, key) => ({
    keyboard: `${key('left')} / ${key('right')} to shuffle side to side. Hold ${k('tpush')} for a faster T-push.`,
    touch: 'Push the round stick left or right to shuffle. Hold T-push as well to go faster.',
    gamepad: `Push the left stick left or right to shuffle. Hold ${k('tpush')} for a faster T-push.`,
  }), done: () => held(KEY.LEFT | KEY.RIGHT) },
  { text: (_, key) => ({
    keyboard: `${key('out')} / ${key('in')} to move out of the crease and back in.`,
    touch: 'Push the round stick up to come out of the crease, down to go back in.',
    gamepad: 'Push the left stick up to come out of the crease, down to go back in.',
  }), done: () => held(KEY.OUT | KEY.IN) },
  { text: (k) => {
    const pad = `Hold ${k('butterfly')} to drop into the butterfly. Release to recover.`;
    return { keyboard: pad, gamepad: pad, touch: 'Hold Butterfly to drop into the butterfly. Let go to recover.' };
  }, done: () => held(KEY.BUTTERFLY) },
  { text: (k) => {
    const pad = `Hold ${k('postL')} or ${k('postR')} to seal the left or right post. ${k('stand')} switches standing and crouch. Hold ${k('lookDown')} to look down at your pads.`;
    return { keyboard: pad, gamepad: pad, touch: 'Hold Post L or Post R to seal a post. Stand switches standing and crouch. Hold Look down to see your pads.' };
  }, done: () => held(KEY.POST_L | KEY.POST_R) },
  { text: (k) => {
    const does = 'to poke the puck away when it is close. It opens your legs for a moment.';
    return { keyboard: `Press ${k('poke')} ${does}`, gamepad: `Press ${k('poke')} ${does}`, touch: `Press Poke ${does}` };
  }, done: () => held(KEY.POKE) },
  { text: (k) => ({
    keyboard: `${k('replay')} replays a shot, ${k('next')} starts the next one, Esc pauses. Get set: here comes a shot.`,
    touch: 'After a shot, Replay shows it again and Next starts another. Get set: here comes a shot.',
    gamepad: `${k('replay')} replays a shot, ${k('next')} starts the next one, Start pauses. Get set: here comes a shot.`,
  }), done: () => false },
];

export function Tutorial() {
  const step = useStore((s) => s.tutorialStep);
  const set = useStore((s) => s.set);
  const { keys, pad } = useStore((s) => s.settings.a11y);
  const used = useStore((s) => s.device);
  const touch = useTouchActive();
  const device: Device = used === 'gamepad' ? used : touch ? 'touch' : 'keyboard';
  const [elapsed, setElapsed] = useState(0);
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (step === null) return;
    from = inputs().length;
    let last = performance.now(), t = 0, doneAt = -1;
    const id = setInterval(() => {
      const now = performance.now(), dt = now - last;
      last = now;
      if (session.paused) return; // the pause menu stops the step too
      t += dt;
      setElapsed(t);
      if (doneAt < 0 && STEPS[step].done()) { doneAt = t; setDone(true); }
      if (doneAt >= 0 ? t - doneAt <= DONE_MS : t <= (step === STEPS.length - 1 ? LAST_MS : STEP_MS)) return;
      if (step + 1 < STEPS.length) set({ tutorialStep: step + 1 });
      else {
        set({ tutorialStep: null });
        nextShot();
      }
    }, 100);
    return () => { clearInterval(id); setElapsed(0); setDone(false); };
  }, [step, set]);
  if (step === null) return null;
  const skip = () => {
    set({ tutorialStep: null });
    nextShot();
  };
  const names = (labels: string[]) => [...new Set(labels)].join(' or ');
  const key = (a: KeyAction) => names(keys[a].map(keyLabel)) || 'an unset key';
  const padOrKey = (a: PadAction) => (device === 'gamepad' ? names(pad[a].map(padLabel)) || 'an unset button' : key(a));
  return (
    <div className={css.tutorial} data-testid="tutorial">
      <span className={css.label}>Controls {step + 1} / {STEPS.length}</span>
      <span role="status" className={css.tutorialDone}>{done ? '✓ Got it' : ''}</span>
      <p>{STEPS[step].text(padOrKey, key)[device]}</p>
      <div className={css.progress}><div style={done ? { width: '100%', background: 'var(--save)' } : { width: `${Math.min(100, (elapsed / (step === STEPS.length - 1 ? LAST_MS : STEP_MS)) * 100)}%` }} /></div>
      <div className={css.btns}>
        <button type="button" className={css.secondary} onClick={skip}>Skip to a shot</button>
      </div>
    </div>
  );
}
