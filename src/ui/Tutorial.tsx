import { useEffect, useMemo, useRef, useState } from 'react';
import { KEY } from '../sim/input';
import { endTutorial, toMenu, tutorialGo, tutorialWait } from './actions';
import css from './app.module.css';
import { keyHint } from './bindings';
import { session } from './session';
import { useStore } from './store';
import { useTouchActive } from './TouchControls';
import { CONTROL_STEPS, controlSteps, practiceResult, practiceShots, TUTORIAL_STEPS, type Device, type Did, type Practice, type Step } from './tutorialSteps';

const HINT_MS = 8000; // how long a move may take before a clearer hint shows
const DONE_MS = 1500; // how long "Got it" shows

const inputs = () => session.lastReplay?.inputs ?? [];

/** Teaches every control, one a step. Only the player moves it on: by doing the step, or with its buttons. */
export function Tutorial() {
  const step = useStore((s) => s.tutorialStep);
  const { keys, pad } = useStore((s) => s.settings.a11y);
  const manual = useStore((s) => s.settings.handControl === 'manual');
  const heightFt = useStore((s) => s.settings.heightFt);
  const catches = useStore((s) => s.settings.catches);
  const used = useStore((s) => s.device);
  const covered = useStore((s) => s.panel !== null);
  const touch = useTouchActive();
  const device: Device = used === 'gamepad' ? used : touch ? 'touch' : 'keyboard';
  const steps = useMemo(() => controlSteps(device, keys, pad, manual, catches), [device, keys, pad, manual, catches]);
  const shots = useMemo(() => practiceShots(device, keys, pad, manual, heightFt, catches), [device, keys, pad, manual, heightFt, catches]);
  const [say, setSay] = useState('');
  if (step === null) return null;
  const end = step >= TUTORIAL_STEPS;
  return (
    <>
      <div className={css.srOnly} role="status">{covered ? '' : say}</div>
      {end ? <Learned steps={steps} hidden={covered} /> : (
        <section className={touch ? css.tutorialTouch : css.tutorial} data-testid="tutorial" aria-label="Controls tutorial" hidden={covered}>
          <div className={css.tutCount}>Step {step + 1} of {TUTORIAL_STEPS}</div>
          {step < CONTROL_STEPS
            ? <Move key={step} step={steps[step]!} say={setSay} />
            : <Shot key={step} shot={shots[step - CONTROL_STEPS]!} say={setSay} />}
          <div className={css.tutNav}>
            <button type="button" className={css.secondary} disabled={step === 0} onClick={() => tutorialGo(-1)}>Back</button>
            <button type="button" className={css.secondary} onClick={() => tutorialGo(1)}>Skip this step</button>
            <button type="button" className={css.secondary} onClick={endTutorial}>Skip tutorial</button>
          </div>
          <div className={css.progress}><div style={{ width: `${((step + 1) / TUTORIAL_STEPS) * 100}%` }} /></div>
        </section>
      )}
    </>
  );
}

/** One control: waits until every part of it has been done, however long that takes. */
function Move({ step, say }: { step: Step; say: (s: string) => void }) {
  const [done, setDone] = useState(0); // parts done, as bits
  const [slow, setSlow] = useState(false);
  const all = done === (1 << step.parts.length) - 1;
  const live = useRef(step);
  useEffect(() => { live.current = step; }, [step]);
  useEffect(() => {
    tutorialWait();
    session.stand = false;
    let seen = 0, from = inputs().length, t = 0, doneAt = -1, last = performance.now(), wasPaused = false;
    const did: Did = { keys: 0, aimX: 0, press: null, paused: false, first: false };
    const look = () => {
      live.current.parts.forEach((p, i) => { did.first = (seen & 1) !== 0; if (p.saw(did)) seen |= 1 << i; });
      setDone(seen);
    };
    session.onTutorKey = (what) => { did.press = what; look(); did.press = null; };
    const id = setInterval(() => {
      const now = performance.now(), dt = now - last;
      last = now;
      if (session.paused) { wasPaused = true; return; } // the pause menu stops the step too
      did.paused = wasPaused;
      did.aimX = session.pointerMoved ? session.pointerX : 0;
      // The input log catches a tap too short to be held at the next look.
      const log = inputs();
      for (; from < log.length; from++) { did.keys = log[from]!.keys; look(); }
      did.keys = session.keys | session.padKeys | session.touchKeys | (session.stand ? KEY.STAND : 0);
      look();
      t += dt;
      if (t > HINT_MS) setSlow(true);
      if (doneAt < 0 && seen === (1 << live.current.parts.length) - 1) doneAt = t;
      if (doneAt >= 0 && t - doneAt >= DONE_MS) tutorialGo(1);
    }, 100);
    return () => { clearInterval(id); session.onTutorKey = null; };
  }, []);
  const lit = step.touch.join();
  useEffect(() => {
    useStore.getState().set({ taught: lit && !all ? lit.split(',') : [] });
    return () => useStore.getState().set({ taught: [] });
  }, [lit, all]);
  const hint = slow && !all;
  const words = all ? 'Got it.' : hint ? step.hint : `${step.title}. ${step.text} ${step.when}`;
  useEffect(() => say(words), [say, words]);
  return (
    <div className={css.tutBody}>
      <h2>{step.title}</h2>
      <div className={css.tutKeys} aria-hidden="true">
        {step.parts.map((p, i) => (
          <span key={i} className={done & (1 << i) ? css.tutPartDone : css.tutPart}>
            {p.show.map((k, j) => <span key={j}>{j > 0 && ' + '}<kbd>{k}</kbd></span>)}{done & (1 << i) ? ' ✓' : ''}
          </span>
        ))}
        {all && <span className={css.tutorialDone}>✓ Got it</span>}
      </div>
      <p>{step.text}</p>
      {hint ? <p className={css.tutHint}>{step.hint}</p> : <p className={css.tutWhen}>{step.when}</p>}
    </div>
  );
}

