import { ARENA_IDS, GEAR_CLASSIC, sanitizeGear, type ArenaId, type GearSetting } from '../render/look';
import { create } from 'zustand';
import type { LevelOffer } from './stats';
import type { PlayHistory } from './playEdit';
import { createJSONStorage, persist } from 'zustand/middleware';
import { DEFAULT_CONFIG, normalizeDifficulty, PUCK_MOTIONS, SHOT_TYPES, TRAFFIC, type Catches, type Difficulty, type Level, type PresetId, type PuckMotion, type ShotType, type Traffic } from '../sim/config';
import type { Analysis } from '../sim/analysis';
import { validatePlay, type Play } from '../sim/play';
import type { ImportedShot } from './importShots';
import type { PossessionScenario } from '../sim/possession';
import type { ShotResult } from '../sim/sim';
import { MODE_ORDER, type ModeId, type SaveChoice } from './drills';
import type { GameCard } from './fullgame';
import { addArrowKeys, defaultA11y, sanitizeA11y, type A11y } from './bindings';

export type Quality = 'low' | 'medium' | 'high';
export type CameraMode = 'goalie' | 'shooter' | 'overhead' | 'puck';
export type LiveCamera = 'firstPerson' | 'crease';
export type HandControl = 'auto' | 'manual';
export type TimeScale = 1 | 0.5 | 0.25;

export interface Settings {
  heightFt: number;
  /** The hand the goalie catches with. */
  catches: Catches;
  quality: Quality;
  /** This browser's drawing speed was checked (once), so Medium is the player's choice from now on. */
  paced: boolean;
  timeScale: TimeScale;
  difficulty: Difficulty;
  /** Shooter level (Milestone 6 part 9). */
  level: Level;
  preset: PresetId;
  mode: ModeId;
  /** Shot-reading drill: the view freezes at release, or goes black. */
  readingStyle: 'freeze' | 'blackout';
  lagMs: number;
  /** Show angle lines and positions on the ice in replays. */
  showAnalysis: boolean;
  /** On-screen touch controls: shown on touch screens (auto), always, or never. */
  touchControls: 'auto' | 'on' | 'off';
  /** Sound: overall volume 0..1, crowd noise, teammate callouts. */
  volume: number;
  crowd: boolean;
  callouts: boolean;
  /** Arena preset (Medium and High), or a different one each time the game opens. */
  arena: ArenaId | 'rotate';
  /** Hand control: positioning + G reaction button (auto, default), or manual mouse/touch aim. */
  handControl: HandControl;
  /** Trackpad aim: a smaller central area of the screen (reach 0.3..1) moves the glove its full range. Mouse pointers only. */
  trackpadAim: boolean;
  trackpadReach: number;
  /** Mask view: out-of-focus cage bars and mask rim over the goalie camera. */
  maskView: boolean;
  /** Live camera POV: first person from eyes, or crease view showing the goal and goalie body. */
  liveCamera: LiveCamera;
  /** Compact top-right crease radar and peripheral post-edge cues. */
  creaseRadar: boolean;
  /** Experimental webcam head tracking strength (0.3..1). Active state itself is never persisted. */
  headTrackStrength: number;
  /** Gear designer: colours of the player's pads, glove, blocker, mask and chest (palette keys). */
  gear: GearSetting;
  challengeName: string;
  /** Play carries on after a result, in a full game into the next shot, instead of stopping until a button is pressed. */
  continuousPlay: boolean;
  /** The list of controls on screen during play (keyboard and gamepad). */
  showControls: boolean;
  a11y: A11y;
}

export interface ShotSetup {
  shotType: ShotType | 'auto';
  speedMph: number | null;
  release: { x: number; y: number } | null;
  target: { y: number; z: number } | null;
  handedness: 'auto' | 'L' | 'R';
  traffic: Traffic | 'auto';
  puckMotion: PuckMotion | 'auto';
}

