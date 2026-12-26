import { beforeEach, describe, expect, it } from 'vitest';
import { LOOK } from '../../src/render/look';
import { net, NET_POINTS, pinned, pokesThrough, resetNet, startNet, stepNet, writeNet, writeRest } from '../../src/render/netCloth';
import { DEFAULT_CONFIG, NET, PUCK, RINK, TICK_HZ } from '../../src/sim/config';
import { integratePuck, launchPuck, makePuck } from '../../src/sim/puck';
import { containPuckInsideGoal } from '../../src/sim/rinkBounds';

const rest = new Float32Array(NET_POINTS * 3), normal = new Float32Array(NET_POINTS * 3), now = new Float32Array(NET_POINTS * 3);
writeRest(rest, normal);

interface Seen { deepest: number; pinnedMoved: number; finite: boolean; ticks: number; lowest: number; path: number[]; at: number[]; sum: number; poke: number }
/** Shoots the real puck over the goal line and follows the net until it is still. */
function shoot(y: number, z: number, v: [number, number, number], side: 1 | -1 = 1): Seen {
  const pk = makePuck(side * (RINK.goalLineX + 0.05), y);
  launchPuck(pk, side * v[0], v[1], v[2]);
  pk.z = z; pk.onIce = false;
  startNet(pk.x, pk.y, pk.z);
  const out: Seen = { deepest: 0, pinnedMoved: 0, finite: true, ticks: 0, lowest: 9, path: [], at: [], sum: 0, poke: 0 };
  for (let t = 0; t < 10 * TICK_HZ; t++) {
    if (t < TICK_HZ) { integratePuck(pk, DEFAULT_CONFIG.physics, DEFAULT_CONFIG.puckMotion.vertFrac); containPuckInsideGoal(pk, side); }
    const moving = stepNet(pk.x, pk.y, pk.z, false);
    out.path.push(net.puck[0]!, net.puck[1]!, net.puck[2]!);
    if (moving) {
      out.ticks = t;
      out.poke = Math.max(out.poke, pokesThrough());
      writeNet(1, now, normal);
      for (let o = 0; o < NET_POINTS; o++) {
        const i = o * 3, d = Math.hypot(now[i]! - rest[i]!, now[i + 1]! - rest[i + 1]!, now[i + 2]! - rest[i + 2]!);
        if (!Number.isFinite(d)) out.finite = false;
        if (pinned[o]) out.pinnedMoved = Math.max(out.pinnedMoved, d);
        if (d > out.deepest) { out.deepest = d; out.at = [rest[i]!, rest[i + 1]!, rest[i + 2]!]; }
        out.sum += d;
        out.lowest = Math.min(out.lowest, now[i + 1]!);
      }
    } else if (t > TICK_HZ) break;
  }
  return out;
}
const shots: [string, number, number, [number, number, number]][] = [
  ['hard top corner', 2.6, 3.4, [150, 8, 6]], ['fastest', 0, 2, [190, 0, 0]], ['five-hole', 0.1, 0.3, [120, 0, 0]],
  ['side netting', 1.5, 1.6, [90, 60, 0]], ['under the bar', -1, 3.7, [130, 0, 25]], ['steep and hard', 2.7, 3.7, [150, 60, 40]],
];

describe('goal netting', () => {
  beforeEach(resetNet);

  it.each(shots)('%s: frame holds, netting stays within its limit and comes back to rest', (_, y, z, v) => {
    const s = shoot(y, z, v);
    expect(s.finite).toBe(true);
    expect(s.pinnedMoved).toBeLessThan(1e-6);
    expect(s.deepest).toBeGreaterThan(0.05);
    expect(s.deepest).toBeLessThanOrEqual(LOOK.net.limitFt + 1e-4);
    expect(s.lowest).toBeGreaterThanOrEqual(0.0199);
    expect(s.ticks).toBeLessThan(5 * TICK_HZ);
    writeNet(1, now, normal);
    expect(now).toEqual(rest);
  });

  it('moves where the puck hits, and further for a harder shot', () => {
    const high = shoot(2.2, 3, [140, 0, 0]), low = shoot(-2.2, 1.5, [140, 0, 0]), soft = shoot(0, 2, [25, 0, 5]), hard = shoot(0, 2, [150, 0, 0]);
    expect(high.at[2]).toBeLessThan(-1); // sim +y is three -z
    expect(low.at[2]).toBeGreaterThan(1);
    expect(high.at[1]).toBeGreaterThan(low.at[1]! + 0.5);
    expect(hard.deepest).toBeGreaterThan(soft.deepest * 1.5);
  });

  it('gives the same motion for the same shot, mirrored at the far net', () => {
    const a = shoot(1, 2.5, [130, 5, 3]), b = shoot(1, 2.5, [130, 5, 3]), far = shoot(-1, 2.5, [130, -5, 3], -1);
    expect(b).toEqual(a);
    expect(far.deepest).toBeCloseTo(a.deepest, 6);
    expect(net.side).toBe(-1);
  });

  it('stretches around the puck: it never pokes through', () => {
    for (const [, y, z, v] of shots) expect(shoot(y, z, v).poke).toBeLessThan(PUCK.radius);
  });

  it('never draws the puck beyond the netting, and ends where the simulation has it', () => {
    for (const [, y, z, v] of shots) {
      const s = shoot(y, z, v);
      for (let i = 0; i < s.path.length; i += 3) {
        const height = Math.max(0, Math.min(1, 1 - s.path[i + 1]! / NET.height));
        const back = NET.shelfDepth + (NET.depth - NET.shelfDepth) * height;
        expect(s.path[i]!).toBeLessThan(back + LOOK.net.pocketFt);
        expect(s.path[i + 1]!).toBeGreaterThanOrEqual(PUCK.halfThickness - 1e-6);
        expect(s.path[i + 1]!).toBeLessThan(NET.height + LOOK.net.pocketFt);
        // no jump: at most the shot's own speed in one tick
        if (i > 0) expect(Math.hypot(s.path[i]! - s.path[i - 3]!, s.path[i + 1]! - s.path[i - 2]!, s.path[i + 2]! - s.path[i - 1]!)).toBeLessThan(1);
      }
    }
  });

  it('comes to rest even while the puck still slides away, as in overtime', () => {
    startNet(RINK.goalLineX + 0.1, 0, 2);
    let t = 0;
    for (; t < 10 * TICK_HZ; t++) {
      const x = t < 6 ? 0.1 + t * 0.55 : 3.2 - (t - 6) * 0.04;
      if (!stepNet(RINK.goalLineX + x, 0, Math.max(PUCK.halfThickness, 2 - t * 0.02), false) && t > 10) break;
    }
    expect(t).toBeGreaterThan(TICK_HZ / 2);
    expect(t).toBeLessThan(5 * TICK_HZ);
  });

  it('stays at rest with reduced motion, with the puck in front of it', () => {
    startNet(RINK.goalLineX + 1, 0, 3.5);
    expect(stepNet(RINK.goalLineX + NET.depth - PUCK.radius, 0, 3.5, true)).toBe(false);
    expect(net.moving).toBe(false);
    expect(net.puck[0]!).toBeLessThan(NET.shelfDepth + 0.3);
  });
});
