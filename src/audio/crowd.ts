// Crowd noise synthesized from filtered noise: a murmur that swells as a shot builds, and a reaction to how it ends.
// The crowd is the goalie's home crowd: saves get a cheer, goals a groan, posts an "ooh".
import { audioParts } from './sfx';

let bed: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
let level = -1; // last tension sent
let lastLoud = -1; // last loudness sent: a change in either moves the bed, so the ramp is only touched when it changes

const BED_BASE = 0.05;
const BED_SWELL = 0.12;

/** Call every frame: starts or stops the murmur and sets how tense it sounds (0 calm .. 1 shot in the air). */
export function crowdFrame(on: boolean, tension: number, loud = 1): void {
  const a = audioParts();
  if (!on || loud <= 0 || !a) {
    if (bed) stop();
    return;
  }
  if (!bed) {
    const src = a.ctx.createBufferSource();
    src.buffer = a.noise;
    src.loop = true;
    src.playbackRate.value = 0.5;
    const f = a.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 700;
    f.Q.value = 0.5;
    const gain = a.ctx.createGain();
    gain.gain.value = 0.0001;
    src.connect(f);
    f.connect(gain);
    gain.connect(a.master);
    src.start();
    bed = { src, gain };
    level = -1;
    lastLoud = -1;
  }
  if (tension !== level || loud !== lastLoud) {
    level = tension;
    lastLoud = loud;
    bed.gain.gain.setTargetAtTime((BED_BASE + BED_SWELL * tension) * loud, a.ctx.currentTime, 0.4);
  }
}

function stop(): void {
  const a = audioParts();
  if (bed && a) {
    bed.gain.gain.setTargetAtTime(0.0001, a.ctx.currentTime, 0.2);
    bed.src.stop(a.ctx.currentTime + 1);
  } else bed?.src.stop();
  bed = null;
}

function swell(freq: number, sweepTo: number, peak: number, attack: number, decay: number): void {
  if (peak <= 0) return;
  const a = audioParts();
  if (!a) return;
  const c = a.ctx, t = c.currentTime;
  const src = c.createBufferSource();
  src.buffer = a.noise;
  src.loop = true;
  const f = c.createBiquadFilter();
  f.type = 'bandpass';
  f.Q.value = 0.8;
  f.frequency.setValueAtTime(freq, t);
  f.frequency.exponentialRampToValueAtTime(sweepTo, t + attack + decay);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  src.connect(f);
  f.connect(g);
  g.connect(a.master);
  src.start();
  src.stop(t + attack + decay + 0.05);
}

/** The crowd's reaction to how the shot ended. `big` adds an audible gasp/roar for glove robberies & poke checks. */
export function crowdReact(outcome: 'save' | 'goal' | 'homeGoal' | 'post' | 'crossbar' | 'miss', loud = 1, big = false): void {
  if (outcome === 'save') {
    if (big) {
      swell(380, 960, 0.34 * loud, 0.05, 0.55); // "OH!" gasp on big robbery
      swell(1500, 2100, 0.42 * loud, 0.1, 1.9); // louder sustained roar
      swell(520, 720, 0.24 * loud, 0.12, 1.5);
    } else {
      swell(1400, 1800, 0.35 * loud, 0.08, 1.6); // cheer
      swell(500, 650, 0.2 * loud, 0.1, 1.2);
    }
  } else if (outcome === 'homeGoal') {
    // Full home-arena eruption when the home team scores, dying down over 5 seconds like the crowd you see.
    swell(1450, 2250, 0.48 * loud, 0.08, 4.9);
    swell(520, 820, 0.32 * loud, 0.12, 4.6);
  } else if (outcome === 'goal') {
    // Away goal against the home goalie: home crowd groans with only muted scattered away cheers.
    swell(550, 220, 0.3 * loud, 0.15, 1.3);
  } else if (outcome === 'post' || outcome === 'crossbar') swell(350, 800, 0.3 * loud, 0.1, 0.9); // ooh
}

/** Classic 6-note hockey arena organ charge sting + subtle goalie chant pulse on 3+ save streaks. */
export function playOrganCharge(loud = 1): void {
  if (loud <= 0) return;
  const a = audioParts();
  if (!a) return;
  const c = a.ctx, t0 = c.currentTime + 0.18;
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 1650;
  lp.connect(a.master);
  // G4 - C5 - E5 - G5 - E5 - G5
  const notes: readonly [number, number, number][] = [
    [392.0, 0.0, 0.11], [523.25, 0.12, 0.11], [659.25, 0.24, 0.11],
    [783.99, 0.36, 0.22], [659.25, 0.60, 0.11], [783.99, 0.72, 0.38],
  ];
  for (const [freq, off, dur] of notes) {
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0 + off);
    g.gain.exponentialRampToValueAtTime(0.09 * loud, t0 + off + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + off + dur);
    g.connect(lp);
    for (const det of [-3, 3]) {
      const o = c.createOscillator();
      o.type = 'triangle';
      o.frequency.value = freq;
      o.detune.value = det;
      o.connect(g);
      o.start(t0 + off);
      o.stop(t0 + off + dur + 0.03);
    }
  }
  // Rhythmic crowd chant swell after the organ sting
  swell(900, 1250, 0.22 * loud, 0.25, 1.1);
}
