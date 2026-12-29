import { Fragment, useEffect, useState } from 'react';
import { ACTION_LABEL, DEFAULT_PAD, defaultA11y, keyLabel, padLabel, rebindKey, rebindPad, type KeyAction, type PadAction } from './bindings';
import css from './app.module.css';
import { padCapture } from './gamepad';
import { session } from './session';
import { useStore } from './store';

const GROUPS: readonly [string, readonly KeyAction[]][] = [
  ['Moving', ['left', 'right', 'out', 'in', 'tpush', 'stand', 'lookDown']],
  ['Saves', ['butterfly', 'postL', 'postR', 'cover', 'poke']],
  ['Shots and replays', ['next', 'replay', 'cam1', 'cam2', 'cam3', 'cam4']],
];
const PAD_ACTIONS = Object.keys(DEFAULT_PAD) as PadAction[];
type Target = { kind: 'key'; action: KeyAction } | { kind: 'pad'; action: PadAction };

const RESERVED_MSG = 'Esc, Tab and Start are fixed. Pick another key.';

export function ControlsPanel() {
  const a11y = useStore((s) => s.settings.a11y);
  const setA11y = useStore((s) => s.setA11y);
  const set = useStore((s) => s.set);
  const [target, setTarget] = useState<Target | null>(null);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    if (!target) return;
    const done = () => { setTarget(null); setMsg(''); set({ rebinding: false }); };
    const apply = (code: string | number) => {
      const cur = useStore.getState().settings.a11y;
      const r = target.kind === 'key' ? rebindKey(cur.keys, target.action as KeyAction, String(code)) : rebindPad(cur.pad, target.action as PadAction, Number(code));
      if (r === 'reserved') { setMsg(RESERVED_MSG); return; }
      setA11y('keys' in r ? { keys: r.keys } : { pad: r.pad });
      done();
    };
    const kd = (e: KeyboardEvent) => { e.preventDefault(); e.stopPropagation(); if (!e.repeat) apply(e.code); };
    const ku = (e: KeyboardEvent) => { e.preventDefault(); e.stopPropagation(); };
    window.addEventListener('keydown', kd, true);
    window.addEventListener('keyup', ku, true);
    padCapture.fn = target.kind === 'pad' ? apply : null;
    return () => {
      window.removeEventListener('keydown', kd, true);
      window.removeEventListener('keyup', ku, true);
      padCapture.fn = null;
    };
  }, [target, setA11y, set]);

  useEffect(() => () => set({ rebinding: false }), [set]);

  const start = (t: Target) => {
    session.keys = 0;
    session.padKeys = 0;
    set({ rebinding: true });
    setMsg('');
    setTarget(t);
  };
  const back = () => { set({ rebinding: false, panel: 'settings' }); };
  const reset = () => { const d = defaultA11y(false); setA11y({ keys: d.keys, pad: d.pad }); set({ rebinding: false }); setTarget(null); setMsg(''); };
  const on = (k: Target['kind'], a: string) => target?.kind === k && target.action === a;
  /** One action: its name, then its key or button drawn as a key cap. */
  const row = (kind: Target['kind'], a: KeyAction, texts: string[]) => (
    <button key={a} type="button" className={css.keyRow} data-on={on(kind, a) || undefined} onClick={() => start({ kind, action: a } as Target)}>
      <span>{ACTION_LABEL[a]}<i>: </i></span>
      {on(kind, a)
        ? <span className={css.keyWait}>{kind === 'key' ? 'Press a key…' : 'Press a button…'}</span>
        : texts.length ? <span>{[...new Set(texts)].map((t, i) => <Fragment key={t}>{i > 0 && ' / '}<kbd>{t}</kbd></Fragment>)}</span>
          : <span className={css.warn}>{kind === 'key' ? 'No key' : 'No button'}</span>}
    </button>
  );

  return (
    <div className={css.sheet} data-testid="controls">
      <h2>Controls</h2>
      <p className={css.note}>Click an action, then press the key or button to use. Setting a key already in use takes it from the other action.</p>
      <div data-testid="controls-keys">
        {GROUPS.map(([title, actions]) => (
          <section key={title}>
            <h3>{title}</h3>
            {actions.map((a) => row('key', a, a11y.keys[a].map(keyLabel)))}
          </section>
        ))}
      </div>
      <h3>Gamepad</h3>
      <div data-testid="controls-pad">{PAD_ACTIONS.map((a) => row('pad', a, a11y.pad[a].map(padLabel)))}</div>
      {msg && <p className={css.warn} role="alert" data-testid="controls-msg">{msg}</p>}
      <button type="button" className={css.secondary} onClick={reset}>Reset to defaults</button>
      <div className={css.sheetBack}><button type="button" className={css.secondary} data-back onClick={back}>Back</button></div>
    </div>
  );
}
