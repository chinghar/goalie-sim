import { KEY } from '../sim/input';
import { nextShot, openEditor, replay, togglePause } from './actions';
import { session } from './session';
import { useStore, type CameraMode } from './store';

const KEYMAP: Record<string, number> = {
  KeyA: KEY.LEFT, KeyD: KEY.RIGHT, KeyW: KEY.OUT, KeyS: KEY.IN,
  ShiftLeft: KEY.TPUSH, ShiftRight: KEY.TPUSH, Space: KEY.BUTTERFLY, KeyQ: KEY.POST_L, KeyE: KEY.POST_R, KeyF: KEY.LOOK_DOWN,
};
const CAMS: Record<string, CameraMode> = { Digit1: 'goalie', Digit2: 'shooter', Digit3: 'overhead', Digit4: 'puck' };

/** Keyboard and pointer listeners. Returns a cleanup function. */
export function attachInput(target: HTMLElement): () => void {
  const setDevice = (d: 'keyboard' | 'touch') => {
    if (useStore.getState().device !== d) useStore.getState().set({ device: d });
  };
  const down = (e: KeyboardEvent) => {
    setDevice('keyboard');
    const st = useStore.getState();
    if (st.screen !== 'play') return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    // Tab: back to the scenario creator while facing a play.
    if (e.code === 'Tab' && session.sim?.scenario.play && !st.prompt) { e.preventDefault(); openEditor(); return; }
    const bit = KEYMAP[e.code];
    if (bit) { session.keys |= bit; e.preventDefault(); return; }
    if (e.repeat) return;
    if (e.code === 'Escape') togglePause();
    else if (st.panel) return;
    else if (e.code === 'KeyR') replay();
    else if (e.code === 'KeyN') nextShot();
    else if (e.code === 'KeyC') session.stand = !session.stand;
    else if (CAMS[e.code] && st.replayActive) st.set({ camera: CAMS[e.code] });
  };
  const up = (e: KeyboardEvent) => {
    const bit = KEYMAP[e.code];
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
