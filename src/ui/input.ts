import { KEY } from '../sim/input';
import { keyAction, type KeyAction } from './bindings';
import { nextShot, openEditor, replay, togglePause } from './actions';
import { session } from './session';
import { useStore, type CameraMode } from './store';

const BIT: Partial<Record<KeyAction, number>> = {
  left: KEY.LEFT, right: KEY.RIGHT, out: KEY.OUT, in: KEY.IN, tpush: KEY.TPUSH, butterfly: KEY.BUTTERFLY,
  postL: KEY.POST_L, postR: KEY.POST_R, lookDown: KEY.LOOK_DOWN,
};
const CAM: Partial<Record<KeyAction, CameraMode>> = { cam1: 'goalie', cam2: 'shooter', cam3: 'overhead', cam4: 'puck' };

/** Keyboard and pointer listeners. Returns a cleanup function. */
export function attachInput(target: HTMLElement): () => void {
  const setDevice = (d: 'keyboard' | 'touch') => {
    if (useStore.getState().device !== d) useStore.getState().set({ device: d });
  };
  const down = (e: KeyboardEvent) => {
    setDevice('keyboard');
    const st = useStore.getState();
    if (st.rebinding) return; // the Controls panel captures this key
    if (st.screen !== 'play') return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    // Tab: back to the scenario creator while facing a play.
    if (e.code === 'Tab' && session.sim?.scenario.play && !st.prompt) { e.preventDefault(); openEditor(); return; }
    const act = keyAction(st.settings.a11y.keys, e.code);
    const bit = act && BIT[act];
    if (bit) { session.keys |= bit; e.preventDefault(); return; }
    if (e.repeat) return;
    if (e.code === 'Escape') togglePause();
    else if (st.panel) return;
    else if (act === 'replay') replay();
    else if (act === 'next') nextShot();
    else if (act === 'stand') session.stand = !session.stand;
    else if (act && CAM[act] && st.replayActive) st.set({ camera: CAM[act] });
  };
  const up = (e: KeyboardEvent) => {
    const act = keyAction(useStore.getState().settings.a11y.keys, e.code);
    const bit = act && BIT[act];
    if (bit) session.keys &= ~bit;
  };
  const blur = () => { session.keys = 0; };
  const move = (e: PointerEvent) => {
    // Touch aims only while a finger drags on the view (the touch controls stop their own events).
    setDevice(e.pointerType === 'touch' ? 'touch' : 'keyboard');
    const r = target.getBoundingClientRect();
    session.pointerX = ((e.clientX - r.left) / r.width) * 2 - 1;
    session.pointerY = -(((e.clientY - r.top) / r.height) * 2 - 1);
    session.aspect = r.width / r.height;
    session.pointerMoved = true;
  };
  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  window.addEventListener('blur', blur);
  target.addEventListener('pointermove', move);
  target.addEventListener('pointerdown', move);
  return () => {
    target.removeEventListener('pointerdown', move);
    window.removeEventListener('keydown', down);
    window.removeEventListener('keyup', up);
    window.removeEventListener('blur', blur);
    target.removeEventListener('pointermove', move);
  };
}
