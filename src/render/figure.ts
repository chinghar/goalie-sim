import type * as THREE from 'three';
import { LOOK } from './look';
import { ball, box, capsule, merge, type Piece } from './gear';

// Detailed anatomically proportioned hockey player parts built around their exact rig joints.
// Local X forward, Y up, Z to the player's right. No browser APIs (runs in Node tests).

const F = LOOK.figure;
const SKIN = '#d4aa8a';
const BOOT = '#14171d';
const HOLDER = '#e6ecf2';
const STEEL = '#cfd8e3';
const TRIM_ATK = '#f1f5f9';
const TRIM_DEF = '#1e3a6e';
const GOLD = '#d4a63a';

const trimFor = (jersey: string) => (jersey === F.attack ? TRIM_ATK : TRIM_DEF);
const accentFor = (jersey: string) => (jersey === F.attack ? GOLD : '#94a3b8');

/** Athletic hockey torso: tapered shoulder-pad yoke, collar, chest crest, waist hem stripes, and padded hockey pants. */
const torso = (jersey: string): Piece[] => {
  const tr = trimFor(jersey);
  const ac = accentFor(jersey);
  return [
    // Upper chest & tapered athletic waist
    box(0.76, 1.15, 1.16, 0.02, 0.32, 0, jersey, 0.24),
    box(0.68, 0.62, 0.96, 0.0, -0.32, 0, jersey, 0.18),
    // Broad hockey shoulder-pad cap & yoke stripe
    box(0.74, 0.26, 1.38, 0.02, 0.78, 0, tr, 0.12),
    ball(0.32, 0.02, 0.78, 0.52, jersey, 1.0, 0.92, 1.0),
    ball(0.32, 0.02, 0.78, -0.52, jersey, 1.0, 0.92, 1.0),
    // Collar & neck
    box(0.34, 0.14, 0.44, 0.1, 0.96, 0, ac, 0.05),
    capsule(0.14, 0.18, 0.12, 1.08, 0, SKIN),
    // Front jersey crest & back number block
    box(0.06, 0.44, 0.48, 0.4, 0.36, 0, tr, 0.02),
    box(0.07, 0.26, 0.28, 0.41, 0.36, 0, ac, 0.02),
    box(0.05, 0.56, 0.44, -0.37, 0.32, 0, tr, 0.02),
    // Jersey hem stripes
    box(0.72, 0.1, 1.0, 0.0, -0.5, 0, tr, 0.04),
    box(0.73, 0.05, 1.01, 0.0, -0.41, 0, ac, 0.02),
    // Padded hockey breezers (pants) with belt & thigh pads
    box(0.78, 0.56, 1.08, 0.0, -0.84, 0, F.pants, 0.18),
    box(0.8, 0.09, 1.1, 0.0, -0.6, 0, '#12151a', 0.03),
  ];
};

/** Head & face skin underneath the separate glossy helmet shell and translucent visor. */
const helmet = (): Piece[] => [
  ball(0.34, 0.06, -0.08, 0, SKIN, 1.02, 1.06, 0.92),
  // Chinstrap & ear loops
  box(0.16, 0.05, 0.54, 0.18, -0.32, 0, '#111419', 0.02),
];

/** Glossy polycarbonate pro helmet shell with brow vents & rear occipital guard (uses HELMET_SHELL_MAT). */
const helmetShell = (): Piece[] => [
  ball(0.415, -0.02, 0.06, 0, '#ffffff', 1.09, 0.96, 1.0),
  box(0.26, 0.12, 0.62, 0.24, 0.15, 0, '#ffffff', 0.04),
  box(0.24, 0.34, 0.84, -0.14, -0.06, 0, '#ffffff', 0.08),
  // Top crown ventilation ridge
  box(0.46, 0.07, 0.24, -0.04, 0.42, 0, '#ffffff', 0.03),
];

/** Curved polycarbonate half-shield visor (uses translucent reflective VISOR_GLASS_MAT). */
const visorGlass = (): Piece[] => [
  box(0.08, 0.24, 0.68, 0.39, -0.01, 0, '#ffffff', 0.03),
];

/** Pivot at the hip, 1.25 ft down to the knee: padded hockey pants upper + tapered thigh + knee pad shell. */
const thigh = (): Piece[] => [
  capsule(0.245, 0.58, 0, -0.42, 0, F.pants, 1.06, 1.04),
  capsule(0.21, 0.42, 0.02, -0.88, 0, F.pants),
  ball(0.20, 0.04, -1.16, 0, '#1c2028', 1.05, 0.95, 0.95),
];

