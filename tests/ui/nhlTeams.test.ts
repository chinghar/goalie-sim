import { describe, expect, it } from 'vitest';
import { getNhlTeam, NHL_TEAMS, resolveMatchupJerseys, teamRating } from '../../src/fullgame/nhlTeams';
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

  it('shows ratings from 0 to 99 that keep the order of the teams', () => {
    for (const key of ['offense', 'scoring'] as const) {
      const sorted = [...NHL_TEAMS].sort((a, b) => a[key] - b[key]).map((t) => teamRating(t[key]));
      for (const r of sorted) {
        expect(Number.isInteger(r)).toBe(true);
        expect(r).toBeGreaterThanOrEqual(0);
        expect(r).toBeLessThanOrEqual(99);
      }
      expect(sorted).toEqual([...sorted].sort((a, b) => a - b));
      expect(new Set(sorted).size).toBe(new Set(NHL_TEAMS.map((t) => t[key])).size); // no two strengths share a rating
    }
  });

  it('assigns exact NHL Home (Dark) vs Away (Road White) jerseys without ever swapping team colors', () => {
    // SJS (Away) as your team vs EDM (Home) as opponent:
    // Your goalie & teammates wear Road White with SJS Teal trim; EDM wears EDM Navy with EDM Orange trim!
    const sjsAway = resolveMatchupJerseys('SJS', 'EDM', false);
    expect(sjsAway.your.isWhite).toBe(true);
    expect(sjsAway.your.base).toBe('#eef2f6');
    expect(sjsAway.your.trim).toBe(getNhlTeam('SJS')!.primary); // SJS teal
    expect(sjsAway.opp.isWhite).toBe(false);
    expect(sjsAway.opp.base).toBe(getNhlTeam('EDM')!.primary); // EDM navy
    expect(sjsAway.opp.trim).toBe(getNhlTeam('EDM')!.secondary); // EDM orange

    // SJS (Home) as your team vs EDM (Away) as opponent:
    const sjsHome = resolveMatchupJerseys('SJS', 'EDM', true);
    expect(sjsHome.your.isWhite).toBe(false);
    expect(sjsHome.your.base).toBe(getNhlTeam('SJS')!.primary);
    expect(sjsHome.opp.isWhite).toBe(true);
    expect(sjsHome.opp.base).toBe('#eef2f6');
    expect(sjsHome.opp.trim).toBe(getNhlTeam('EDM')!.primary);

    // Every 32x31 NHL matchup always has exactly one Home Dark kit and one Road White kit (zero color clashes)
    for (const a of NHL_TEAMS) {
      for (const b of NHL_TEAMS) {
        if (a.abbr === b.abbr) continue;
        const k = resolveMatchupJerseys(a.abbr, b.abbr, true);
        expect(k.your.isWhite).toBe(false);
        expect(k.opp.isWhite).toBe(true);
        expect(k.your.base).toBe(a.primary);
        expect(k.opp.trim).toBe(b.primary);
      }
    }
  });

  it('plans deterministic Full Games with NHL matchup metadata and rating scaling', () => {
    const a = planGame(12345, 'pro', 'college', { home: 'EDM', away: 'COL' });
    const b = planGame(12345, 'pro', 'college', { home: 'EDM', away: 'COL' });
    expect(a).toEqual(b);
    expect(a.homeTeam).toBe('EDM');
    expect(a.awayTeam).toBe('COL');

    // Stronger offense opponent (COL 1.12) generates more shots across seeds than weaker offense (SJS 0.89)
    let colShots = 0, sjsShots = 0;
    for (let s = 1; s <= 20; s++) {
      colShots += planGame(s * 97, 'pro', 'college', { home: 'EDM', away: 'COL' }).shots.length;
      sjsShots += planGame(s * 97, 'pro', 'college', { home: 'EDM', away: 'SJS' }).shots.length;
    }
    expect(colShots).toBeGreaterThan(sjsShots);
  });

  it('formats continue labels with and without NHL team abbreviations', () => {
    expect(continueLabel({ home: 2, away: 1, period: 2 }, 'EDM', 'FLA')).toBe('Continue EDM–FLA (2–1, 2nd)');
    expect(continueLabel({ home: 3, away: 3, period: 'SO' })).toBe('Continue game (3–3, SO)');
  });
});
