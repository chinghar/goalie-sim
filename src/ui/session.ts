import type { WebGLRenderer } from 'three';
import { crowdFrame, crowdReact, playOrganCharge } from '../audio/crowd';
import { playEvent, setVolume, startGoalHorn, stopGoalHorn } from '../audio/sfx';
import { place, type Placement } from '../audio/spatial';
import { currentArena } from './arena';
import { calloutAfterStep } from './callouts';
import { CAPTION, clearCaptions, pushCaption } from './captions';
import type { Analysis } from '../sim/analysis';
let analyzeShotFn: ((sim: Sim) => Analysis | null) | null = null;
const loadAnalysis = () => import('../sim/analysis').then((m) => (analyzeShotFn = m.analyzeShot));
import { AIM_PLANE_DIST, FP_FOV, FP_PITCH } from '../render/coords';
import { AIM_UNITS_PER_FT, DT, TICK_HZ } from '../sim/config';
import { createGoalie, goalieEye } from '../sim/goalie';
import { KEY, type InputFrame, type InputState } from '../sim/input';
import { createCursor, inputAt, recordInput, replaySim, type InputCursor, type Replay } from '../sim/replay';
import { createLeadIn, drawnAs, cutForward, easeGap, IDLE, pictureGap, planForward } from '../sim/leadIn';
import type { Scenario } from '../sim/scenario';
import { openPeriod } from '../sim/playOn';
import { blowDead, createSim, getResult, playsOn, step, type ShotResult, type Sim } from '../sim/sim';
import { addRecord, sessionFor } from './history';
import { makeRecord } from './stats';
import { S_DISCRETE, S_EYE, S_GOALIE, S_SIZE, writeSnapshot } from '../sim/snapshot';
import { LOOK } from '../render/look';
import { clearFeedback, feedbackState, triggerFeedback } from '../render/feedbackState';
import { clearHomeWin, homeWinLevel, startHomeWin } from '../render/homeWin';
import { drawSkating, holdSkating, keepSkating, resetSkating, tickSkating } from '../render/skating';
import { smoothEye } from './comfort';
import { playSpeed, useStore } from './store';

const TRACK_COS = Math.cos((6 * Math.PI) / 180);

