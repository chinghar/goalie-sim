/** Rendering tuning values (colors, counts). Simulation tuning stays in src/sim/config.ts. */
export const LOOK = {
  gear: {
    white: '#f3f5f8',
    grey: '#c9d3df',
    dark: '#2a2d33',
    accent: '#2f4d78', // one generic accent color
  },
  figure: {
    attack: '#8f2430', defend: '#e9edf2', pants: '#23262b', helmet: '#15171a',
    visor: '#c9d0d8', glove: '#1d2025', skate: '#d8dde3', steel: '#8a9099',
  },
  strideJumpFt: 3, // a bigger position change between frames is a seek or restart, not skating
  strideSwingRad: 0.5, // leg swing at the hip
  strideLengthFt: 6, // distance for one full leg cycle
} as const;
