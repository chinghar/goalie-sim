import { useEffect, useState } from 'react';
import { KEY } from '../sim/input';
import { nextShot } from './actions';
import css from './app.module.css';
import { session } from './session';
import { keyLabel, padLabel, type KeyAction, type PadAction } from './bindings';
import { useStore } from './store';
import { useTouchActive } from './TouchControls';

const STEP_MS = 9000; // 6 steps: under 60 s even if no step is completed
type Device = 'keyboard' | 'touch' | 'gamepad';
const held = (bits: number) => ((session.keys | session.padKeys | session.touchKeys) & bits) !== 0;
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
  useEffect(() => {
    if (step === null) return;
    const t0 = performance.now();
    let doneAt = 0;
    const id = setInterval(() => {
      const now = performance.now();
      setElapsed(now - t0);
      if (!doneAt && STEPS[step].done()) doneAt = now;
      const finished = (doneAt && now - doneAt > 700) || now - t0 > (step === STEPS.length - 1 ? 3500 : STEP_MS);
      if (!finished) return;
      if (step + 1 < STEPS.length) set({ tutorialStep: step + 1 });
      else {
        set({ tutorialStep: null });
        nextShot();
      }
    }, 100);
    return () => clearInterval(id);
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
      <p>{STEPS[step].text(padOrKey, key)[device]}</p>
      <div className={css.progress}><div style={{ width: `${Math.min(100, (elapsed / STEP_MS) * 100)}%` }} /></div>
      <div className={css.btns}>
        <button type="button" className={css.secondary} onClick={skip}>Skip to a shot</button>
      </div>
    </div>
  );
}
