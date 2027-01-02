import type { Catches } from '../sim/config';
import { KEY } from '../sim/input';
import { makeScenario, type Scenario } from '../sim/scenario';
import type { ShotResult } from '../sim/sim';
import { keyLabel, padLabel, pauseKeys, type KeyAction, type KeyBindings, type PadAction, type PadBindings } from './bindings';

// What the controls tutorial teaches: one control a step, then three practice shots. Tutorial.tsx draws it.

export type Device = 'keyboard' | 'touch' | 'gamepad';
/** What the player did in one tick (or by pressing a menu-type control). `first`: the step's first part is done. */
export interface Did { keys: number; aimX: number; press: 'replay' | 'next' | null; paused: boolean; first: boolean }
/** One part of a step: the keys or buttons it shows, and how to tell it was done. */
export interface Part { show: string[]; saw: (d: Did) => boolean }
export interface Step {
  title: string;
  /** What to do, when to use it, and the clearer hint shown when it takes a while. */
  text: string;
  when: string;
  hint: string;
  parts: Part[];
  /** Touch controls to light up: 'stick' or a button's label. */
  touch: string[];
}

const TOUCH_LABEL: Record<PadAction, string> = {
  butterfly: 'Butterfly', tpush: 'T-push', postL: 'Post L', postR: 'Post R', stand: 'Stand',
  cover: 'Glove / Cover', replay: 'Replay', next: 'Next',
};
const held = (bit: number) => (d: Did) => (d.keys & bit) !== 0;
const names = (labels: string[]) => [...new Set(labels)].join(' or ');
const UNSET = 'not set';