/** Runs the sim at 240 Hz against real time, records input, and plays replays. Not React state. */
class Session {
  sim: Sim | null = null;
  mode: 'idle' | 'live' | 'replay' = 'idle';
  lastReplay: Replay | null = null;
  paused = false;
  /** Held action bits (KEY), from the keyboard, a gamepad and the touch controls. */
  keys = 0;
  padKeys = 0;
  touchKeys = 0;
  vrKeys = 0;
  /** Bits pressed since the last tick: a press shorter than a drawn frame still counts for one tick. */
  private fresh = 0;
  /** WebXR tracked-hand aim target (written in-place by VrRig when VR is active). */
  vrAim = { active: false, lat: 0, h: 0 };
  stand = false;
  pointerX = 0;
  pointerY = 0;
  pointerMoved = false;
  aspect = 1.6;
  replaySpeed: 1 | 0.5 | 0.25 = 1;
  /** The 3D view's canvas and renderer, for clip export and WebXR VR (set by src/render/ClipTap.tsx). */
  glCanvas: HTMLCanvasElement | null = null;
  gl: WebGLRenderer | null = null;
  /** Label saved with each live shot in the history (mode or drill); null to not record (tutorial). */
  recordAs: string | null = null;
  /** Called once per live shot when its result is known. */
  onLiveResult: ((result: ShotResult, analysis: Analysis | null) => void) | null = null;
  /** The tutorial hears the Replay and Next controls, which have nothing to act on there. */
  onTutorKey: ((what: 'replay' | 'next') => void) | null = null;
  /** Hold the live sim just after the release tick (shot-reading and pick-the-save drills). */
  freezeAtRelease = false;
  /** True while held at release: the sim does not advance. */
  held = false;
  onFreeze: (() => void) | null = null;
  /** Seconds left before play begins, after entering from a menu: until then the sim does not advance. */
  startIn = 0;
  /** Full game: the play shown under that count, on its way into the shot. */
  private opening: Sim | null = null;
  /** Replaces player input for a live tick (pick-the-save autopilot and chosen save). Writes into `out`. */
  script: ((sim: Sim, out: InputState) => void) | null = null;
  /** Puck tracking: ticks the aim stayed on the puck, out of ticks counted. */
  track = { active: false, on: 0, total: 0 };
  /** Live arena momentum: consecutive saves in the current session and current crowd anticipation energy (0..1). */
  saveStreak = 0;
  crowdEnergy = 0;
  /** Full game: how many times faster play runs after a result (fast forward). */
  forward = 1;
  /** Full game: the tick a hurry to the player's team's goal ends at (Infinity: none), and the tick that goal comes (-1 not worked out). */
  private goalAt = Infinity;
  private oursAt = -1;
  /** The game is over and the goalie is on the way to the bench: the camera stays. */
  gone = false;
  /** What is left between the last picture of the play before and this shot's own; null once it is gone. */
  private gap: Float64Array | null = null;
  private gapFrom = 0;
  /** Continuous 3-on-3 sudden-death overtime hook (set lazily by src/ui/overtime.ts). */
  otActive = false;
  otTick: ((dt: number) => void) | null = null;
  private aimDir = new Float64Array(3);
  /** Set by the goal net's drawing: runs after every tick of a goal and says whether the net still moves. */
  goalTick: (() => boolean) | null = null;
  /** How far `view` is from `prev` to `cur`, 0..1. */
  alpha = 0;
  prev = new Float64Array(S_SIZE);
  cur = new Float64Array(S_SIZE);
  view = new Float64Array(S_SIZE);
  /** The drawn first-person eye: `view`'s eye, smoothed when steady camera is on. */
  camEye = new Float64Array(3);
  /** Experimental webcam head tracking offset (written in-place, read by CameraRig with zero allocations). */
  head = { active: false, leanY: 0, leanZ: 0, yaw: 0, pitch: 0 };
  /** Tangent of half the first-person vertical field of view. */
  tanHalfV = Math.tan((FP_FOV * Math.PI) / 360);
  private fovDeg = FP_FOV;
  private log: InputFrame[] = [];
  private cursor: InputCursor | null = null;
  private acc = 0;
  private eventIdx = 0;
  private callout = { rebound: false };
  private placed: Placement = { pan: 0, gain: 1, behind: false };
  private volume = -1;
  private notified = false;
  private input: InputState = { keys: 0, aimLat: 0, aimH: 0 };
  private eye = new Float64Array(3);

  /** Show a shot setup without running it (menu background). */
  preview(scenario: Scenario): void {
    this.sim = createSim(scenario, 1);
    this.mode = 'idle';
    this.reset();
  }

  /** True if play carries on into it, without a cut. */
  startShot(scenario: Scenario, seed: number, recordAs: string | null = null): boolean {
    this.recordAs = recordAs;
    this.held = false;
    this.track.on = 0;
    this.track.total = 0;
    const old = this.sim, was = this.mode === 'live' && old?.playOn?.ready && old.lead?.seed === seed ? this.cur.slice() : null;
    this.sim = createSim(scenario, seed);
    this.opening = null;
    if (!analyzeShotFn) void loadAnalysis();
    this.mode = 'live';
    this.log = [];
    this.lastReplay = { version: 1, seed: this.sim.seed, scenario, inputs: this.log };
    // After a fast forward the goalie stays where the player has them, unless Settings gave them another height or catching hand since.
    if (was && old!.lead!.resumeAt < Infinity && old!.goalie.s === this.sim.goalie.s && old!.goalie.catches === this.sim.goalie.catches) {
      this.sim.goalie = old!.goalie;
      this.lastReplay.goalie = structuredClone(old!.goalie);
    }
    this.reset(!!was);
    if (was) this.flowFrom(old!, was);
    useStore.getState().set({ result: null, analysis: null, replayActive: false, replayResult: null, camera: 'goalie', clip: 'idle', clipFile: null });
    return !!was;
  }

  /** Play after this result, or after the replay on screen, works its way into that shot, which then starts from it without a cut. */
  leadInto(scenario: Scenario, seed: number): boolean {
    if (!this.afterResult()) return false;
    this.sim!.lead = createLeadIn(this.sim!, createSim(scenario, seed));
    return !!this.sim!.lead;
  }

