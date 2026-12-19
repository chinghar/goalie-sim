import { useEffect, useState } from 'react';
import { KEY } from '../sim/input';
import { nextShot } from './actions';
import css from './app.module.css';
import { session } from './session';
import { keyLabel, type KeyAction } from './bindings';
import { useStore } from './store';

const STEP_MS = 9000; // 6 steps: under 60 s even if no step is completed
const STEPS: { text: (k: (a: KeyAction) => string) => string; done: () => boolean }[] = [
  { text: () => 'Move the mouse. Left of center moves the glove, right moves the blocker.', done: () => session.pointerMoved && Math.abs(session.pointerX) > 0.3 },
  { text: (k) => `${k('left')} / ${k('right')} to shuffle side to side. Hold ${k('tpush')} for a faster T-push.`, done: () => (session.keys & (KEY.LEFT | KEY.RIGHT)) !== 0 },
  { text: (k) => `${k('out')} / ${k('in')} to move out of the crease and back in.`, done: () => (session.keys & (KEY.OUT | KEY.IN)) !== 0 },
  { text: (k) => `Hold ${k('butterfly')} to drop into the butterfly. Release to recover.`, done: () => (session.keys & KEY.BUTTERFLY) !== 0 },
  { text: (k) => `Hold ${k('postL')} or ${k('postR')} to seal the left or right post. ${k('stand')} switches standing and crouch. Hold ${k('lookDown')} to look down at your pads.`, done: () => (session.keys & (KEY.POST_L | KEY.POST_R)) !== 0 },
  { text: (k) => `${k('replay')} replays a shot, ${k('next')} starts the next one, Esc pauses. Get set: here comes a shot.`, done: () => false },
];

export function Tutorial() {
  const step = useStore((s) => s.tutorialStep);
  const set = useStore((s) => s.set);
  const keys = useStore((s) => s.settings.a11y.keys);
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
  return (
    <div className={css.tutorial} data-testid="tutorial">
      <span className={css.label}>Controls {step + 1} / {STEPS.length}</span>
      <p>{STEPS[step].text((a) => (keys[a].length ? [...new Set(keys[a].map(keyLabel))].join(' or ') : 'an unset key'))}</p>
      <div className={css.progress}><div style={{ width: `${Math.min(100, (elapsed / STEP_MS) * 100)}%` }} /></div>
      <div className={css.btns}>
        <button type="button" className={css.secondary} onClick={skip}>Skip to a shot</button>
      </div>
    </div>
  );
}
