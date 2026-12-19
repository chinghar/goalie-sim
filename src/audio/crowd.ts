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

/** The crowd's reaction to how the shot ended. */
export function crowdReact(outcome: 'save' | 'goal' | 'post' | 'crossbar' | 'miss', loud = 1): void {
  if (outcome === 'save') {
    swell(1400, 1800, 0.35 * loud, 0.08, 1.6); // cheer
    swell(500, 650, 0.2 * loud, 0.1, 1.2);
  } else if (outcome === 'goal') swell(550, 220, 0.3 * loud, 0.15, 1.3); // groan
  else if (outcome === 'post' || outcome === 'crossbar') swell(350, 800, 0.3 * loud, 0.1, 0.9); // ooh
}
