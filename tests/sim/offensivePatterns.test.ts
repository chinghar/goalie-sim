import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../../src/sim/config';
import {
  computePatternWeights,
  DEFAULT_PATTERN_WEIGHTS,
  evaluatePatternTransition,
  OFFENSIVE_PATTERNS,
  pickOffensivePattern,
  type OffensivePatternId,
} from '../../src/sim/offensivePatterns';
import { compilePossession } from '../../src/sim/possession';
import { createRng } from '../../src/sim/rng';

describe('NHL offensive possession patterns & dynamic transitions', () => {
  it('baseline weights sum to 100 and sampling matches configured distribution', () => {
    const sum = OFFENSIVE_PATTERNS.reduce((s, k) => s + DEFAULT_PATTERN_WEIGHTS[k], 0);
    expect(sum).toBe(100);

    const rng = createRng(42001);
    const counts: Record<OffensivePatternId, number> = {
      boardCycle: 0, lowToHigh: 0, rushTransition: 0, halfWallSlot: 0,
      behindNet: 0, reboundBroken: 0, crossIceLateral: 0, extendedReset: 0,
    };
    const N = 4000;
    for (let i = 0; i < N; i++) counts[pickOffensivePattern(rng)]++;

    for (const k of OFFENSIVE_PATTERNS) {
      const expected = DEFAULT_PATTERN_WEIGHTS[k] / 100;
      const observed = counts[k] / N;
      expect(Math.abs(observed - expected)).toBeLessThan(0.025);
    }
  });

  it('adjusts weights by strategy/pressure/puck location and excludes impossible patterns', () => {
    const deep = computePatternWeights({ puckX: 78, strategy: 'pointHeavy', defPressure: 0.8 });
    expect(deep.rushTransition).toBe(0);
    expect(deep.lowToHigh).toBeGreaterThan(0.28);
    expect(OFFENSIVE_PATTERNS.reduce((s, k) => s + deep[k], 0)).toBeCloseTo(1, 6);

    const blue = computePatternWeights({ puckX: 40, strategy: 'protectLead' });
    expect(blue.behindNet).toBe(0);
    expect(blue.extendedReset).toBeGreaterThan(0.03);
    expect(OFFENSIVE_PATTERNS.reduce((s, k) => s + blue[k], 0)).toBeCloseTo(1, 6);
  });

  it('transitions organically between tactical states while respecting commitment window', () => {
    // Blocked inside commitment window
    expect(evaluatePatternTransition({
      current: 'boardCycle', carrierX: 89, carrierY: 6, carrierRole: 'LW',
      carrierCrowd: 1, slotCongestion: 1, lowCollapse: 2, weakSideOpen: false,
      elapsedS: 1.2, passCount: 1, t: 100, commitUntil: 150,
    })).toBeNull();

    // Board cycle -> behindNet when space opens below goal line
    const toBehind = evaluatePatternTransition({
      current: 'boardCycle', carrierX: 89, carrierY: 6, carrierRole: 'LW',
      carrierCrowd: 1, slotCongestion: 1, lowCollapse: 1, weakSideOpen: false,
      elapsedS: 1.5, passCount: 1, t: 200, commitUntil: 150,
    });
    expect(toBehind?.next).toBe('behindNet');

    // Rush -> halfWallSlot when forced wide
    const rushWide = evaluatePatternTransition({
      current: 'rushTransition', carrierX: 74, carrierY: 22, carrierRole: 'LW',
      carrierCrowd: 1, slotCongestion: 1, lowCollapse: 1, weakSideOpen: false,
      elapsedS: 1.6, passCount: 0, t: 200, commitUntil: 150,
    });
    expect(rushWide?.next).toBe('halfWallSlot');

    // Board cycle -> lowToHigh when low box collapses
    const toPoint = evaluatePatternTransition({
      current: 'boardCycle', carrierX: 78, carrierY: 22, carrierRole: 'LW',
      carrierCrowd: 1, slotCongestion: 1, lowCollapse: 2, weakSideOpen: false,
      elapsedS: 1.8, passCount: 1, t: 240, commitUntil: 150,
    });
    expect(toPoint?.next).toBe('lowToHigh');
  });

  it('produces organic transitions and decision telemetry across compiled 5v5 possessions', () => {
    let totalTransitions = 0;
    const seenInitial = new Set<OffensivePatternId>();
    for (let seed = 1; seed <= 24; seed++) {
      const pat = pickOffensivePattern(createRng(seed * 97));
      const scen = pat === 'boardCycle' || pat === 'extendedReset' ? 'sustainedPressure'
        : pat === 'lowToHigh' ? 'pointShot'
          : pat === 'behindNet' ? 'wraparound'
            : pat === 'crossIceLateral' ? 'crossCrease'
              : pat === 'reboundBroken' ? 'reboundScramble'
                : 'standardZone';
      const res = compilePossession(DEFAULT_CONFIG, scen, 'college', createRng(seed * 313), { initialPattern: pat });
      seenInitial.add(res.initialPattern);
      totalTransitions += res.patternTransitions;
      expect(res.lastDecision.length).toBeGreaterThan(0);
      expect(res.play.initialPattern).toBe(pat);
    }
    expect(seenInitial.size).toBeGreaterThanOrEqual(5);
    expect(totalTransitions).toBeGreaterThan(0);
  });
});
