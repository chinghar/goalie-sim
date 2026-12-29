// Goalie input for one tick. Keys are a bitmask; aim is the hand target in
// goalie-local integer units of 1/256 ft (lateral + = goalie's right, height above ice).

export const KEY = {
  LEFT: 1,
  RIGHT: 2,
  OUT: 4,
  IN: 8,
  TPUSH: 16,
  BUTTERFLY: 32,
  POST_L: 64,
  POST_R: 128,
  STAND: 256,
  LOOK_DOWN: 512, // no control sends LOOK_DOWN or POKE any more; saved Daily Shootout attempts replay with them
  COVER: 1024,
  POKE: 2048,
} as const;

export interface InputState {
  keys: number;
  aimLat: number;
  aimH: number;
}

export interface InputFrame extends InputState {
  tick: number;
}

export function sameInput(a: InputState, b: InputState): boolean {
  return a.keys === b.keys && a.aimLat === b.aimLat && a.aimH === b.aimH;
}
