import { getNhlTeam } from '../fullgame/nhlTeams';

const SIZE = { sm: 22, md: 34, lg: 72 };

/** A generic crest in the team's two colors: the team's own logo is never shown. */
export function TeamBadge({ abbr, size = 'sm' }: { abbr: string; size?: keyof typeof SIZE }) {
  const team = getNhlTeam(abbr);
  const primary = team?.primary ?? '#1e3a6e', secondary = team?.secondary ?? '#e2e8f0';
  return (
    <svg width={SIZE[size]} height={SIZE[size]} viewBox="0 0 36 36" role="img" aria-label={team ? `${team.city} ${team.name}` : undefined} aria-hidden={!team} style={{ flexShrink: 0 }}>
      <path d="M4 3 H32 V19 C32 27 25.5 32 18 35 C10.5 32 4 27 4 19 Z" fill={primary} stroke="rgba(255, 255, 255, 0.85)" strokeWidth={2} strokeLinejoin="round" />
      <path d="M5 23.5 L31 8.5 V15.5 L7.5 29 Q5.5 26.5 5 23.5 Z" fill={secondary} />
    </svg>
  );
}

/** Mini hockey jersey silhouette preview showing exact base + stripe trim colors. */
export function JerseyIcon({ base, trim, accent }: { base: string; trim: string; accent: string }) {
  return (
    <svg width="96" height="90" viewBox="0 0 32 30" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path
        d="M11 3 L21 3 L29 9 L26 15 L23 13 L23 27 L9 27 L9 13 L6 15 L3 9 Z"
        fill={base}
        stroke="rgba(148,163,184,0.55)"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <path d="M11 3 L21 3 L26 7 L23 9 L9 9 L6 7 Z" fill={trim} />
      <rect x="9.5" y="21.5" width="13" height="2.4" fill={trim} />
      <rect x="9.5" y="24.2" width="13" height="1.4" fill={accent} />
      <path d="M4.6 10.6 L7.5 12.6 L6.6 14 L3.7 12 Z" fill={trim} />
      <path d="M27.4 10.6 L24.5 12.6 L25.4 14 L28.3 12 Z" fill={trim} />
    </svg>
  );
}
