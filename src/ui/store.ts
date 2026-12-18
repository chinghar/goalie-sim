import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { DEFAULT_CONFIG, type Difficulty, type PresetId, type PuckMotion, type ShotType, type Traffic } from '../sim/config';
import type { Analysis } from '../sim/analysis';
import type { ShotResult } from '../sim/sim';

export type Quality = 'low' | 'medium' | 'high';
export type CameraMode = 'goalie' | 'shooter' | 'overhead' | 'puck';
export type TimeScale = 1 | 0.5 | 0.25;

export interface Settings {
  heightFt: number;
  quality: Quality;
  timeScale: TimeScale;
  difficulty: Difficulty;
  preset: PresetId;
  mode: 'free' | 'repeat';
  lagMs: number;
  /** Show angle lines and positions on the ice in replays. */
  showAnalysis: boolean;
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

export type Panel = null | 'pause' | 'settings' | 'setup';

interface UIState {
  settings: Settings;
  setup: ShotSetup;
  screen: 'menu' | 'play' | 'calibrate' | 'stats';
  panel: Panel;
  result: ShotResult | null;
  analysis: Analysis | null;
  /** Slow-motion scale in effect when the result was played. */
  resultScale: TimeScale;
  replayActive: boolean;
  replayResult: ShotResult | null;
  camera: CameraMode;
  shotCount: number;
  tutorialStep: number | null;
  setSettings: (p: Partial<Settings>) => void;
  setSetup: (p: Partial<ShotSetup>) => void;
  set: (p: Partial<UIState>) => void;
}

export const useStore = create<UIState>()(
  persist(
    (set) => ({
      settings: {
        heightFt: DEFAULT_CONFIG.goalie.heightFt,
        quality: 'medium',
        timeScale: 1,
        difficulty: 'medium',
        preset: 'slot',
        mode: 'free',
        lagMs: 0,
        showAnalysis: true,
      },
      setup: { shotType: 'auto', speedMph: null, release: null, target: null, handedness: 'auto', traffic: 'auto', puckMotion: 'auto' },
      screen: 'menu',
      panel: null,
      result: null,
      analysis: null,
      resultScale: 1,
      replayActive: false,
      replayResult: null,
      camera: 'goalie',
      shotCount: 0,
      tutorialStep: null,
      setSettings: (p) => set((s) => ({ settings: { ...s.settings, ...p } })),
      setSetup: (p) => set((s) => ({ setup: { ...s.setup, ...p } })),
      set: (p) => set(p),
    }),
    {
      name: 'goalie-sim',
      version: 1,
      partialize: (s) => ({ settings: s.settings, setup: s.setup }),
      // Saved state from an older version may lack newer fields: keep the defaults for those.
      merge: (saved, cur) => {
        const p = (saved ?? {}) as Partial<UIState>;
        return { ...cur, settings: { ...cur.settings, ...p.settings }, setup: { ...cur.setup, ...p.setup } };
      },
    },
  ),
);
