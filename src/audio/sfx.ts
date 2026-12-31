// Sounds synthesized with Web Audio: no audio files.
import type { Placement } from './spatial';

type Kind = 'stick' | 'puck' | 'post' | 'skate' | 'net' | 'board' | 'whistle';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noise: AudioBuffer | null = null;
/** Where the current event's nodes connect: the master bus, or a panned bus for a placed sound. */
let dest: AudioNode | null = null;
const MASTER_LEVEL = 0.6;
let volume = 1;

/** The running context, master bus and noise buffer, for the crowd. Null before unlockAudio or while suspended. */
const parts = { ctx: null as unknown as AudioContext, master: null as unknown as GainNode, noise: null as unknown as AudioBuffer };
export function audioParts(): typeof parts | null {
  if (!ctx || !master || !noise || ctx.state !== 'running') return null;
  parts.ctx = ctx; parts.master = master; parts.noise = noise;
  return parts;
}

/** Overall volume, 0..1. */
export function setVolume(v: number): void {
  volume = Math.max(0, Math.min(1, Number.isFinite(v) ? v : 1));
  if (ctx && master) master.gain.setTargetAtTime(MASTER_LEVEL * volume, ctx.currentTime, 0.02);
}

/** Create or resume the audio context. Call from a user gesture. */
export function unlockAudio(): void {
  if (!ctx) {
    try { ctx = new AudioContext(); } catch { return; } // no sound in this browser: play on without it
    master = ctx.createGain();
    master.gain.value = MASTER_LEVEL * volume;
    master.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    let s = 1;
    for (let i = 0; i < d.length; i++) {
      s = (s * 16807) % 2147483647;
      d[i] = (s / 2147483647) * 2 - 1;
    }
    // A hidden tab gets no frames, so nothing would stop the crowd loop: suspend all sound instead.
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) void ctx?.suspend();
      else void ctx?.resume();
    });
  }
  if (ctx.state === 'suspended') void ctx.resume();
}

function env(c: AudioContext, peak: number, attack: number, decay: number): GainNode {
  const g = c.createGain();
  const t = c.currentTime;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  g.connect(dest ?? master!);
  return g;
}

function noiseBurst(c: AudioContext, type: BiquadFilterType, freq: number, q: number, peak: number, attack: number, decay: number, sweepTo?: number): void {
  const src = c.createBufferSource();
  src.buffer = noise;
  src.playbackRate.value = 0.7 + Math.random() * 0.6;
  const f = c.createBiquadFilter();
  f.type = type;
  f.frequency.setValueAtTime(freq, c.currentTime);
  if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, c.currentTime + attack + decay);
  f.Q.value = q;
  src.connect(f);
  f.connect(env(c, peak, attack, decay));
  src.start();
  src.stop(c.currentTime + attack + decay + 0.05);
}

function tone(c: AudioContext, freq: number, peak: number, attack: number, decay: number, type: OscillatorType = 'sine', bendTo?: number): void {
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, c.currentTime);
  if (bendTo) o.frequency.exponentialRampToValueAtTime(bendTo, c.currentTime + attack + decay);
  o.connect(env(c, peak, attack, decay));
  o.start();
  o.stop(c.currentTime + attack + decay + 0.05);
}

