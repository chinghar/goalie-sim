// The end of a game: both teams and both goalies skate to their own bench and climb over the boards. Shared by full games and overtime.
import { DT, RINK, TICK_HZ, type SimConfig } from './config';
import { placeGoalie, type GoalieState } from './goalie';
import { approach, clamp, datan2 } from './math';
import { clampPointOutsideBothGoals, clampPointToRink, SKATER_WALL_MARGIN } from './rinkBounds';
import { blendSkaterFacing, stepSkaterVelocity } from './skaterMove';

/** The goalie at the far net, for drawing: yaw 0 looks up the ice, down 1 is the butterfly. */
export interface GoalieSpot { x: number; y: number; yaw: number; down: number }

export interface Bench {
  /** Skaters first, then the player's goalie and the far one: x, y, face cos, face sin; vx, vy; team (1 attacks the player's net); place at the bench. */
  pos: Float64Array; vel: Float64Array; team: Int8Array; seat: Float64Array;
  /** Everyone is there. */
  done: boolean;
}

const out = new Float64Array(4), v2 = new Float64Array(2);
const GATE_Y = RINK.halfWidth - SKATER_WALL_MARGIN;

export function createBench(cfg: SimConfig, n: number, pos: Float64Array, vel: Float64Array, team: (i: number) => number, me: GoalieState, far: GoalieSpot): Bench {
  const B = cfg.skating.bench, all = n + 2;
  const b: Bench = { pos: new Float64Array(all * 4), vel: new Float64Array(all * 2), team: new Int8Array(all), seat: new Float64Array(all), done: false };
  b.pos.set(pos.subarray(0, n * 4));
  b.vel.set(vel.subarray(0, n * 2));
  b.pos.set([me.x, me.y, me.fx, me.fy, far.x, far.y, 1, 0], n * 4);
  const used = [0, 0];
  for (let i = 0; i < all; i++) {
    const t = b.team[i] = i === n ? -1 : i === n + 1 ? 1 : team(i);
    b.seat[i] = -t * (B.firstX + B.gapFt * (i >= n ? B.goalieSeat : used[t > 0 ? 0 : 1]!++));
  }
  return b;
}

export function stepBench(cfg: SimConfig, b: Bench): void {
  const B = cfg.skating.bench, { pos, vel, team, seat } = b, n = team.length;
  b.done = true;
  for (let i = 0; i < n; i++) {
    const o = i * 4, x = pos[o]!, y = pos[o + 1]!, tx = seat[i]!, over = y > GATE_Y + 0.2 || (Math.abs(x - tx) < 1 && y > GATE_Y - 1);
    const dx = tx - x, dy = (over ? RINK.halfWidth + (i < n - 2 ? B.behindFt : B.goalieBehindFt) : GATE_Y) - y, d = Math.sqrt(dx * dx + dy * dy);
    if (over && d < 0.15) { // there: skaters turn to the ice, goalies along the bench: their pads do not fit behind the boards otherwise
      vel[i * 2] = vel[i * 2 + 1] = 0;
      blendSkaterFacing(pos[o + 2]!, pos[o + 3]!, team[i]! * 0.5, i < n - 2 ? -1 : -0.05, 5, v2);
      pos[o + 2] = v2[0]!; pos[o + 3] = v2[1]!;
      continue;
    }
    b.done = false;
    const go = over ? Math.min(B.climbFts, d * 8) / (d || 1) : clamp(d * 1.6, 3, B.fts) / (d || 1);
    let wx = dx * go, wy = dy * go;
    for (let j = 0; j < n && !over; j++) {
      const ex = x - pos[j * 4]!, ey = y - pos[j * 4 + 1]!, e = Math.sqrt(ex * ex + ey * ey);
      if (j !== i && e < 3 && e > 0.05 && pos[j * 4 + 1]! < GATE_Y + 0.2) { wx += ex / e * (3 - e) * 4; wy += ey / e * (3 - e) * 4; }
    }
    stepSkaterVelocity(vel[i * 2]!, vel[i * 2 + 1]!, wx, wy, Math.max(B.fts, Math.sqrt(vel[i * 2]! * vel[i * 2]! + vel[i * 2 + 1]! * vel[i * 2 + 1]!)), false, false, cfg.skating, v2);
    vel[i * 2] = v2[0]!; vel[i * 2 + 1] = v2[1]!;
    let nx = x + v2[0]! * DT, ny = y + v2[1]! * DT;
    if (!over && clampPointToRink(nx, ny, SKATER_WALL_MARGIN, out)) { nx = out[0]!; ny = out[1]!; }
    if (clampPointOutsideBothGoals(nx, ny, out)) { nx = out[0]!; ny = out[1]!; }
    const most = cfg.skating.playOn.maxStepFt, m = Math.sqrt((nx - x) * (nx - x) + (ny - y) * (ny - y)), k = m > most ? most / m : 1;
    pos[o] = x + (nx - x) * k; pos[o + 1] = y + (ny - y) * k;
    if (d > 0.8) { blendSkaterFacing(pos[o + 2]!, pos[o + 3]!, dx, dy, cfg.skating.faceBlend, v2); pos[o + 2] = v2[0]!; pos[o + 3] = v2[1]!; }
  }
}

/** On the bench the stick stays behind the boards: where its blade is for someone at `y`. */
export const bladeY = (y: number, blade: number): number => (y > RINK.halfWidth ? Math.max(blade, RINK.halfWidth + 0.5) : blade);

/** Both goalies where the bench has them. */
export function placeGoalies(b: Bench, me: GoalieState, far: GoalieSpot): void {
  const o = (b.team.length - 2) * 4, p = b.pos;
  placeGoalie(me, p[o]!, p[o + 1]!, p[o + 2]!, p[o + 3]!);
  far.x = p[o + 4]!; far.y = p[o + 5]!;
  far.yaw = datan2(p[o + 7]!, p[o + 6]!);
  far.down = approach(far.down, 0, 4 / TICK_HZ);
}
