import css from './app.module.css';
import { LOOK } from '../render/look';
import { useStore } from './store';

const HINT = { keyboard: 'Space or click to start now', touch: 'Tap to start now', gamepad: 'Any button to start now' } as const;

/** "Get ready" and the 3-2-1 count shown while play is held after leaving a menu (session.startIn). */
export function StartCount() {
  const n = useStore((s) => s.starting);
  const device = useStore((s) => s.device);
  const covered = useStore((s) => s.panel !== null || !!s.challenge?.card || !!s.embed?.error);
  const show = !!n && !covered; // once the view has settled
  return (
    <>
      <div className={css.srOnly} role="status">{show ? `Get ready. Play starts in ${LOOK.start.countS} seconds.` : ''}</div>
      {show && (
        <div className={css.start} data-testid="start-count" aria-hidden="true">
          <div className={css.startTitle}>Get ready</div>
          <div className={css.startNum}>{n}</div>
          <div className={css.startHint}>{HINT[device]}</div>
        </div>
      )}
    </>
  );
}
