import { prefersReducedMotion } from './feedbackConfig';
import { LOOK } from './look';

/** The home team has won: when the show began (ms, performance.now; 0: no show). Read every frame by the lights, the crowd and the confetti. */
export const homeWin = { t0: 0 };
export const startHomeWin = (): void => { homeWin.t0 = performance.now(); };
export const clearHomeWin = (): void => { homeWin.t0 = 0; };

/** Seconds since it began, or -1. */
export const homeWinAge = (): number => (homeWin.t0 > 0 ? (performance.now() - homeWin.t0) / 1000 : -1);

/** How much of the show there is at `age` seconds: up at once, and slowly back to a normal arena. */
export function showLevel(age: number): number {
  const { upS, showS, downS } = LOOK.homeWin;
  if (age < 0 || age >= showS) return 0;
  return Math.min(1, age / upS, (showS - age) / downS);
}
export const homeWinLevel = (): number => showLevel(homeWinAge());

/** The house lights during the show: 1 is normal. */
export const houseLights = (): number => 1 - LOOK.homeWin.dim * homeWinLevel() * (prefersReducedMotion() ? 0.5 : 1);
