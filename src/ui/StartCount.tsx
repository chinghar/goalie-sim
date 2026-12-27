import css from './app.module.css';
import { LOOK } from '../render/look';
import { keyLabel, padLabel } from './bindings';
import { useStore } from './store';

const HINT = { keyboard: 'Space or click to start now', touch: 'Tap to start now', gamepad: 'Any button to start now' } as const;

/** "Get ready" and the 3-2-1 count shown while play is held after leaving a menu (session.startIn). */
export function StartCount() {
  const n = useStore((s) => s.starting);
  const device = useStore((s) => s.device);
  const covered = useStore((s) => s.panel !== null || !!s.challenge?.card || !!s.embed?.error);
  const { keys, pad } = useStore((s) => s.settings.a11y);
  // Touch needs none: its buttons are labelled, and the hint about dragging is on screen.
  const moves = device === 'gamepad' ? `Left stick moves · Right stick aims${pad.butterfly.length ? ` · ${padLabel(pad.butterfly[0]!)} drops` : ''}`
    : device === 'keyboard' ? ['Mouse aims', keys.left.length && keys.right.length && `${keyLabel(keys.left[0]!)} / ${keyLabel(keys.right[0]!)} move`, keys.butterfly.length && `${keyLabel(keys.butterfly[0]!)} drops`].filter(Boolean).join(' · ')
    : null;
  const show = !!n && !covered; // once the view has settled
  return (
    <>
      <div className={css.srOnly} role="status">{show ? `Get ready. Play starts in ${LOOK.start.countS} seconds.` : ''}</div>
      {show && (
        <div className={css.start} data-testid="start-count" aria-hidden="true">
          <div className={css.startTitle}>Get ready</div>
          <div className={css.startNum}>{n}</div>
          {moves && <div className={css.startMoves}>{moves}</div>}
          <div className={css.startHint}>{HINT[device]}</div>
        </div>
      )}
    </>
  );
}