  /** There is a result to play on from. A replay on screen is played to it first. */
  private afterResult(): boolean {
    const sim = this.sim, replay = this.mode === 'replay';
    if (!sim?.shot.play || this.mode === 'idle' || this.otActive || (!replay && !sim.outcome)) return false;
    if (!replay) return true;
    while (!sim.outcome) step(sim, inputAt(this.cursor!, sim.tick));
    this.mode = 'live';
    this.notified = true;
    this.eventIdx = sim.events.length;
    useStore.getState().set({ replayActive: false, replayResult: null, camera: 'goalie', clip: 'idle', clipFile: null });
    return true;
  }

  /** How many goals or attempts the player's team has finished since this result. */
  get oursDone(): number {
    return (this.mode === 'live' && !this.otActive && this.sim?.playOn?.done) || 0;
  }

  /** The player's team does these next, on the ice. False if there is no play to do them in. */
  showOurs(what: readonly ('goal' | 'stop')[]): boolean {
    if (!this.afterResult()) return false;
    const sim = this.sim!;
    if (sim.leaving) { // the next period
      while (!sim.playOn) step(sim, IDLE, true);
      sim.leaving = false;
      sim.goalie = createGoalie(sim.cfg, sim.scenario.goalieHeightFt, sim.scenario.goalieCatches);
      openPeriod(sim.cfg, sim.playOn, sim.playPos!, sim.tick);
    }
    sim.ours = [...sim.ours.slice(0, this.oursDone), ...what];
    return true;
  }

  /** The period or the game is over: everyone goes to the bench, after the team that `won` has celebrated (-1 the player's, 1 the other, 0 nobody yet). */
  leave(won: Sim['won'] = 0): void {
    if (!this.afterResult()) return;
    this.sim!.leaving = true;
    this.sim!.won = won;
    if (won && (won < 0) === !useStore.getState().teamColors?.your.isWhite) this.homeWins();
  }

  /** The team whose arena this is has won: lights, confetti, horn and a crowd on its feet. */
  homeWins(): void {
    startHomeWin();
    const loud = LOOK.arenas[currentArena()].crowdNoise;
    if (loud > 0) crowdReact('homeGoal', loud);
    startGoalHorn();
    pushCaption('[goal horn]', performance.now());
  }

  /** Time is up in the middle of the shot: play stops, and it has no result. */
  timeUp(): void {
    this.notified = true;
    blowDead(this.sim!);
  }

  /** Play after this result does not run out. */
  goOn(): void {
    if (this.sim) this.sim.endless = true;
  }

  /** The tick at which the player's team's next goal comes. */
  private whenOurs(): number {
    if (this.oursAt < 0) {
      const ahead = structuredClone(this.sim!), was = this.oursDone, most = ahead.tick + 60 * TICK_HZ;
      while ((ahead.playOn?.done ?? 0) === was && ahead.tick < most) step(ahead, IDLE, true);
      this.oursAt = ahead.tick;
    }
    return this.oursAt;
  }

  /** Seconds until the player's team's goal or the next shot, once play is on its way there; else -1. */
  get arrivesIn(): number {
    const sim = this.sim, kind = this.mode === 'live' ? sim?.playOn?.kind : null;
    if (!sim || (kind !== 'rush' && kind !== 'lead' && this.oursAt < 0)) return -1;
    if (kind !== 'lead') return Math.max(0, this.whenOurs() - sim.tick) * DT;
    if (sim.lead!.resumeAt === Infinity) planForward(sim, structuredClone(sim));
    return Math.max(0, sim.lead!.readyFrom - sim.tick) * DT;
  }

  /** Hurry to a few seconds before the player's team's next goal or attempt is decided. Does nothing once there. */
  toOurs(speed: number, jump: boolean): void {
    const sim = this.sim!;
    if (this.goalAt === Infinity) {
      this.goalAt = Math.max(sim.tick, this.whenOurs() - sim.cfg.skating.ours.showS * TICK_HZ);
    }
    const until = this.goalAt;
    if (sim.tick >= until) return;
    this.forward = speed;
    if (!jump) return;
    while (sim.tick < until) step(sim, IDLE, true);
    const at = this.oursAt;
    this.reset();
    this.goalAt = until;
    this.oursAt = at;
    this.eventIdx = sim.events.length;
    this.notified = true;
  }

