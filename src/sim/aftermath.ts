import { DT, RINK, type SimConfig } from './config';
import { separateSkaters } from './loosePuck';
import { clamp } from './math';
import type { CompiledPlay } from './play';
import { clampPointOutsideCrease, clampPointOutsideGoal, clampPointToRink, SKATER_GOAL_MARGIN, SKATER_WALL_MARGIN } from './rinkBounds';
import { blendSkaterFacing } from './skaterMove';

const wallTmp = new Float64Array(4);
const faceTmp = new Float64Array(2);
const before = new Float64Array(64);
const MAX_X = RINK.halfLength - 2.5, MAX_Y = RINK.halfWidth - 2.5;

/**
 * After the result, skaters turn and head up the ice instead of stopping dead: fast behind a cleared puck, easy after a
 * whistle or a goal. It runs only once the outcome is set, so it can never change one. `vel` is each skater's vx, vy.
 */
export function skateAway(cfg: SimConfig, cp: CompiledPlay, pos: Float64Array, vel: Float64Array, goalieX: number, goalieY: number, cleared: boolean): void {
  const A = cfg.skating.aftermath, n = cp.n;
  const speed = cleared ? A.clearedSpeed : A.whistleSpeed;
  before.set(pos);
  for (let i = 0; i < n; i++) {
    const o = i * 4, x = pos[o]!, y = pos[o + 1]!;
    // Up the ice in their own lane, each to a slightly different depth; from behind the net, around it first.
    let dx = A.toX - (i % 4) * 7 - x, dy = y * 0.75 - y;
    if (x > RINK.goalLineX - 2 && y > -8 && y < 8) { dx = 0; dy = y < 0 ? -1 : 1; }
    const d = Math.sqrt(dx * dx + dy * dy);
    const want = d > 1e-6 ? Math.min(speed, d) / d : 0;
    let wx = dx * want, wy = dy * want;
    if (dx === 0) wy = dy * speed;
    // Room for each other and for the goalie.
    for (let j = -1; j < n; j++) {
      if (j === i) continue;
      const ex = x - (j < 0 ? goalieX : before[j * 4]!), ey = y - (j < 0 ? goalieY : before[j * 4 + 1]!);
      const e = Math.sqrt(ex * ex + ey * ey);
      if (e < A.roomFt && e > 0.05) {
        const push = ((A.roomFt - e) / A.roomFt) * speed / e;
        wx += ex * push; wy += ey * push;
      }
    }
    const v = i * 2;
    const ax = wx - vel[v]!, ay = wy - vel[v + 1]!;
    const a = Math.sqrt(ax * ax + ay * ay), most = A.accel * DT;
    const k = a > most ? most / a : 1;
    vel[v] = vel[v]! + ax * k; vel[v + 1] = vel[v + 1]! + ay * k;
    let nx = clamp(x + vel[v]! * DT, -MAX_X, MAX_X), ny = clamp(y + vel[v + 1]! * DT, -MAX_Y, MAX_Y);
    if (clampPointToRink(nx, ny, SKATER_WALL_MARGIN, wallTmp)) { nx = wallTmp[0]!; ny = wallTmp[1]!; }
    if (clampPointOutsideCrease(nx, ny, x, y, cfg.skating.creaseRoomFt, cfg.skating.creaseLeaveRate * DT, wallTmp)) { nx = wallTmp[0]!; ny = wallTmp[1]!; }
    if (clampPointOutsideGoal(nx, ny, SKATER_GOAL_MARGIN, wallTmp)) { nx = wallTmp[0]!; ny = wallTmp[1]!; }
    pos[o] = nx; pos[o + 1] = ny;
    const vx = vel[v]!, vy = vel[v + 1]!;
    if (vx * vx + vy * vy > 9) {
      blendSkaterFacing(pos[o + 2]!, pos[o + 3]!, vx, vy, A.faceBlend, faceTmp);
      pos[o + 2] = faceTmp[0]!; pos[o + 3] = faceTmp[1]!;
    }
  }
  separateSkaters(cfg, pos, before, n);
}
