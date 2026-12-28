import { LOOK } from '../look';

// Shared by every crowd and stand: who wears which colours, and how the light falls on the bowl.

const C = LOOK.crowd;

export interface CrowdKits {
  homeBase: string;
  homeTrim: string;
  awayBase: string;
  awayTrim: string;
}

export type TeamColorsInput = {
  your: { base: string; trim: string; accent: string; isWhite?: boolean };
  opp: { base: string; trim: string; accent: string; isWhite?: boolean };
} | null;

/**
 * Resolve crowd jersey colors so the home crowd ALWAYS wears the home team's non-white jersey
 * and the ~10% away fans wear the away team's jersey, matching the active NHL matchup.
 */
export function resolveCrowdKits(teamColors: TeamColorsInput): CrowdKits {
  if (!teamColors) {
    return {
      homeBase: C.home,
      homeTrim: '#38bdf8',
      awayBase: LOOK.figure.attack,
      awayTrim: '#e5a93b',
    };
  }
  const home = teamColors.your.isWhite ? teamColors.opp : teamColors.your;
  const away = teamColors.your.isWhite ? teamColors.your : teamColors.opp;
  return {
    homeBase: home.isWhite ? home.trim : home.base,
    homeTrim: home.accent,
    awayBase: away.isWhite ? away.trim : away.base,
    awayTrim: away.accent,
  };
}

/** Arena light falls off up the bowl, so the play stays the brightest thing in view. Shared by people, seats and stands. `k`: arena level. */
export const bowlGlsl = (k: number) => `
  float bowlLight(float y) { return ${k.toFixed(2)} * mix(${C.lightLow.toFixed(2)}, ${C.lightHigh.toFixed(2)}, smoothstep(2.0, 27.0, y)); }
`;
