// The end of a game: both teams and both goalies skate to their own bench and climb over the boards; after a win the winners
// celebrate with their goalie first. Shared by full games and overtime.
import { DT, RINK, TICK_HZ, type SimConfig } from './config';
import { placeGoalie, type GoalieState } from './goalie';
import { approach, clamp, datan2, dcos, dsin, TWO_PI } from './math';
import { clampPointOutsideBothGoals, clampPointToRink, SKATER_WALL_MARGIN } from './rinkBounds';
import { blendSkaterFacing, stepSkaterVelocity } from './skaterMove';

/** The goalie at the far net, for drawing: yaw 0 looks up the ice, down 1 is the butterfly. */
export interface GoalieSpot { x: number; y: number; yaw: number; down: number }

export interface Bench {
  /** Skaters first, then the player's goalie and the far one: x, y, face cos, face sin; vx, vy; team (1 attacks the player's net); place at the bench. */
  pos: Float64Array; vel: Float64Array; team: Int8Array; seat: Float64Array;
  /** As in PlayOn: 1 arms up, -1 beaten. */
  mood: Float64Array;
  /** The team that won (0: nobody, a period is over), its skaters' places in the celebration, and how many ticks of it are left. Until then the player keeps the goalie. */
  won: number; spot: Int8Array; party: number;
  /** Everyone is there. */
  done: boolean;
}

/** Someone who joins at the end of a game: x, y, face cos, face sin; vx, vy; team. */
export interface Joins { pos: ArrayLike<number>; vel: ArrayLike<number>; team: number; mood: number }

const out = new Float64Array(4), v2 = new Float64Array(2);
const GATE_Y = RINK.halfWidth - SKATER_WALL_MARGIN;

export function createBench(cfg: SimConfig, on: number, pos: Float64Array, vel: Float64Array, mood: ArrayLike<number>, team: (i: number) => number, me: GoalieState, far: GoalieSpot, won = 0, more: readonly Joins[] = []): Bench {
  const B = cfg.skating.bench, n = on + more.length, all = n + 2;
  const b: Bench = {
    pos: new Float64Array(all * 4), vel: new Float64Array(all * 2), team: new Int8Array(all), seat: new Float64Array(all), mood: new Float64Array(all),
    won, spot: new Int8Array(all), party: won ? Math.round(B.partyS * TICK_HZ) : 0, done: false,
  };
  b.pos.set(pos.subarray(0, on * 4));
  b.vel.set(vel.subarray(0, on * 2));
  more.forEach((m, k) => { b.pos.set(m.pos, (on + k) * 4); b.vel.set(m.vel, (on + k) * 2); });
  b.pos.set([me.x, me.y, me.fx, me.fy, far.x, far.y, 1, 0], n * 4);
  const used = [0, 0];
  for (let i = 0; i < all; i++) {
    const t = b.team[i] = i === n ? -1 : i === n + 1 ? 1 : i < on ? team(i) : more[i - on]!.team;
    b.mood[i] = i < on ? mood[i]! : i < n ? more[i - on]!.mood : 0;
    b.seat[i] = -t * (B.firstX + B.gapFt * (i >= n ? B.goalieSeat : used[t > 0 ? 0 : 1]!++));
  }
  // Places from one side to the other, as the winners are now, so nobody has to cross.
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    if (b.team[i] === won && b.team[j] === won && (b.pos[j * 4 + 1]! < b.pos[i * 4 + 1]! || (j < i && b.pos[j * 4 + 1] === b.pos[i * 4 + 1]))) b.spot[i]!++;
  }
  return b;
}

/** Skaters waiting on the bench who come over the boards to celebrate. */
export function fromBench(cfg: SimConfig, team: number, first: number, count: number): Joins[] {
  const B = cfg.skating.bench;
  return Array.from({ length: count }, (_, k) => ({ pos: [-team * (B.firstX + B.gapFt * (first + k)), RINK.halfWidth + B.behindFt, 0, -1], vel: [0, 0], team, mood: 0 }));
}

export function stepBench(cfg: SimConfig, b: Bench): void {
  const B = cfg.skating.bench, { pos, vel, team, seat, mood } = b, n = team.length, party = b.party > 0, rate = cfg.skating.playOn.moodRate * DT;
  let m = 0;
  if (party) { b.party--; for (let i = 0; i < n - 2; i++) if (team[i] === b.won) m++; }
  b.done = !party;
  for (let i = 0; i < n; i++) {
    if (party && i === n - 2) continue; // the player still has the goalie
    if (party && team[i] === b.won) { celebrate(cfg, b, i, m); continue; }
    const o = i * 4, x = pos[o]!, y = pos[o + 1]!, tx = seat[i]!, over = y > GATE_Y + 0.2 || (Math.abs(x - tx) < 1 && y > GATE_Y - 1);
    const dx = tx - x, dy = (over ? RINK.halfWidth + (i < n - 2 ? B.behindFt : B.goalieBehindFt) : GATE_Y) - y, d = Math.sqrt(dx * dx + dy * dy);
    if (over && d < 0.15) { // there: skaters turn to the ice, goalies along the bench: their pads do not fit behind the boards otherwise
      vel[i * 2] = vel[i * 2 + 1] = 0;
      blendSkaterFacing(pos[o + 2]!, pos[o + 3]!, team[i]! * 0.5, i < n - 2 ? -1 : -0.05, 5, v2);
      pos[o + 2] = v2[0]!; pos[o + 3] = v2[1]!;
      continue;
    }
    b.done = false;
    mood[i] = approach(mood[i]!, b.won && team[i] !== b.won && !over ? -1 : 0, rate);
    const go = over ? Math.min(B.climbFts, d * 8) / (d || 1) : clamp(d * 1.6, 3, B.fts) / (d || 1);
    let wx = dx * go, wy = dy * go;
    for (let j = 0; j < n && !over; j++) {
      const ex = x - pos[j * 4]!, ey = y - pos[j * 4 + 1]!, e = Math.sqrt(ex * ex + ey * ey);
      if (j !== i && e < 3 && e > 0.05 && pos[j * 4 + 1]! < GATE_Y + 0.2) { wx += ex / e * (3 - e) * 4; wy += ey / e * (3 - e) * 4; }
    }
    stepSkaterVelocity(vel[i * 2]!, vel[i * 2 + 1]!, wx, wy, Math.max(B.fts, Math.sqrt(vel[i * 2]! * vel[i * 2]! + vel[i * 2 + 1]! * vel[i * 2 + 1]!)), false, false, cfg.skating, v2);
    vel[i * 2] = v2[0]!; vel[i * 2 + 1] = v2[1]!;
    move(cfg, pos, o, x + v2[0]! * DT, y + v2[1]! * DT, over);
    if (d > 0.8) { blendSkaterFacing(pos[o + 2]!, pos[o + 3]!, dx, dy, cfg.skating.faceBlend, v2); pos[o + 2] = v2[0]!; pos[o + 3] = v2[1]!; }
  }
}