  /** The hurry to it is over (or was not needed): the player's team is about to score. */
  get nearOurs(): boolean {
    return this.mode === 'live' && !!this.sim && this.sim.tick >= this.goalAt;
  }

  /** Hurry to a few seconds before the next shot, `speed` times faster or (`jump`, or play is on its way into it already) at once. Does nothing once there. Returns whether it cut. */
  fastForward(speed: number, jump: boolean): boolean {
    const sim = this.sim!, lead = sim.lead!;
    this.goalAt = Infinity;
    if (sim.tick >= lead.resumeAt) return false;
    const cut = jump || (this.forward === 1 && sim.playOn?.kind === 'lead');
    if (cut) sim.goalie = createGoalie(sim.cfg, sim.scenario.goalieHeightFt, sim.scenario.goalieCatches);
    else if (lead.resumeAt === Infinity) {
      // The goalie glides back to the usual place first, and is not played until the hurry is over.
      const was = this.cur.slice();
      sim.goalie = createGoalie(sim.cfg, sim.scenario.goalieHeightFt, sim.scenario.goalieCatches);
      writeSnapshot(sim, this.cur);
      this.gap = was.map((v, k) => v - this.cur[k]!);
      this.gapFrom = sim.tick;
      this.cur.set(was);
      planForward(sim, structuredClone(sim));
    }
    if (!cut) { this.forward = speed; return false; }
    cutForward(sim);
    this.reset();
    this.eventIdx = sim.events.length;
    this.notified = true;
    return true;
  }

  /** The fast forward is over (or was not needed): the player has the goalie until the next shot. */
  get forwarded(): boolean {
    const sim = this.sim;
    return this.mode === 'live' && !!sim?.lead && sim.tick >= sim.lead.resumeAt;
  }

  /** The shot just started carries on from `old`, last seen as `was`: same places, same strides. */
  private flowFrom(old: Sim, was: Float64Array): void {
    const sim = this.sim!, lead = old.lead!, a = old.shot.play!, b = sim.shot.play!;
    this.gap = pictureGap(old, was, sim, this.cur, lead);
    easeGap(this.cur, this.gap, 0);
    this.prev.set(this.cur);
    this.view.set(this.cur);
    for (let i = 0; i < 3; i++) this.camEye[i] = this.cur[S_EYE + i];
    const from = new Int8Array(b.n);
    for (let i = 0; i < b.n; i++) from[drawnAs(b.shooter, i)] = lead.who[i]! < 0 ? -1 : drawnAs(a.shooter, lead.who[i]!);
    keepSkating(from);
  }

  /** Replay the last shot. Works as soon as the shot has an outcome, and `restart` also restarts a running replay. */
  startReplay(restart = false): boolean {
    const r = this.lastReplay;
    const ready = !!this.sim && (this.sim.outcome !== null || this.sim.phase === 'done' || (restart && this.mode === 'replay'));
    if (!r || !ready || this.mode === 'idle') return false;
    const sim = replaySim(r);
    const cursor = createCursor(r.inputs);
    // Start 1.5 s before release.
    const from = Math.max(0, sim.shot.releaseTick - Math.round(1.5 * TICK_HZ));
    this.sim = sim;
    this.cursor = cursor;
    this.mode = 'replay';
    this.paused = false;
    this.reset();
    // Skate everyone up to that moment too, so the replay opens on the poses the live shot had.
    while (sim.tick < from) {
      this.prev.set(this.cur);
      step(sim, inputAt(cursor, sim.tick));
      writeSnapshot(sim, this.cur);
      tickSkating(this.prev, this.cur);
    }
    this.view.set(this.cur);
    this.prev.set(this.cur);
    for (let i = 0; i < 3; i++) this.camEye[i] = this.cur[S_EYE + i];
    holdSkating();
    drawSkating(1);
    this.eventIdx = sim.events.length;
    useStore.getState().set({ replayActive: true, replayResult: null });
    return true;
  }