/** Pivot at the knee, 0.95 ft down to the ankle: sculpted shin pad wrapped in team-striped hockey sock. */
const shin = (jersey: string = F.attack): Piece[] => {
  const tr = trimFor(jersey);
  const ac = accentFor(jersey);
  return [
    capsule(0.19, 0.62, 0.02, -0.46, 0, jersey, 1.08, 0.98),
    // Classic mid-calf hockey sock stripes
    box(0.4, 0.13, 0.38, 0.02, -0.36, 0, tr, 0.08),
    box(0.41, 0.05, 0.39, 0.02, -0.47, 0, ac, 0.02),
    // White shin tape above ankle
    box(0.36, 0.07, 0.34, 0.01, -0.74, 0, '#e5ebf2', 0.04),
  ];
};

/** Pivot at the ankle: pro carbon skate boot, laces, tendon guard, and white Tuuk blade holder. Steel runner is a separate metallic mesh. */
const foot = (): Piece[] => [
  // Carbon skate boot & reinforced toe cap
  box(0.76, 0.26, 0.31, 0.12, -0.11, 0, BOOT, 0.09),
  box(0.26, 0.18, 0.29, 0.46, -0.15, 0, '#0c0e12', 0.07),
  // Rear tendon guard & felt tongue with white skate laces
  box(0.14, 0.24, 0.22, -0.24, 0.04, 0, '#222832', 0.04),
  box(0.16, 0.14, 0.2, 0.24, 0.04, 0, '#d8e0e8', 0.04),
  box(0.28, 0.05, 0.18, 0.26, -0.02, 0, '#eef3f8', 0.02),
  // White blade holder (Tuuk)
  box(0.78, 0.11, 0.16, 0.11, -0.27, 0, HOLDER, 0.03),
];

/** Polished stainless steel runner (bottom at y = -0.40, rendered with STEEL_RUNNER_MAT). */
const steelRunner = (): Piece[] => [
  box(0.96, 0.08, 0.045, 0.1, -0.36, 0, STEEL),
];

/** Pivot at the shoulder, hanging down, ending in a glove (fallback). */
const arm = (jersey: string): Piece[] => [capsule(0.12, 0.9, 0, -0.65, 0, jersey), ball(0.17, 0, -1.25, 0, F.glove)];

/** Upper arm: pivot at shoulder, 0.78 ft down to elbow, with jersey sleeve stripe & elbow pad. */
const upperArm = (jersey: string): Piece[] => {
  const tr = trimFor(jersey);
  return [
    capsule(0.145, 0.52, 0, -0.38, 0, jersey),
    box(0.3, 0.1, 0.3, 0, -0.52, 0, tr, 0.05),
    ball(0.155, -0.02, -0.76, 0, jersey),
  ];
};

/** Forearm + pro hockey glove: pivot at elbow, 0.76 ft down to grip center, with cuff roll, thumb lock & segmented backhand finger rolls. */
const forearm = (jersey: string): Piece[] => {
  const ac = accentFor(jersey);
  return [
    capsule(0.125, 0.34, 0, -0.24, 0, jersey),
    // Flared hockey glove cuff + accent welt
    box(0.28, 0.18, 0.28, 0, -0.48, 0, F.glove, 0.06),
    box(0.29, 0.05, 0.29, 0, -0.44, 0, ac, 0.02),
    // Segmented backhand padding & finger rolls + thumb lock
    box(0.26, 0.16, 0.24, 0.02, -0.62, 0, F.glove, 0.06),
    box(0.24, 0.14, 0.23, 0.03, -0.74, 0, '#16191f', 0.05),
    box(0.1, 0.16, 0.1, 0.12, -0.68, 0.09, F.glove, 0.03),
  ];
};

const cache = new Map<string, THREE.BufferGeometry>();
const once = (key: string, f: () => Piece[]) => {
  let g = cache.get(key);
  if (!g) { g = merge(f()); cache.set(key, g); }
  return g;
};
export const torsoGeometry = (jersey: string) => once('torso' + jersey, () => torso(jersey));
export const armGeometry = (jersey: string) => once('arm' + jersey, () => arm(jersey));
export const upperArmGeometry = (jersey: string) => once('upperArm' + jersey, () => upperArm(jersey));
export const forearmGeometry = (jersey: string) => once('forearm' + jersey, () => forearm(jersey));
export const helmetGeometry = () => once('helmet', helmet);
export const helmetShellGeometry = () => once('helmetShell', helmetShell);
export const visorGlassGeometry = () => once('visorGlass', visorGlass);
export const thighGeometry = () => once('thigh', thigh);
export const shinGeometry = (jersey: string = F.attack) => once('shin' + jersey, () => shin(jersey));
export const footGeometry = () => once('foot', foot);
export const steelRunnerGeometry = () => once('steelRunner', steelRunner);
