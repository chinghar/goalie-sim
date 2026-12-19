import { GEAR_CLASSIC, type GearSetting } from '../render/look';

// Original preset gear designs for the Gear panel (palette keys only; no team colour schemes). Classic is the default.
export const GEAR_PRESETS = {
  classic: GEAR_CLASSIC,
  midnight: { main: 'black', trim: 'silver', accent: 'teal', mask: 'black', jersey: 'black', padStyle: 'stripes' },
  sunrise: { main: 'white', trim: 'gold', accent: 'orange', mask: 'white', jersey: 'orange', padStyle: 'stripes' },
  forest: { main: 'green', trim: 'white', accent: 'gold', mask: 'green', jersey: 'green', padStyle: 'plain' },
} as const satisfies Record<string, GearSetting>;
export type GearPresetId = keyof typeof GEAR_PRESETS;