  private reset(flows = false): void {
    this.acc = 0;
    this.forward = 1;
    this.goalAt = Infinity;
    this.oursAt = -1;
    this.gone = false;
    this.gap = null;
    this.gapFrom = 0;
    this.fresh = 0;
    this.eventIdx = 0;
    this.notified = false;
    this.callout.rebound = false;
    clearCaptions();
    clearFeedback();
    clearHomeWin();
    stopGoalHorn();
    writeSnapshot(this.sim!, this.cur);
    this.prev.set(this.cur);
    this.view.set(this.cur);
    for (let i = 0; i < 3; i++) this.camEye[i] = this.cur[S_EYE + i];
    if (!flows) resetSkating(this.cur);
  }

  /** Hold these bits down, from the keyboard or the touch controls. */
  press(from: 'keys' | 'touchKeys', bits: number): void {
    this.fresh |= bits & ~this[from];
    this[from] |= bits;
  }

  /** Let go of everything on the keyboard, and forget quick presses no tick has read. */
  releaseKeys(): void {
    this.keys = 0;
    this.fresh = 0;
  }

  /** The player's input for one tick. The pointer maps to a hand target on a plane ahead of the eye, in goalie-local units. */
  playerInput(g: Sim['goalie']): InputState {
    // Steady camera: aim from the drawn eye so the cursor and the hands stay together on screen.
    const eye = useStore.getState().settings.a11y.steadyCamera ? this.camEye : this.eye;
    if (eye === this.eye) goalieEye(g, eye);
    const ex = eye[0] - g.x, ey = eye[1] - g.y;
    const eyeL = ex * g.rx + ey * g.ry;
    const eyeZ = eye[2];
    const pitch = FP_PITCH + g.look;
    const sp = Math.sin(pitch), cp = Math.cos(pitch);
    const ny = this.pointerY * this.tanHalfV;
    const dirF = cp + ny * sp;
    const dirL = this.pointerX * this.tanHalfV * this.aspect;
    const dirU = -sp + ny * cp;
    const t = AIM_PLANE_DIST / Math.max(0.2, dirF);
    const settings = useStore.getState().settings;
    const inp = this.input;
    inp.keys = this.keys | this.padKeys | this.touchKeys | this.vrKeys | this.fresh | (this.stand ? KEY.STAND : 0);
    this.fresh = 0;
    if (this.vrAim.active) {
      inp.aimLat = this.vrAim.lat;
      inp.aimH = this.vrAim.h;
    } else if (settings.handControl === 'auto') {
      // Positioning + G glove/cover reaction mode: hands stay ready until G is pressed.
      inp.aimLat = 0;
      inp.aimH = 0;
    } else {
      inp.aimLat = this.pointerMoved ? Math.round((eyeL + dirL * t) * AIM_UNITS_PER_FT) : 0;
      inp.aimH = this.pointerMoved ? Math.round(Math.max(0, eyeZ + dirU * t) * AIM_UNITS_PER_FT) : 0;
    }
    // World direction of the aim ray, for puck tracking.
    this.aimDir[0] = g.fx * dirF + g.rx * dirL;
    this.aimDir[1] = g.fy * dirF + g.ry * dirL;
    this.aimDir[2] = dirU;
    return inp;
  }

