// Modes and drills: what the next shot is, and when a routine ends.
// Randomness here is UI-side (choosing scenarios); every chosen scenario and seed is recorded, so replays stay exact.

import { AIM_UNITS_PER_FT, DEFAULT_CONFIG, NET, RINK, SHOT_TYPES, type Catches, type Difficulty, type PresetId, type ShotType } from '../sim/config';
import { predictShot, type GoalieShotContext } from '../sim/goalie';
import { KEY, type InputState } from '../sim/input';
import { pickPossessionScenario, type PossessionScenario } from '../sim/possession';
import { createRng } from '../sim/rng';
import type { Scenario } from '../sim/scenario';
import { resolveShot, type ResolvedShot } from '../sim/shot';
import type { Sim } from '../sim/sim';
import { loadHistory } from './history';
import { importedScenario, type ImportedShot } from './importShots';
import { groupBy, summarize, zoneOf } from './stats';

export type ModeId = 'free' | 'repeat' | 'warmup' | 'daily' | 'adaptive' | 'reading' | 'angle' | 'tracking' | 'pick' | 'imported';

export const MODE_INFO: Record<ModeId, { label: string; desc: string }> = {
  free: { label: 'Free play', desc: 'A new shot every time, from the preset and shot setup.' },
  repeat: { label: 'Repeat drill', desc: 'The same shot again on N, until you change the setup.' },
  warmup: { label: 'Warm-up routine', desc: '10 shots that build from easy center shots to one-timers and corners.' },
  daily: { label: 'Daily challenge', desc: '10 shots, the same for everyone today (UTC). Your best score is kept.' },
  adaptive: { label: 'Adaptive', desc: 'Aims more shots at your weakest zones and shot types from your history, and sets the difficulty from your recent save %.' },
  reading: { label: 'Shot reading', desc: 'The play stops at the release. Click where the puck will cross the goal line.' },
  angle: { label: 'Angle and depth', desc: 'Shots from all over the zone. Scored on how close you were to the suggested angle and depth at release.' },
  tracking: { label: 'Tracking through traffic', desc: 'A screen in front on every shot. Keep the cursor on the puck; scored on the share of time it stays there.' },
  pick: { label: 'Pick the save', desc: 'For beginners: the goalie moves into position on its own. At the release, pick the save and watch it play out.' },
  imported: { label: 'Imported shots', desc: 'Shots from the spots in your imported shot-location data, in order. Import a CSV or JSON file in the Scenario creator.' },
};
export const MODE_ORDER: readonly ModeId[] = ['free', 'repeat', 'warmup', 'daily', 'adaptive', 'reading', 'angle', 'tracking', 'pick', 'imported'];

/** Modes that choose their own shots, or their shots and difficulty: the menu leaves out the choices they ignore. */
export const OWN_SETUP: Partial<Record<ModeId, 'shot' | 'both'>> = { warmup: 'both', daily: 'both', adaptive: 'both', angle: 'shot', tracking: 'shot', imported: 'shot' };

/** Modes whose shots go into the save-percentage history. Reading and pick-the-save have their own scores. */
export const RECORDED: ReadonlySet<ModeId> = new Set(['free', 'repeat', 'warmup', 'daily', 'adaptive', 'angle', 'tracking', 'imported']);

export const ROUTINE_LENGTH = 10;
export const isRoutine = (m: ModeId): boolean => m === 'warmup' || m === 'daily';