/** The steps in the words of the controls in use, with the player's own keys and buttons. `manual`: the hands follow the mouse, finger or right stick. */
export function controlSteps(device: Device, keys: KeyBindings, pad: PadBindings, manual: boolean, catches: Catches = 'L'): Step[] {
  const right = catches === 'R';
  const key = (a: KeyAction) => names(keys[a].map(keyLabel)) || UNSET;
  const side = `${names(keys.left.slice(0, 1).map(keyLabel)) || UNSET} or ${names(keys.right.slice(0, 1).map(keyLabel)) || UNSET}`;
  const btn = (a: PadAction) => (device === 'touch' ? TOUCH_LABEL[a] : device === 'gamepad' ? names(pad[a].map(padLabel)) || UNSET : key(a));
  const kb = device === 'keyboard', touch = device === 'touch';
  const stick = touch ? 'round stick' : 'left stick';
  const Stick = touch ? 'Stick' : 'Left stick';
  /** Where to find a button, for the hint. */
  const find = (a: PadAction) => btn(a) === UNSET ? `This control has no ${kb ? 'key' : 'button'}. Set one in Settings, Controls, or skip this step.`
    : touch ? `Press the glowing ${btn(a)} button.` : `Find ${btn(a)} on your ${kb ? 'keyboard' : 'gamepad'}.`;
  const move = (a: KeyAction, b: KeyAction) => key(a) === UNSET || key(b) === UNSET ? 'This control has no key. Set one in Settings, Controls, or skip this step.'
    : `Hold ${key(a)} for a second and let go. Then do the same with ${key(b)}.`;
  const hold = (title: string, a: PadAction, bit: number, text: string, when: string, more: string): Step => ({
    title, text, when, hint: `${find(a)}${btn(a) === UNSET ? '' : ` ${more}`}`, parts: [{ show: [btn(a)], saw: held(bit) }], touch: [btn(a)],
  });
  return [
    {
      title: 'Move side to side',
      text: kb ? `Hold ${key('left')} to slide left. Then hold ${key('right')} to slide right.` : `Push the ${stick} left. Then push it right.`,
      when: 'Use it to stay between the puck and your net.',
      hint: kb ? move('left', 'right') : touch ? 'Put your thumb on the glowing round stick. Slide it left, then right.' : 'Tilt the left stick all the way left. Then tilt it all the way right.',
      parts: [{ show: [kb ? key('left') : `${Stick} left`], saw: held(KEY.LEFT) }, { show: [kb ? key('right') : `${Stick} right`], saw: held(KEY.RIGHT) }],
      touch: ['stick'],
    },
    {
      title: 'Move out and back',
      text: `${kb ? `Hold ${key('out')} to come out. Then hold ${key('in')} to go back` : `Push the ${stick} up to come out. Then pull it down to go back`} into the crease, the blue area in front of your net.`,
      when: 'Coming out hides more of the net from the shooter.',
      hint: kb ? move('out', 'in') : touch ? 'Put your thumb on the glowing round stick. Slide it up, then down.' : 'Tilt the left stick all the way up. Then tilt it all the way down.',
      parts: [{ show: [kb ? key('out') : `${Stick} up`], saw: held(KEY.OUT) }, { show: [kb ? key('in') : `${Stick} down`], saw: held(KEY.IN) }],
      touch: ['stick'],
    },
    {
      title: 'T-push',
      text: `Hold ${btn('tpush')} and ${kb ? side : `push the ${stick} left or right`} at the same time. A T-push is one strong push off a skate.`,
      when: 'Use it to cross the net fast after a pass.',
      hint: btn('tpush') === UNSET ? find('tpush') : kb ? `Keep ${btn('tpush')} down with one finger. Then hold ${side} as well.` : `Keep ${btn('tpush')} down with one thumb. Then push the ${stick} to one side with the other.`,
      parts: [{ show: [btn('tpush'), kb ? side : `${Stick} to a side`], saw: (d) => (d.keys & KEY.TPUSH) !== 0 && (d.keys & (KEY.LEFT | KEY.RIGHT)) !== 0 }],
      touch: ['T-push', 'stick'],
    },
    hold('Butterfly', 'butterfly', KEY.BUTTERFLY, `Hold ${btn('butterfly')} to drop into the butterfly: on your knees, pads flat on the ice. Let go to get up.`, 'Use it to stop low shots.', 'Hold it down and watch your pads drop.'),
    manual ? {
      title: 'Glove and blocker',
      text: `${kb ? 'Move the mouse' : touch ? 'Drag on the view' : 'Push the right stick'} ${right ? 'left for your blocker, the flat pad on your stick hand. Then go right for your glove, the hand that catches.' : 'left for your glove, the hand that catches. Then go right for your blocker, the flat pad on your stick hand.'}`,
      when: 'Put a hand where the puck is going.',
      hint: kb ? 'Move the mouse to the left edge of the screen. Then move it to the right edge.' : touch ? 'Put a finger in the middle of the ice, away from the buttons. Slide it left, then right.' : 'Tilt the right stick all the way left. Then tilt it all the way right.',
      parts: [{ show: [kb ? 'Mouse left' : touch ? 'Drag left' : 'Right stick left'], saw: (d) => d.aimX < -0.3 }, { show: [kb ? 'Mouse right' : touch ? 'Drag right' : 'Right stick right'], saw: (d) => d.aimX > 0.3 }],
      touch: [],
    } : hold('Glove and blocker', 'cover', KEY.COVER, `Press ${btn('cover')}. Your glove (the hand that catches) or your blocker (the flat pad on your stick hand) reaches for the puck.`, 'Press it as a high shot comes. Near a loose puck, it covers the puck.', 'One quick press is enough.'),
    hold('Seal the left post', 'postL', KEY.POST_L, `Hold ${btn('postL')} to press against the left post. The posts are the red pipes at each side of your net.`, 'Use it when the puck is low on your left, near the net.', 'Hold it down until you lean on the post.'),
    hold('Seal the right post', 'postR', KEY.POST_R, `Hold ${btn('postR')} to press against the right post.`, 'Use it when the puck is low on your right, near the net.', 'Hold it down until you lean on the post.'),
    {
      title: 'Stand and crouch',
      text: `Press ${btn('stand')} to stand tall. Press it again to crouch.`,
      when: 'Stand to see over players. Crouch to be ready to move.',
      hint: `${find('stand')}${btn('stand') === UNSET ? '' : ' Press it once and wait a moment. Then press it once more.'}`,
      parts: [{ show: [btn('stand')], saw: held(KEY.STAND) }, { show: [`${btn('stand')} again`], saw: (d) => d.first && (d.keys & KEY.STAND) === 0 }],
      touch: ['Stand'],
    },
    {
      title: 'Replay', text: `Press ${btn('replay')}. After a shot, it shows you the shot again.`, when: 'Use it to see how a goal got past you.',
      hint: find('replay'), parts: [{ show: [btn('replay')], saw: (d) => d.press === 'replay' }], touch: ['Replay'],
    },
    {
      title: 'Next shot', text: `Press ${btn('next')}. After a shot, it brings the next one.`, when: 'Press it when you are ready. Nobody shoots until you do.',
      hint: find('next'), parts: [{ show: [btn('next')], saw: (d) => d.press === 'next' }], touch: ['Next'],
    },
    {
      title: 'Pause', text: `Press ${kb ? pauseKeys(keys) : touch ? 'Pause' : 'Start'} to stop play. Then choose Resume.`, when: 'You can pause at any time. Settings is there too.',
      hint: `${kb ? 'Esc is at the top left of your keyboard.' : touch ? 'Press the glowing Pause button.' : 'Start is one of the small buttons in the middle of your gamepad.'} A menu opens: choose Resume in it.`,
      parts: [{ show: [kb ? pauseKeys(keys) : touch ? 'Pause' : 'Start'], saw: (d) => d.paused }], touch: ['Pause'],
    },
  ];
}