  /** Advance by real seconds; fills `view` with the interpolated snapshot. */
  advance(realDt: number, liveScale: number): void {
    if (this.startIn > 0) {
      if (this.paused) this.recount();
      else this.setStart(this.startIn - Math.min(realDt, 0.1));
      if (this.opening) this.stepOpening(this.paused ? 0 : Math.min(realDt, 0.1));
      realDt = 0; // the shot has not begun, and without an opening nothing moves
      this.fresh = 0;
    }
    if (this.opening && this.startIn === 0) this.endOpening();
    // A quick press made while the goalie is not being played is dropped, not saved up for later.
    if (this.paused || (this.otActive ? useStore.getState().ot?.cam !== 'goalie' : this.mode !== 'live' || this.held || this.sim?.phase === 'done')) this.fresh = 0;
    const a11y = useStore.getState().settings.a11y;
    if (a11y.fovDeg !== this.fovDeg) {
      this.fovDeg = a11y.fovDeg;
      this.tanHalfV = Math.tan((a11y.fovDeg * Math.PI) / 360);
    }
    if (this.otActive && this.otTick) {
      this.otTick(realDt);
      return;
    }
    const sim = this.sim;
    const settings = useStore.getState().settings;
    if (settings.volume !== this.volume) {
      this.volume = settings.volume;
      setVolume(settings.volume);
    }
    if (sim) sim.stops = !settings.continuousPlay;
    const ph = sim && !this.paused ? sim.phase : 'done';
    const crowdLoud = LOOK.arenas[currentArena()].crowdNoise;
    const pos = sim?.scenario.possession;
    const highStakes = pos === 'powerPlay5v4' || pos === 'emptyNet6v5' || (sim?.reboundShots ?? 0) > 0;
    const baseTension = sim?.outcome === 'goal' ? 1.15 : ph === 'flight' ? 1 : ph === 'windup' ? 0.72 : ph === 'approach' ? 0.34 : 0;
    const crowdTension = Math.max(homeWinLevel() * LOOK.homeWin.roar, Math.min(1.35, baseTension + (highStakes && ph !== 'done' ? 0.3 : 0) + (this.saveStreak >= 3 ? 0.12 : 0)));
    this.crowdEnergy = crowdLoud > 0 && this.mode !== 'idle' && !this.paused ? Math.min(1, crowdTension * 0.85) : 0;
    crowdFrame(crowdLoud > 0 && this.mode !== 'idle' && !this.paused, crowdTension, crowdLoud);
    if (!sim || this.paused || this.mode === 'idle') return;
    const dt = Math.min(realDt, 0.1);
    const scale = this.mode === 'replay' ? this.replaySpeed : liveScale * (sim.outcome ? this.forward : 1);
    this.acc += dt * scale;
    while (this.acc >= DT) {
      if (this.forward > 1 && (this.forwarded || this.nearOurs)) { this.forward = 1; this.acc = 0; break; } // the player has the goalie again
      this.acc -= DT;
      // Skaters skate on after the result, and the goalie can still move, until everyone has left.
      const over = sim.phase === 'done';
      const playOn = playsOn(sim);
      if (over && !playOn) {
        this.prev.set(this.cur); // everything stands still
        if (sim.outcome === 'goal') {
          // The shot is over, but the net may still be swinging.
          holdSkating();
          if (this.goalTick?.()) continue;
        }
      }
      if ((over && !playOn) || this.held) { this.acc = 0; break; }
      let inp: InputState;
      if (this.mode === 'live') {
        inp = this.playerInput(sim.goalie);
        if (this.script) this.script(sim, inp);
        if (this.forward > 1) inp = IDLE;
        if (!over) recordInput(this.log, sim.tick, inp);
      } else inp = inputAt(this.cursor!, sim.tick);
      this.prev.set(this.cur);
      const ours = this.oursDone;
      step(sim, inp, playOn);
      writeSnapshot(sim, this.cur);
      if (this.gap && !easeGap(this.cur, this.gap, sim.tick - this.gapFrom)) this.gap = null;
      tickSkating(this.prev, this.cur, sim.playOn?.far ?? undefined);
      this.gone = !!sim.playOn?.bench && !sim.playOn.bench.party;
      if (this.oursDone > ours) this.oursDecided(sim);
      if (this.mode === 'live') {
        if (this.track.active && sim.tick > sim.shot.readyTicks && !sim.outcome) this.trackTick(sim);
        if (this.freezeAtRelease && sim.tick === sim.shot.releaseTick + 1) {
          this.held = true;
          this.acc = 0;
          this.onFreeze?.();
        }
      }
      for (; this.eventIdx < sim.events.length; this.eventIdx++) {
        const e = sim.events[this.eventIdx];
        if (this.forward > 1) continue; // a burst of sounds
        // Goalie skates sit at the listener; skater/puck events are spatially placed.
        const atGoalie = e.kind === 'skate' && e.strength >= 0.45 && e.tick !== sim.shot.readyTicks;
        const g = sim.goalie;
        playEvent(e.kind, e.strength, atGoalie ? undefined : place(sim.puck.x - g.x, sim.puck.y - g.y, g.fx, g.fy, g.rx, g.ry, this.placed));
        pushCaption(CAPTION[e.kind], performance.now());
      }
      const call = calloutAfterStep(sim, this.callout);
      if (call) pushCaption(call, performance.now());
      if (sim.outcome && !this.notified) {
        this.notified = true;
        const tc = useStore.getState().teamColors;
        const scoringTeam = sim.outcome === 'goal' ? (tc?.your.isWhite ? 'home' : 'away') : null;
        const savingTeam = sim.outcome === 'save' ? (tc?.your.isWhite ? 'away' : 'home') : null;
        triggerFeedback(sim.outcome, sim.puck.x, sim.puck.y, sim.puck.z, scoringTeam, savingTeam);
        const arenaNoise = LOOK.arenas[currentArena()].crowdNoise;
        const bigSave = sim.outcome === 'save' && (sim.saveKind === 'glove' || sim.saveKind === 'desperation' || sim.saveKind === 'lateralPad');
        if (this.mode === 'live') {
          if (sim.outcome === 'save') this.saveStreak++;
          else if (sim.outcome === 'goal') this.saveStreak = 0;
        }
        if (arenaNoise > 0) {
          crowdReact(sim.outcome, arenaNoise, bigSave);
          if (this.mode === 'live' && sim.outcome === 'save' && this.saveStreak >= 3 && this.saveStreak % 3 === 0) {
            playOrganCharge(arenaNoise);
            pushCaption('[organ charge]', performance.now());
          }
        }
        if (this.mode === 'live' && sim.outcome === 'goal') {
          startGoalHorn();
          pushCaption('[goal horn]', performance.now());
        }
        const st = useStore.getState();
        if (this.mode === 'live') this.liveResult(sim);
        else st.set({ replayResult: getResult(sim) });
      }
      if (sim.playOn?.inFar || (sim.outcome === 'goal' && !sim.playOn?.dropped)) this.goalTick?.();
      else if (feedbackState.kind === 'goal') clearFeedback(); // a faceoff since: the puck is out of the net
    }
    const a = this.acc / DT;
    // Skaters' limbs move through the hit-stop: held back, they would jump several frames in one when it ends.
    drawSkating(a);
    // Brief visual-only hit-stop on save impact: freezes interpolated view for ~36ms after outcome is locked in.
    if (feedbackState.hitStopUntil > performance.now()) return;
    this.alpha = a;
    const p = this.prev, c = this.cur, v = this.view;
    for (let i = 0; i < S_SIZE; i++) v[i] = p[i] + (c[i] - p[i]) * a;
    for (let k = 0; k < S_DISCRETE.length; k++) v[S_DISCRETE[k]] = c[S_DISCRETE[k]];
    v[S_GOALIE + 2] = p[S_GOALIE + 2] + (c[S_GOALIE + 2] - p[S_GOALIE + 2]) * a;
    if (a11y.steadyCamera) smoothEye(this.camEye, v, S_EYE, dt, LOOK.comfort.steadyTau);
    else for (let i = 0; i < 3; i++) this.camEye[i] = v[S_EYE + i];
  }

