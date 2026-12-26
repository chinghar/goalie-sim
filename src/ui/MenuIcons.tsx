// Menu icons, drawn for this game. Small ones sit beside labels; the mode ones are large silhouettes.
const SMALL = {
  settings: <><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></>,
  setup: <><path d="M3 19V6h18v13" /><circle cx="15" cy="11" r="2.5" /><path d="M15 6.5v2M15 13.5v2M10.5 11h2M17.5 11h2" /></>,
  lag: <><circle cx="12" cy="13.5" r="7" /><path d="M12 13.500V9.500M9.5 3h5M12 3v3.5" /></>,
  stats: <path d="M5 20v-6M12 20V4M19 20v-10M3 20h18" />,
  vr: <path d="M3 7h18v10h-5.500L13.5 14h-3L8.5 17H3z" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
};
const LARGE = {
  // Two sticks crossed over a puck.
  game: <><path d="M10 6l22 32h8M38 6L16 38H8" /><ellipse cx="24" cy="42" rx="5" ry="2" fill="currentColor" /></>,
  // Three on three.
  overtime: <><path d="M24 5v38" strokeDasharray="4 4" /><g fill="currentColor"><circle cx="11" cy="11" r="3.5" /><circle cx="15" cy="24" r="3.5" /><circle cx="11" cy="37" r="3.5" /></g><circle cx="37" cy="11" r="3.5" /><circle cx="33" cy="24" r="3.5" /><circle cx="37" cy="37" r="3.5" /></>,
  // The same shots, there and back.
  challenge: <path d="M6 17h32M30 9l8 8-8 8M42 33H10M18 25l-8 8 8 8" />,
  // Four defenders in a box, five attackers around it.
  penaltyKill: <><path d="M17 17h14v14H17z" /><g fill="currentColor"><circle cx="24" cy="6" r="3" /><circle cx="7" cy="19" r="3" /><circle cx="41" cy="19" r="3" /><circle cx="12" cy="40" r="3" /><circle cx="36" cy="40" r="3" /></g></>,
  // A net with nobody in it.
  emptyNet: <><path d="M6 40V12h36v28" strokeWidth="4" /><path d="M14 12v26M24 12v26M34 12v26M6 21h36M6 30h36" strokeWidth="1.3" /></>,
  // A lone skater's path to the net.
  shootout: <><path d="M24 43c-14-7 14-14 0-24" strokeDasharray="5 4" /><path d="M13 15V6h22v9" strokeWidth="4" /><circle cx="24" cy="43" r="2.5" fill="currentColor" /></>,
  // A game sheet.
  real: <><path d="M9 6h30v36H9zM9 15h30M24 15v27" /><path d="M14 22h5M14 29h5M14 36h5M29 22h5M29 29h5M29 36h5" strokeWidth="1.8" /></>,
  // A coach's board.
  creator: <><path d="M9 10l7 7M16 10l-7 7" /><circle cx="35" cy="35" r="4.5" /><path d="M20 17c13 0 4 16 9 17M12 25v14h10" strokeDasharray="4 3" /></>,
  // Movement keys.
  tutorial: <><path d="M18 8h12v12H18zM4 24h12v12H4zM18 24h12v12H18zM32 24h12v12H32z" /><path d="M24 17v-5M21.5 14l2.5-2.5 2.5 2.5" strokeWidth="1.8" /></>,
};
export type ModeIcon = keyof typeof LARGE;

export const Icon = ({ name }: { name: keyof typeof SMALL }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">{SMALL[name]}</svg>
);
export const BigIcon = ({ name }: { name: ModeIcon }) => (
  <svg width="48" height="48" viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2.6" aria-hidden="true">{LARGE[name]}</svg>
);
