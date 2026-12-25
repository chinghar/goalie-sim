import type * as THREE from 'three';
import { LOOK } from './look';
import { ball, box, capsule, lathe, merge, visorArc, type Piece } from './gear';

// Anatomically contoured hockey skater models with smooth LatheGeometry profiles,
// overlapping joint caps (zero gaps when bending), curved polycarbonate visors,
// and sculpted skates/gloves. Local X forward, Y up, Z to the player's right.
// No browser APIs (runs in Node tests).

const F = LOOK.figure;
const SKIN = '#d4aa8a';
const BOOT = '#15181f';
const HOLDER = '#e8eef5';
const STEEL = '#d4dde8';
const TRIM_ATK = '#f1f5f9';
const TRIM_DEF = '#1e3a6e';
const GOLD = '#d4a63a';

const trimFor = (jersey: string) => (jersey === F.attack ? TRIM_ATK : TRIM_DEF);
const accentFor = (jersey: string) => (jersey === F.attack ? GOLD : '#94a3b8');

/** Contoured athletic hockey torso: sculpted V-taper jersey, shoulder-pad yoke, draped hem, and padded breezers. */
const torso = (jersey: string, trim?: string, accent?: string): Piece[] => {
  const tr = trim ?? trimFor(jersey);
  const ac = accent ?? accentFor(jersey);
  return [
    // Smoothly contoured hockey jersey torso (wide athletic chest tapering to waist, flaring gently at hem)
    lathe(
      [
        [0.44, -0.56],
        [0.48, -0.34],
        [0.50, -0.05],
        [0.57, 0.34],
        [0.62, 0.68],
        [0.54, 0.88],
        [0.24, 0.94],
      ],
      0.01, 0, 0, jersey, 0.72, 1.06, 16,
    ),
    // Sculpted shoulder-pad yoke panel across upper back & collarbone
    lathe(
      [
        [0.59, 0.66],
        [0.65, 0.78],
        [0.52, 0.91],
        [0.24, 0.95],
      ],
      0.01, 0, 0, tr, 0.72, 1.12, 16,
    ),
    // Rounded deltoid shoulder caps bridging seamlessly into upper arms
    ball(0.30, 0.01, 0.74, 0.56, jersey, 0.92, 0.88, 1.04),
    ball(0.30, 0.01, 0.74, -0.56, jersey, 0.92, 0.88, 1.04),
    // Jersey collar & anatomical neck
    lathe([[0.25, 0.91], [0.22, 0.99], [0.16, 1.01]], 0.08, 0, 0, ac, 0.95, 1.0, 12),
    capsule(0.14, 0.2, 0.1, 1.08, 0, SKIN, 0.96, 0.96),
    // Contoured jersey hem stripes wrapping cleanly around the waist
    lathe([[0.485, -0.54], [0.495, -0.45], [0.49, -0.44]], 0.01, 0, 0, tr, 0.73, 1.07, 16),
    lathe([[0.495, -0.44], [0.50, -0.39], [0.495, -0.38]], 0.01, 0, 0, ac, 0.73, 1.07, 16),
    // Subtle chest crest & back number panel hugged tight to jersey contour
    box(0.04, 0.40, 0.42, 0.41, 0.34, 0, tr, 0.018),
    box(0.04, 0.24, 0.24, 0.42, 0.34, 0, ac, 0.015),
    box(0.04, 0.52, 0.38, -0.40, 0.30, 0, tr, 0.018),
    // Contoured padded hockey pants (breezers) with waist belt & hip guards
    lathe(
      [
        [0.47, -1.08],
        [0.54, -0.84],
        [0.53, -0.62],
        [0.47, -0.54],
      ],
      0.0, 0, 0, F.pants, 0.76, 1.08, 16,
    ),
    lathe([[0.52, -0.61], [0.535, -0.57], [0.52, -0.53]], 0.0, 0, 0, '#101318', 0.77, 1.09, 16),
  ];
};

/** Head & jawline skin underneath the separate glossy helmet shell and curved translucent visor. */
const helmet = (): Piece[] => [
  ball(0.33, 0.06, -0.09, 0, SKIN, 1.02, 1.08, 0.9),
  // Chinstrap & ear loops
  box(0.14, 0.045, 0.52, 0.17, -0.32, 0, '#12151b', 0.02),
];