  /** The player's team has scored at the far net, or been stopped in a shootout. */
  private oursDecided(sim: Sim): void {
    this.goalAt = Infinity;
    this.oursAt = -1;
    const loud = LOOK.arenas[currentArena()].crowdNoise, away = useStore.getState().teamColors?.your.isWhite;
    if (!sim.playOn!.inFar) { if (loud > 0) crowdReact('post', loud); return; }
    triggerFeedback('goal', sim.puck.x, sim.puck.y, sim.puck.z, away ? 'away' : 'home');
    if (loud > 0) crowdReact(away ? 'goal' : 'homeGoal', loud);
    startGoalHorn();
    pushCaption('[goal horn]', performance.now());
  }

  /** Count one tick of puck tracking: is the aim ray within 6 degrees of the puck? */
  private trackTick(sim: Sim): void {
    if (!this.pointerMoved) { this.track.total++; return; }
    goalieEye(sim.goalie, this.eye);
    const px = sim.puck.x - this.eye[0], py = sim.puck.y - this.eye[1], pz = sim.puck.z - this.eye[2];
    const a = this.aimDir;
    const dot = px * a[0] + py * a[1] + pz * a[2];
    const n = Math.sqrt((px * px + py * py + pz * pz) * (a[0] * a[0] + a[1] * a[1] + a[2] * a[2]));
    this.track.total++;
    if (n > 0 && dot / n > TRACK_COS) this.track.on++;
  }