export interface Practice { title: string; text: string; scenario: Scenario; seed: number; touch: string[]; goalTip: string }

/** Slow shots that the move just taught stops (tests/ui/tutorial.test.ts plays them). */
export function practiceShots(device: Device, keys: KeyBindings, pad: PadBindings, manual: boolean, goalieHeightFt: number, goalieCatches: Catches = 'L'): Practice[] {
  const gloveSide = goalieCatches === 'R' ? 'right' : 'left';
  const [side, , , fly, glove] = controlSteps(device, keys, pad, manual, goalieCatches);
  const shot = (o: Partial<Scenario>): Scenario => ({ ...makeScenario('slot', 'youth'), shotType: 'wrist', handedness: 'L', traffic: 'none', puckMotion: 'clean', readySeconds: 1.5, goalieHeightFt, goalieCatches, ...o });
  const g = glove!.parts[0]!.show[0]!, b = fly!.parts[0]!.show[0]!, r = side!.parts[1]!.show[0]!;
  return [
    {
      title: 'Practice: glove', touch: glove!.touch, seed: 1,
      text: manual ? `A slow, high shot is coming to your glove side, on your ${gloveSide}. Put your glove in front of it.` : `A slow, high shot is coming to your glove side. Stay where you are. When the puck leaves the stick, press ${g}.`,
      goalTip: manual ? `Move your glove up and to the ${gloveSide} before the puck gets to you.` : `Wait until the puck leaves the stick, then press ${g} at once.`,
      scenario: shot({ speedMph: 42, release: { x: 62, y: 0 }, target: { y: goalieCatches === 'R' ? 2.4 : -2.4, z: 3.3 } }),
    },
    {
      title: 'Practice: butterfly', touch: fly!.touch, seed: 1,
      text: `A slow shot is coming along the ice, straight at you. Hold ${b} when the puck leaves the stick, and keep it down.`,
      goalTip: `Hold ${b} a little earlier, and do not let go until the puck stops.`,
      scenario: shot({ speedMph: 36, release: { x: 62, y: 0 }, target: { y: 0, z: 0.3 } }),
    },
    {
      title: 'Practice: moving across', touch: side!.touch, seed: 1,
      text: `The shooter is on your right. ${device === 'keyboard' ? `Tap or hold ${r}` : `Push the ${device === 'touch' ? 'round' : 'left'} stick right`} until you are between the puck and your net. Then stop and let the puck hit you.`,
      goalTip: 'Move right for about half a second, then stop. If you go too far, the other side is open.',
      scenario: shot({ speedMph: 36, release: { x: 64, y: 14 }, target: { y: goalieCatches === 'R' ? 1.75 : 1.9, z: 1.6 } }), // a little nearer for a short goalie without the blocker on that side
    },
  ];
}

export const CONTROL_STEPS = 11, TUTORIAL_STEPS = CONTROL_STEPS + 3;

/** What happened on a practice shot, in plain words. */
export function practiceResult(r: Pick<ShotResult, 'outcome'>, p: Practice): string {
  if (r.outcome === 'save') return 'You stopped it. Well done!';
  if (r.outcome === 'goal') return `It went in. ${p.goalTip}`;
  return r.outcome === 'miss' ? 'It missed the net.' : 'It hit the frame of the net and stayed out.';
}
