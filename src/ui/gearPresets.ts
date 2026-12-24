import { GEAR_CLASSIC, type GearSetting } from '../render/look';

// Original preset gear designs for the Gear panel (palette keys only; no team colour schemes). Classic is the default.
export const GEAR_PRESETS = {
  classic: GEAR_CLASSIC,
  midnight: { main: 'black', trim: 'silver', accent: 'teal', mask: 'black', jersey: 'black', padStyle: 'stripes', maskStyle: 'stripes' },
  sunrise: { main: 'white', trim: 'gold', accent: 'orange', mask: 'white', jersey: 'orange', padStyle: 'stripes', maskStyle: 'flames' },
  forest: { main: 'green', trim: 'white', accent: 'gold', mask: 'green', jersey: 'green', padStyle: 'plain', maskStyle: 'solid' },
  vintage: { main: 'tan', trim: 'white', accent: 'maroon', mask: 'white', jersey: 'maroon', padStyle: 'vintage', maskStyle: 'vintage' },
  nordic: { main: 'white', trim: 'silver', accent: 'royal', mask: 'royal', jersey: 'navy', padStyle: 'chevron', maskStyle: 'bolts' },
  crimson: { main: 'white', trim: 'black', accent: 'red', mask: 'red', jersey: 'red', padStyle: 'split', maskStyle: 'flames' },
} as const satisfies Record<string, GearSetting>;
export type GearPresetId = keyof typeof GEAR_PRESETS;