  /** Hold play for this many seconds; 0 lets it run. The store is told only when the number shown changes. */
  setStart(seconds: number): void {
    this.startIn = Math.max(0, seconds);
    const n = this.startIn === 0 ? null : this.startIn > LOOK.start.countS ? 0 : Math.ceil(this.startIn);
    if (useStore.getState().starting !== n) useStore.getState().set({ starting: n });
  }

  /** The count was interrupted (paused, or another browser tab): begin it again. */
  recount(): void {
    if (this.startIn > 0) this.setStart(LOOK.start.countS);
  }

  /** A press skips the rest of the count. False if there is no count to skip. */
  skipStart(): boolean {
    if (this.startIn === 0 || this.paused || !useStore.getState().sceneReady) return false;
    if (this.startIn < LOOK.start.settleS + LOOK.start.countS - LOOK.start.guardS) this.setStart(0);
    return true;
  }

  /** While the count runs, both teams skate into the shot instead of standing there. The shot itself knows nothing of it. */
  openPlay(): void {
    const next = this.sim!, old = createSim(next.scenario, next.seed);
    if (!old.shot.play || this.startIn === 0) return;
    while (!old.outcome) step(old, IDLE);
    old.goalie = createGoalie(old.cfg, old.scenario.goalieHeightFt, old.scenario.goalieCatches);
    old.lead = createLeadIn(old, next);
    if (!old.lead) return;
    cutForward(old, this.startIn);
    this.opening = old;
    this.acc = 0;
    writeSnapshot(old, this.cur);
    this.prev.set(this.cur);
    resetSkating(this.cur);
  }

  private stepOpening(dt: number): void {
    const left = this.opening!.lead!.readyFrom - this.opening!.tick;
    if (Math.abs(left * DT - this.startIn - dt) > 0.1) { this.openPlay(); return; } // the count began again
    const old = this.opening!;
    for (this.acc += dt; this.acc >= DT; this.acc -= DT) {
      if (old.playOn!.ready) continue;
      this.prev.set(this.cur);
      step(old, IDLE, true);
      writeSnapshot(old, this.cur);
      tickSkating(this.prev, this.cur);
    }
  }

  /** The count is over: the shot carries on from there, or, if it was skipped, starts with a cut. */
  private endOpening(): void {
    const old = this.opening!;
    this.opening = null;
    if (this.mode !== 'live') return;
    for (let k = 0; k < 0.1 * TICK_HZ && !old.playOn!.ready; k++) { step(old, IDLE, true); writeSnapshot(old, this.cur); }
    const there = old.playOn!.ready, was = this.cur.slice();
    if (there) { // looking at the puck already
      this.sim!.goalie = old.goalie;
      this.lastReplay!.goalie = structuredClone(old.goalie);
    }
    this.reset(there);
    if (there) this.flowFrom(old, was);
  }

  /** Let a held shot continue. */
  release(): void {
    this.held = false;
  }

  private liveResult(sim: Sim): void {
    const st = useStore.getState();
    const result = getResult(sim)!;
    const finish = (analysis: Analysis | null) => {
      const timeScale = playSpeed(st);
      st.set({ result, analysis, resultScale: timeScale });
      if (analysis && this.recordAs !== null) {
        const t = Date.now();
        addRecord(makeRecord({
          t, session: sessionFor(t), mode: this.recordAs, seed: sim.seed, scenario: sim.scenario, result, analysis,
          lagMs: st.settings.lagMs, timeScale,
        }));
      }
      this.onLiveResult?.(result, analysis);
    };
    if (analyzeShotFn) finish(analyzeShotFn(sim));
    else void loadAnalysis().then((fn) => finish(fn(sim)));
  }
}

export const session = new Session();

// Every way into play from another screen gets the count, whatever the mode. The tutorial waits for the player by itself.
useStore.subscribe((s, was) => {
  if (s.screen === was.screen) return;
  if (s.screen !== 'play' || s.tutorialStep !== null) { session.setStart(0); return; }
  session.setStart(LOOK.start.settleS + LOOK.start.countS);
});