export type Panel = null | 'pause' | 'settings' | 'setup' | 'controls' | 'gear';

/** Progress through the current mode or drill run. `scores` are per shot: read error (ft), anticipation, tracking %, or 1/0 for a best pick. */
export interface DrillState {
  i: number;
  saves: number;
  onNet: number;
  scores: number[];
  finished: boolean;
  /** Daily challenge: today's best saves, set when the run finishes. */
  best: number | null;
}
export const freshDrill = (): DrillState => ({ i: 0, saves: 0, onNet: 0, scores: [], finished: false, best: null });

interface UIState {
  settings: Settings;
  setup: ShotSetup;
  screen: 'menu' | 'play' | 'calibrate' | 'stats' | 'editor' | 'shootout';
  panel: Panel;
  /** Quick setup is open on the menu: the camera shows the shooter. Not persisted. */
  menuSetup: boolean;
  /** The 3D scene has drawn its first full frames. Not persisted. */
  sceneReady: boolean;
  /** Getting ready after a menu: 0 while the view settles, then 3, 2, 1. Null once play runs. Not persisted. */
  starting: number | null;
  /** The Controls panel is waiting for a key or button: play input is ignored. Not persisted. */
  rebinding: boolean;
  result: ShotResult | null;
  analysis: Analysis | null;
  /** Slow-motion scale in effect when the result was played. */
  resultScale: TimeScale;
  replayActive: boolean;
  /** Clip export: recording, or a finished clip waiting for Download (share was cancelled). */
  clip: 'idle' | 'rec' | 'ready';
  /** The finished clip while it waits for Share clip (phones open the share sheet only from a tap). */
  clipFile: File | null;
  replayResult: ShotResult | null;
  camera: CameraMode;
  shotCount: number;
  /** Last input device used: picks the control hints shown. */
  device: 'keyboard' | 'gamepad' | 'touch';
  /** The hands have been used by touch this visit (dragged, or Glove / Cover pressed): the touch hint has done its job (not saved). */
  dragged: boolean;
  tutorialStep: number | null;
  /** Labels of the touch controls the tutorial is teaching now. */
  taught: readonly string[];
  /** The tutorial is asking something (play stands still, so a gamepad moves between its buttons), or showing its last card. */
  tutorialCard: 'ask' | 'end' | null;
  drill: DrillState;
  /** Open drill prompt at the release: read the shot, or pick the save. */
  prompt: null | 'read' | 'pick';
  /** Shot-reading guess on the net (y across, z up) and its error in ft. */
  guess: { y: number; z: number; err: number | null } | null;
  choice: SaveChoice | null;
  /** Shot-reading (blackout style): the view is black from the release until the result. */
  blackout: boolean;
  /** Puck-tracking share for the last shot, 0..100. */
  trackPct: number | null;
  /** Scenario creator draft (persisted). */
  play: Play | null;
  /** Undo and redo steps for the draft (never persisted). */
  playHistory: PlayHistory;
  /** Active custom play currently being faced from the Scenario creator (never persisted; cleared on menu / Free play). */
  activePlay: Play | null;
  /** Locked possession scenario (e.g. 5v4 Penalty Kill or 6v5 Empty-Net mode; never persisted, cleared on menu). */
  possessionLock: PossessionScenario | null;
  /** Continuous 3-on-3 sudden-death overtime runtime state (never persisted). */
  ot: { active: boolean; cam: 'broadcast' | 'goalie'; winner: 'home' | 'away' | null; scorer: string | null; elapsedS: number; phase: string; homeScore: number; awayScore: number; /** Set in a full game's overtime: the clock runs down from here. */ limitS?: number; homeTeam?: string; awayTeam?: string } | null;
  /** Seed for the next shot only (from a share link), or null. */
  seedOnce: number | null;
  /** Another difficulty offered on this free play result, or null. */
  offer: LevelOffer | null;
  /** A one-line message for the player (e.g. a broken share link), or null. */
  notice: string | null;
  /** Shots from imported shot-location data (the Imported shots mode). */
  imported: ImportedShot[];
  /** Full-game mode: set while a game is on screen. `card` covers the result panel (intermission, shootout start, final); `note` is a line on the result panel. */
  game: { card: GameCard | null; note: string | null; /** Play runs on to the next shot by itself, at its own speed or fast-forwarded; `soon`: fast forward is over and the shot is a few seconds away. */ forward?: 'play' | 'fast' | 'soon'; /** The picture was cut to another place: fade it in. A new number for each cut, 0 for none. */ cut?: number } | null;
  /** Active NHL matchup on-ice jersey kits (`your` = goalie + teammates, `opp` = opponents + far goalie). */
  teamColors: {
    your: { base: string; trim: string; accent: string; isWhite?: boolean };
    opp: { base: string; trim: string; accent: string; isWhite?: boolean };
  } | null;
  challenge: { card: 'intro' | 'end' | null; mine: string } | null;
  embed: { title: string; openUrl: string; error?: string } | null;
  /** Experimental webcam head tracking runtime state (never persisted). */
  headTrack: 'off' | 'starting' | 'on';
  headTrackError: string | null;
  /** WebXR VR runtime state (never persisted). */
  vrSupported: boolean;
  vrActive: boolean;
  vrError: string | null;
  /** The day the shootout screen opens on after a shot, or null for today. */
  shootoutDay: string | null;
  /** The Daily Shootout shot being faced (practice shots are not recorded), or null outside the shootout. */
  shootout: {
    day: string; k: number; practice: boolean; shooter: string; round: string;
    /** The player's team, then theirs. */
    score: [number, number];
    /** What the shot led to, for the result panel (null until then, and in practice). */
    note: string | null;
  } | null;
  setSettings: (p: Partial<Settings>) => void;
  setA11y: (p: Partial<A11y>) => void;
  setSetup: (p: Partial<ShotSetup>) => void;
  set: (p: Partial<UIState>) => void;
}