/** Glossy polycarbonate pro helmet shell with curved brow, ear guards & crown vent ridge (uses HELMET_SHELL_MAT). */
const helmetShell = (): Piece[] => [
  ball(0.415, -0.02, 0.06, 0, '#ffffff', 1.1, 0.96, 0.99),
  // Brow visor mount & rear occipital shell
  box(0.24, 0.11, 0.60, 0.24, 0.16, 0, '#ffffff', 0.04),
  box(0.24, 0.32, 0.80, -0.14, -0.06, 0, '#ffffff', 0.08),
  // Ear guards & aerodynamic crown ridge
  box(0.16, 0.22, 0.08, 0.02, -0.12, 0.39, '#ffffff', 0.03),
  box(0.16, 0.22, 0.08, 0.02, -0.12, -0.39, '#ffffff', 0.03),
  box(0.44, 0.065, 0.22, -0.04, 0.42, 0, '#ffffff', 0.03),
];

/** Curved polycarbonate half-shield visor (uses translucent reflective VISOR_GLASS_MAT). */
const visorGlass = (): Piece[] => [
  visorArc(0.43, 0.23, 1.45, 0.02, -0.02, 0, '#ffffff'),
];

/** Pivot at the hip, 1.25 ft down to the knee: sculpted tapered hockey pant leg + rounded knee cap. */
const thigh = (): Piece[] => [
  // Hip joint sphere eliminates gap with breezers during deep strides
  ball(0.245, 0, -0.04, 0, F.pants, 1.05, 0.95, 1.02),
  lathe(
    [
      [0.19, -1.16],
      [0.215, -0.82],
      [0.245, -0.42],
      [0.255, -0.10],
    ],
    0.01, 0, 0, F.pants, 1.04, 0.98, 14,
  ),
  // Molded knee-pad cap overlapping the knee pivot cleanly
  ball(0.205, 0.04, -1.18, 0, '#1a1e26', 1.08, 0.96, 0.96),
];

/** Pivot at the knee, 0.95 ft down to the ankle: sculpted shin pad wrapped in tapered team hockey sock. */
const shin = (jersey: string = F.attack, trim?: string, accent?: string): Piece[] => {
  const tr = trim ?? trimFor(jersey);
  const ac = accent ?? accentFor(jersey);
  return [
    lathe(
      [
        [0.14, -0.92],
        [0.16, -0.70],
        [0.195, -0.40],
        [0.20, -0.08],
      ],
      0.02, 0, 0, jersey, 1.08, 0.94, 14,
    ),
    // Contoured mid-calf hockey sock stripes
    lathe([[0.202, -0.46], [0.205, -0.35], [0.202, -0.34]], 0.02, 0, 0, tr, 1.09, 0.95, 14),
    lathe([[0.198, -0.52], [0.200, -0.47], [0.198, -0.46]], 0.02, 0, 0, ac, 1.09, 0.95, 14),
    // Clear/white shin tape wrap above skate collar
    lathe([[0.165, -0.78], [0.17, -0.71], [0.165, -0.70]], 0.02, 0, 0, '#e5ebf2', 1.07, 0.94, 14),
  ];
};

/** Pivot at the ankle: contoured carbon skate boot, tongue, laces, tendon guard, and twin-pillar Tuuk holder. */
const foot = (): Piece[] => [
  // Sculpted carbon boot heel, ankle collar & anatomical forefoot
  box(0.74, 0.25, 0.29, 0.11, -0.11, 0, BOOT, 0.095),
  ball(0.16, 0.44, -0.15, 0, '#0d1015', 1.15, 0.72, 0.9), // molded toe cap
  // Rear tendon guard & felt skate tongue with crisp white laces
  box(0.13, 0.25, 0.20, -0.23, 0.04, 0, '#222833', 0.04),
  box(0.15, 0.14, 0.19, 0.23, 0.04, 0, '#dce3ec', 0.04),
  box(0.28, 0.045, 0.16, 0.25, -0.02, 0, '#f2f6fa', 0.02),
  // Twin-pillar white Tuuk blade holder with central cutout look
  box(0.22, 0.13, 0.14, -0.12, -0.26, 0, HOLDER, 0.03),
  box(0.22, 0.13, 0.14, 0.32, -0.26, 0, HOLDER, 0.03),
  box(0.76, 0.055, 0.13, 0.10, -0.31, 0, HOLDER, 0.02),
];