interface Template { preset: PresetId; difficulty: Difficulty; shotType: ShotType | null; target: 'center' | 'low' | 'high' | null }
const WARMUP: readonly Template[] = [
  { preset: 'slot', difficulty: 'youth', shotType: 'wrist', target: 'center' },
  { preset: 'slot', difficulty: 'youth', shotType: 'wrist', target: 'center' },
  { preset: 'point', difficulty: 'youth', shotType: 'wrist', target: 'low' },
  { preset: 'point', difficulty: 'junior', shotType: 'slap', target: 'low' },
  { preset: 'slot', difficulty: 'junior', shotType: 'snap', target: null },
  { preset: 'slot', difficulty: 'junior', shotType: 'backhand', target: null },
  { preset: 'point', difficulty: 'college', shotType: 'slap', target: null },
  { preset: 'oneTimer', difficulty: 'college', shotType: null, target: null },
  { preset: 'breakaway', difficulty: 'college', shotType: null, target: null },
  { preset: 'slot', difficulty: 'pro', shotType: 'snap', target: 'high' },
];
const DAILY_PRESETS: readonly PresetId[] = ['slot', 'point', 'oneTimer', 'breakaway', 'slot', 'point', 'oneTimer', 'slot', 'point', 'breakaway'];

/** 32-bit FNV-1a: stable seeds from text (the daily challenge's date). */
export function hashSeed(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export const utcDay = (now: number): string => new Date(now).toISOString().slice(0, 10);

const rand = (lo: number, hi: number): number => lo + (hi - lo) * Math.random();

function targetFor(kind: Template['target']): Scenario['target'] {
  if (kind === 'center') return { y: rand(-0.8, 0.8), z: rand(1.2, 2.4) };
  if (kind === 'low') return { y: rand(-2.4, 2.4), z: rand(0.15, 0.7) };
  if (kind === 'high') return { y: (Math.random() < 0.5 ? -1 : 1) * rand(1.8, 2.6), z: rand(3, 3.7) };
  return null;
}

function weighted(w: readonly number[]): number {
  let total = 0;
  for (const x of w) total += x;
  let r = Math.random() * total;
  for (let i = 0; i < w.length; i++) { r -= w[i]; if (r <= 0) return i; }
  return w.length - 1;
}

/** Adaptive: pick a zone and shot type weighted toward the lowest save % (with a prior, so untried ones still come up). */
export function adaptive(base: Scenario): Scenario {
  const rs = loadHistory();
  const weak = (saves: number, on: number) => 1.05 - (saves + 4.5) / (on + 5); // prior: 4.5 of 5 saved
  const onNetZone = (r: (typeof rs)[number]) => (r.outcome === 'save' || r.outcome === 'goal' ? zoneOf(r.netY, r.netZ, r.scenario.goalieCatches) : null);
  const zones = groupBy(rs, onNetZone);
  const zw = Array.from({ length: 9 }, (_, i) => weak(zones.get(i)?.saves ?? 0, zones.get(i)?.onNet ?? 0));
  const types = groupBy(rs, (r) => (r.outcome === 'save' || r.outcome === 'goal' ? r.shotType : null));
  const tw = SHOT_TYPES.map((t) => weak(types.get(t)?.saves ?? 0, types.get(t)?.onNet ?? 0));
  const zone = weighted(zw), type = SHOT_TYPES[weighted(tw)];
  const col = base.goalieCatches === 'R' ? 2 - (zone % 3) : zone % 3, row = Math.floor(zone / 3);
  const ys = [[-NET.halfWidth + 0.25, -1], [-1, 1], [1, NET.halfWidth - 0.25]][col];
  const zs = [[0.15, 1.2], [1.2, 2.6], [2.6, NET.height - 0.25]][row];
  const recent = summarize(rs.slice(-15));
  const difficulty: Difficulty = recent.svPct === null || recent.onNet < 5 ? 'junior' : recent.svPct > 0.92 ? 'pro' : recent.svPct > 0.84 ? 'college' : recent.svPct < 0.72 ? 'youth' : 'junior';
  const presets: PresetId[] = type === 'slap' ? ['point', 'oneTimer'] : ['slot', 'breakaway', 'oneTimer', 'point'];
  return {
    ...base, preset: presets[Math.floor(Math.random() * presets.length)], difficulty, shotType: type,
    target: { y: rand(ys[0], ys[1]), z: rand(zs[0], zs[1]) }, speedMph: null, release: null,
  };
}

/** The next shot for a mode, or null when a routine is finished. `i` is the shot's index in the routine. Seed null = random. */
export function planShot(mode: ModeId, base: Scenario, i: number, now: number, imported: readonly ImportedShot[] = []): { scenario: Scenario; seed: number | null } | null {
  switch (mode) {
    case 'imported':
      return imported.length ? { scenario: importedScenario(base, imported[i % imported.length]!), seed: null } : null;
    case 'warmup': {
      if (i >= WARMUP.length) return null;
      const t = WARMUP[i];
      return { scenario: { ...base, preset: t.preset, difficulty: t.difficulty, shotType: t.shotType, target: targetFor(t.target), speedMph: null, release: null, traffic: 'none', ai5v5: t.preset !== 'breakaway', puckMotion: null, play: null }, seed: null };
    }
    case 'daily': {
      if (i >= ROUTINE_LENGTH) return null;
      // The same for everyone today: fixed presets, seeds from the date, Pro shooters. Goalie height stays the player's own.
      const scenario: Scenario = { ...base, preset: DAILY_PRESETS[i], difficulty: 'college', level: null, shotType: null, speedMph: null, release: null, target: null, handedness: null, traffic: null, puckMotion: null, play: null };
      return { scenario, seed: hashSeed(`${utcDay(now)}#${i}`) };
    }
    case 'adaptive':
      return { scenario: { ...adaptive(base), play: null }, seed: null };
    case 'angle':
      return { scenario: { ...base, preset: 'slot', release: null, traffic: 'none', ai5v5: true, play: null }, seed: null };
    case 'tracking':
      return { scenario: { ...base, preset: 'point', release: null, traffic: 'screen', ai5v5: true, play: null }, seed: null };
    case 'reading':
    case 'pick':
      // Nothing changes the puck's path after the release unless it was asked for: the answer has to be readable there.
      return { scenario: base.play ? base : { ...base, traffic: base.traffic ?? 'none' }, seed: null };
    default:
      return { scenario: base, seed: null };
  }
}

/** Is this the kind of shot the setup's name promises? */
export function fitsSetup(preset: PresetId, s: Pick<ResolvedShot, 'distanceFt' | 'angleDeg' | 'oneTimer'>): boolean {
  const F = DEFAULT_CONFIG.setupFit;
  switch (preset) {
    case 'slot': return s.distanceFt <= F.slotMaxFt && Math.abs(s.angleDeg) <= F.slotMaxDeg;
    case 'point': return s.distanceFt >= F.pointMinFt;
    case 'oneTimer': return s.oneTimer;
    case 'breakaway': return true;
  }
}

/**
 * The possession a shot comes from, and its seed. With `match`, the seed is redrawn until the shot fits its setup and
 * has the traffic that was asked for; the same first seed always ends at the same shot. When no shot has both in time
 * (a screen in front of a close shot is rare), one with the right traffic is played.
 */
export function drawPossession(sc: Scenario, seed: number, previous: PossessionScenario | null, match: boolean): { scenario: Scenario; seed: number } {
  let rightTraffic: { scenario: Scenario; seed: number } | null = null;
  for (let i = 1; ; i++) {
    const draw = { scenario: { ...sc, possession: pickPossessionScenario(sc.preset, createRng(seed ^ 0x51a7), previous) }, seed };
    if (!match) return draw;
    const shot = resolveShot(DEFAULT_CONFIG, draw.scenario, createRng(seed));
    if (sc.traffic === null || shot.traffic === sc.traffic) {
      if (fitsSetup(sc.preset, shot)) return draw;
      rightTraffic ??= draw;
    }
    if (i >= DEFAULT_CONFIG.setupFit.tries) return rightTraffic ?? draw;
    seed = (seed + 0x9e3779b9) >>> 0;
  }
}

// Pick the save: the choices, the input each one plays, and the best choice for where the puck went.
export type SaveChoice = 'gloveHigh' | 'blockerHigh' | 'gloveLow' | 'blockerLow' | 'butterfly';
export const SAVE_CHOICES: readonly (readonly [SaveChoice, string])[] = [
  ['gloveHigh', 'Glove high'], ['blockerHigh', 'Blocker high'], ['butterfly', 'Butterfly'], ['gloveLow', 'Glove low'], ['blockerLow', 'Blocker low'],
];
/** The same choices with each button on the side its hand is on. */
export const SAVE_CHOICES_RIGHT = [1, 0, 2, 4, 3].map((i) => SAVE_CHOICES[i]!);
const ft = (v: number) => Math.round(v * AIM_UNITS_PER_FT);
const isGlove = (c: SaveChoice) => c === 'gloveHigh' || c === 'gloveLow';
const isHigh = (c: SaveChoice) => c === 'gloveHigh' || c === 'blockerHigh';
const between = (v: number, r: readonly [number, number]) => Math.min(r[1], Math.max(r[0], v));

/** The save that best matches where the puck went (net coordinates: y across, z up). */
export function bestChoice(y: number | null, z: number | null, catches: Catches = 'L'): SaveChoice | null {
  if (y === null || z === null) return null;
  const glove = catches === 'R' ? y > 0 : y < 0;
  if (z < 1.0 && Math.abs(y) < 2) return 'butterfly';
  if (z < 2.2) return glove ? 'gloveLow' : 'blockerLow';
  return glove ? 'gloveHigh' : 'blockerHigh';
}

/**
 * Pick-the-save input: before the release the goalie moves onto the suggested angle and depth by itself;
 * after it, the chosen save (nothing until one is picked): a drop, with the hand on that side going up or down.
 * The part of the pick that was right (side, height) follows the puck; the part that was wrong goes to that side or
 * height anyway, and a wrong side slides the goalie that way too.
 */
export function pickScript(choice: () => SaveChoice | null, depthFor: (dist: number) => number): (sim: Sim, out: InputState) => void {
  const R = DEFAULT_CONFIG.pickReach;
  const at: GoalieShotContext = { inFlightShot: true, canRead: true, predLat: 0, predZ: 0 };
  let aimLat = 0, aimH = 0;
  return (sim, out) => {
    const g = sim.goalie;
    if (sim.tick > sim.shot.releaseTick) {
      const c = choice(), pk = sim.puck, p = sim.shot.predicted;
      out.keys = c ? KEY.BUTTERFLY : 0; out.aimLat = 0; out.aimH = 0;
      if (!c || c === 'butterfly') return;
      const best = p && bestChoice(p.y, p.z, g.catches);
      const side = isGlove(c) ? -g.stickSide : g.stickSide, high = isHigh(c);
      const sideRight = best === null || (best !== 'butterfly' && isGlove(best) === isGlove(c));
      const heightRight = best === null || isHigh(best) === high;
      // Follow the puck until it reaches the goalie, then hold.
      if (pk.x < g.x && pk.vx > 0) {
        predictShot(at, g, pk, DEFAULT_CONFIG.physics.gravity);
        aimLat = side * (sideRight ? between(at.predLat * side, R.side) : R.wrongSide);
        aimH = heightRight ? between(at.predZ, high ? R.high : R.low) : high ? R.wrongHigh : R.wrongLow;
      }
      if (!sideRight) out.keys |= side < 0 ? KEY.LEFT : KEY.RIGHT;
      out.aimLat = ft(aimLat); out.aimH = ft(aimH);
      return;
    }
    const dx = sim.puck.x - RINK.goalLineX, dy = sim.puck.y;
    const d = Math.sqrt(dx * dx + dy * dy) || 1;
    const depth = depthFor(d);
    const tx = RINK.goalLineX + (dx / d) * depth, ty = (dy / d) * depth;
    const el = (tx - g.x) * g.rx + (ty - g.y) * g.ry, ef = (tx - g.x) * g.fx + (ty - g.y) * g.fy;
    out.keys = (el > 0.25 ? KEY.RIGHT : el < -0.25 ? KEY.LEFT : 0) | (ef > 0.3 ? KEY.OUT : ef < -0.3 ? KEY.IN : 0);
    out.aimLat = 0; out.aimH = 0;
  };
}
