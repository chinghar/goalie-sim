// Text-to-scenario: a keyword parser (no language model). It understands play names, places on the ice,
// shot types, targets, speed, puck motion and a few modifiers, and builds a play from them.
import type { Catches, PuckMotion, ShotType } from '../sim/config';
import type { Play, PlayEvent, Tendency } from '../sim/play';
import { PLAY_PRESETS, type PlayPresetId } from '../sim/plays';
import type { SharedShot } from './playEdit';

export interface ParsedText {
  play: Play;
  shot: SharedShot;
  /** What was understood, in plain words, for the player to check. */
  understood: string[];
}

const PLAYS: readonly (readonly [RegExp, PlayPresetId])[] = [
  [/\b(2|two)[\s-]*(on|v|vs)[\s-]*(1|one)\b/, 'twoOnOne'],
  [/\bpower[\s-]*play\b|\b5[\s-]*(on|v|vs)[\s-]*4\b|\bpp\b/, 'powerPlay'],
  [/\bcross[\s-]*ice\b|\bback[\s-]*door\b|\bbackdoor\b/, 'crossIce'],
  [/\bwrap[\s-]*around\b|\bwrap\b/, 'wraparound'],
  [/\bscramble\b|\bnet[\s-]*front\b|\bcrash(es|ing)? the net\b|\bgoalmouth\b/, 'scramble'],
  [/\bshoot[\s-]*out\b|\bpenalty shot\b/, 'shootout'],
];

// Places from the shooter's view (facing the net): their left is +y, which is also the goalie's right.
interface Place { re: RegExp; name: string; x: number; y: number; sided: boolean }
const PLACES: readonly Place[] = [
  { re: /\bhigh slot\b/, name: 'the high slot', x: 64, y: 0, sided: false },
  { re: /\bslot\b/, name: 'the slot', x: 74, y: 0, sided: false },
  { re: /\b(doorstep|crease|in tight|in close)\b/, name: 'in close', x: 83, y: 0, sided: false },
  { re: /\b(blue line|point)\b/, name: 'the point', x: 60, y: 18, sided: true },
  { re: /\btop of the (left |right )?circle\b/, name: 'the top of the circle', x: 61, y: 21, sided: true },
  { re: /\b(circle|dot|faceoff)\b/, name: 'the circle', x: 69, y: 22, sided: true },
  { re: /\b(half[\s-]*wall|boards)\b/, name: 'the half wall', x: 66, y: 32, sided: true },
  { re: /\b(goal line|bad angle|sharp angle)\b/, name: 'a sharp angle', x: 84, y: 12, sided: true },
  { re: /\bbreakaway\b/, name: 'a breakaway', x: 78, y: 0, sided: false },
];

const TYPES: readonly (readonly [RegExp, ShotType])[] = [
  [/\bslap\s*shot\b|\bslapper\b|\bslap\b|\bclapper\b/, 'slap'],
  [/\bsnap\s*shot\b|\bsnap\b/, 'snap'],
  [/\bwrist\s*shot\b|\bwrister\b|\bwrist\b/, 'wrist'],
  [/\bbackhand(er)?\b/, 'backhand'],
];

const TENDENCY: readonly (readonly [RegExp, Tendency, string])[] = [
  [/\bglove\s*(side\s*)?(high|top)\b|\bhigh glove\b/, 'gloveHigh', 'glove high'],
  [/\bblocker\s*(side\s*)?(high|top)\b|\bhigh blocker\b/, 'blockerHigh', 'blocker high'],
  [/\bfive[\s-]*hole\b|\bbetween the (legs|pads)\b/, 'fiveHole', 'five-hole'],
  [/\bfar (side|post)\b/, 'farSide', 'far side'],
  [/\blow\b|\bpads\b/, 'low', 'low'],
];
const TARGETS: readonly (readonly [RegExp, { y: number; z: number }, string])[] = [
  [/\bglove\s*(side\s*)?low\b|\blow glove\b/, { y: -2.4, z: 0.4 }, 'glove low'],
  [/\bblocker\s*(side\s*)?low\b|\blow blocker\b/, { y: 2.4, z: 0.4 }, 'blocker low'],
  [/\btop shelf\b|\bbar down\b|\bupstairs\b/, { y: 0, z: 3.5 }, 'top shelf'],
];