const prefersReduce = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The saved value if it is one of the choices, else the default: a damaged save must never stop the game from opening. */
const oneOf = <const T,>(v: unknown, choices: readonly T[], dflt: NoInfer<T>): T => (choices.includes(v as T) ? (v as T) : dflt);

/** localStorage that never throws when it is full: the change lasts for this visit only. */
const storage = createJSONStorage<unknown>(() => {
  const s = window.localStorage; // throws where storage is blocked: zustand then keeps nothing
  return { getItem: (k) => s.getItem(k), setItem: (k, v) => { try { s.setItem(k, v); } catch { /* full */ } }, removeItem: (k) => s.removeItem(k) };
});

export const useStore = create<UIState>()(
  persist(
    (set) => ({
      settings: {
        heightFt: DEFAULT_CONFIG.goalie.heightFt,
        catches: 'L',
        quality: 'medium',
        paced: false,
        timeScale: 1,
        difficulty: 'junior', // a beginner stops about 4 in 10 here, and 1 in 4 at College
        level: 'pro',
        preset: 'slot',
        mode: 'free',
        readingStyle: 'freeze',
        lagMs: 0,
        showAnalysis: true,
        touchControls: 'auto',
        volume: 0.8,
        crowd: true,
        callouts: true,
        arena: 'pro',
        handControl: 'auto',
        trackpadAim: false,
        trackpadReach: 0.5,
        maskView: false,
        liveCamera: 'crease',
        creaseRadar: true,
        headTrackStrength: 0.7,
        gear: { ...GEAR_CLASSIC },
        challengeName: '',
        continuousPlay: false,
        showControls: true,
        a11y: defaultA11y(prefersReduce()),
      },
      setup: { shotType: 'auto', speedMph: null, release: null, target: null, handedness: 'auto', traffic: 'auto', puckMotion: 'auto' },
      screen: 'menu',
      panel: null,
      menuSetup: false,
      sceneReady: false,
      starting: null,
      rebinding: false,
      result: null,
      analysis: null,
      resultScale: 1,
      replayActive: false,
      clip: 'idle',
      clipFile: null,
      replayResult: null,
      camera: 'goalie',
      shotCount: 0,
      device: 'keyboard',
      dragged: false,
      tutorialStep: null,
      taught: [],
      tutorialCard: null,
      drill: freshDrill(),
      prompt: null,
      guess: null,
      choice: null,
      blackout: false,
      trackPct: null,
      play: null,
      playHistory: { past: [], future: [] },
      activePlay: null,
      possessionLock: null,
      ot: null,
      seedOnce: null,
      offer: null,
      notice: null,
      imported: [],
      game: null,
      teamColors: null,
      challenge: null,
      embed: null,
      headTrack: 'off',
      headTrackError: null,
      vrSupported: false,
      vrActive: false,
      vrError: null,
      shootout: null,
      shootoutDay: null,
      setSettings: (p) => set((s) => ({ settings: { ...s.settings, ...p } })),
      setA11y: (p) => set((s) => ({ settings: { ...s.settings, a11y: { ...s.settings.a11y, ...p } } })),
      setSetup: (p) => set((s) => ({ setup: { ...s.setup, ...p } })),
      set: (p) => set(p),
    }),
    {
      name: 'goalie-sim',
      storage,
      version: 6,
      migrate: (persisted, ver) => {
        if (persisted && typeof persisted === 'object') {
          const p = persisted as { settings?: Record<string, unknown> };
          if (p.settings) {
            if (ver < 2) delete p.settings.liveCamera;
            if (ver < 3) {
              p.settings.level = 'pro';
              p.settings.crowd = true;
              const a11y = p.settings.a11y as Record<string, unknown> | undefined;
              if (a11y && typeof a11y === 'object') delete a11y.colorMode;
            }
            if (ver < 4) p.settings.handControl = 'auto';
            if (ver < 5) addArrowKeys(p.settings.a11y);
            // Classic had silver trim: whoever still wears exactly that gets today's Classic.
            if (ver < 6) {
              const g = p.settings.gear as Record<string, unknown> | undefined;
              if (g?.trim === 'silver' && Object.entries(GEAR_CLASSIC).every(([k, v]) => k === 'trim' || g[k] === v)) g.trim = GEAR_CLASSIC.trim;
            }
          }
        }
        return persisted as UIState;
      },
      partialize: (s) => ({ settings: s.settings, setup: s.setup, play: s.play, imported: s.imported }),
      // Saved state from an older version may lack newer fields: keep the defaults for those.
      merge: (saved, cur) => {
        const p = (saved ?? {}) as Partial<UIState>;
        // A saved play is checked like any other play data.
        const play = p.play ? validatePlay(p.play) : null;
        const ok = (v: unknown, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
        const imported = Array.isArray(p.imported)
          ? p.imported.filter((s) => s && ok(s.x, 0, 88) && ok(s.y, -42, 42)).slice(0, 500)
            .map((s) => ({ x: s.x, y: s.y, type: SHOT_TYPES.includes(s.type as ShotType) ? s.type : null, mph: ok(s.mph, 20, 120) ? s.mph : null }))
          : [];
        const ps = p.settings;
        const settings = {
          ...cur.settings, ...ps,
          heightFt: ok(ps?.heightFt, DEFAULT_CONFIG.goalie.minHeightFt, DEFAULT_CONFIG.goalie.maxHeightFt) ? ps!.heightFt : cur.settings.heightFt,
          catches: oneOf(ps?.catches, ['L', 'R'], cur.settings.catches),
          quality: oneOf(ps?.quality, ['low', 'medium', 'high'], cur.settings.quality),
          paced: ps?.paced === true,
          timeScale: oneOf(ps?.timeScale, [1, 0.5, 0.25], cur.settings.timeScale),
          preset: oneOf(ps?.preset, ['point', 'slot', 'breakaway', 'oneTimer'], cur.settings.preset),
          mode: oneOf(ps?.mode, MODE_ORDER, cur.settings.mode),
          readingStyle: oneOf(ps?.readingStyle, ['freeze', 'blackout'], cur.settings.readingStyle),
          touchControls: oneOf(ps?.touchControls, ['auto', 'on', 'off'], cur.settings.touchControls),
          lagMs: ok(ps?.lagMs, -1000, 1000) ? ps!.lagMs : cur.settings.lagMs,
          difficulty: normalizeDifficulty(ps?.difficulty, cur.settings.difficulty),
          volume: ok(ps?.volume, 0, 1) ? ps!.volume : cur.settings.volume,
          crowd: true,
          callouts: typeof ps?.callouts === 'boolean' ? ps.callouts : cur.settings.callouts,
          handControl: (ps?.handControl === 'manual' ? 'manual' : 'auto') as HandControl,
          trackpadAim: typeof ps?.trackpadAim === 'boolean' ? ps.trackpadAim : cur.settings.trackpadAim,
          trackpadReach: ok(ps?.trackpadReach, 0.3, 1) ? ps!.trackpadReach : cur.settings.trackpadReach,
          maskView: typeof ps?.maskView === 'boolean' ? ps.maskView : cur.settings.maskView,
          liveCamera: (ps?.liveCamera === 'firstPerson' ? 'firstPerson' : 'crease') as LiveCamera,
          creaseRadar: typeof ps?.creaseRadar === 'boolean' ? ps.creaseRadar : cur.settings.creaseRadar,
          headTrackStrength: ok(ps?.headTrackStrength, 0.3, 1) ? ps!.headTrackStrength : cur.settings.headTrackStrength,
          level: 'pro' as Level,
          gear: sanitizeGear(ps?.gear),
          challengeName: typeof ps?.challengeName === 'string' ? ps.challengeName : cur.settings.challengeName,
          continuousPlay: ps?.continuousPlay === true,
          showControls: ps?.showControls !== false,
          arena: ps?.arena === 'rotate' || ARENA_IDS.includes(ps?.arena as ArenaId) ? ps!.arena! : 'pro',
          a11y: sanitizeA11y(ps?.a11y, prefersReduce()),
        };
        const pt = <K extends string>(v: unknown, a: K, b: K) => (v && typeof v === 'object' && ok((v as Record<K, unknown>)[a], -100, 100) && ok((v as Record<K, unknown>)[b], -100, 100) ? (v as Record<K, number>) : null);
        const setup: ShotSetup = {
          shotType: oneOf(p.setup?.shotType, ['auto', ...SHOT_TYPES], 'auto'),
          speedMph: ok(p.setup?.speedMph, 1, 200) ? p.setup!.speedMph : null,
          release: pt(p.setup?.release, 'x', 'y'),
          target: pt(p.setup?.target, 'y', 'z'),
          handedness: oneOf(p.setup?.handedness, ['auto', 'L', 'R'], 'auto'),
          traffic: oneOf(p.setup?.traffic, ['auto', ...TRAFFIC], 'auto'),
          puckMotion: oneOf(p.setup?.puckMotion, ['auto', ...PUCK_MOTIONS], 'auto'),
        };
        return { ...cur, settings, setup, play: typeof play === 'string' ? null : play, imported };
      },
    },
  ),
);

/** The player's own goalie, as every scenario needs it. */
export const yourGoalie = (s: Pick<Settings, 'heightFt' | 'catches'>) => ({ goalieHeightFt: s.heightFt, goalieCatches: s.catches });

export const playSpeed = (st: Pick<UIState, 'challenge' | 'settings'>): TimeScale => (st.challenge ? 1 : st.settings.timeScale);
