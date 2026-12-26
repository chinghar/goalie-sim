import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, RINK } from '../../src/sim/config';
import { classifyPostShotState, createLoosePuckState, stepLoosePuck } from '../../src/sim/loosePuck';
import { compilePossession } from '../../src/sim/possession';
import { makePuck, PUCK_REST_Z } from '../../src/sim/puck';
import { createPuckPrediction, findBestIntercept, updatePuckPrediction } from '../../src/sim/puckPredict';
import { createRng } from '../../src/sim/rng';

describe('post-shot trajectory prediction, state machine, and breakouts', () => {
  it('predicts rounded-corner end-board bounces and rim-arounds accurately', () => {
    const pred = createPuckPrediction();
    const pk = makePuck(84, 28);
    pk.z = PUCK_REST_Z;
    pk.onIce = true;
    // Wide shot angled tangentially into the right corner so it rims around behind the net
    pk.vx = 42;
    pk.vy = 18;
    pk.vz = 0;

    updatePuckPrediction(pred, pk, DEFAULT_CONFIG.physics, 0, true);
    expect(pred.boardHit).toBe(true);
    expect(pred.boardHitX).toBeGreaterThan(80);
    expect(pred.rimming).toBe(true);
    expect(pred.count).toBeGreaterThan(10);

    // A winger positioned ahead along the emergence wall should intercept ahead of the puck, not behind it
    const out = new Float64Array(3);
    findBestIntercept(pred, 93, 12, 0, 8, 16, out);
    expect(out[2]!).toBeLessThan(1.4);
    expect(out[0]!).toBeLessThanOrEqual(RINK.halfLength);
  });

  it('classifies distinct post-shot states from puck physics and board prediction', () => {
    const pred = createPuckPrediction();

    // 1. Crease rebound
    const pCrease = makePuck(83, 2); pCrease.vx = -6; pCrease.vy = 2; pCrease.onIce = true;
    updatePuckPrediction(pred, pCrease, DEFAULT_CONFIG.physics, 10, true);
    expect(classifyPostShotState(pCrease, pred, false, 'loose')).toBe('creaseRebound');

    // 2. Faceoff circle retrieval
    const pCircle = makePuck(72, 18); pCircle.vx = -2; pCircle.vy = 2; pCircle.onIce = true;
    updatePuckPrediction(pred, pCircle, DEFAULT_CONFIG.physics, 30, true);
    expect(classifyPostShotState(pCircle, pred, false, 'loose')).toBe('circleRetrieval');

    // 3. Behind the net
    const pBehind = makePuck(93, 6); pBehind.vx = 0; pBehind.vy = -4; pBehind.onIce = true;
    updatePuckPrediction(pred, pBehind, DEFAULT_CONFIG.physics, 50, true);
    expect(classifyPostShotState(pBehind, pred, false, 'loose')).toBe('behindNet');

    // 4. Blue line keep-in
    const pBlue = makePuck(35, 10); pBlue.vx = -20; pBlue.vy = 0; pBlue.onIce = true;
    updatePuckPrediction(pred, pBlue, DEFAULT_CONFIG.physics, 70, true);
    expect(classifyPostShotState(pBlue, pred, false, 'loose')).toBe('blueLineKeepIn');

    // 5. Blocked high-slot deflection
    const pHigh = makePuck(72, 3); pHigh.vx = -4; pHigh.vy = 1; pHigh.onIce = true;
    updatePuckPrediction(pred, pHigh, DEFAULT_CONFIG.physics, 90, true);
    expect(classifyPostShotState(pHigh, pred, true, 'loose')).toBe('highSlotDeflection');

    // 6. Defensive breakout
    expect(classifyPostShotState(pCircle, pred, false, 'defense')).toBe('defensiveBreakout');
  });

  it('triggers a controlled defensive breakout outlet pass when a defender recovers with space', () => {
    const { play: cp } = compilePossession(DEFAULT_CONFIG, 'standardZone', 'college', createRng(91));
    const n = cp.n;
    const pos = new Float64Array(n * 4);
    let defCount = 0;
    let outletIdx = -1;
    for (let i = 0; i < n; i++) {
      const o = i * 4;
      if (cp.teams[i] === 'def') {
        if (defCount === 0) {
          // Defender 0 recovers puck in the corner/circle with space
          pos[o] = 74; pos[o + 1] = 22; pos[o + 2] = -1; pos[o + 3] = 0;
        } else if (defCount === 1) {
          // Open breakout winger near the blue line boards
          outletIdx = i;
          pos[o] = 44; pos[o + 1] = 26; pos[o + 2] = -1; pos[o + 3] = 0;
        } else {
          pos[o] = 80; pos[o + 1] = -8; pos[o + 2] = -1; pos[o + 3] = 0;
        }
        defCount++;
      } else {
        // Attackers well clear of the defender & breakout lane
        pos[o] = 66; pos[o + 1] = -16; pos[o + 2] = 1; pos[o + 3] = 0;
      }
    }
    const st = createLoosePuckState(cp, null);
    st.cooldown.fill(0);
    const pk = makePuck(74, 21.5);
    pk.z = PUCK_REST_Z; pk.onIce = true;

    const out = stepLoosePuck(DEFAULT_CONFIG, cp, pos, pk, 0, false, st, 200, -1, false);
    expect(out.action).toBe('breakoutPass');
    expect(st.postShotState).toBe('defensiveBreakout');
    expect(st.possession).toBe('defense');
    expect(st.passTarget).toBe(outletIdx);
    expect(pk.vx).toBeLessThan(-10); // moving toward blue line / neutral zone
  });
});
