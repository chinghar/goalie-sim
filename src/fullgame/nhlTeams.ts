// All 32 NHL franchises with authentic colors, division info, and team strength ratings.
// Pure data module (no browser APIs, lazy-loaded with Full Game mode).

export type NhlDivision = 'Atlantic' | 'Metropolitan' | 'Central' | 'Pacific';

export interface NhlTeam {
  abbr: string;
  city: string;
  name: string;
  division: NhlDivision;
  /** Primary dark home jersey hex color. */
  primary: string;
  /** Secondary trim / stripe hex color. */
  secondary: string;
  /** Opponent offensive threat multiplier (0.88..1.12) when facing this team. */
  offense: number;
  /** Simulated goal-scoring multiplier (0.88..1.12) when playing goalie for this team. */
  scoring: number;
}

/** A team's strength multiplier (0.88..1.12) as the rating players see (75..99). Display only. */
export const teamRating = (multiplier: number): number => Math.round(multiplier * 100) - 13;

export const NHL_TEAMS: readonly NhlTeam[] = [
  // Atlantic
  { abbr: 'BOS', city: 'Boston', name: 'Bruins', division: 'Atlantic', primary: '#181818', secondary: '#fcb514', offense: 1.02, scoring: 1.01 },
  { abbr: 'BUF', city: 'Buffalo', name: 'Sabres', division: 'Atlantic', primary: '#002654', secondary: '#fcb514', offense: 0.96, scoring: 0.96 },
  { abbr: 'DET', city: 'Detroit', name: 'Red Wings', division: 'Atlantic', primary: '#ce1126', secondary: '#ffffff', offense: 0.99, scoring: 0.99 },
  { abbr: 'FLA', city: 'Florida', name: 'Panthers', division: 'Atlantic', primary: '#b91c2e', secondary: '#041e42', offense: 1.10, scoring: 1.09 },
  { abbr: 'MTL', city: 'Montreal', name: 'Canadiens', division: 'Atlantic', primary: '#af1e2d', secondary: '#192168', offense: 0.95, scoring: 0.94 },
  { abbr: 'OTT', city: 'Ottawa', name: 'Senators', division: 'Atlantic', primary: '#c52032', secondary: '#c2912c', offense: 0.98, scoring: 0.97 },
  { abbr: 'TBL', city: 'Tampa Bay', name: 'Lightning', division: 'Atlantic', primary: '#002868', secondary: '#ffffff', offense: 1.07, scoring: 1.06 },
  { abbr: 'TOR', city: 'Toronto', name: 'Maple Leafs', division: 'Atlantic', primary: '#003e7e', secondary: '#ffffff', offense: 1.09, scoring: 1.08 },
  // Metropolitan
  { abbr: 'CAR', city: 'Carolina', name: 'Hurricanes', division: 'Metropolitan', primary: '#cc0000', secondary: '#1a1a1a', offense: 1.08, scoring: 1.06 },
  { abbr: 'CBJ', city: 'Columbus', name: 'Blue Jackets', division: 'Metropolitan', primary: '#002654', secondary: '#ce1126', offense: 0.93, scoring: 0.92 },
  { abbr: 'NJD', city: 'New Jersey', name: 'Devils', division: 'Metropolitan', primary: '#ce1126', secondary: '#111111', offense: 1.04, scoring: 1.03 },
  { abbr: 'NYI', city: 'New York', name: 'Islanders', division: 'Metropolitan', primary: '#00539b', secondary: '#f47d30', offense: 0.96, scoring: 0.96 },
  { abbr: 'NYR', city: 'New York', name: 'Rangers', division: 'Metropolitan', primary: '#0038a8', secondary: '#ce1126', offense: 1.06, scoring: 1.05 },
  { abbr: 'PHI', city: 'Philadelphia', name: 'Flyers', division: 'Metropolitan', primary: '#f74902', secondary: '#111111', offense: 0.96, scoring: 0.95 },
  { abbr: 'PIT', city: 'Pittsburgh', name: 'Penguins', division: 'Metropolitan', primary: '#141414', secondary: '#fcb514', offense: 1.00, scoring: 0.99 },
  { abbr: 'WSH', city: 'Washington', name: 'Capitals', division: 'Metropolitan', primary: '#c8102e', secondary: '#041e42', offense: 1.04, scoring: 1.03 },
  // Central
  { abbr: 'CHI', city: 'Chicago', name: 'Blackhawks', division: 'Central', primary: '#cf0a2c', secondary: '#111111', offense: 0.90, scoring: 0.89 },
  { abbr: 'COL', city: 'Colorado', name: 'Avalanche', division: 'Central', primary: '#6f263d', secondary: '#236192', offense: 1.12, scoring: 1.10 },
  { abbr: 'DAL', city: 'Dallas', name: 'Stars', division: 'Central', primary: '#006847', secondary: '#8f8f8c', offense: 1.09, scoring: 1.08 },
  { abbr: 'MIN', city: 'Minnesota', name: 'Wild', division: 'Central', primary: '#154734', secondary: '#a6192e', offense: 1.01, scoring: 1.01 },
  { abbr: 'NSH', city: 'Nashville', name: 'Predators', division: 'Central', primary: '#d49a18', secondary: '#041e42', offense: 0.98, scoring: 0.98 },
  { abbr: 'STL', city: 'St. Louis', name: 'Blues', division: 'Central', primary: '#002f87', secondary: '#fcb514', offense: 0.98, scoring: 0.97 },
  { abbr: 'UTA', city: 'Utah', name: 'Hockey Club', division: 'Central', primary: '#4e8ec9', secondary: '#111111', offense: 0.97, scoring: 0.96 },
  { abbr: 'WPG', city: 'Winnipeg', name: 'Jets', division: 'Central', primary: '#041e42', secondary: '#004c97', offense: 1.06, scoring: 1.05 },
  // Pacific
  { abbr: 'ANA', city: 'Anaheim', name: 'Ducks', division: 'Pacific', primary: '#f47a38', secondary: '#181818', offense: 0.92, scoring: 0.91 },
  { abbr: 'CGY', city: 'Calgary', name: 'Flames', division: 'Pacific', primary: '#d2001c', secondary: '#f1be48', offense: 0.97, scoring: 0.96 },
  { abbr: 'EDM', city: 'Edmonton', name: 'Oilers', division: 'Pacific', primary: '#041e42', secondary: '#ff4c00', offense: 1.12, scoring: 1.11 },
  { abbr: 'LAK', city: 'Los Angeles', name: 'Kings', division: 'Pacific', primary: '#222222', secondary: '#a2aaad', offense: 1.02, scoring: 1.01 },
  { abbr: 'SEA', city: 'Seattle', name: 'Kraken', division: 'Pacific', primary: '#001628', secondary: '#68a2b9', offense: 0.96, scoring: 0.95 },
  { abbr: 'SJS', city: 'San Jose', name: 'Sharks', division: 'Pacific', primary: '#006d75', secondary: '#ea7200', offense: 0.89, scoring: 0.88 },
  { abbr: 'VAN', city: 'Vancouver', name: 'Canucks', division: 'Pacific', primary: '#00205b', secondary: '#00843d', offense: 1.04, scoring: 1.03 },
  { abbr: 'VGK', city: 'Vegas', name: 'Golden Knights', division: 'Pacific', primary: '#333f42', secondary: '#b4975a', offense: 1.06, scoring: 1.05 },
];

