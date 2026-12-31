import { describe, expect, it } from 'vitest';
import { resolveMatchupJerseys, ROAD_WHITE } from '../../src/fullgame/nhlTeams';
import { computeGoalCheer, computeSaveCheer, isHomeFan, resolveCrowdKits } from '../../src/render/broadcast/Crowd';
import { BENCH_LAYOUT } from '../../src/render/broadcast/TeamBenches';
import { clearFeedback, feedbackState, triggerFeedback } from '../../src/render/feedbackState';
import { RINK } from '../../src/sim/config';

describe('team-matched crowd jerseys, home-only cheering, and player benches', () => {
  it('assigns ~90% home fans and ~10% away fans across the arena bowl', () => {
    const N = 2000;
    let homeCount = 0;
    for (let i = 0; i < N; i++) {
      const sec = i % 18;
      const tier = i % 2;
      if (isHomeFan(i, sec, tier)) homeCount++;
    }
    const homeRatio = homeCount / N;
    expect(homeRatio).toBeGreaterThan(0.86);
    expect(homeRatio).toBeLessThan(0.94);
  });

  it('always resolves non-white primary jersey colors for both home (90%) and away (10%) fans', () => {
    const asHome = resolveMatchupJerseys('SJS', 'EDM', true);
    const kitsHome = resolveCrowdKits(asHome);
    expect(kitsHome.homeBase).not.toBe(ROAD_WHITE);
    expect(kitsHome.awayBase).not.toBe(ROAD_WHITE);
    expect(kitsHome.homeBase).toBe(asHome.your.base);
    expect(kitsHome.awayBase).toBe(asHome.opp.trim);

    const asAway = resolveMatchupJerseys('SJS', 'EDM', false);
    const kitsAway = resolveCrowdKits(asAway);
    expect(kitsAway.homeBase).not.toBe(ROAD_WHITE);
    expect(kitsAway.awayBase).not.toBe(ROAD_WHITE);
    expect(kitsAway.homeBase).toBe(asAway.opp.base);
    expect(kitsAway.awayBase).toBe(asAway.your.trim);

    const defKits = resolveCrowdKits(null);
    expect(defKits.homeBase).not.toBe(ROAD_WHITE);
    expect(defKits.awayBase).not.toBe(ROAD_WHITE);
  });

  it('tracks scoringTeam on feedbackState so only the scoring team crowd cheers', () => {
    triggerFeedback('goal', 89, 0, 1, 'away');
    expect(feedbackState.kind).toBe('goal');
    expect(feedbackState.scoringTeam).toBe('away');

    triggerFeedback('goal', -89, 0, 1, 'home');
    expect(feedbackState.kind).toBe('goal');
    expect(feedbackState.scoringTeam).toBe('home');

    clearFeedback();
    expect(feedbackState.kind).toBe('none');
    expect(feedbackState.scoringTeam).toBeNull();
    expect(feedbackState.savingTeam).toBeNull();
  });

  it('triggers brief restrained crowd celebration envelope on home-goalie saves', () => {
    triggerFeedback('save', 87, 0.5, 1.2, null, 'home');
    expect(feedbackState.kind).toBe('save');
    expect(feedbackState.savingTeam).toBe('home');
    expect(computeSaveCheer(-10)).toBe(0);
    expect(computeSaveCheer(200)).toBeGreaterThan(0.4);
    expect(computeSaveCheer(200)).toBeLessThan(0.55);
    expect(computeSaveCheer(900)).toBeGreaterThan(0);
    expect(computeSaveCheer(900)).toBeLessThan(computeSaveCheer(200));
    expect(computeSaveCheer(1400)).toBe(0);

    triggerFeedback('save', 87, 0.5, 1.2, null, 'away');
    expect(feedbackState.savingTeam).toBe('away');
    clearFeedback();
  });

  it('lets the crowd celebrate a goal and die down slowly until nobody is celebrating after 5 seconds', () => {
    expect(computeGoalCheer(500)).toBeGreaterThan(0.8);
    for (let ms = 1500; ms < 5000; ms += 100) expect(computeGoalCheer(ms + 100)).toBeLessThan(computeGoalCheer(ms));
    expect(computeGoalCheer(3000)).toBeGreaterThan(0.3); // slowly, not at once
    expect(computeGoalCheer(4800)).toBeLessThan(0.05);
    expect(computeGoalCheer(5000)).toBe(0);
    expect(computeGoalCheer(60_000)).toBe(0);
  });

  it('places both Home (+X) and Away (-X) team benches strictly outside the playing surface', () => {
    expect(Math.abs(BENCH_LAYOUT.zFront)).toBeGreaterThan(RINK.halfWidth);
    expect(Math.abs(BENCH_LAYOUT.zSeat)).toBeGreaterThan(RINK.halfWidth);
    expect(Math.abs(BENCH_LAYOUT.zBack)).toBeGreaterThan(RINK.halfWidth);
    expect(BENCH_LAYOUT.homeX.every((x) => x > 3)).toBe(true);
    expect(BENCH_LAYOUT.awayX.every((x) => x < -3)).toBe(true);
    expect(BENCH_LAYOUT.homeX.length).toBeGreaterThanOrEqual(6);
    expect(BENCH_LAYOUT.awayX.length).toBeGreaterThanOrEqual(6);
  });
});
