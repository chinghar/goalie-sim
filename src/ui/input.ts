import { KEY } from '../sim/input';
import { keyAction, type KeyAction } from './bindings';
import { nextShot, openEditor, replay, togglePause } from './actions';
import { session } from './session';
import { useStore, type CameraMode } from './store';

const BIT: Partial<Record<KeyAction, number>> = {
  left: KEY.LEFT, right: KEY.RIGHT, out: KEY.OUT, in: KEY.IN, tpush: KEY.TPUSH, butterfly: KEY.BUTTERFLY,
  postL: KEY.POST_L, postR: KEY.POST_R, lookDown: KEY.LOOK_DOWN, cover: KEY.COVER, poke: KEY.POKE,
};
const CAM: Partial<Record<KeyAction, CameraMode>> = { cam1: 'goalie', cam2: 'shooter', cam3: 'overhead', cam4: 'puck' };

/** Trackpad aim: the central `reach` share of the screen (0.3..1) maps to the glove's full range. */
export function scalePointer(p: number, reach: number): number {
  const r = Math.max(0.3, Math.min(1, reach));
  return Math.max(-1, Math.min(1, p / r));
}

/** The reach to scale a pointer by: Trackpad aim applies to mouse-type pointers only (trackpads report as mouse). */
export function aimReach(pointerType: string, s: { trackpadAim: boolean; trackpadReach: number }): number {
  return pointerType === 'mouse' && s.trackpadAim ? s.trackpadReach : 1;
}

/** Keyboard and pointer listeners. Returns a cleanup function. */
export function attachInput(target: HTMLElement): () => void {
  const setDevice = (d: 'keyboard' | 'touch') => {
    if (useStore.getState().device !== d) useStore.getState().set({ device: d });
  };
  let skipKey = ''; // the key that skipped the count does nothing else until it is let go
  let tap: { x: number; y: number } | null = null;
  const onButton = (e: Event) => e.target instanceof Element && !!e.target.closest('button, a, select, input, dialog, [data-testid="touch-controls"]');
  const down = (e: KeyboardEvent) => {
    setDevice('keyboard');
    if (skipKey === e.code) { e.preventDefault(); return; }
    const st = useStore.getState();
    if (st.rebinding) return; // the Controls panel captures this key
    if (st.screen !== 'play') return;
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if ((e.code === 'Space' || e.code === 'Enter') && !e.repeat && !onButton(e) && session.skipStart()) { skipKey = e.code; e.preventDefault(); return; }
    // Tab: back to the scenario creator while facing a play.
    if (e.code === 'Tab' && session.sim?.scenario.play && !st.prompt && !st.embed) { e.preventDefault(); openEditor(); return; }
    // The tutorial's own buttons take a fresh press; a key still held from the shot does not press them.
    if (st.tutorialCard && (e.code === 'Space' || e.code === 'Enter') && !e.repeat && onButton(e)) return;
    const act = keyAction(st.settings.a11y.keys, e.code);
    const bit = act && BIT[act];
    if (bit) { session.keys |= bit; e.preventDefault(); return; }
    if (e.repeat) return;
    if (e.code === 'Escape') togglePause();
    else if (st.panel) return;
    else if (act === 'replay') replay();
    else if (act === 'next') nextShot();
    else if (act === 'stand') session.stand = !session.stand;
    else if (e.code === 'KeyV' && !st.replayActive) st.setSettings({ liveCamera: st.settings.liveCamera === 'crease' ? 'firstPerson' : 'crease' });
    else if (act && CAM[act] && st.replayActive) st.set({ camera: CAM[act] });
  };
  const up = (e: KeyboardEvent) => {
    if (skipKey === e.code) { skipKey = ''; return; }
    const act = keyAction(useStore.getState().settings.a11y.keys, e.code);
    const bit = act && BIT[act];
    if (bit) session.keys &= ~bit;
  };
  const blur = () => { session.keys = 0; skipKey = ''; };
  const hidden = () => { if (document.hidden) session.recount(); };
  const move = (e: PointerEvent) => {
    // Touch aims only while a finger drags on the view (the touch controls stop their own events).
    setDevice(e.pointerType === 'touch' ? 'touch' : 'keyboard');
    if (e.type === 'pointermove' && e.pointerType === 'touch' && !useStore.getState().dragged && useStore.getState().settings.handControl === 'manual') useStore.getState().set({ dragged: true });
    const r = target.getBoundingClientRect();
    session.pointerX = ((e.clientX - r.left) / r.width) * 2 - 1;
    session.pointerY = -(((e.clientY - r.top) / r.height) * 2 - 1);
    const reach = aimReach(e.pointerType, useStore.getState().settings);
    if (reach < 1) {
      session.pointerX = scalePointer(session.pointerX, reach);
      session.pointerY = scalePointer(session.pointerY, reach);
    }
    session.aspect = r.width / r.height;
    session.pointerMoved = true;
  };
  const pdown = (e: PointerEvent) => {
    move(e);
    // A finger may drag to aim during the count, so touch skips on a tap, not on contact.
    if (e.pointerType === 'touch') tap = onButton(e) ? null : { x: e.clientX, y: e.clientY };
    else if (useStore.getState().screen === 'play' && !onButton(e) && session.skipStart()) return;
    if (e.button === 2 && useStore.getState().screen === 'play' && !useStore.getState().panel) {
      session.keys |= KEY.POKE;
    }
  };
  const pup = (e: PointerEvent) => {
    if (e.pointerType === 'touch' && tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 12) session.skipStart();
    tap = null;
    if (e.button === 2) session.keys &= ~KEY.POKE;
  };
  const noCtx = (e: MouseEvent) => {
    if (useStore.getState().screen === 'play' && !useStore.getState().panel) e.preventDefault();
  };
  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  window.addEventListener('blur', blur);
  document.addEventListener('visibilitychange', hidden);
  target.addEventListener('pointermove', move);
  target.addEventListener('pointerdown', pdown);
  window.addEventListener('pointerup', pup);
  target.addEventListener('contextmenu', noCtx);
  return () => {
    target.removeEventListener('pointerdown', pdown);
    window.removeEventListener('pointerup', pup);
    target.removeEventListener('contextmenu', noCtx);
    window.removeEventListener('keydown', down);
    window.removeEventListener('keyup', up);
    window.removeEventListener('blur', blur);
    document.removeEventListener('visibilitychange', hidden);
    target.removeEventListener('pointermove', move);
  };
}