/** One slow shot: starts when the player says so, says what happened, and lets them try again or carry on. */
function Shot({ shot, say }: { shot: Practice; say: (s: string) => void }) {
  const [state, setState] = useState<'ask' | 'live' | 'done'>('ask');
  const result = useStore((s) => s.result);
  const covered = useStore((s) => s.panel !== null);
  const keys = useStore((s) => (s.device === 'keyboard' ? s.settings.a11y.keys : null));
  const main = useRef<HTMLButtonElement>(null);
  const start = () => { session.stand = false; session.startShot(shot.scenario, shot.seed); setState('live'); };
  if (state === 'live' && result) setState('done');
  const next = state === 'ask' ? start : () => tutorialGo(1);
  useEffect(() => {
    session.onTutorKey = (what) => { if (what === 'next' && state !== 'live') next(); };
    return () => { session.onTutorKey = null; };
  });
  const asking = state !== 'live';
  const lit = shot.touch.join();
  useEffect(() => {
    useStore.getState().set({ tutorialCard: asking ? 'ask' : null, taught: state === 'done' || !lit ? [] : lit.split(',') });
    return () => useStore.getState().set({ tutorialCard: null, taught: [] });
  }, [asking, state, lit]);
  useEffect(() => { if (asking && !covered) main.current?.focus(); }, [asking, covered]);
  const words = state === 'done' && result ? practiceResult(result, shot) : shot.text;
  useEffect(() => say(state === 'done' ? words : `${shot.title}. ${words}`), [say, state, words, shot.title]);
  const hint = keys ? keyHint(keys, 'next') : '';
  return (
    <div className={css.tutBody}>
      <h2>{shot.title}</h2>
      <p data-testid="practice-text">{words}</p>
      {asking && (
        <div className={css.btns}>
          <button ref={main} type="button" className={css.primary} data-primary onClick={next}>{state === 'ask' ? 'Start' : 'Carry on'}{hint}</button>
          {state === 'done' && <button type="button" className={css.secondary} onClick={start}>Try again</button>}
        </div>
      )}
    </div>
  );
}

/** The last card: every control, with the player's own keys and buttons. */
function Learned({ steps, hidden }: { steps: Step[]; hidden: boolean }) {
  const main = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    useStore.getState().set({ tutorialCard: 'end' });
    main.current?.focus();
    return () => useStore.getState().set({ tutorialCard: null });
  }, []);
  return (
    <div className={css.tutEnd} data-testid="tutorial-end" role="dialog" aria-label="Your controls" hidden={hidden}>
      <h2>Your controls</h2>
      <dl className={css.tutList}>
        {steps.map((s) => (
          <div key={s.title}>
            <dt>{s.title}</dt>
            <dd>{[...new Set(s.parts.filter((p) => !p.show[0]!.endsWith(' again')).map((p) => p.show.join(' + ')))].join(' / ')}</dd>
          </div>
        ))}
      </dl>
      <div className={css.tutEndBtns}>
        <button ref={main} type="button" className={css.primary} data-primary onClick={endTutorial}>Face a shot</button>
        <button type="button" className={css.secondary} onClick={toMenu}>Main menu</button>
      </div>
    </div>
  );
}
