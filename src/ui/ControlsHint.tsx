import css from './app.module.css';
import { toggleControls } from './actions';
import { keyAction, keyLabel, padLabel, type KeyAction, type PadAction } from './bindings';
import { useStore } from './store';

/** What each control does, in the order the list shows them. */
const DOES: readonly [string, readonly KeyAction[]][] = [
  ['Side to side', ['left', 'right']], ['Out / back', ['out', 'in']], ['Butterfly', ['butterfly']], ['Glove / Cover', ['cover']],
  ['T-push (+ a side)', ['tpush']], ['Seal a post', ['postL', 'postR']], ['Stand / crouch', ['stand']], ['Replay', ['replay']], ['Next shot', ['next']],
];

/** The list of controls that stays on screen while you play, with your own keys or buttons. */
export function ControlsHint() {
  const { keys, pad } = useStore((s) => s.settings.a11y);
  const onPad = useStore((s) => s.device === 'gamepad');
  const manual = useStore((s) => s.settings.handControl === 'manual');
  // Keys in pairs: A D, then their arrows.
  const caps = (acts: readonly KeyAction[]) => onPad
    ? acts[0] === 'left' || acts[0] === 'out' ? ['Left stick'] : acts.flatMap((a) => pad[a as PadAction].slice(0, 1).map(padLabel))
    : [0, 1].flatMap((i) => acts.flatMap((a) => (keys[a][i] ? [keyLabel(keys[a][i]!)] : []))).filter((k, i, all) => all.indexOf(k) === i);
  return (
    <dl className={css.controlsHint} data-testid="controls-hint">
      {DOES.map(([label, acts]) => {
        const list = caps(acts);
        return list.length > 0 && <div key={label}><dt>{list.map((k) => <kbd key={k}>{k}</kbd>)}</dt><dd>{label}</dd></div>;
      })}
      {manual && <div><dt><kbd>{onPad ? 'Right stick' : 'Mouse'}</kbd></dt><dd>Glove and blocker</dd></div>}
    </dl>
  );
}

/** Shows or hides the list. A click keeps no focus: Space is butterfly, not another press. */
export function ControlsButton({ className }: { className: string }) {
  const shown = useStore((s) => s.settings.showControls);
  const h = useStore((s) => keyAction(s.settings.a11y.keys, 'KeyH') === null);
  return <button type="button" className={className} data-testid="controls-button" aria-pressed={shown} onMouseDown={(e) => e.preventDefault()} onClick={toggleControls}>{shown ? 'Hide' : 'Show'} controls{h && ' (H)'}</button>;
}
