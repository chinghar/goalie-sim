/**
 * Centralized visual readability & tactile feedback tuning.
 * All feedback effects stay under 400 ms and scale cleanly with prefers-reduced-motion.
 */
export const PUCK_VISUAL = {
  /** Subtle visual-only distance scale: 1.0x near the crease, up to 1.22x at the blue line. */
  distScaleStartFt: 12,
  distScaleEndFt: 68,
  distScaleMaxAdd: 0.22,
  /** Contact shadow projected on the ice directly beneath the puck. */
  shadowBaseRadius: 0.34,
  shadowHeightExpand: 0.42, // extra radius multiplier per foot of puck elevation
  shadowBaseOpacity: 0.58,
  shadowHeightFade: 0.10,   // opacity drop per foot of elevation
  shadowMinOpacity: 0.14,
  /** Short motion trail behind fast-moving pucks. */
  trailPoints: 14,
  trailMinSpeedFtS: 24,     // only draw trail on hard passes and shots
  trailFullSpeedFtS: 95,
  trailMaxWidthFt: 0.16,
  trailMaxOpacity: 0.48,
  trailColor: '#1e5aa8',
} as const;

export const FEEDBACK = {
  /** Brief visual-only hit-stop on pad/glove save impact (ms). Never alters sim physics or next-shot timing. */
  hitStopMs: 36,
  /** Camera punch / shake amplitudes (ft) and durations (ms). All < 400 ms. */
  shake: {
    saveAmpFt: 0.055,
    saveMs: 140,
    goalAmpFt: 0.105,
    goalMs: 220,
    postAmpFt: 0.08,
    postMs: 130,
  },
  /** Particle burst counts, speeds, and lifetimes (ms). */
  particles: {
    saveCount: 16,
    saveMs: 280,
    saveSpeedFtS: 11,
    saveColor: '#e6f4ff',
    postCount: 14,
    postMs: 220,
    postSpeedFtS: 15,
    postColor: '#ffd166',
  },
  /** Goal net mesh ripple wave (ms) & amplitude (ft). */
  netRipple: {
    durationMs: 360,
    amplitudeFt: 0.48,
    frequency: 24,
  },
  /** Goal light lamp & arena crowd flash (ms). */
  goalLight: {
    durationMs: 380,
    intensity: 2.2,
  },
  crowdFlash: {
    durationMs: 320,
    boost: 0.42,
    cheerMs: 1850,
  },
  /** Screen-edge HUD flash duration (ms). */
  hudFlashMs: 280,
} as const;

/** Live prefers-reduced-motion check (zero allocations). */
export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