const has = (t: string, re: RegExp) => re.test(t);

/** Parse a description. `catches` is the goalie's hand: which side "glove low" is. Returns an error message when nothing in it was understood. */
export function parsePlayText(input: string, catches: Catches = 'L'): ParsedText | string {
  const t = ` ${input.toLowerCase().replace(/[^a-z0-9.\s-]/g, ' ')} `;
  const understood: string[] = [];
  const shot: SharedShot = { shotType: null, speedMph: null, target: null, puckMotion: null };

  const preset = PLAYS.find(([re]) => has(t, re))?.[1] ?? null;
  const place = PLACES.find((p) => has(t, p.re)) ?? null;
  // "left" and "right" are the shooter's (facing the net); "glove side" and "blocker side" describe targets instead.
  const side = /\bright\b/.test(t.replace(/\b(glove|blocker) side\b/g, '')) ? -1 : /\bleft\b/.test(t) ? 1 : 1;
  const oneTimer = has(t, /\bone[\s-]*timer\b|\bone[\s-]*t\b/);

  let play: Play;
  if (preset) {
    play = structuredClone(PLAY_PRESETS[preset]);
    understood.push(play.name);
    if (place) understood.push(`(${place.name} ignored: the ${play.name.toLowerCase()} sets the positions)`);
  } else {
    // A single shooter skating to the place (default: the slot), or receiving a pass there for a one-timer.
    const p = place ?? PLACES[1]!;
    const x = p.x, y = p.sided ? side * p.y : 0;
    understood.push(`shot from ${p.sided ? (side > 0 ? 'the left ' : 'the right ') : ''}${p.name.replace(/^the /, '')}`);
    if (oneTimer) {
      const py = y === 0 ? -18 : -Math.sign(y) * 20;
      play = {
        name: 'One-timer', carrier: 'A2',
        skaters: [
          { id: 'A1', team: 'att', path: [{ x: x - 2, y, t: 0 }, { x, y, t: 0.8 }] },
          { id: 'A2', team: 'att', path: [{ x: x - 4, y: py, t: 0 }, { x: x - 3, y: py, t: 0.8 }] },
        ],
        events: [{ kind: 'pass', t: 0.6, from: 'A2', to: 'A1' }, { kind: 'shot', t: 0.7, by: 'A1' }],
        shooter: { skill: 3, tendency: 'mixed' }, random: { pos: 1.5, time: 0.15 },
      };
      understood.push('one-timer');
    } else {
      const far = p.name === 'a breakaway' ? 40 : 12;
      play = {
        name: `Shot from ${p.name.replace(/^the /, '')}`, carrier: 'A1',
        skaters: [{ id: 'A1', team: 'att', path: [{ x: x - far, y: y * 0.8, t: 0 }, { x, y, t: p.name === 'a breakaway' ? 2.2 : 1.2 }] }],
        events: [{ kind: 'shot', t: p.name === 'a breakaway' ? 2.3 : 1.3, by: 'A1' }],
        shooter: { skill: 3, tendency: 'mixed' }, random: { pos: 1.5, time: 0.15 },
      };
    }
  }
  const shotEv = play.events.find((e) => e.kind === 'shot') as Extract<PlayEvent, { kind: 'shot' }>;
  const shooterAt = (dt: number) => Math.max(0, Math.round((shotEv.t - dt) * 20) / 20);

  const type = TYPES.find(([re]) => has(t, re))?.[1] ?? null;
  if (type) { shot.shotType = type; understood.push(`${type} shot`); }
  const mph = /\b(\d{2,3})\s*(mph|miles)\b/.exec(t);
  if (mph) {
    const v = Number(mph[1]);
    if (v >= 20 && v <= 120) { shot.speedMph = v; understood.push(`${v} mph`); }
  }
  const target = TARGETS.find(([re]) => has(t, re));
  if (target) { shot.target = catches === 'R' ? { ...target[1], y: -target[1].y } : target[1]; understood.push(`aimed ${target[2]}`); }
  else {
    const tend = TENDENCY.find(([re]) => has(t, re));
    if (tend) { play.shooter.tendency = tend[1]; understood.push(`likes ${tend[2]}`); }
  }
  if (has(t, /\bknuckl(e|er|ing)\b/)) { shot.puckMotion = 'knuckle' satisfies PuckMotion; understood.push('knuckling puck'); }
  else if (has(t, /\bwobbl(e|y|ing)\b|\bflutter/)) { shot.puckMotion = 'wobble'; understood.push('wobbling puck'); }
  if (has(t, /\b(sniper|elite|skilled|great shooter)\b/)) { play.shooter.skill = 5; understood.push('skilled shooter'); }
  else if (has(t, /\b(weak|beginner|bad|poor) shooter\b|\bbeginner\b/)) { play.shooter.skill = 1; understood.push('weak shooter'); }

  const ids = new Set(play.skaters.map((s) => s.id));
  const free = (prefix: string) => { for (let i = 1; ; i++) if (!ids.has(`${prefix}${i}`)) { ids.add(`${prefix}${i}`); return `${prefix}${i}`; } };
  const rel = (() => {
    const s = play.skaters.find((k) => k.id === shotEv.by)!;
    const w = s.path[s.path.length - 1]!;
    return { x: w.x, y: w.y };
  })();
  if (has(t, /\bdeke(s|d)?\b|\bdangle/)) {
    play.events.unshift({ kind: 'deke', t: shooterAt(0.4), by: shotEv.by, dy: rel.y > 0 ? -3 : 3, chance: 1 });
    understood.push('deke');
  }
  if (has(t, /\bfake(s|d)?\b|\bshot fake\b/)) {
    play.events.unshift({ kind: 'fake', t: shooterAt(0.7), by: shotEv.by, chance: 1 });
    understood.push('shot fake');
  }
  if (has(t, /\bscreen(ed|s)?\b|\btraffic\b/) && play.skaters.length < 10 && preset !== 'scramble' && preset !== 'powerPlay') {
    play.skaters.push({ id: free('A'), team: 'att', path: [{ x: 81, y: rel.y > 0 ? 1.5 : -1.5, t: 0 }] });
    understood.push('screen in front');
  }
  if (has(t, /\bblock(s|ed|er|ing)?\b|\bshot[\s-]*block/) && play.skaters.length < 10) {
    play.skaters.push({ id: free('D'), team: 'def', job: 'block', path: [{ x: Math.min(86, rel.x + 9), y: rel.y * 0.5, t: 0 }] });
    understood.push('defender blocking the shot');
  }
  if (has(t, /\b(cover(s|ing)?|take(s)? away|cut(s)? off) the (pass|lane|passing lane)\b/) && play.skaters.length < 10) {
    play.skaters.push({ id: free('D'), team: 'def', job: 'lane', path: [{ x: Math.min(86, rel.x + 6), y: 0, t: 0 }] });
    understood.push('defender covering the pass');
  }
  if (has(t, /\b(tip|tipped|deflect|deflection|redirect)\b/)) understood.push('(tips and deflections: use Traffic in Shot setup; plays don\'t tip)');
  if (has(t, /\b(random|vary|varied|different every time)\b/)) {
    play.random = { pos: Math.max(play.random.pos, 3), time: Math.max(play.random.time, 0.3) };
    understood.push('more randomness');
  }

  const real = understood.filter((u) => !u.startsWith('('));
  if (!preset && !place && real.length <= 1) return "Couldn't find a play, a place or a shot in that. Try: \"2-on-1, snap shot glove high\" or \"one-timer from the left circle\".";
  return { play, shot, understood };
}
