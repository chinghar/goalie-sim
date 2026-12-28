// Accessibility settings and rebindable controls. No browser APIs.
export type KeyAction = 'left' | 'right' | 'out' | 'in' | 'tpush' | 'butterfly' | 'postL' | 'postR' | 'lookDown' | 'stand' | 'cover' | 'poke' | 'replay' | 'next' | 'cam1' | 'cam2' | 'cam3' | 'cam4';
export type PadAction = 'butterfly' | 'tpush' | 'postL' | 'postR' | 'lookDown' | 'stand' | 'cover' | 'replay' | 'next' | 'poke';
/** KeyboardEvent.code values. */
export type KeyBindings = Record<KeyAction, string[]>;
/** Standard-mapping gamepad button indices. */
export type PadBindings = Record<PadAction, number[]>;
export type ColorMode = 'standard' | 'redGreen' | 'blueYellow';

export interface A11y {
  fovDeg: number;
  steadyCamera: boolean;
  vignette: boolean;
  colorMode: ColorMode;
  captions: boolean;
  keys: KeyBindings;
  pad: PadBindings;
}

export const DEFAULT_KEYS: KeyBindings = {
  left: ['KeyA'], right: ['KeyD'], out: ['KeyW'], in: ['KeyS'], tpush: ['ShiftLeft', 'ShiftRight'], butterfly: ['Space'],
  postL: ['KeyQ'], postR: ['KeyE'], lookDown: ['KeyF'], stand: ['KeyC'], cover: ['KeyG'], poke: ['KeyX'], replay: ['KeyR'], next: ['KeyN'],
  cam1: ['Digit1'], cam2: ['Digit2'], cam3: ['Digit3'], cam4: ['Digit4'],
};
export const DEFAULT_PAD: PadBindings = {
  butterfly: [7, 0], tpush: [6], postL: [4], postR: [5], lookDown: [10, 13], stand: [3], cover: [12], replay: [2], next: [1],
  poke: [11], // last, so a saved layout that already uses R3 keeps it
};
export const RESERVED_KEYS = ['Escape', 'Tab'];
export const RESERVED_PAD = [9];

const KEY_ACTIONS = Object.keys(DEFAULT_KEYS) as KeyAction[];
const PAD_ACTIONS = Object.keys(DEFAULT_PAD) as PadAction[];

export const ACTION_LABEL: Record<KeyAction, string> = {
  left: 'Shuffle left', right: 'Shuffle right', out: 'Come out', in: 'Go back', tpush: 'T-push', butterfly: 'Butterfly',
  postL: 'Left post seal', postR: 'Right post seal', lookDown: 'Look down', stand: 'Stand up', cover: 'Glove / Cover', poke: 'Poke check', replay: 'Replay', next: 'Next shot',
  cam1: 'Replay camera 1', cam2: 'Replay camera 2', cam3: 'Replay camera 3', cam4: 'Replay camera 4',
};

const copyKeys = (k: KeyBindings): KeyBindings => Object.fromEntries(KEY_ACTIONS.map((a) => [a, [...k[a]]])) as KeyBindings;
const copyPad = (p: PadBindings): PadBindings => Object.fromEntries(PAD_ACTIONS.map((a) => [a, [...p[a]]])) as PadBindings;

export function defaultA11y(reduceMotion: boolean): A11y {
  return { fovDeg: 75, steadyCamera: reduceMotion, vignette: reduceMotion, colorMode: 'redGreen', captions: false, keys: copyKeys(DEFAULT_KEYS), pad: copyPad(DEFAULT_PAD) };
}

function rebind<A extends string, V>(map: Record<A, V[]>, action: A, value: V): { map: Record<A, V[]>; freed: A | null } {
  const out = {} as Record<A, V[]>;
  let freed: A | null = null;
  for (const a of Object.keys(map) as A[]) {
    if (a === action) { out[a] = [value]; continue; }
    out[a] = map[a].filter((v) => v !== value);
    if (freed === null && out[a].length === 0 && map[a].length > 0) freed = a;
  }
  return { map: out, freed };
}

export function rebindKey(keys: KeyBindings, action: KeyAction, code: string): { keys: KeyBindings; freed: KeyAction | null } | 'reserved' {
  if (RESERVED_KEYS.includes(code)) return 'reserved';
  const r = rebind(keys, action, code);
  return { keys: r.map, freed: r.freed };
}

export function rebindPad(pad: PadBindings, action: PadAction, button: number): { pad: PadBindings; freed: PadAction | null } | 'reserved' {
  if (RESERVED_PAD.includes(button)) return 'reserved';
  const r = rebind(pad, action, button);
  return { pad: r.map, freed: r.freed };
}

export const keyAction = (keys: KeyBindings, code: string): KeyAction | null => KEY_ACTIONS.find((a) => keys[a].includes(code)) ?? null;
export const unboundKeys = (keys: KeyBindings): KeyAction[] => KEY_ACTIONS.filter((a) => keys[a].length === 0);
export const unboundPad = (pad: PadBindings): PadAction[] => PAD_ACTIONS.filter((a) => pad[a].length === 0);

/** " (R)" for the first key bound to the action; empty when it is unbound. */
export const keyHint = (k: KeyBindings, a: KeyAction): string => (k[a].length ? ` (${keyLabel(k[a][0])})` : '');

export function keyLabel(code: string): string {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (code === 'ShiftLeft' || code === 'ShiftRight') return 'Shift';
  if (code.startsWith('Arrow')) return code.slice(5);
  if (code.startsWith('Numpad')) return `Num ${code.slice(6)}`;
  return code;
}

const PAD_NAMES = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start', 'L3', 'R3', 'D-pad up', 'D-pad down', 'D-pad left', 'D-pad right'];
export const padLabel = (button: number): string => PAD_NAMES[button] ?? `Button ${button}`;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function sanitizeA11y(saved: unknown, reduceMotion: boolean): A11y {
  const d = defaultA11y(reduceMotion);
  if (!isObj(saved)) return d;
  const out = d;
  if (typeof saved.fovDeg === 'number' && Number.isFinite(saved.fovDeg) && saved.fovDeg >= 60 && saved.fovDeg <= 100) out.fovDeg = saved.fovDeg;
  if (typeof saved.steadyCamera === 'boolean') out.steadyCamera = saved.steadyCamera;
  if (typeof saved.vignette === 'boolean') out.vignette = saved.vignette;
  if (typeof saved.captions === 'boolean') out.captions = saved.captions;
  if (saved.colorMode === 'standard' || saved.colorMode === 'redGreen' || saved.colorMode === 'blueYellow') out.colorMode = saved.colorMode;
  if (isObj(saved.keys)) {
    for (const a of KEY_ACTIONS) {
      const v = saved.keys[a];
      if (Array.isArray(v) && v.every((c) => typeof c === 'string' && !RESERVED_KEYS.includes(c))) out.keys[a] = v;
    }
  }
  if (isObj(saved.pad)) {
    for (const a of PAD_ACTIONS) {
      const v = saved.pad[a];
      if (Array.isArray(v) && v.every((b) => Number.isInteger(b) && b >= 0 && b <= 31 && !RESERVED_PAD.includes(b))) out.pad[a] = v;
    }
  }
  // One key, one action: a code stays with the first action holding it, saved or default.
  const usedK = new Set<string>();
  for (const a of KEY_ACTIONS) out.keys[a] = out.keys[a].filter((c) => !usedK.has(c) && usedK.add(c));
  const usedP = new Set<number>();
  for (const a of PAD_ACTIONS) out.pad[a] = out.pad[a].filter((c) => !usedP.has(c) && usedP.add(c));
  return out;
}
