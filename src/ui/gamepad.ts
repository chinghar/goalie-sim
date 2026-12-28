// Gamepad (standard mapping), polled once per animation frame. Sticks and held buttons feed the
// same input as the keyboard and mouse, so shots played with a pad record and replay the same way.

import { KEY } from '../sim/input';
import { nextShot, replay, togglePause } from './actions';
import { type PadAction } from './bindings';
import { goBack, moveFocus, pressFocused } from './menuNav';
import { session } from './session';
import { useStore } from './store';

const STICK_DEAD = 0.18; // stick deflection ignored
const MOVE_ON = 0.45; // left stick deflection that counts as a move key
const AIM_SCALE = 0.85; // right stick full deflection = this far toward the screen edge

/** Standard-mapping button indices. */
export const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9, L3: 10, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 } as const;

/** Set by the Controls panel while it waits for a button; called with each newly pressed button. */
export const padCapture: { fn: ((button: number) => void) | null } = { fn: null };

let prev: boolean[] = [];
let skipBtn = -1; // the button that skipped the count does nothing else until it is let go
let stickX = 0, stickY = 0; // the left stick's last menu direction: one push moves one step

function poll(): void {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  let pad: Gamepad | null = null;
  for (const p of pads) if (p && p.connected) { pad = p; break; }
  if (!pad) { session.padKeys = 0; prev = []; return; }
  const b = pad.buttons.map((x) => x.pressed || x.value > 0.5);
  if (skipBtn >= 0) { if (b[skipBtn]) b[skipBtn] = false; else skipBtn = -1; }
  const ax = pad.axes;
  const lx = ax[0] ?? 0, ly = ax[1] ?? 0, rx = ax[2] ?? 0, ry = ax[3] ?? 0;
  const st = useStore.getState();
  const used = b.some(Boolean) || Math.abs(lx) > STICK_DEAD || Math.abs(ly) > STICK_DEAD || Math.abs(rx) > STICK_DEAD || Math.abs(ry) > STICK_DEAD;
  if (used && st.device !== 'gamepad') st.set({ device: 'gamepad' });
  const pressed = (i: number) => b[i] === true && prev[i] !== true;
  const map = st.settings.a11y.pad;
  const anyPressed = (a: PadAction) => map[a].some(pressed);
  const held = (a: PadAction) => map[a].some((i) => b[i]);

  if (st.rebinding) {
    session.padKeys = 0;
    if (padCapture.fn) for (let i = 0; i < b.length; i++) if (pressed(i)) { padCapture.fn(i); break; }
    prev = b;
    return;
  }
  if (st.screen === 'play') {
    const press = session.startIn > 0 ? b.findIndex((_, i) => i !== PAD.START && pressed(i)) : -1;
    if (pressed(PAD.START)) togglePause();
    else if (press >= 0 && session.skipStart()) { skipBtn = press; b[press] = false; }
    else if (!st.panel) {
      if (anyPressed('next')) nextShot();
      else if (anyPressed('replay')) replay();
      else if (anyPressed('stand')) session.stand = !session.stand;
    }
  }
  const sx = lx < -MOVE_ON ? -1 : lx > MOVE_ON ? 1 : 0, sy = ly < -MOVE_ON ? -1 : ly > MOVE_ON ? 1 : 0;
  if (st.screen !== 'play' || st.panel || st.tutorialCard) {
    // Menus: the D-pad or left stick moves, A presses, B goes back.
    const dx = pressed(PAD.LEFT) ? -1 : pressed(PAD.RIGHT) ? 1 : sx !== stickX ? sx : 0;
    const dy = pressed(PAD.UP) ? -1 : pressed(PAD.DOWN) ? 1 : sy !== stickY ? sy : 0;
    if (dy) moveFocus(0, dy); else if (dx) moveFocus(dx, 0);
    if (pressed(PAD.A)) pressFocused();
    else if (pressed(PAD.B)) goBack();
  }
  stickX = sx;
  stickY = sy;
  let k = 0;
  if (lx < -MOVE_ON) k |= KEY.LEFT; else if (lx > MOVE_ON) k |= KEY.RIGHT;
  if (ly < -MOVE_ON) k |= KEY.OUT; else if (ly > MOVE_ON) k |= KEY.IN;
  if (held('tpush')) k |= KEY.TPUSH;
  if (held('butterfly')) k |= KEY.BUTTERFLY;
  if (held('postL')) k |= KEY.POST_L;
  if (held('postR')) k |= KEY.POST_R;
  if (held('lookDown')) k |= KEY.LOOK_DOWN;
  if (held('cover')) k |= KEY.COVER;
  if (held('poke')) k |= KEY.POKE;
  session.padKeys = st.screen === 'play' ? k : 0;
  // Right stick aims like the mouse (absolute: centered stick = hands at rest).
  if (st.device === 'gamepad') {
    const mag = Math.hypot(rx, ry);
    session.pointerX = mag > STICK_DEAD ? rx * AIM_SCALE : 0;
    session.pointerY = mag > STICK_DEAD ? -ry * AIM_SCALE : 0;
    session.pointerMoved = mag > STICK_DEAD;
  }
  prev = b;
}

/** Start polling gamepads. Returns a cleanup function. */
export function attachGamepad(): () => void {
  let id = 0;
  const loop = () => { poll(); id = requestAnimationFrame(loop); };
  id = requestAnimationFrame(loop);
  return () => cancelAnimationFrame(id);
}
