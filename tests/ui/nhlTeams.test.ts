import { describe, expect, it } from 'vitest';
import { getNhlTeam, NHL_TEAMS, resolveMatchupJerseys } from '../../src/fullgame/nhlTeams';
import { planGame } from '../../src/fullgame/plan';
import { continueLabel } from '../../src/ui/gameSave';

describe('NHL 32-team Full Game matchup system', () => {
  it('defines all 32 NHL teams with unique abbreviations, valid hex colors, and 8 per division', () => {
    expect(NHL_TEAMS.length).toBe(32);
    const abbrs = new Set(NHL_TEAMS.map((t) => t.abbr));
    expect(abbrs.size).toBe(32);

    const divs = { Atlantic: 0, Metropolitan: 0, Central: 0, Pacific: 0 };
    for (const t of NHL_TEAMS) {
      divs[t.division]++;
      expect(t.abbr).toMatch(/^[A-Z]{3}$/);
      expect(t.primary).toMatch(/^#[0-9a-f]{6}$/i);
      expect(t.secondary).toMatch(/^#[0-9a-f]{6}$/i);
      expect(t.offense).toBeGreaterThanOrEqual(0.85);
      expect(t.offense).toBeLessThanOrEqual(1.15);
      expect(t.scoring).toBeGreaterThanOrEqual(0.85);
      expect(t.scoring).toBeLessThanOrEqual(1.15);
      expect(getNhlTeam(t.abbr)).toBe(t);
    }
    expect(divs).toEqual({ Atlantic: 8, Metropolitan: 8, Central: 8, Pacific: 8 });
  });

  it('resolves jersey contrast automatically when two teams share similar primary colors', () => {
    // Distinct colors (EDM navy vs FLA red) -> both keep primary
    const distinct = resolveMatchupJerseys('EDM', 'FLA');
    expect(distinct.awayIsWhite).toBe(false);
    expect(distinct.homeJersey).toBe(getNhlTeam('EDM')!.primary);
    expect(distinct.awayJersey).toBe(getNhlTeam('FLA')!.primary);

    // Clashing colors (BOS black vs PIT black, EDM navy vs WPG navy) -> away wears road white
    const clash1 = resolveMatchupJerseys('BOS', 'PIT');
    expect(clash1.awayIsWhite).toBe(true);
    expect(clash1.awayJersey).toBe('#e4eaf1');

    const clash2 = resolveMatchupJerseys('EDM', 'WPG');
    expect(clash2.awayIsWhite).toBe(true);
    expect(clash2.awayJersey).toBe('#e4eaf1');
  });

  it('plans deterministic Full Games with NHL matchup metadata and rating scaling', () => {
    const a = planGame(12345, 'pro', 'medium', { home: 'EDM', away: 'COL' });
    const b = planGame(12345, 'pro', 'medium', { home: 'EDM', away: 'COL' });
    expect(a).toEqual(b);
    expect(a.homeTeam).toBe('EDM');
    expect(a.awayTeam).toBe('COL');

    // Stronger offense opponent (COL 1.12) generates more shots across seeds than weaker offense (SJS 0.89)
    let colShots = 0, sjsShots = 0;
    for (let s = 1; s <= 20; s++) {
      colShots += planGame(s * 97, 'pro', 'medium', { home: 'EDM', away: 'COL' }).shots.length;
      sjsShots += planGame(s * 97, 'pro', 'medium', { home: 'EDM', away: 'SJS' }).shots.length;
    }
    expect(colShots).toBeGreaterThan(sjsShots);
  });

  it('formats continue labels with and without NHL team abbreviations', () => {
    expect(continueLabel({ home: 2, away: 1, period: 2 }, 'EDM', 'FLA')).toBe('Continue EDM–FLA (2–1, 2nd)');
    expect(continueLabel({ home: 3, away: 3, period: 'SO' })).toBe('Continue game (3–3, SO)');
  });
});