export const DEFAULT_HOME_TEAM = 'EDM';
export const DEFAULT_AWAY_TEAM = 'FLA';

const BY_ABBR = new Map<string, NhlTeam>(NHL_TEAMS.map((t) => [t.abbr, t]));

export function getNhlTeam(abbr: string | undefined | null): NhlTeam | null {
  if (!abbr) return null;
  return BY_ABBR.get(abbr.toUpperCase()) ?? null;
}

export interface TeamJerseyKit {
  base: string;
  trim: string;
  accent: string;
  isWhite: boolean;
}

export const ROAD_WHITE = '#eef2f6';

/**
 * Resolve on-ice jersey kits using authentic NHL Home (Dark) vs Away (Road White) rules.
 * `yourTeamAbbr` is the team you play goalie for (your goalie + your teammates);
 * `oppTeamAbbr` is the opposing team (attacking shooters/skaters + far goalie).
 * Setting `youAreHome = false` puts your team in Road White with its authentic primary/secondary
 * stripes while the opponent wears its Primary Dark home jersey — zero color clashes across all 32x31 matchups.
 */
export function resolveMatchupJerseys(
  yourTeamAbbr: string,
  oppTeamAbbr: string,
  youAreHome = true,
): {
  your: TeamJerseyKit;
  opp: TeamJerseyKit;
} {
  const yourTeam = getNhlTeam(yourTeamAbbr) ?? BY_ABBR.get(DEFAULT_HOME_TEAM)!;
  const oppTeam = getNhlTeam(oppTeamAbbr) ?? BY_ABBR.get(DEFAULT_AWAY_TEAM)!;

  const darkKit = (t: NhlTeam): TeamJerseyKit => ({
    base: t.primary,
    trim: t.secondary,
    accent: t.secondary === '#ffffff' ? '#dce4ee' : t.secondary,
    isWhite: false,
  });
  const whiteKit = (t: NhlTeam): TeamJerseyKit => ({
    base: ROAD_WHITE,
    trim: t.primary,
    accent: t.secondary === '#ffffff' ? t.primary : t.secondary,
    isWhite: true,
  });

  return youAreHome
    ? { your: darkKit(yourTeam), opp: whiteKit(oppTeam) }
    : { your: whiteKit(yourTeam), opp: darkKit(oppTeam) };
}