/** Play a sim sound. With a placement it is panned, quieter with distance, and muffled from behind. */
export function playEvent(kind: Kind, strength: number, at?: Placement): void {
  const c = ctx;
  if (!c || !master || c.state !== 'running') return;
  const s = Math.max(0.05, Math.min(1, strength));
  dest = null;
  if (at) {
    const g = c.createGain();
    g.gain.value = at.gain;
    const p = c.createStereoPanner();
    p.pan.value = at.pan;
    g.connect(p);
    if (at.behind) {
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2500;
      p.connect(lp);
      lp.connect(master);
    } else p.connect(master);
    dest = g;
  }
  // Subtle organic pitch jitter (+/- 6%) so rapid passes, rebounds, and scrapes never sound mechanically identical.
  const pitch = 0.94 + Math.random() * 0.12;
  switch (kind) {
    case 'stick': // crack of the stick on the puck and ice
      noiseBurst(c, 'highpass', 1800 * pitch, 0.7, 0.5 + 0.5 * s, 0.002, 0.05 + 0.06 * s);
      tone(c, 160 * pitch, 0.35 * s + 0.1, 0.002, 0.08, 'triangle', 70 * pitch);
      break;
    case 'puck': // rubber on padding + crisp leather/pad slap transient on hard saves
      noiseBurst(c, 'lowpass', 720 * pitch, 1, 0.3 + 0.6 * s, 0.002, 0.09);
      tone(c, 190 * pitch, 0.2 + 0.4 * s, 0.002, 0.1, 'sine', 90 * pitch);
      if (s > 0.58) noiseBurst(c, 'bandpass', 2350 * pitch, 1.4, 0.24 * s, 0.001, 0.032);
      break;
    case 'post': // metallic ring
      for (const [f, a, d] of [[1180, 0.4, 1.1], [2710, 0.25, 0.8], [3960, 0.18, 0.6], [5230, 0.12, 0.45]] as const) {
        tone(c, f, a * (0.4 + 0.6 * s), 0.001, d);
      }
      noiseBurst(c, 'highpass', 3000, 0.5, 0.4 * s, 0.001, 0.03);
      break;
    case 'skate': // blade scrape
      noiseBurst(c, 'bandpass', 4200, 1.2, 0.12 + 0.25 * s, 0.02, 0.18 + 0.12 * s, 2200);
      break;
    case 'board': // puck off the boards: low thud with a rattle of glass
      noiseBurst(c, 'lowpass', 400, 1, 0.4 + 0.5 * s, 0.003, 0.16);
      tone(c, 95, 0.3 + 0.4 * s, 0.003, 0.18, 'sine', 60);
      break;
    case 'net': // puck into the mesh
      noiseBurst(c, 'bandpass', 900, 0.8, 0.35, 0.01, 0.25, 400);
      break;
    case 'whistle': { // referee pea-whistle: dual-tone with fast trill
      const g = env(c, 0.22 * s + 0.08, 0.015, 0.42);
      const lfo = c.createOscillator(), lfoG = c.createGain();
      lfo.frequency.value = 28; lfoG.gain.value = 0.08 * s + 0.03;
      lfo.connect(lfoG); lfoG.connect(g.gain);
      for (const f of [2820, 3120]) {
        const o = c.createOscillator();
        o.frequency.value = f;
        o.connect(g);
        o.start(); o.stop(c.currentTime + 0.48);
      }
      lfo.start(); lfo.stop(c.currentTime + 0.48);
      break;
    }
  }
}

let horn: { oscs: OscillatorNode[]; gain: GainNode } | null = null;

export const HORN_S = 4;

/** Start the arena goal horn; it ends after HORN_S, or sooner with stopGoalHorn(). */
export function startGoalHorn(): void {
  const c = ctx;
  if (!c || !master || c.state !== 'running') return;
  stopGoalHorn();
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass'; lp.frequency.value = 520; lp.Q.value = 1.4;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, c.currentTime);
  g.gain.exponentialRampToValueAtTime(0.36, c.currentTime + 0.08);
  g.gain.setValueAtTime(0.36, c.currentTime + HORN_S - 0.14);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + HORN_S);
  lp.connect(g); g.connect(master);
  const oscs = [116.5, 146.8, 185.0].map((f) => {
    const o = c.createOscillator();
    o.type = 'sawtooth'; o.frequency.value = f;
    o.connect(lp); o.start(); o.stop(c.currentTime + HORN_S);
    return o;
  });
  horn = { oscs, gain: g };
}

/** Fade out and stop the goal horn cleanly. */
export function stopGoalHorn(): void {
  if (!horn || !ctx) { horn = null; return; }
  const h = horn; horn = null;
  const t = ctx.currentTime;
  h.gain.gain.cancelScheduledValues(t);
  h.gain.gain.setValueAtTime(Math.max(0.0001, h.gain.gain.value), t);
  h.gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
  for (const o of h.oscs) { try { o.stop(t + 0.16); } catch { /* already stopped */ } }
}