/** One winner for one tick: over the boards if they were on the bench, to their place around the goalie, and there facing them with the arms up. */
function celebrate(cfg: SimConfig, b: Bench, i: number, m: number): void {
  const B = cfg.skating.bench, { pos, vel, mood } = b, n = b.team.length, o = i * 4, x = pos[o]!, y = pos[o + 1]!, mine = b.won < 0, g = (n - 2) * 4;
  const cx = mine ? pos[g]! : B.meetX, cy = mine ? pos[g + 1]! : 0, a = (b.spot[i]! - (m - 1) / 2) * (mine ? B.arcRad : TWO_PI / m), r = mine ? B.arcFt : B.ringFt;
  const climbs = y > GATE_Y + 0.2, goalie = i === n - 1;
  const tx = climbs ? x : goalie ? cx : cx - r * dcos(a), ty = climbs ? GATE_Y - 2 : goalie ? cy : clamp(cy + r * dsin(a), -GATE_Y, GATE_Y);
  const dx = tx - x, dy = ty - y, d = Math.sqrt(dx * dx + dy * dy) || 1e-6, go = (climbs ? B.climbFts : Math.min(goalie ? B.fts : B.partyFts, d * 1.6)) / d;
  let wx = dx * go, wy = dy * go;
  for (let j = 0; j < n && !climbs; j++) {
    const ex = x - pos[j * 4]!, ey = y - pos[j * 4 + 1]!, e = Math.sqrt(ex * ex + ey * ey);
    if (j !== i && e < 3 && e > 0.05 && pos[j * 4 + 1]! < GATE_Y + 0.2) { wx += ex / e * (3 - e) * 4; wy += ey / e * (3 - e) * 4; }
  }
  const was = Math.sqrt(vel[i * 2]! * vel[i * 2]! + vel[i * 2 + 1]! * vel[i * 2 + 1]!);
  stepSkaterVelocity(vel[i * 2]!, vel[i * 2 + 1]!, wx, wy, Math.max(B.partyFts, was), false, false, cfg.skating, v2);
  vel[i * 2] = v2[0]!; vel[i * 2 + 1] = v2[1]!;
  move(cfg, pos, o, x + v2[0]! * DT, y + v2[1]! * DT, climbs);
  const there = d < 4 && !climbs;
  blendSkaterFacing(pos[o + 2]!, pos[o + 3]!, !there ? dx : goalie ? 1 : cx - x, !there ? dy : goalie ? 0 : cy - y, cfg.skating.faceBlend, v2);
  pos[o + 2] = v2[0]!; pos[o + 3] = v2[1]!;
  mood[i] = approach(mood[i]!, climbs ? 0 : clamp(1.15 - d / 40, 0.35, 1), cfg.skating.playOn.moodRate * DT);
}

/** To a new place: on the ice, out of the nets, and never in a jump. */
function move(cfg: SimConfig, pos: Float64Array, o: number, nx: number, ny: number, over: boolean): void {
  const x = pos[o]!, y = pos[o + 1]!;
  if (!over && clampPointToRink(nx, ny, SKATER_WALL_MARGIN, out)) { nx = out[0]!; ny = out[1]!; }
  if (clampPointOutsideBothGoals(nx, ny, out)) { nx = out[0]!; ny = out[1]!; }
  const most = cfg.skating.playOn.maxStepFt, m = Math.sqrt((nx - x) * (nx - x) + (ny - y) * (ny - y)), k = m > most ? most / m : 1;
  pos[o] = x + (nx - x) * k; pos[o + 1] = y + (ny - y) * k;
}

/** On the bench the stick stays behind the boards: where its blade is for someone at `y`. */
export const bladeY = (y: number, blade: number): number => (y > RINK.halfWidth ? Math.max(blade, RINK.halfWidth + 0.5) : blade);

/** Both goalies where the bench has them; during the celebration the player has their own. */
export function placeGoalies(b: Bench, me: GoalieState, far: GoalieSpot): void {
  const o = (b.team.length - 2) * 4, p = b.pos;
  if (b.party > 0) { p[o] = me.x; p[o + 1] = me.y; p[o + 2] = me.fx; p[o + 3] = me.fy; } else placeGoalie(me, p[o]!, p[o + 1]!, p[o + 2]!, p[o + 3]!);
  far.x = p[o + 4]!; far.y = p[o + 5]!;
  far.yaw = datan2(p[o + 7]!, p[o + 6]!);
  far.down = approach(far.down, 0, 4 / TICK_HZ);
}
