import { useState } from 'react';
import { getNhlTeam } from '../fullgame/nhlTeams';

/** Official NHL SVG logo URL (dark-background variant) for any of the 32 franchises. */
export const nhlLogoUrl = (abbr: string): string =>
  `https://assets.nhle.com/logos/nhl/svg/${abbr.toUpperCase()}_dark.svg`;

/** Official NHL team logo with automatic inline SVG crest fallback if offline. */
export function TeamBadge({ abbr, size = 'sm' }: { abbr: string; size?: 'sm' | 'md' }) {
  const team = getNhlTeam(abbr);
  const label = team?.abbr ?? abbr.slice(0, 3).toUpperCase();
  const [failedAbbr, setFailedAbbr] = useState<string | null>(null);
  const px = size === 'md' ? 34 : 24;

  if (team && failedAbbr !== label) {
    return (
      <img
        src={nhlLogoUrl(label)}
        alt={`${team.city} ${team.name}`}
        width={px}
        height={px}
        decoding="async"
        onError={() => setFailedAbbr(label)}
        style={{
          display: 'inline-block',
          verticalAlign: 'middle',
          flexShrink: 0,
          objectFit: 'contain',
          filter: 'drop-shadow(0 1px 2px rgba(0, 0, 0, 0.55))',
        }}
      />
    );
  }

  const primary = team?.primary ?? '#1e3a6e';
  const secondary = team?.secondary ?? '#e2e8f0';
  return (
    <svg
      width={px}
      height={Math.round(px * 1.06)}
      viewBox="0 0 36 38"
      aria-hidden="true"
      style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0 }}
    >
      <path
        d="M4 4 L18 1.5 L32 4 L32 20 C32 28.5 25.5 33.8 18 36.5 C10.5 33.8 4 28.5 4 20 Z"
        fill={primary}
        stroke={secondary}
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <path
        d="M6.2 22 L29.8 10.5 L29.8 14.5 L6.2 26 Z"
        fill={secondary}
        opacity="0.28"
      />
      <text
        x="18"
        y="22.8"
        textAnchor="middle"
        fill="#ffffff"
        stroke="#0b1018"
        strokeWidth="0.9"
        paintOrder="stroke"
        fontSize="10.2"
        fontWeight="800"
        fontFamily="system-ui, -apple-system, sans-serif"
        letterSpacing="0.3"
      >
        {label}
      </text>
    </svg>
  );
}

/** Mini hockey jersey silhouette preview showing exact base + stripe trim colors. */
export function JerseyIcon({ base, trim, accent }: { base: string; trim: string; accent: string }) {
  return (
    <svg width="26" height="24" viewBox="0 0 32 30" aria-hidden="true" style={{ display: 'inline-block', verticalAlign: 'middle', flexShrink: 0 }}>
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