/** Polished stainless steel runner (bottom at y = -0.40, rendered with STEEL_RUNNER_MAT). */
const steelRunner = (): Piece[] => [
  box(0.94, 0.075, 0.04, 0.1, -0.362, 0, STEEL),
];

/** Pivot at the shoulder, hanging down, ending in a glove (fallback). */
const arm = (jersey: string): Piece[] => [capsule(0.12, 0.9, 0, -0.65, 0, jersey), ball(0.17, 0, -1.25, 0, F.glove)];

/** Upper arm: pivot at shoulder, 0.78 ft down to elbow, contoured jersey sleeve + rounded elbow cap. */
const upperArm = (jersey: string, trim?: string): Piece[] => {
  const tr = trim ?? trimFor(jersey);
  return [
    ball(0.175, 0, -0.02, 0, jersey),
    lathe(
      [
        [0.14, -0.76],
        [0.155, -0.44],
        [0.175, -0.08],
      ],
      0, 0, 0, jersey, 1.0, 1.0, 12,
    ),
    // Sleeve team stripe
    lathe([[0.158, -0.57], [0.16, -0.47], [0.158, -0.46]], 0, 0, 0, tr, 1.02, 1.02, 12),
    // Rounded elbow pad cap bridging seamlessly into forearm
    ball(0.152, -0.01, -0.76, 0, jersey),
  ];
};

/** Forearm + pro hockey glove: pivot at elbow, 0.76 ft down to grip center, with tapered sleeve, flared cuff & fingers. */
const forearm = (jersey: string, accent?: string): Piece[] => {
  const ac = accent ?? accentFor(jersey);
  return [
    lathe(
      [
        [0.115, -0.42],
        [0.13, -0.22],
        [0.145, -0.02],
      ],
      0, 0, 0, jersey, 1.0, 1.0, 12,
    ),
    // Flared pro hockey glove cuff + accent welt
    lathe([[0.155, -0.56], [0.16, -0.43], [0.13, -0.38]], 0, 0, 0, F.glove, 1.0, 0.94, 12),
    lathe([[0.164, -0.47], [0.166, -0.43], [0.164, -0.42]], 0, 0, 0, ac, 1.0, 0.95, 12),
    // Segmented backhand padding, articulated finger block & curved thumb lock
    box(0.25, 0.15, 0.23, 0.02, -0.62, 0, F.glove, 0.06),
    box(0.23, 0.14, 0.22, 0.03, -0.74, 0, '#16191f', 0.055),
    capsule(0.055, 0.14, 0.12, -0.68, 0.09, F.glove),
  ];
};

const cache = new Map<string, THREE.BufferGeometry>();
const once = (key: string, f: () => Piece[]) => {
  let g = cache.get(key);
  if (!g) { g = merge(f()); cache.set(key, g); }
  return g;
};
export const torsoGeometry = (jersey: string, trim?: string, accent?: string) =>
  once(`torso|${jersey}|${trim ?? ''}|${accent ?? ''}`, () => torso(jersey, trim, accent));
export const armGeometry = (jersey: string) => once('arm' + jersey, () => arm(jersey));
export const upperArmGeometry = (jersey: string, trim?: string) =>
  once(`upperArm|${jersey}|${trim ?? ''}`, () => upperArm(jersey, trim));
export const forearmGeometry = (jersey: string, accent?: string) =>
  once(`forearm|${jersey}|${accent ?? ''}`, () => forearm(jersey, accent));
export const helmetGeometry = () => once('helmet', helmet);
export const helmetShellGeometry = () => once('helmetShell', helmetShell);
export const visorGlassGeometry = () => once('visorGlass', visorGlass);
export const thighGeometry = () => once('thigh', thigh);
export const shinGeometry = (jersey: string = F.attack, trim?: string, accent?: string) =>
  once(`shin|${jersey}|${trim ?? ''}|${accent ?? ''}`, () => shin(jersey, trim, accent));
export const footGeometry = () => once('foot', foot);
export const steelRunnerGeometry = () => once('steelRunner', steelRunner);
